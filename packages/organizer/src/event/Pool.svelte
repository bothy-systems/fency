<script lang="ts">
	// One pool: its sheet, as referees know it (a row a fencer, V or D and their hits against each
	// opponent), and its bouts in the order fenced, each with its score to type.
	import { SvelteMap } from 'svelte/reactivity';
	import { PriorityChoice, PrintSignatures, ScoreInput } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { checkScore } from '@fency/rules';
	import { type Card, type Out, type pools, type Where } from '@fency/rules/competition';
	import { relaySpecForHits } from '@fency/rules/team';
	import { poolBoutAt } from './bouts.ts';
	import BoutCards from './BoutCards.svelte';
	import PoolHeader, { type PoolSheetHeader } from './PoolHeader.svelte';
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
		cards = [],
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
		cards?: (Card & { id: string; name: string })[];
		sheetHeader?: PoolSheetHeader;
		onscore: (bout: Pool['bouts'][number], hits: [number, number] | null, winner?: Side) => void;
		onstatus: (fencer: Pool['fencers'][number], status: Out | null) => void;
		onwhere: (place: string, where: Where) => void;
		oncard: (fencer: string, colour: Card['colour'], at: string) => unknown;
		onback: (card: string) => unknown;
		onopenmatch?: (bout: Pool['bouts'][number], heading: string) => unknown;
	} = $props();

	// A bout typed level, waiting to hear who won on priority; and what's wrong with one, to say.
	let sheet = $state<ReturnType<typeof Sheet>>();
	let level = $state<Record<string, [number, number]>>({});
	let problems = $state<Record<string, string>>({});

	// A correction can change both halves. Don't review an intermediate score as
	// the operator moves between boxes, or overwrite a result received mid-edit.
	const editing = new SvelteMap<string, string>();
	function restore(bout: Pool['bouts'][number], form: HTMLFormElement) {
		form.right.value = String(bout.result?.hits[0] ?? '');
		form.left.value = String(bout.result?.hits[1] ?? '');
	}
	function typed(bout: Pool['bouts'][number], form: HTMLFormElement) {
		const [right, left] = [form.right.value, form.left.value];
		delete level[bout.key];
		delete problems[bout.key];
		if (right === '' || left === '') {
			// Clearing both halves deletes a result. A partial correction cannot replace it.
			if (bout.result) restore(bout, form);
			return bout.result && !right && !left && onscore(bout, null);
		}
		const hits: [number, number] = [Number(right), Number(left)];
		const problem = checkScore([hits[1], hits[0]], hits[0] >= hits[1] ? 'right' : 'left', target);
		if (problem) problems[bout.key] = problem;
		else {
			if (bout.result) restore(bout, form);
			if (hits[0] === hits[1]) level[bout.key] = hits;
			else onscore(bout, hits, hits[0] > hits[1] ? 'right' : 'left');
		}
	}

	const active = $derived(pool.bouts.filter((bout) => !bout.annulled).length);
	const slots = $derived(
		pool.second
			? [
					{
						slot: 1 as const,
						place: pool.place,
						where: pool.where,
						bouts: pool.bouts
							.map((bout, order) => ({ bout, order }))
							.filter(({ bout }) => bout.piste !== 2)
					},
					{
						slot: 2 as const,
						place: pool.second.place,
						where: pool.second.where,
						bouts: pool.bouts
							.map((bout, order) => ({ bout, order }))
							.filter(({ bout }) => bout.piste === 2)
					}
				]
			: null
	);
</script>

