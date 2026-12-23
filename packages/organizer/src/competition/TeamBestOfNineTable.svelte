<script lang="ts">
	// Best-of-9 bout table inside TeamMatchSheet.svelte: nine separate bouts to 5 hits. Any of them
	// can be entered at any time, as clubs fence them out of order and on several pistes at once.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import type { BestOfNineLegRecord, MatchMeta, TeamLineup } from '@fency/rules/kept';
	import { checkScore } from '@fency/rules/ranking';
	import {
		canReturnInBestOfNine,
		canSubInBestOfNine,
		legFencers,
		slotToStarterIndex,
		type BestOfNineSpec,
		type EvaluatedBestOfNineBout,
		type LegNumber,
		type StarterIndex
	} from '@fency/rules/team';

	const BOUTS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
	const SIDES = [0, 1] as const;
	type Typed = [string, string];

	let {
		spec,
		medical,
		meta,
		pair,
		rawLineups,
		bouts,
		memberName,
		complete = false,
		onsave,
		onsub
	}: {
		spec: BestOfNineSpec;
		medical: boolean;
		meta: MatchMeta;
		pair: [{ id: string; name: string }, { id: string; name: string }];
		rawLineups: [TeamLineup | null, TeamLineup | null];
		bouts: EvaluatedBestOfNineBout[];
		memberName: Map<string, string>;
		complete?: boolean;
		/** Null takes the bout's score back. */
		onsave: (bout: LegNumber, record: BestOfNineLegRecord | null) => void;
		onsub: (side: 0 | 1, bout: LegNumber, replacedIndex: StarterIndex) => void;
	} = $props();

	const byBout = $derived(new Map(bouts.map((bout) => [bout.leg, bout] as const)));
	const recorded = $derived(new Set(byBout.keys()));

	/** Scores typed but not yet a whole result: one box empty, level without a winner, or not allowed. */
	let drafts = $state<Partial<Record<LegNumber, Typed>>>({});

	const typed = (bout: LegNumber): Typed => {
		const kept = byBout.get(bout);
		return drafts[bout] ?? (kept ? [String(kept.hits[0]), String(kept.hits[1])] : ['', '']);
	};

	function read(
		bout: LegNumber
	): { hits: [number, number]; level: boolean; problem?: string } | null {
		const [a, b] = typed(bout);
		if (a === '' || b === '') return null;
		const hits: [number, number] = [Number(a), Number(b)];
		const problem = checkScore(hits, hits[0] >= hits[1] ? 'left' : 'right', spec.boutHits);
		return { hits, level: hits[0] === hits[1], ...(problem ? { problem } : {}) };
	}

	function enter(bout: LegNumber, side: 0 | 1, value: string) {
		const next: Typed = [...typed(bout)];
		next[side] = value;
		drafts[bout] = next;
		if (next[0] === '' && next[1] === '') {
			delete drafts[bout];
			if (byBout.has(bout)) onsave(bout, null);
			return;
		}
		const score = read(bout);
		// A level bout waits for whoever had priority.
		if (!score || score.problem || score.level) return;
		save(bout, score.hits, score.hits[0] > score.hits[1] ? 0 : 1);
	}

	function save(bout: LegNumber, hits: [number, number], winner: 0 | 1) {
		delete drafts[bout];
		onsave(bout, { hits, winner });
	}

	const subFor = (side: 0 | 1) => (side === 0 ? meta.sub0 : meta.sub1);
	/** The reserve coming in, or the starter they replaced coming back. */
	function canSub(side: 0 | 1, bout: LegNumber, index: StarterIndex) {
		const existing = subFor(side);
		return existing
			? canReturnInBestOfNine(existing, meta.slots123, bout, recorded, spec)
			: canSubInBestOfNine(meta.slots123, side, index, bout, recorded, medical);
	}

	const nameOf = (id: string | null, slot: number) =>
		id ? (memberName.get(id) ?? id) : `#${slot}`;
</script>

