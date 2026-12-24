<script lang="ts">
	import CommitteeRuling from './CommitteeRuling.svelte';
	import PoolActions from './PoolActions.svelte';
	import { canStart } from './readiness.ts';
	import PoolArrivals from './PoolArrivals.svelte';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import PoolPlan from './PoolPlan.svelte';
	import type { Snippet } from 'svelte';
	import {
		stageSeeds,
		type Card,
		type DrawnPools,
		type Fencer,
		type Out,
		type PoolStage,
		type Round,
		type SeedingConfig,
		type Where
	} from '@fency/rules/competition';
	import { isTeamFormat, type CompetitionFormat } from '@fency/rules/events';
	import { poolTab } from './bouts.ts';
	import type { Place } from './give.ts';
	import Pool from './Pool.svelte';
	import type { PoolSheetHeader } from './PoolHeader.svelte';
	import PoolMove from './PoolMove.svelte';
	let mover = $state<ReturnType<typeof PoolMove>>();
	import PoolRanking from './PoolRanking.svelte';
	type Sheet = DrawnPools['pools'][number];
	let {
		stage,
		total,
		sheetHeader,
		beforeKind,
		laterDrawn,
		entered,
		present,
		unassigned,
		markAbsent,
		missing,
		list,
		seeding,
		exemptNow,
		refused,
		referees,
		cards,
		official = false,
		unsigned,
		split,
		discardedPoolScores,
		choose,
		restoreFencers,
		restore,
		savedPoolScores,
		discard,
		draw,
		pistesPerPool = 1,
		pistesHref,
		capacity = 0,
		start = $bindable(),
		waveMinutes,
		onpistes,
		resolveTie,
		score,
		status,
		where,
		late,
		unmove,
		move,
		oncard,
		onback,
		give,
		paper,
		sourceOrder = [],
		onderive,
		derive,
		schedule,
		onopenmatch,
		format,
		children
	}: {
		stage: PoolStage;
		format?: CompetitionFormat;
		total: number;
		sheetHeader?: PoolSheetHeader;
		beforeKind: 'pools' | 'de' | null;
		laterDrawn: 'pools' | 'de' | null;
		entered: Fencer[];
		present: Fencer[];
		unassigned: Fencer[];
		markAbsent: (id: string) => void;
		missing: string[];
		list: Round[];
		seeding?: SeedingConfig;
		exemptNow: string[];
		refused: Record<string, string>;
		referees: number;
		cards: (Card & { id: string; name: string })[];
		unsigned: Snippet;
		split: (count: number, round: number) => { options: number[][]; sizes: number[] | undefined };
		discardedPoolScores: (round: number) => number | undefined;
		choose: (round: number, sizes: string) => unknown;
		restoreFencers: () => unknown;
		restore: (round: number) => unknown;
		savedPoolScores: (draw: string) => number;
		discard: (round: number) => Promise<boolean>;
		draw: (stage: PoolStage, shuffle?: boolean, assign?: boolean) => unknown;
		pistesPerPool?: 1 | 2;
		/** An FIE competition, whose pool sheets are in an order drawn by lot. */
		official?: boolean;
		pistesHref: string;
		capacity?: number;
		start: string | undefined;
		waveMinutes: (size: number) => number;
		onpistes?: (count: 1 | 2) => unknown;
		resolveTie: import('./competition-controller.svelte.ts').EventController['resolveTie'];
		score: (
			draws: string,
			bout: { key: string; right: { id: string }; left: { id: string } },
			hits: [number, number] | null,
			winner?: 'right' | 'left'
		) => unknown;
		status: (draws: string, fencer: string, to: Out | null) => unknown;
		where: (place: string, at: Where) => unknown;
		late: (draws: string, fencer: string, pool: number | null) => unknown;
		unmove: (draws: string, fencer: string) => unknown;
		move: (submitted: SubmitEvent, inRound: DrawnPools) => unknown;
		oncard: (fencer: string, colour: Card['colour'], at: string) => unknown;
		onback: (card: string) => unknown;
		/** The buttons that give the pools wanting them referees and pistes. */
		give: Snippet<[Place[], string]>;
		paper: (part: string) => unknown;
		sourceOrder?: string[];
		onderive?: () => unknown;
		derive?: Snippet;
		schedule?: Snippet;
		onopenmatch?: (draws: string, bout: Sheet['bouts'][number], heading: string) => unknown;
		children?: Snippet;
	} = $props();
	const round = $derived(stage.ordinal);
	const drawn = $derived(stage.drawn);
	const team = $derived(Boolean(onopenmatch) || isTeamFormat(format));
	const recoverable = $derived(drawn ? undefined : discardedPoolScores(round));
	const before = $derived(stage.before);
	const target = $derived(stage.spec.hits);
	const tag = $derived(round > 1 ? `-${round}` : '');
	const tabId = $derived(poolTab(round));
	const upcoming = $derived(stageSeeds(stage, present, exemptNow, () => 0, sourceOrder, seeding));
	let assignPistes = $state(false);
	// FIE o.68.3 requires sheet lots for official events. Local events can retain seed order.
	let shuffleSheet = $derived(official);
	const namesFor = (ids: string[]) =>
		entered
			.filter((fencer) => ids.includes(fencer.id))
			.toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
			.map((fencer) => fencer.name)
			.join(', ');
	import PoolIndex from './PoolIndex.svelte';
	let incomplete = $state(false);
	const panel = $props.id();
	let view = $state('all');
	$effect(() => {
		if (!drawn || drawn.fenced === drawn.bouts) incomplete = false;
	});
