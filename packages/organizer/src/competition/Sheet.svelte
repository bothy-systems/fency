<script lang="ts">
	// A pool's sheet, as referees know it: a row a fencer, V or D and their hits against each
	// opponent, typed in box by box as it's written on paper.
	import { usePoolDrafts } from './pool-drafts.ts';
	import { untrack } from 'svelte';
	import { useI18n } from '../i18n/index.ts';
	import { checkBox, parseBox, resolveBoxes, type Half } from '@fency/rules';
	import type { pools } from '@fency/rules/competition';
	import type { CompetitionFormat } from '@fency/rules/events';
	const { t, locale } = useI18n();
	const formatRatio = (victories: number, bouts: number) =>
		(victories / bouts).toLocaleString(locale, {
			minimumFractionDigits: 3,
			maximumFractionDigits: 3
		});
	const hintId = $props.id();

	type Pool = NonNullable<ReturnType<typeof pools>>['pools'][number];
	type Side = 'right' | 'left';
	let {
		pool,
		number,
		target,
		team = false,
		format,
		entrySeeds,
		onscore,
		onlevel
	}: {
		pool: Pool;
		number?: number;
		target: number;
		team?: boolean;
		format?: CompetitionFormat;
		entrySeeds?: ReadonlyMap<string, number>;
		onscore: (bout: Pool['bouts'][number], hits: [number, number] | null, winner?: Side) => void;
		/** A bout typed level, to ask who won it on priority; null clears the prompt. */
		onlevel: (key: string, hits: [number, number] | null) => void;
	} = $props();

	// A fencer's cell against an opponent: V or D, and their own hits.
	function cell(row: number, column: number) {
		const bout =
			row !== column &&
			pool.bouts.find(({ numbers }) => numbers.includes(row) && numbers.includes(column));
		if (!bout || !bout.result || bout.annulled) return '';
		const side = bout.numbers[0] === row ? 0 : 1;
		const won = (bout.result.winner === 'right') === (side === 0);
		return `${won ? t('v_de5a6f') : t('d_3f39d5')}${bout.result.hits[side]}`;
	}
	// The sheet is typed as it's written on paper: each fencer's own box against an opponent, V or
	// D and their hits ("V" alone is a win at the target). A bout is scored once both its boxes are.
	const drafts = usePoolDrafts();
	let halves = $state<Record<string, [Half | null, Half | null]>>(
		untrack(() => {
			const resumed: Record<string, [Half | null, Half | null]> = {};
			for (const bout of pool.bouts) {
				const draft = drafts.read(bout, target);
				if (draft?.view === 'sheet') resumed[bout.key] = draft.pair;
			}
			return resumed;
		})
	);
	/** Cancelled priority reviews leave the stored result unchanged, so clear the draft on selection. */
	export function clearPending(key: string) {
		drafts.clear(key);
		delete halves[key];
	}
	let unread = $state('');
	let active = $state('');
	// Only a value typed against the current result can commit on blur.
	let editing: { key: string; source: string } | undefined;
	function cancel(
		event: KeyboardEvent & { currentTarget: HTMLInputElement },
		row: number,
		column: number
	) {
		if (event.key !== 'Escape' || event.isComposing) return;
		const bout = boutOf(row, column);
		if (!bout || (!editing && !halves[bout.key] && !unread)) return;
		event.preventDefault();
		editing = undefined;
		unread = '';
		clearPending(bout.key);
		onlevel(bout.key, null);
		event.currentTarget.value = cell(row, column);
		event.currentTarget.select();
	}
	const boutOf = (row: number, column: number) =>
		pool.bouts.find(({ numbers }) => numbers.includes(row) && numbers.includes(column));

	// Clear stale half-entered boxes whenever a bout's recorded score changes outside the sheet
	// (from the bout list, a priority choice, a referee's phone, or a scoring machine).
	const signature = (bout: Pool['bouts'][number]) =>
		bout.annulled
			? 'out'
			: bout.result
				? `${bout.result.hits[0]}:${bout.result.hits[1]}:${bout.result.winner}`
				: '';
	let seen = new Map<string, string>();
	$effect(() => {
		const next = new Map<string, string>();
		for (const bout of pool.bouts) {
			const sig = signature(bout);
			next.set(bout.key, sig);
			if (seen.has(bout.key) && seen.get(bout.key) !== sig) {
				untrack(() => {
					if (editing?.key === bout.key) unread = t('de_received_change');
					clearPending(bout.key);
					onlevel(bout.key, null);
				});
			}
		}
		seen = next;
	});

	function boxed(row: number, column: number, input: HTMLInputElement) {
		const bout = boutOf(row, column);
		if (!bout || bout.annulled) return;
		const draft = editing;
		editing = undefined;
		if (!draft || draft.key !== bout.key || draft.source !== signature(bout)) {
			input.value = shown(row, column);
			if (draft) unread = t('de_received_change');
			return;
		}
		const text = input.value;
		unread = '';
		const box = parseBox(text, target);
		if (box === undefined) {
			unread = t('pool_box_unread', { value1: text });
			input.value = shown(row, column);
			return;
		}
		if (box) {
			const singleProblem = checkBox(box, target);
			if (singleProblem) {
				unread = singleProblem;
				input.value = shown(row, column);
				return;
			}
		}
		const done = bout.result;
		const existing = halves[bout.key];
		// Keep only the other side's hits when editing a scored bout, never its old victory flag,
		// so changing either box recalculates who won as soon as scores differ or flip.
		const both: [Half | null, Half | null] = existing
			? [existing[0], existing[1]]
			: [done ? { hits: done.hits[0] } : null, done ? { hits: done.hits[1] } : null];
		both[bout.numbers[0] === row ? 0 : 1] = box;
		const [right, left] = both;
		if (!right && !left) {
			clearPending(bout.key);
			onlevel(bout.key, null);
			if (done) {
				input.value = cell(row, column);
				onscore(bout, null);
			}
			return;
		}
		if (!right || !left) {
			drafts.save(bout, target, 'sheet', both);
			halves[bout.key] = both;
			onlevel(bout.key, null);
			return;
		}
		const resolved = resolveBoxes(right, left, target);
		if (resolved.problem) {
			unread = resolved.problem;
			input.value = shown(row, column);
			return;
		}
		if (!resolved.winner) {
			drafts.clear(bout.key);
			halves[bout.key] = both;
			onlevel(bout.key, resolved.hits);
		} else {
			clearPending(bout.key);
			onlevel(bout.key, null);
			if (done) input.value = cell(row, column);
			onscore(bout, resolved.hits, resolved.winner);
		}
	}
	/** What a box shows: what's typed and waiting for its other half, or the bout's result. */
	function shown(row: number, column: number) {
		const bout = boutOf(row, column);
		const pending = bout && halves[bout.key];
		if (pending) {
			const waiting = pending[bout.numbers[0] === row ? 0 : 1];
			return waiting
				? `${waiting.won === undefined ? '' : waiting.won ? t('v_de5a6f') : t('d_3f39d5')}${waiting.hits}`
				: '';
		}
		return cell(row, column);
	}
	/** Whether this box holds a recorded victory for `row` against `column`. */
	function isWon(row: number, column: number) {
		const bout = boutOf(row, column);
		if (!bout || !bout.result || bout.annulled || halves[bout.key]) return false;
		const side = bout.numbers[0] === row ? 0 : 1;
		return (bout.result.winner === 'right') === (side === 0);
	}
	/** Whether this box holds a half-entered value waiting for the other box or priority. */
	function isPending(row: number, column: number) {
		const bout = boutOf(row, column);
		return !!(bout && halves[bout.key]?.[bout.numbers[0] === row ? 0 : 1]);
	}
	const line = (id: string) => pool.lines.find((found) => found.id === id);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to focus the horizontally scrolling pool sheet.) -->
