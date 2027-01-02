<script lang="ts">
	import { formatPiste, getRoster } from './referee-roster.ts';
	const roster = getRoster();
	const canReport = (id?: string) =>
		id && roster.people.some((person) => person.id === id && !person.rosterOnly);
	// One pool: its sheet, as referees know it (a row a fencer, V or D and their hits against each
	// opponent), and its bouts in the order fenced, each with its score to type.
	import { poolScores } from './pool-scores.svelte.ts';
	import { ScoreInput } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { type Card, type Out, type pools, type Where } from '@fency/rules/competition';
	import { isTeamFormat, type CompetitionFormat } from '@fency/rules/events';
	import { relaySpecForHits } from '@fency/rules/team';
	import { poolPBlackSide } from '../p-black.ts';
	import { poolBoutAt } from './bouts.ts';
	import PBlackMark from './PBlackMark.svelte';
	import PoolBoutTools from './PoolBoutTools.svelte';
	import PoolHeader, { type PoolSheetHeader } from './PoolHeader.svelte';
	import PoolPrintFooter from './PoolPrintFooter.svelte';
	import Sheet from './Sheet.svelte';

	type Pool = NonNullable<ReturnType<typeof pools>>['pools'][number];
	type Side = 'right' | 'left';
	let {
		pool,
		number,
		round = 1,
		compact = false,
		total = 1,
		target = 5,
		format,
		cards = [],
		entrySeeds,
		sheetHeader,
		onscore,
		onstatus,
		onwhere,
		oncard,
		onback,
		onopenmatch
	}: {
		pool: Pool;
		number: number;
		round?: number;
		compact?: boolean;
		total?: number;
		target?: number;
		format?: CompetitionFormat;
		cards?: (Card & { id: string; name: string })[];
		entrySeeds?: ReadonlyMap<string, number>;
		sheetHeader?: PoolSheetHeader;
		onscore: (bout: Pool['bouts'][number], hits: [number, number] | null, winner?: Side) => void;
		onstatus: (fencer: Pool['fencers'][number], status: Out | null) => void;
		onwhere: (place: string, where: Where) => void;
		oncard: (fencer: string, colour: Card['colour'], at: string) => unknown;
		onback: (card: string) => unknown;
		onopenmatch?: (bout: Pool['bouts'][number], heading: string) => unknown;
	} = $props();

	const team = $derived(Boolean(onopenmatch) || isTeamFormat(format));
	// A bout typed level, waiting to hear who won on priority; and what's wrong with one, to say.
	let sheet = $state<ReturnType<typeof Sheet>>();
	const { drafts, editing, level, problems, cancel, input, leave } = poolScores(
		() => target,
		(...args) => onscore(...args),
		() => t('de_received_change')
	);

	function resetScore(bout: Pool['bouts'][number], element: HTMLElement) {
		const form = element.closest('li')?.querySelector('form');
		if (form) cancel(bout, form);
		sheet?.clearPending(bout.key);
	}

	const active = $derived(pool.bouts.filter((bout) => !bout.annulled).length);
	const isIndividual = $derived(!onopenmatch && (!format || format === 'standard'));
	const pBlackOf = (b: Pool['bouts'][number]) =>
		isIndividual && !b.annulled ? poolPBlackSide(b.right, b.left, b.poolPCards, entrySeeds) : null;
	const showPBlackLegend = $derived(pool.bouts.some((b) => pBlackOf(b) !== null));
	const anyPBlack = $derived(pool.bouts.some((b) => !b.result && pBlackOf(b) !== null));
	const slots = $derived(
		pool.second
			? (
					[
						{ slot: 1 as const, place: pool.place, where: pool.where },
						{ slot: 2 as const, place: pool.second.place, where: pool.second.where }
					] as const
				).map((group) => ({
					...group,
					bouts: pool.bouts
						.map((bout, order) => ({ bout, order }))
						.filter(({ bout }) => (group.slot === 1 ? bout.piste !== 2 : bout.piste === 2))
				}))
			: null
	);
</script>