</script>

<h2 id={tabId} class="tab-heading">
	{total > 1 ? t('round_value1_e7071d', { value1: round }) : t('pools_d46fbd')}
</h2>
{@render children?.()}
{#if stage.stage === 1 && drawn?.exempt.length}
	<p>
		{t('exempt_from_value1_ed3513', {
			value1: list.some((one) => one.kind === 'pools' && one.exempt)
				? t('the_first_round_d1e08d')
				: t('the_pools_and_ea2d17'),
			value2: namesFor(drawn.exempt)
		})}
	</p>
{/if}
{#if stage.stage === 1 && missing.length}
	<p class="error">
		<span role="alert">
			{t('value1_in_the_934a27_plural', {
				value1:
					missing.length === 1
						? t(team ? 'team_a_team' : 'a_fencer_f28736')
						: t(team ? 'team_value1_teams' : 'value1_fencers_33007b', { value1: missing.length }),
				count: missing.length
			})}
		</span>
		<button class="button quiet" onclick={restoreFencers}>
			{t('put_value1_back_7cb8bc_plural', {
				count: missing.length
			})}
		</button>
	</p>
{/if}
{#if recoverable !== undefined}
	<p class="tools">
		<button
			class="link-button"
			aria-describedby="restore-scores{tag}"
			onclick={() => restore(round)}
		>
			{t('bring_back_the_d3da6c')}
		</button>
		<span id="restore-scores{tag}" class="hint"
			>{t('pool_recovery_scores', { count: recoverable })}</span
		>
	</p>
{/if}
{#if drawn}
	{#if drawn.stale}
		<p class="error" role="alert" data-redraw tabindex="-1">
			{before?.from === 'pools'
				? t('round_value1s_scores_edad4e', { value1: round - 1 })
				: t('pools_stale_stage')}
		</p>
	{/if}
	{#if stage.stage === 1 && unassigned.length}
		<PoolArrivals {drawn} {unassigned} {laterDrawn} {team} {late} {markAbsent} />
	{/if}
	{#if drawn.moves.length}
		<details class="moves">
			<summary>
				{t(team ? 'team_moved_clubmates_plural' : 'value1_value2_moved_bcd21f_plural', {
					value1: drawn.moves.length,
					count: drawn.moves.length
				})}
			</summary>
			<p>
				{t(drawn.byNation ? 'moved_to_keep_nations' : 'moved_to_keep_434c37', {
					value1: drawn.moves
						.map((move) =>
							t('value1_seed_value2_dcdb98', {
								value1: move.fencer.name,
								value2: move.fencer.seed,
								value3: move.to + 1
							})
						)
						.join(', ')
				})}
			</p>
		</details>
	{/if}
	{#each drawn.clashes as clash (clash.pool + clash.value)}
		<p class="error">
			{t('pool_value1_has_a96020', {
				value1: clash.pool + 1,
				value2: clash.ids.length,
				value3: clash.value,
				value4: clash.byHand
					? t(team ? 'team_because_moved_by_hand' : 'because_fencers_were_f40968')
					: t('and_no_move_011b68')
			})}
		</p>
	{/each}
	{#snippet assignments(started: boolean)}{@render give(
			drawn.pools.flatMap((pool) =>
				(pool.second ? [pool, pool.second] : [pool]).filter(
					(_, index) =>
						pool.bouts.some((b) => !!b.result && (!pool.second || b.piste === index + 1)) ===
							started &&
						pool.bouts.some(
							(b) => !b.annulled && !b.result && (!pool.second || b.piste === index + 1)
						)
				)
			),
			t('give_the_pools_998bb2')
		)}
	{/snippet}
	<PoolIndex
		{panel}
		{target}
		{tag}
		{schedule}
		{assignments}
		printSheets={() => paper(`pools${tag}`)}
		{drawn}
		{round}
		bind:view
		bind:incomplete
	>
		{#snippet actions()}
			{@const barrage = stage.barrage && !stage.barrage.complete}
			{@const ranking =
				!barrage && (incomplete || drawn.bouts > 6) && (drawn.fenced || drawn.out.length)
					? '#ranking' + tag
					: undefined}
			{#if stage.barrage && !stage.barrage.complete}
				<a class="link-button" href="#barrage-{stage.barrage.draw}">{t('pools_see_barrage')}</a>
			{:else if ranking && drawn.pools.length === 1}
				<a class="link-button" href={ranking}>{t('pools_see_ranking')}</a>
			{/if}
			<PoolActions
				{ranking}
				context={total > 1 ? t('round_value1_e7071d', { value1: round }) : t('pools_d46fbd')}
				{drawn}
				{team}
				startMove={() => mover?.show()}
				{savedPoolScores}
				discard={() => discard(round)}
			/>
		{/snippet}
	</PoolIndex>
	{#key drawn.draw}
		<PoolMove bind:this={mover} {drawn} {tag} {team} refused={refused[drawn.draw]} onmove={move} />
	{/key}
	<div
		id={panel}
		role="tabpanel"
		aria-labelledby={panel + '-' + view}
		data-view={view}
		class="pools-grid pools"
		class:quietTools={incomplete && drawn.fenced < drawn.bouts}
		class:incomplete
		data-part="pools{tag}"
	>
		{#each drawn.pools as pool, number (number)}
			<Pool
				compact={incomplete && view === 'bouts'}
				{pool}
				number={number + 1}
				{round}
				{total}
				{target}
				{format}
				{cards}
				{sheetHeader}
				onscore={(bout, hits, winner) => score(drawn.draw, bout, hits, winner)}
				onstatus={(fencer, to) => status(drawn.draw, fencer.id, to)}
				onwhere={(place, at) => where(place, at)}
				{oncard}
				{onback}
				onopenmatch={onopenmatch
					? (bout, heading) => onopenmatch(drawn.draw, bout, heading)
					: undefined}
			/>
		{/each}
	</div>
	{#each drawn.late as added (added.fencer.id)}
		<p class="tools">
			{t('value1_was_added_fa2582', {
				value1: added.fencer.name,
				value2: added.pool + 1
			})}
			<button
				class="link-button"
				aria-label={t('take_value1_out_618e06', { value1: added.fencer.name })}
				onclick={() => late(drawn.draw, added.fencer.id, null)}
			>
				{t('take_them_out_3fb2e5')}
			</button>
		</p>
	{/each}
	{#each drawn.byHand as move (move.fencer.id)}
		<p class="tools">
			{t('value1_was_moved_d7257b', {
				value1: move.fencer.name,
				value2: move.from + 1,
				value3: move.to + 1,
				value4: move.reason
			})}
			<button
				class="link-button"
				aria-label={t('put_value1_back_7cb8bc', { value1: move.fencer.name })}
				onclick={() => unmove(drawn.draw, move.fencer.id)}
			>
				{t('put_them_back_aadf9d')}
			</button>
		</p>
	{/each}

	{@const needed = drawn.pools.reduce((sum, pool) => sum + (pool.second ? 2 : 1), 0)}
	{#if referees && referees < needed}
		<p class="hint">
			{t('value1_signed_in_f3f412', {
				value1:
					referees === 1
						? t('only_1_referee_be75d5')
						: t('only_value1_referees_07382f', { value1: referees }),
				value2: needed
			})}
		</p>
	{/if}
	{@render unsigned()}
	{#if drawn.fenced || drawn.out.length}
		{#if stage.barrage?.ruling}
			{#key JSON.stringify(stage.barrage.ruling)}
				<CommitteeRuling draw={stage.barrage.draw} ruling={stage.barrage.ruling} {resolveTie} />
			{/key}
		{/if}
		<PoolRanking
			{drawn}
			barrage={stage.barrage}
			{target}
			{team}
			{list}
			{round}
			{total}
			{tag}
			afterPools={before?.from === 'pools'}
			alone={!!stage.spec.alone}
			{paper}
			onbarrage={score}
			{onderive}
			{derive}
		/>
	{/if}
{:else if stage.stage > 1 && !before}
	<p>
		{beforeKind === 'de' ? t('pools_wait_de') : t('drawn_once_round_e13867', { value1: round - 1 })}
	</p>
{:else if before && !before.complete}
	<p>
		{before.from === 'de'
			? t('pools_wait_de_bouts', { value1: before.remaining })
			: t('drawn_once_every_b64f66', { value1: round - 1, value2: before.remaining })}
	</p>
{:else if !canStart(stage, upcoming.order.length)}
	<p>{t(team ? 'pools_tick_at_least_teams' : 'tick_at_least_e33404')}</p>
{:else}
	{@const going = upcoming.order.length}
	{@const joining = upcoming.joining.length}
	{@const { options, sizes } = split(going, round)}
	{#if stage.stage === 1 && exemptNow.length}
		<p>
			{t('exempt_from_value1_ed3513', {
				value1: list.some((one) => one.kind === 'pools' && one.exempt)
					? t('the_first_round_d1e08d')
					: t('the_pools_and_ea2d17'),
				value2: namesFor(exemptNow)
			})}
		</p>
	{/if}
	{#if upcoming.absentExempt.length}
		<p class="hint">
			{t(team ? 'team_exempt_waiting_checkin_plural' : 'exempt_waiting_checkin_plural', {
				count: upcoming.absentExempt.length,
				value1: upcoming.absentExempt.length,
				value2: namesFor(upcoming.absentExempt)
			})}
		</p>
	{/if}
	<div class="work-section pool-options-card">
		<fieldset class="pool-options">
			<legend>
				{t(team ? 'team_pools_how_many' : 'value1_fencers_value2_d90d06', {
					value1: going,
					value2: before
						? joining
							? t('fence_this_round_32e375', {
									value1: upcoming.throughCount,
									value2: joining
								})
							: t('go_through_9c39b1')
						: exemptNow.length
							? t('fence_the_pools_961391')
							: t('are_here_c80e2e')
				})}
			</legend>
			{#if sizes}<PoolPlan
					{pistesHref}
					count={going}
					{round}
					{options}
					{sizes}
					{capacity}
					{pistesPerPool}
					{waveMinutes}
					{choose}
					bind:start
				/>{/if}
		</fieldset>
	</div>
	{#if onpistes && going >= 4}
		<div class="field pool-pistes">
			<label for="pool-pistes{tag}">{t('pool_pistes_label')}</label>
			<select
				id="pool-pistes{tag}"
				value={String(pistesPerPool)}
				onchange={(picked) => onpistes(picked.currentTarget.value === '2' ? 2 : 1)}
			>
				<option value="1">{t('pool_pistes_one')}</option>
				<option value="2">{t('pool_pistes_two')}</option>
			</select>
		</div>
	{/if}
	<label class="shuffle-check">
		<input type="checkbox" bind:checked={shuffleSheet} />
		{t(team ? 'team_pool_shuffle_label' : 'pool_shuffle_label')}
	</label>
	{#if recoverable !== undefined}
		<p class="hint">{t('redraw_pistes')}</p>
		{#if capacity}<label class="shuffle-check"
				><input type="checkbox" bind:checked={assignPistes} />{t('free_pistes')}</label
			>{/if}
	{/if}
	<button
		class="button"
		data-draw
		onclick={() => {
			draw(stage, shuffleSheet, recoverable !== undefined && assignPistes);
			assignPistes = false;
		}}
	>
		{t('draw_value1_831f85', {
			value1: total > 1 ? t('round_value1_c8a753', { value1: round }) : t('the_pools_ce5934')
		})}
	</button>
{/if}

<style>
	@media screen and (hover: hover) and (pointer: fine) {
		.pools :global(li:not(:hover, :focus-within) .bout-cards:has(> .trigger):not(:has(.given))) {
			opacity: 0;
		}
	}
	@container (min-width: 32rem) {
		@media screen {
			.pools :global(.compact li) {
				position: relative;
				padding-inline: min(16%, 7rem);
			}
			.pools :global(.compact li .bout-cards:has(> .trigger):not(:has(.given))) {
				position: absolute;
				inset: 0 0.4rem 0 auto;
				max-width: 15%;
				margin: 0;
			}
		}
	}
	@media screen {
		.pools[data-view='sheet'] :global(.body > div:last-child:not(:has(.ask button))),
		.pools[data-view='sheet']
			:global(
				.body > div:last-child :is(h4, h5, .with, li:not(:has(.ask button)), form, .bout-cards)
			),
		.pools[data-view='bouts'] :global(.body > div:first-child > .scroll) {
			display: none;
		}
		.pools[data-view='sheet'] :global(.body) {
			display: block;
		}
		.pools[data-view='bouts'] :global(.body) {
			display: flex;
			flex-direction: column-reverse;
			gap: 0;
		}
		.pools[data-view='bouts'] :global(h4.standard) {
			display: none;
		}
	}

	@media screen {
		.quietTools ~ :global([data-part^='ranking']:not(:has(:target))),
		.quietTools ~ :global([data-part^='ranking']:not(:has(:target)) + .tools) {
			display: none;
		}
	}
	.shuffle-check {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-bottom: var(--space-2);
		font-size: var(--text-sm);
	}
	.pool-pistes,
	.pool-options-card,
	.moves,
	.error {
		margin-bottom: var(--space-2);
	}
	.pool-pistes {
		max-width: 24rem;
	}
	.moves {
		font-size: var(--text-sm);
	}
	.pools {
		margin-top: var(--space-2);
	}
	.pool-options {
		min-width: 0;
		border: 0;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.pool-options legend {
		padding: 0;
		margin-bottom: var(--space-2);
		font-weight: 700;
	}
	@media print {
		.pools {
			display: block;
		}
	}
</style>