{#snippet boutItem(bout: Pool['bouts'][number], order: number)}
	{@const at = poolBoutAt({ t }, round, total, number, order + 1)}
	<li
		value={order + 1}
		data-pool-bout={bout.key}
		data-missing={!bout.annulled && !bout.result ? '' : undefined}
		class:annulled={bout.annulled}
		class:needsPriority={!!level[bout.key]}
		class:scored={!!bout.result && !bout.annulled}
	>
		<form
			data-correcting={editing.has(bout.key) ? '' : undefined}
			oninput={(input) => {
				if (!bout.result && !editing.has(bout.key)) return typed(bout, input.currentTarget);
				if (!editing.has(bout.key)) editing.set(bout.key, JSON.stringify(bout.result));
			}}
			onfocusout={(out) => {
				const form = out.currentTarget;
				if (out.relatedTarget instanceof Node && form.contains(out.relatedTarget)) return;
				const source = editing.get(bout.key);
				if (!source) return;
				editing.delete(bout.key);
				if (source !== JSON.stringify(bout.result)) {
					restore(bout, form);
					problems[bout.key] = t('de_received_change');
					return;
				}
				typed(bout, form);
			}}
			onsubmit={(submit) => submit.preventDefault()}
		>
			<label>
				<span
					class:struck={bout.right.out}
					class:winner={bout.result?.winner === 'right' && !bout.annulled}>{bout.right.name}</span
				>
				<ScoreInput
					compact
					name="right"
					max={target}
					disabled={bout.annulled}
					value={bout.result?.hits[0] ?? ''}
				/>
			</label>
			<label>
				<ScoreInput
					compact
					name="left"
					max={target}
					disabled={bout.annulled}
					value={bout.result?.hits[1] ?? ''}
				/>
				<span
					class:struck={bout.left.out}
					class:winner={bout.result?.winner === 'left' && !bout.annulled}>{bout.left.name}</span
				>
			</label>
		</form>
		{#if level[bout.key]}
			<PriorityChoice
				prompt={t('level_at_value1_c77a29', { value1: level[bout.key]![0] })}
				names={[bout.right.name, bout.left.name]}
				onpick={(index) => {
					sheet?.clearPending(bout.key);
					onscore(bout, level[bout.key]!, index === 0 ? 'right' : 'left');
					delete level[bout.key];
				}}
			/>
		{:else if problems[bout.key]}
			<p class="error" role="alert">{problems[bout.key]}</p>
		{:else if bout.result && bout.result.hits[0] === bout.result.hits[1]}
			<p class="ask">
				{t('value1_won_on_02b8be', {
					value1: bout.result.winner === 'right' ? bout.right.name : bout.left.name
				})}
			</p>
		{/if}
		{#if onopenmatch && !bout.annulled}
			<p class="team-sheet-row">
				<button
					type="button"
					class="button quiet"
					onclick={() =>
						onopenmatch(bout, `${t('pool_value1_29a55d', { value1: number })} · ${at}`)}
				>
					{t('team_open_leg_sheet', { value1: relaySpecForHits(target).legs })}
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
		<BoutCards
			fencers={[bout.right, bout.left]}
			cards={cards.filter((one) => one.at === at)}
			{at}
			pCards={true}
			disabled={bout.annulled}
			{oncard}
			{onback}
		/>
	</li>
{/snippet}

<article
	id="pool-card-{round}-{number}"
	class="work-section pool"
	class:compact
	class:complete={pool.scored.length === active}
>
	<PoolHeader {number} place={pool.place} where={pool.where} {slots} {sheetHeader} {onwhere} />
	{#if compact && !slots && (pool.where.piste || pool.where.time || pool.where.referee)}<small
			class="meta no-print"
			>{[
				pool.where.piste ? t('piste_15e643') + ' ' + pool.where.piste : '',
				pool.where.time,
				pool.where.referee
			]
				.filter(Boolean)
				.join(' · ')}</small
		>{/if}
	<div class="progress">
		<span
			>{pool.scored.length === active && active
				? t('pool_all_in', { value1: active })
				: t('value1_of_value2_87ac7f', { value1: pool.scored.length, value2: active })}</span
		>
		<progress
			value={pool.scored.length}
			max={active || 1}
			aria-label={t('pool_value1_29a55d', { value1: number })}
		></progress>
	</div>
	<div class="body">
		<div>
			<Sheet
				bind:this={sheet}
				{pool}
				{number}
				{target}
				onscore={(bout, hits, winner) => {
					delete problems[bout.key];
					delete level[bout.key];
					onscore(bout, hits, winner);
				}}
				onlevel={(key, hits) => (hits ? (level[key] = hits) : delete level[key])}
			/>
			<details class="status">
				<summary
					>{onopenmatch ? t('team_pool_withdrawn_summary') : t('a_fencer_has_87a19a')}</summary
				>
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

		<div>
			<h4>
				{t('bouts_in_the_ac6d52', {
					value1: pool.rule === 'fallback' ? t('our_own_order_137fa3') : ''
				})}
			</h4>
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
							{#if group.where.official}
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
				{#if pool.where.official}
					<!-- A referee with an account sends this pool's scores from their phone. -->
					<p class="with">
						{t('value1_sends_these_aad75c', { value1: pool.where.referee })}
					</p>
				{/if}
				<ol>
					{#each pool.bouts as bout, order (bout.key)}
						{@render boutItem(bout, order)}
					{/each}
				</ol>
			{/if}
		</div>
	</div>
	<PrintSignatures lines={[t('referees_signature_4b05f8'), t('print_fencer_signatures')]} />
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
	/* The bouts in columns, top to bottom then across, as many as the card has room for: a
	   pool's fifteen or twenty-one bouts take a few lines, not a page. */
	ol {
		columns: 19rem;
		column-gap: var(--space-4);
		margin: 0;
		padding-left: 1.8em;
	}
	li {
		break-inside: avoid;
		padding: 0.15rem 0.4rem;
		margin-bottom: 2px;
		border-bottom: 1px solid var(--rule);
		border-radius: var(--radius-sm);
	}
	@media screen {
		:global(.incomplete) .pool.complete:not(:focus-within, :has(.needsPriority)),
		:global(.incomplete) li:is(.scored, .annulled):not(:focus-within, .needsPriority),
		:global(.incomplete) .piste-bouts:not(:has([data-missing], :focus-within, .needsPriority)),
		.compact h4,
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

	label {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}

	ol label:first-child {
		justify-content: flex-end;
		text-align: right;
	}

	.ask,
	.error,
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
		ol label,
		ol label:first-child {
			flex-direction: column;
			justify-content: flex-start;
			text-align: center;
		}
		ol label span {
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
		.progress,
		ol label :global(.score-input),
		.status,
		.ask,
		.error {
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
		form,
		ol label {
			display: block;
			overflow: hidden;
			white-space: nowrap;
			text-overflow: ellipsis;
		}
		ol label {
			display: inline;
		}
		label:first-child::after {
			content: ' v ';
			color: var(--ink-soft);
		}
	}
</style>
