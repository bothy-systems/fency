import { tick } from 'svelte';

const origins = new WeakMap<HTMLElement, HTMLInputElement>();
const visible = (el: HTMLElement) => !!el.getClientRects().length;
const sheetCells = 'td[data-missing] input:enabled';
const boutFields =
	'li[data-missing] form .score-input:enabled, .bout.ready:not(.review) form .score-input:enabled, .bout-row[data-missing] input:enabled';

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
	return [...action].find(visible) ?? blanks(root, sheetCells + ', ' + boutFields)[0];
}

function move(field?: HTMLElement) {
	if (!field) return;
	field.focus({ preventScroll: true });
	field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
		move(box);
		box.select();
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