{#snippet fencer(side: 0 | 1, bout: LegNumber, open: boolean)}
	{@const active = legFencers(meta, rawLineups, bout)}
	{@const index = slotToStarterIndex(active.slots[side])}
	{@const action = t(subFor(side) ? 'team_return' : 'team_sub_button')}
	<div class="fencer-row">
		<span class="fencer-cell">
			{nameOf(active.members[side], active.slots[side])}
			{#if active.isReserve[side]}<span class="res-tag">{t('team_reserve_short')}</span>{/if}
		</span>
		{#if open && rawLineups[side]?.reserve && canSub(side, bout, index)}
			<button
				type="button"
				class="sub-btn"
				aria-label="{action}: {pair[side].name}, {t('team_col_bout')} {bout}"
				onclick={() => onsub(side, bout, index)}
			>
				{action}
			</button>
		{/if}
	</div>
{/snippet}

{#snippet hits(side: 0 | 1, bout: LegNumber, closed: boolean)}
	<input
		type="number"
		min="0"
		max={spec.boutHits}
		inputmode="numeric"
		disabled={closed}
		aria-label="{t('team_col_bout')} {bout} {pair[side].name}"
		value={typed(bout)[side]}
		onchange={(e) => enter(bout, side, e.currentTarget.value)}
	/>
	<span class="score-written print-only">{byBout.get(bout)?.hits[side] ?? ''}</span>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide tables horizontally.) -->
<div
	dir="ltr"
	class="scroll bouts-wrap"
	role="region"
	aria-label={`${pair[0].name} ${t('v_4c9448')} ${pair[1].name}`}
	tabindex="0"
>
	<table class="bouts-table">
		<thead>
			<tr>
				<th scope="col">{t('team_col_bout')}</th>
				<th scope="col">{pair[0].name}</th>
				<th scope="col" class="num">
					<span aria-hidden="true">{t('sparring_hits')}</span>
					<span class="sr-only">{pair[0].name} {t('sparring_hits')}</span>
				</th>
				<th scope="col" class="num">
					<span aria-hidden="true">{t('sparring_hits')}</span>
					<span class="sr-only">{pair[1].name} {t('sparring_hits')}</span>
				</th>
				<th scope="col">{pair[1].name}</th>
				<th scope="col">{t('winner_105dc7')}</th>
			</tr>
		</thead>
		<tbody>
			{#each BOUTS as bout (bout)}
				{@const kept = byBout.get(bout)}
				{@const closed = complete && !kept}
				{@const slots = legFencers(meta, rawLineups, bout).slots}
				{@const draft = drafts[bout]}
				{@const score = read(bout)}
				<tr class:recorded={!!kept && !draft} class:closed>
					<th scope="row" class="bout-id">
						<strong>{bout}</strong>
						<small>{slots[0]}–{slots[1]}</small>
					</th>
					<td class="fencer-a">{@render fencer(0, bout, !kept && !closed)}</td>
					<td class="num score-a">{@render hits(0, bout, closed)}</td>
					<td class="num score-b">{@render hits(1, bout, closed)}</td>
					<td class="fencer-b">{@render fencer(1, bout, !kept && !closed)}</td>
					<td class="outcome">
						{#if score?.problem}
							<span class="problem" role="alert">{say(score.problem)}</span>
						{:else if score?.level}
							<div class="priority no-print" role="group" aria-label={t('team_ot_winner')}>
								<span>{t('team_ot_winner')}</span>
								{#each SIDES as side (side)}
									{@const picked = !draft && kept?.winner === side}
									<button
										type="button"
										class="button quiet"
										class:selected={picked}
										aria-pressed={picked}
										onclick={() => save(bout, score.hits, side)}
									>
										{pair[side].name}
									</button>
								{/each}
							</div>
							{#if kept && !draft}<span class="print-only">{pair[kept.winner].name}</span>{/if}
						{:else if draft}
							<span class="hint">{t('team_bout_needs_both')}</span>
						{:else if kept}
							<strong>{pair[kept.winner].name}</strong>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	/* Anchor screen-reader column labels inside the scrolling table. */
	.bouts-wrap {
		position: relative;
	}
	.bouts-table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	.bouts-table th,
	.bouts-table td {
		padding: 0.45rem 0.5rem;
		border-bottom: 1px solid var(--rule);
		text-align: left;
		vertical-align: middle;
	}
	.bouts-table th.num,
	.bouts-table td.num {
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.bouts-table th.num {
		width: 5.5rem;
		max-width: 8.5rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bouts-table input[type='number'] {
		width: 4.2rem;
		height: var(--target);
		min-height: var(--target);
		padding-block: 0;
		margin-inline: auto;
		text-align: center;
	}
	.bout-id {
		white-space: nowrap;
	}
	.bout-id small {
		margin-left: 0.35rem;
		color: var(--ink-soft);
	}
	.fencer-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
	}
	.fencer-cell {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		min-width: 0;
	}
	.res-tag {
		padding: 0.05rem 0.3rem;
		border-radius: var(--radius-xs);
		background: var(--accent-soft);
		color: var(--accent);
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1.2;
	}
	.sub-btn {
		flex-shrink: 0;
		min-height: 2rem;
		padding: 0.15rem 0.55rem;
		font-size: var(--text-sm);
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		cursor: pointer;
		white-space: nowrap;
	}
	.priority {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
	}
	.priority .selected {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--card);
		font-weight: 700;
	}
	.problem {
		color: var(--bad);
	}
	tr.recorded {
		background: color-mix(in srgb, var(--accent-soft) 35%, transparent);
	}
	tr.closed {
		color: var(--ink-soft);
	}
	@media screen and (max-width: 44rem) {
		.bouts-wrap {
			overflow-x: visible;
		}
		.bouts-table thead {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.bouts-table,
		.bouts-table tbody {
			display: block;
		}
		.bouts-table tbody tr {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) auto;
			grid-template-areas:
				'bout a sa'
				'bout b sb'
				'out out out';
			align-items: center;
			gap: 0.35rem 0.5rem;
			padding: 0.6rem 0.25rem;
			border-bottom: 1px solid var(--rule);
		}
		.bouts-table th,
		.bouts-table td {
			display: block;
			padding: 0;
			border-bottom: 0;
		}
		.bouts-table .bout-id {
			grid-area: bout;
			display: flex;
			flex-direction: column;
			align-items: center;
			min-width: 2.3rem;
		}
		.bouts-table .bout-id small {
			margin-left: 0;
		}
		.bouts-table .fencer-a {
			grid-area: a;
			min-width: 0;
		}
		.bouts-table .score-a {
			grid-area: sa;
		}
		.bouts-table .fencer-b {
			grid-area: b;
			min-width: 0;
		}
		.bouts-table .score-b {
			grid-area: sb;
		}
		.bouts-table .outcome {
			grid-area: out;
			padding-left: 2.8rem;
		}
		.bouts-table .outcome:empty {
			display: none;
		}
		.bouts-table .fencer-row {
			flex-wrap: wrap;
		}
		.bouts-table .fencer-cell {
			overflow-wrap: anywhere;
		}
		.bouts-table input[type='number'] {
			width: 3.75rem;
			margin-inline: 0;
		}
	}
	@media print {
		.sub-btn,
		input {
			display: none;
		}
		.score-written {
			display: inline-grid;
			place-items: center;
			min-width: 2.6rem;
			min-height: 1.5rem;
			border: 0.75pt solid #000;
			font-weight: 700;
			font-variant-numeric: tabular-nums;
		}
		tr.recorded {
			background: none;
		}
	}
</style>