{#snippet boutItem(bout: Pool['bouts'][number], order: number)}
	{@const at = poolBoutAt({ t }, round, total, number, order + 1)}
	{@const edit = editing.get(bout.key)}
	{@const draft = drafts.read(bout, target)}
	{@const resume = draft?.view === 'bouts' ? draft.pair : undefined}
	{@const needsAttention = !!level[bout.key] || !!problems[bout.key]}
	{@const pBlack = bout.result ? null : pBlackOf(bout)}
	<li
		value={order + 1}
		data-pool-bout={bout.key}
		data-missing={!bout.annulled && !bout.result ? '' : undefined}
		class:annulled={bout.annulled}
		class:needsAttention
		class:scored={!!bout.result && !bout.annulled}
	>
		<form
			dir="ltr"
			data-correcting={bout.result && edit ? '' : undefined}
			oninput={(event) => input(bout, event.currentTarget)}
			onfocusout={(event) => leave(bout, event)}
			onsubmit={(submit) => submit.preventDefault()}
		>
			<span class="bout-pair print-only" aria-hidden="true"
				>({bout.numbers[0]}–{bout.numbers[1]})
			</span>
			<span class="side right">
				{#if pBlack === 0}<PBlackMark />{/if}
				<label>
					<span
						class:struck={bout.right.out}
						class:winner={!needsAttention && bout.result?.winner === 'right' && !bout.annulled}
						>{bout.right.name}</span
					>
					<ScoreInput
						invalidMessage={t('score_digits')}
						oncancel={(form) => resetScore(bout, form)}
						compact
						name="right"
						max={target}
						disabled={bout.annulled}
						value={edit?.right ?? bout.result?.hits[0] ?? resume?.[0]?.hits ?? ''}
					/>
				</label>
			</span>
			<span class="side left">
				{#if pBlack === 1}<PBlackMark />{/if}
				<label>
					<ScoreInput
						invalidMessage={t('score_digits')}
						oncancel={(form) => resetScore(bout, form)}
						compact
						name="left"
						max={target}
						disabled={bout.annulled}
						value={edit?.left ?? bout.result?.hits[1] ?? resume?.[1]?.hits ?? ''}
					/>
					<span
						class:struck={bout.left.out}
						class:winner={!needsAttention && bout.result?.winner === 'left' && !bout.annulled}
						>{bout.left.name}</span
					>
				</label>
			</span>
		</form>
		<PoolBoutTools
			{bout}
			{at}
			{team}
			level={level[bout.key]}
			problem={problems[bout.key]}
			{cards}
			{resetScore}
			{onscore}
			{oncard}
			{onback}
		/>
		{#if onopenmatch && !bout.annulled}
			<p class="team-sheet-row">
				<button type="button" class="button quiet" onclick={() => onopenmatch(bout, at)}>
					{format === 'best_of_9'
						? t('team_bout_sheet')
						: t('team_open_leg_sheet', { value1: relaySpecForHits(target).legs })}
				</button>
				<label class="where piste-field">
					{t('piste_15e643')}
					<input
						value={bout.where?.piste ?? ''}
						placeholder={pool.where.piste}
						maxlength="40"
						onchange={(change) =>
							onwhere(bout.place, {
								...(bout.where ?? pool.where),
								piste: change.currentTarget.value.trim()
							})}
					/>
				</label>
			</p>
		{/if}
	</li>
{/snippet}

<article
	id="pool-card-{round}-{number}"
	class="work-section pool"
	class:compact
	class:complete={pool.scored.length === active}
>
	<PoolHeader
		{number}
		place={pool.place}
		where={pool.where}
		{slots}
		{sheetHeader}
		{onwhere}
		{active}
		scored={pool.scored.length}
	/>
	{#if compact && !slots && (pool.where.piste || pool.where.time || pool.where.referee)}<small
			class="meta no-print"
			>{[
				formatPiste(pool.where.piste, (v) => t('piste_value1_53dc37', { value1: v })),
				pool.where.time,
				pool.where.referee
			]
				.filter(Boolean)
				.join(' · ')}</small
		>{/if}
	<div class="body">
		<div>
			<Sheet
				bind:this={sheet}
				{pool}
				{number}
				{target}
				{team}
				{format}
				{entrySeeds}
				onscore={(bout, hits, winner) => {
					delete problems[bout.key];
					delete level[bout.key];
					onscore(bout, hits, winner);
				}}
				onlevel={(key, hits) => {
					delete problems[key];
					if (hits) level[key] = hits;
					else delete level[key];
				}}
			/>
			<details class="status">
				<summary>{team ? t('team_pool_withdrawn_summary') : t('a_fencer_has_87a19a')}</summary>
				<p>{t('their_bouts_in_f9565a')}</p>
				{#each pool.fencers as fencer (fencer.id)}
					<label>
						<span>{fencer.name}</span>
						<select
							value={fencer.out ?? ''}
							onchange={(change) =>
								onstatus(fencer, (change.currentTarget.value || null) as Out | null)}
						>
							<option value="">{t('fencing_be3454')}</option>
							<option value="withdrew">{t('withdrew_df87b5')}</option>
							<option value="excluded">{t('excluded_bef1fd')}</option>
						</select>
					</label>
				{/each}
			</details>
		</div>

		<div class="bout-list">
			<h4 class:standard={pool.rule !== 'fallback'}>
				{t('bouts_in_the_ac6d52', {
					value1: pool.rule === 'fallback' ? t('our_own_order_137fa3') : ''
				})}
			</h4>
			{#if showPBlackLegend}<PBlackMark legend inactive={!anyPBlack} />{/if}
			{#if slots}
				<div class="split-pistes">
					{#each slots as group (group.slot)}
						<div class="piste-bouts">
							<h5>
								{group.where.piste
									? t('wheelchair_piste_heading', {
											value1: group.slot,
											value2: group.where.piste
										})
									: t('piste_value1_53dc37', { value1: group.slot })}
							</h5>
							{#if canReport(group.where.official)}
								<p class="with">
									{t('value1_sends_these_aad75c', { value1: group.where.referee })}
								</p>
							{/if}
							<ol>
								{#each group.bouts as { bout, order } (bout.key)}
									{@render boutItem(bout, order)}
								{/each}
							</ol>
						</div>
					{/each}
				</div>
			{:else}
				{#if canReport(pool.where.official)}
					<!-- A referee with an account sends this pool's scores from their phone. -->
					<p class="with">
						{t('value1_sends_these_aad75c', { value1: pool.where.referee })}
					</p>
				{/if}
				<ol style:--rows={Math.ceil(pool.bouts.length / 2)}>
					{#each pool.bouts as bout, order (bout.key)}
						{@render boutItem(bout, order)}
					{/each}
				</ol>
			{/if}
		</div>
	</div>
	<PoolPrintFooter fencers={pool.fencers} {team} pCards={pool.bouts[0]?.poolPCards ?? true} />
</article>

<style>
	.with {
		max-width: 28rem;
		margin: 0 0 var(--space-1);
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	/* Alone on a wide screen, a pool has its sheet and its bouts side by side. */
	.pool {
		container-type: inline-size;
		scroll-margin-top: 8rem;
	}
	@container (min-width: 60rem) {
		/* The sheet is as wide as it needs, with room for a name; the bouts have the rest. */
		.body {
			display: grid;
			grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
			gap: var(--space-3);
		}
		.body h4 {
			margin-top: 0;
		}
	}
	.struck {
		text-decoration: line-through;
	}
	.annulled {
		color: var(--ink-soft);
	}
	.body > div {
		min-width: 0;
	}
	.winner {
		font-weight: 700;
	}
	.body {
		margin-top: var(--space-2);
	}
	.status {
		margin-top: var(--space-2);
		font-size: var(--text-sm);
	}
	.status p {
		margin: var(--space-1) 0;
	}
	.status label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: 0.2rem;
	}
	.status select {
		width: auto;
		min-height: var(--target);
		padding-block: 0.1em;
		font-size: var(--text-sm);
	}
	h4 {
		margin: var(--space-3) 0 var(--space-1);
		font-size: var(--text-sm);
	}
	h5 {
		margin: var(--space-2) 0 var(--space-1);
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.split-pistes {
		display: grid;
		gap: var(--space-2);
	}
	.piste-bouts {
		min-width: 0;
	}
	/* Keep a fixed split by bout number. Balancing columns by height moves
	   unrelated score fields across the page as soon as a card opens. */
	@media screen {
		.bout-list {
			container: bout-list / inline-size;
			min-width: 0;
		}
		@container bout-list (min-width: 43rem) {
			:global(.pools-grid:not(.incomplete)) .bout-list > ol {
				display: grid;
				grid-auto-flow: column;
				grid-template-columns: repeat(2, minmax(0, 1fr));
				grid-template-rows: repeat(var(--rows), auto);
				column-gap: var(--space-4);
			}
		}
	}
	ol {
		margin: 0;
		padding-inline-start: 1.8em;
	}
	li {
		break-inside: avoid;
		padding: 0.15rem 0.4rem;
		margin-bottom: 2px;
		border-bottom: 1px solid var(--rule);
		border-radius: var(--radius-sm);
	}
	@media screen {
		:global(.incomplete) .pool.complete:not(:focus-within, :has(.needsAttention)),
		:global(.incomplete) li:is(.scored, .annulled):not(:focus-within, .needsAttention),
		:global(.incomplete) .piste-bouts:not(:has([data-missing], :focus-within, .needsAttention)),
		.compact h4,
		.compact :global(.p-key),
		.compact :global(header .where),
		.compact :global(.where-slots) {
			display: none;
		}
		.compact ol {
			columns: 1;
			max-width: 44rem;
			margin: 0 auto;
		}
		.compact li {
			padding-block: 0.7rem;
			border: 0;
		}
		.compact li[data-missing] ~ li[data-missing] {
			border-top: 1px solid var(--rule);
		}
		.pool.compact .body {
			display: flex;
			flex-direction: column-reverse;
		}
		.compact .meta,
		.compact .status {
			color: var(--ink-soft);
		}
		.compact li :global(.bout-cards) {
			justify-content: center;
		}
		li::marker {
			font-size: var(--text-sm);
			color: var(--ink-soft);
			font-variant-numeric: tabular-nums;
		}
		li.scored:not(:hover, :focus-within) :global(.score-input) {
			background: transparent;
			border-color: transparent;
			color: var(--ink-soft);
		}
		li.scored:not(:hover, :focus-within) {
			color: var(--ink-soft);
		}
	}
	article li:focus-within {
		background: var(--accent-soft);
	}
	li span {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--space-1);
		align-items: center;
	}
	.side,
	label {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
	}
	.bout-pair {
		display: none;
	}
	.side.right {
		justify-content: flex-end;
		text-align: end;
	}
	.side.left > :global(.p-mark) {
		order: 1;
	}
	.team-sheet-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		margin: 0.35rem 0;
		font-size: var(--text-sm);
	}
	.team-sheet-row .button {
		min-height: 2.15rem;
		font-size: var(--text-sm);
	}
	@container (max-width: 26rem) {
		ol form {
			align-items: end;
		}
		.side,
		ol label {
			flex-direction: column;
			justify-content: flex-start;
			text-align: center;
		}
		ol label span,
		.side > :global(.p-mark) {
			order: -1;
		}
		.status label {
			flex-wrap: wrap;
		}
	}
	/* On paper: one pool per sheet, clean piste/time/referee header, score boxes, bouts, and signatures. */
	@media print {
		.pool {
			margin-bottom: 0;
			border: 0;
			padding: 0;
			background: none;
			break-inside: avoid;
			break-after: page;
		}
		.pool:last-child {
			break-after: auto;
		}
		/* Small, and in two columns, so a pool's bouts fit on its one sheet. */
		ol {
			columns: 2;
			font-size: 9pt;
		}
		/* For a 2-piste wheelchair pool, print piste 1 and piste 2 side by side cleanly. */
		.split-pistes {
			grid-template-columns: 1fr 1fr;
			gap: var(--space-3);
		}
		.split-pistes ol {
			columns: 1;
		}
		h5 {
			margin: var(--space-1) 0;
			font-size: 9pt;
			color: var(--ink);
		}
		.team-sheet-row,
		.with,
		ol label :global(.score-input),
		.status {
			display: none;
		}
		li {
			padding: 0;
			border: 0;
		}
		li.scored {
			background: none;
		}
		/* A bout to a line: a name too long for its column is cut short, not wrapped. */
		form {
			display: block;
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}
		.side,
		ol label {
			display: inline;
		}
		.side > :global(.p-mark) {
			margin-right: 0.2em;
		}
		.bout-pair {
			display: inline;
			margin-right: 0.25em;
			font-variant-numeric: tabular-nums;
			color: var(--ink-soft);
		}
		.side.right::after {
			content: ' – ';
			color: var(--ink-soft);
		}
	}
</style>