<div
	dir="ltr"
	class="scroll"
	role="region"
	aria-label={number ? t('pool_value1_29a55d', { value1: number }) : t('pools_d46fbd')}
	tabindex="0"
>
	<table class="sheet">
		<thead>
			<tr>
				<th scope="col"><span class="sr-only">{t('a11y_number_column')}</span></th>
				<th scope="col" class="name">{t('name_dcd1d5')}</th>
				{#each pool.fencers as _, column (column)}<th scope="col">{column + 1}</th>{/each}
				<th scope="col" class="gap">{t('v_de5a6f')}</th><th scope="col" class="vm-col"
					>{t('vm_ccceec')}</th
				><th scope="col">{t('hs_6e314c')}</th><th scope="col">{t('hr_15e68b')}</th><th scope="col"
					>{t('ind_d7cf43')}</th
				><th scope="col">{t('pl_07e0f0')}</th>
			</tr>
		</thead>
		<tbody>
			{#each pool.fencers as fencer, row (fencer.id)}
				{@const totals = pool.scored.length ? line(fencer.id) : undefined}
				{@const initSeed = !team ? (entrySeeds?.get(fencer.id) ?? fencer.seed) : undefined}
				<tr class:out={fencer.out}>
					<td>{row + 1}</td>
					<th class="name" scope="row">
						<span title={fencer.name}>{fencer.name}</span>
						<small
							>{fencer.out === 'excluded'
								? t('excluded_bef1fd')
								: fencer.out
									? t('withdrew_df87b5')
									: [
											initSeed ? t('slip_initial_seed', { value1: initSeed }) : '',
											fencer.nation,
											fencer.division,
											fencer.club
										]
											.filter(Boolean)
											.join(' · ')}</small
						>
					</th>
					{#each pool.fencers as opponent, column (column)}
						{@const result = shown(row + 1, column + 1)}
						{@const bout = row === column ? undefined : boutOf(row + 1, column + 1)}
						<td
							class="box"
							data-pair={bout?.key}
							class:paired={!!active && active === bout?.key}
							data-missing={row !== column && !result ? '' : undefined}
							class:self={row === column}
							class:won={row !== column && isWon(row + 1, column + 1)}
							class:pending={row !== column && isPending(row + 1, column + 1)}
						>
							{#if row !== column}
								<!-- On paper, the box as written; on screen, the box to type in. -->
								<span class="written" aria-hidden="true">{result}</span>
								<input
									aria-label={t('pool_box_label', {
										value1: fencer.name,
										value2: opponent.name
									})}
									value={result}
									aria-describedby={number === 1 ? hintId : undefined}
									maxlength="3"
									autocomplete="off"
									disabled={bout?.annulled}
									onfocus={() => (active = bout?.key ?? '')}
									oninput={() => {
										if (bout) editing ??= { key: bout.key, source: signature(bout) };
									}}
									onkeydown={(event) => cancel(event, row + 1, column + 1)}
									onblur={() => {
										active = '';
										editing = undefined;
									}}
									onchange={(change) => boxed(row + 1, column + 1, change.currentTarget)}
								/>
							{/if}
						</td>
					{/each}
					<td class="gap">{totals?.victories ?? ''}</td>
					<td class="vm-col"
						>{totals && totals.bouts ? formatRatio(totals.victories, totals.bouts) : ''}</td
					>
					<td>{totals?.scored ?? ''}</td>
					<td>{totals?.received ?? ''}</td>
					<td>{totals ? (totals.indicator > 0 ? '+' : '') + totals.indicator : ''}</td>
					<td>{totals?.place ?? ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	{#if number === 1}
		<p id={hintId} class="hint no-print">
			{format === 'best_of_9'
				? t('pool_sheet_hint_best_of_9')
				: t(team ? 'pool_sheet_hint_team_relay' : 'pool_sheet_hint', { value1: target })}
		</p>
	{/if}
</div>

{#if unread}<p class="error" role="alert">{unread}</p>{/if}

<style>
	.scroll {
		margin-block-start: 0;
	}

	@container (min-width: 60rem) {
		.sheet .name {
			min-width: 14rem;
		}
	}

	.sheet {
		font-size: var(--text-sm);
	}

	.sheet th,
	.sheet td {
		padding: 0.35em 0.3em;
		text-align: center;
		vertical-align: middle;
	}

	/* Nothing in a row is taller than its boxes, or they stop being square. */
	.sheet tbody th,
	.sheet tbody td {
		padding-block: 0;
	}

	.sheet thead th {
		white-space: nowrap;
		color: var(--ink-soft);
	}

	/* The name column has what room the boxes leave, and no more: a long name or club is cut
	   short with an ellipsis, so the boxes and the totals are never pushed out of the card. */
	.sheet .name {
		width: 100%;
		min-width: 7rem;
		max-width: 0;
		line-height: 1.2;
		text-align: left;
		white-space: nowrap;
	}

	.name span,
	.name small {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.name small {
		font-size: 0.6875rem;
		font-weight: 400;
		color: var(--ink-soft);
	}

	.out .box:not(.self) {
		background: color-mix(in srgb, var(--ink) 8%, transparent);
	}

	/* A box is typed in where it's written: the cell is the box. */
	.box input {
		width: 100%;
		height: 100%;
		min-height: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		font: inherit;
		text-align: center;
		text-transform: uppercase;
	}
	.written {
		display: none;
	}
	@media screen {
		.paired:not(:focus-within) {
			box-shadow: inset 0 0 0 2px var(--accent);
		}
		tr:focus-within .name {
			color: var(--accent);
		}
		:global(.incomplete) .box[data-missing]:has(input:enabled) {
			background: var(--sun-soft);
		}
	}
	.box input {
		scroll-margin-block: min(23vh, 10rem);
	}
	.box input:focus-visible {
		outline: 2px solid var(--ink);
		outline-offset: -2px;
	}

	/* Square, whatever the width of the card: the name column takes the slack. */
	.sheet .box {
		width: var(--target);
		min-width: var(--target);
		height: var(--target);
		padding: 0;
		border: 1px solid var(--control-border);
	}

	.self {
		background: var(--pool-self);
		border-color: var(--pool-self);
	}

	.won {
		font-weight: 700;
		color: var(--good);
		background: var(--mint-soft);
	}

	.won input {
		color: var(--good);
		font-weight: 700;
	}

	.pending {
		background: var(--sun-soft);
		border-style: dashed;
		border-color: var(--sun-border);
	}

	.pending input {
		color: var(--sun-ink);
	}

	.gap {
		padding-left: 1em;
	}

	.vm-col {
		font-variant-numeric: tabular-nums;
	}

	.error {
		margin: 0.35rem 0;
		font-size: var(--text-sm);
	}

	@media print {
		.written {
			display: inline;
		}
		.box input,
		.error {
			display: none;
		}
		.won,
		.pending {
			background: none;
		}
		.self {
			print-color-adjust: exact;
		}
	}
</style>
