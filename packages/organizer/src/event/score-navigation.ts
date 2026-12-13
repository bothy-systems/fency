import { tick } from 'svelte';

const origins = new WeakMap<HTMLElement, HTMLInputElement>();
const visible = (el: HTMLElement) => !!el.getClientRects().length;
const sheetCells = 'td[data-missing] input:enabled';
const boutFields =
	'li[data-missing] form .score-input:enabled, .bout.ready:not(.review) form .score-input:enabled, .bout-row[data-missing] input:enabled';

const scorePair = (input: HTMLInputElement) =>
	input.closest<HTMLElement>('td[data-pair]')?.dataset.pair ?? input.form;

function blanks(root: Element, selector: string) {
	return [...root.querySelectorAll<HTMLInputElement>(selector)].filter(
		(input) => !input.value && visible(input)
	);
}

/** Resolve the same unfinished work for pool jumps, the action bar and Ready search. */
export function nextScore(root: Element) {
	const action = root.querySelectorAll<HTMLElement>(
		'.review .ask[role=alert], .priority-choice, .bout-row[data-missing] .priority'
	);
	const unresolved = [...action].find(visible);
	if (unresolved) return unresolved;
	// Both score boxes can be full and still need correction (for instance 5–5).
	for (const error of root.querySelectorAll(
		'li[data-pool-bout] .error, .bout .error, .bout-row .error'
	)) {
		if (!(error instanceof HTMLElement) || !visible(error)) continue;
		const row = error.closest('li[data-pool-bout], .bout, .bout-row');
		const fields = [
			...(row?.querySelectorAll<HTMLInputElement>(
				'input.score-input:enabled, .bout-row input[type=number]:enabled'
			) ?? [])
		].filter(visible);
		const invalid = fields.find((field) => !field.validity.valid) ?? fields.at(-1);
		if (invalid) return invalid;
	}
	// A half-entered 0 is still a score. Match opposite sheet cells by bout,
	// never by their position in the transposed grid.
	const fields = [
		...root.querySelectorAll<HTMLInputElement>(
			sheetCells + ', td.pending[data-pair] input:enabled, ' + boutFields
		)
	].filter(visible);
	const started = new Set(
		fields
			.filter((input) => input.value !== '')
			.map(scorePair)
			.filter(Boolean)
	);
	return (
		fields.find((input) => !input.value && started.has(scorePair(input))) ??
		fields.find((input) => !input.value)
	);
}

export function focusScore(field?: HTMLElement | null) {
	field?.focus({ preventScroll: true });
	if (field instanceof HTMLInputElement && field.matches('input[type=number]') && field.value)
		field.select();
}

function move(field?: HTMLElement) {
	if (!field) return;
	focusScore(field);
	field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Reopen exactly the result that was undone, respecting the current table and view. */
export function focusUndoneScore(root: HTMLElement, key: string) {
	for (const row of root.querySelectorAll<HTMLElement>(
		'li[data-pool-bout][data-missing], .bout.ready[data-table]'
	)) {
		const match =
			row.dataset.poolBout === key ||
			(row.dataset.table && key.endsWith('/de/' + row.dataset.table + '/' + row.dataset.bout));
		if (!match) continue;
		const field = row.querySelector<HTMLInputElement>('input.score-input:enabled');
		if (field && visible(field)) return move(field);
	}
	const cell = [...root.querySelectorAll<HTMLInputElement>(sheetCells)].find(
		(input) => input.closest('td')?.dataset.pair === key && visible(input)
	);
	if (cell) move(cell);
}

/** Enter follows the current pair first, then the next visible blank in the same scoring view. */
export async function onward(pressed: KeyboardEvent) {
	const box = pressed.target;
	if (
		pressed.key !== 'Enter' ||
		pressed.isComposing ||
		pressed.repeat ||
		pressed.altKey ||
		pressed.metaKey ||
		pressed.ctrlKey ||
		!(box instanceof HTMLInputElement)
	)
		return;
	const part = box.closest(
		'section[aria-labelledby^="pools"], section[aria-labelledby^="elimination"]'
	);
	if (!part) return;
	if (box.hasAttribute('data-queue-search')) {
		pressed.preventDefault();
		move(nextScore(part));
		return;
	}
	const sheet = box.closest('table.sheet');
	const row = box.closest('li[data-pool-bout], .bout, .bout-row');
	if (!sheet && (!row || !box.matches('.score-input, .bout-row input[type=number]'))) return;
	pressed.preventDefault();
	if (!box.validity.valid) {
		box.reportValidity();
		return;
	}
	const key = box.closest('td')?.dataset.pair;
	const pool = box.closest('article.pool');
	const pair = sheet
		? [...sheet.querySelectorAll<HTMLInputElement>('td[data-pair] input')].find(
				(input) => input !== box && input.closest('td')?.dataset.pair === key
			)
		: [
				...(row?.querySelectorAll<HTMLInputElement>(
					'input.score-input, .bout-row input[type=number]'
				) ?? [])
			].find((input) => input !== box);
	if (row?.matches('.review')) return move(row.querySelector<HTMLElement>('.ask') ?? undefined);
	if (!sheet && pair && !pair.disabled) {
		// A correction can replace both values. Stay inside the form until the second side is reviewed.
		const correcting = box.closest('form[data-correcting]');
		if (correcting && box.matches('[name=top], [name=right]')) {
			move(pair);
			pair.select();
			return;
		}
		// Clearing both sides of a recorded score needs the same review as a mouse blur.
		if (!pair.value && (!correcting || box.value)) return move(pair);
	}
	// Blur commits sheet changes and ambiguous single digits (1 vs 10–15). Never move
	// through a confirmation, a received correction, a validation failure or priority.
	box.blur();
	await tick();
	if (
		!part.isConnected ||
		document.activeElement !== document.body ||
		document.querySelector('[aria-modal="true"]')
	)
		return;
	const bout =
		row ??
		[...(pool?.querySelectorAll<HTMLElement>('li[data-pool-bout]') ?? [])].find(
			(item) => item.dataset.poolBout === key
		);
	const question = bout?.querySelector<HTMLElement>(
		'.priority-choice, .review .ask[role=alert], .bout-row[data-missing] .priority'
	);
	if (question && visible(question)) {
		origins.set(question, box);
		return move(question);
	}
	if (
		sheet?.closest('.scroll')?.nextElementSibling?.matches('.error') ||
		bout?.querySelector('.error')
	)
		return move(box);
	if (pair && !pair.value && box.value && !pair.disabled) return move(pair);
	advance(part, box);
}

export async function continueScoring(prompt: HTMLElement, cancelled = false) {
	const part = prompt.closest(
		'section[aria-labelledby^="pools"], section[aria-labelledby^="elimination"]'
	);
	const row = prompt.closest<HTMLElement>('li[data-pool-bout], .bout');
	const field =
		origins.get(prompt) ?? row?.querySelector<HTMLInputElement>('input.score-input:enabled');
	// A priority decision can be initiated with the mouse while only the sheet is visible.
	let box = field;
	if (row?.dataset.poolBout && (!box || !visible(box))) {
		const cells = row
			.closest('article.pool')
			?.querySelectorAll<HTMLInputElement>('td[data-pair] input:enabled');
		box = [...(cells ?? [])].find(
			(cell) => cell.closest('td')?.dataset.pair === row.dataset.poolBout && visible(cell)
		);
	}
	if (!part || !box) return;
	await tick();
	if (
		!part.isConnected ||
		document.activeElement !== document.body ||
		document.querySelector('[aria-modal="true"]')
	)
		return;
	if (cancelled && visible(box)) {
		const first = box.closest('form')?.querySelector<HTMLInputElement>('input.score-input:enabled');
		const resume = first && !first.value && !box.value ? first : box;
		move(resume);
		resume.select();
	} else advance(part, box);
}

function advance(part: Element, box: HTMLInputElement) {
	const remaining = blanks(part, box.closest('table.sheet') ? sheetCells : boutFields).filter(
		(input) => input !== box
	);
	const next =
		remaining.find(
			(input) => box.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING
		) ?? remaining[0];
	if (next) return move(next);
	const search = part.querySelector<HTMLInputElement>('[data-queue-search]');
	if (search?.value) {
		move(search);
		search.select();
	}
}

/** A wrapped action bar can cover an input that still has keyboard focus. */
export function keepScoreVisible() {
	const field = document.activeElement;
	if (
		!(field instanceof HTMLInputElement) ||
		!field.matches('.score-input, table.sheet input, .bout-row input[type=number]')
	)
		return;
	const box = field.getBoundingClientRect();
	if (!box.height || !box.width) return;
	const hit = (y: number) => document.elementFromPoint(box.left + box.width / 2, y);
	if (hit(box.top + 1) !== field || hit(box.bottom - 1) !== field)
		field.scrollIntoView({ block: 'center', inline: 'nearest' });
}
