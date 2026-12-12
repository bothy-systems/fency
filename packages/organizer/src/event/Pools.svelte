<script lang="ts">
	import { ActionMenu } from '@fency/design/ui';
	import { tick } from 'svelte';
	let moving = $state(false);
	async function startMove() {
		moving = true;
		await tick();
		document.getElementById('mover' + tag)?.focus();
	}

	import { canStart } from './readiness.ts';
	import { InputAction } from '@fency/design/ui';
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
	import { poolTab } from './bouts.ts';
	import type { Place } from './give.ts';
	import Pool from './Pool.svelte';
	import type { PoolSheetHeader } from './PoolHeader.svelte';
	import PoolMove from './PoolMove.svelte';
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
		drawnIn,
		missing,
		list,
		seeding,
		exemptNow,
		refused,
		referees,
		cards,
		unsigned,
		split,
		thrown,
		choose,
		restoreFencers,
		restore,
		discard,
		draw,
		pistesPerPool = 1,
		capacity = 0,
		start = $bindable(),
		waveMinutes,
		onpistes,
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
		children
	}: {
		stage: PoolStage;
		total: number;
		sheetHeader?: PoolSheetHeader;
		beforeKind: 'pools' | 'de' | null;
		laterDrawn: 'pools' | 'de' | null;
		entered: Fencer[];
		present: Fencer[];
		drawnIn: Set<string>;
		missing: string[];
		list: Round[];
		seeding?: SeedingConfig;
		exemptNow: string[];
		refused: Record<string, string>;
		referees: number;
		cards: (Card & { id: string; name: string })[];
		unsigned: Snippet;
		split: (count: number, round: number) => { options: number[][]; sizes: number[] | undefined };
		thrown: (round: number) => boolean;
		choose: (round: number, sizes: string) => unknown;
		restoreFencers: () => unknown;
		restore: (round: number) => unknown;
		discard: (round: number) => unknown;
		draw: (stage: PoolStage, shuffle?: boolean) => unknown;
		pistesPerPool?: 1 | 2;
		capacity?: number;
		start: string | undefined;
		waveMinutes: (size: number) => number;
		onpistes?: (count: 1 | 2) => unknown;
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
	const before = $derived(stage.before);
	const target = $derived(stage.spec.hits);
	const tag = $derived(round > 1 ? `-${round}` : '');
	const tabId = $derived(poolTab(round));
	const upcoming = $derived(stageSeeds(stage, present, exemptNow, () => 0, sourceOrder, seeding));
	let asking = $state(false);
	let shuffleSheet = $state(false);
	const namesFor = (ids: string[]) =>
		entered
			.filter((fencer) => ids.includes(fencer.id))
			.toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
			.map((fencer) => fencer.name)
			.join(', ');
	import PoolIndex from './PoolIndex.svelte';
	let incomplete = $state(false);
	let view = $state('all');
	$effect(() => {
		if (!drawn || drawn.fenced === drawn.bouts) incomplete = false;
	});
</script>

<h2 id={tabId} class:tab-heading={total === 1}>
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
						? t('a_fencer_f28736')
						: t('value1_fencers_33007b', { value1: missing.length }),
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
{#if !drawn && thrown(round)}
	<p class="tools">
		<button class="link-button" onclick={() => restore(round)}>
			{t('bring_back_the_d3da6c')}
		</button>
	</p>
{/if}
{#if drawn}
	{#if drawn.stale}
		<p class="error" role="alert">
			{before?.from === 'pools'
				? t('round_value1s_scores_edad4e', { value1: round - 1 })
				: t('pools_stale_stage')}
		</p>
	{/if}
	{#if drawn.moves.length}
		<details class="moves">
			<summary>
				{t('value1_value2_moved_bcd21f_plural', {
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
				value4: clash.byHand ? t('because_fencers_were_f40968') : t('and_no_move_011b68')
			})}
		</p>
	{/each}
	<div
		class="work-tools no-print"
		class:quietTools={incomplete && drawn.fenced < drawn.bouts && !asking}
	>
		<button class="button quiet" onclick={() => paper(`pools${tag}`)}
			>{t('print_the_pool_076170')}</button
		>
		{#if stage.barrage && !stage.barrage.complete}
			<a class="button" href="#barrage-{stage.barrage.draw}">{t('pools_see_barrage')}</a>
		{:else if drawn.fenced || drawn.out.length}
			<a class="button {drawn.fenced === drawn.bouts ? '' : 'quiet'}" href="#ranking{tag}"
				>{t('pools_see_ranking')}</a
			>
		{/if}
		{@render give(
			drawn.pools.flatMap((pool) => (pool.second ? [pool, pool.second] : [pool])),
			t('give_the_pools_998bb2')
		)}
		{#if asking}
			<span class="error">
				<span role="alert">
					{t('this_removes_the_9bcc36_plural', {
						value1: drawn.fenced,
						count: drawn.fenced
					})}
				</span>
				<button class="button quiet" onclick={() => (discard(round), (asking = false))}>
					{t('yes_throw_the_95d4a0')}
				</button>
				<button class="link-button" onclick={() => (asking = false)}>{t('keep_it_fdce5d')}</button>
			</span>
		{:else}
			<ActionMenu label={t('more_d47d7c')} align="end">
				{#if drawn.pools.length > 1}<button type="button" onclick={startMove}
						>{t('move_a_fencer_22ddfe')}</button
					>{/if}
				<button
					type="button"
					class="danger"
					onclick={() => (drawn.fenced ? (asking = true) : discard(round))}
				>
					{t('throw_this_draw_a31050')}
				</button></ActionMenu
			>
		{/if}
	</div>
	<PoolMove bind:open={moving} {drawn} {tag} refused={refused[drawn.draw]} onmove={move} />
	{@render schedule?.()}
	<PoolIndex {drawn} {round} bind:view bind:incomplete />
	<div data-view={view} class="pools-grid pools" class:incomplete data-part="pools{tag}">
		{#each drawn.pools as pool, number (number)}
			<Pool
				compact={incomplete && view === 'bouts'}
				{pool}
				number={number + 1}
				{round}
				{total}
				{target}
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
	{#if stage.stage === 1 && laterDrawn}
		{#each present.filter((fencer) => !drawnIn.has(fencer.id) && !drawn.exempt.includes(fencer.id)) as fencer (fencer.id)}
			<p class="late error" role="alert">
				{t('value1_is_here_eae9af', {
					value1: fencer.name,
					value2: laterDrawn === 'pools' ? t('round_2_is_f502bc') : t('the_tableau_is_b555c1'),
					value3: laterDrawn === 'pools' ? t('the_later_draws_ed8994') : t('the_tableau_f7d6c0')
				})}
			</p>
		{/each}
	{:else if stage.stage === 1}
		{#each present.filter((fencer) => !drawnIn.has(fencer.id) && !drawn.exempt.includes(fencer.id)) as fencer (fencer.id)}
			{@const smallest = drawn.pools.reduce(
				(least, pool, at) =>
					pool.fencers.length < drawn.pools[least]!.fencers.length ? at : least,
				0
			)}
			<form
				class="late error"
				onsubmit={(sent) => {
					sent.preventDefault();
					void late(drawn.draw, fencer.id, Number(sent.currentTarget.pool.value));
				}}
			>
				<span role="alert">{t('value1_is_here_12158d', { value1: fencer.name })}</span>
				<div class="field">
					<label for="late-pool-{fencer.id}">{t('add_them_to_9972b7')}</label>
					<InputAction
						><select id="late-pool-{fencer.id}" name="pool" value={smallest}>
							{#each drawn.pools as pool, number (number)}
								<option value={number} disabled={pool.fencers.length >= 16}>
									{t('pool_value1_value2_c088ff', {
										value1: number + 1,
										value2: pool.fencers.length
									})}
								</option>
							{/each}
						</select>
						<button class="button quiet">{t('add_value1_470600', { value1: fencer.name })}</button
						></InputAction
					>
				</div>
			</form>
		{/each}
	{/if}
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
		<PoolRanking
			{drawn}
			barrage={stage.barrage}
			{target}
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
	<p>{t('tick_at_least_e33404')}</p>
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
			{t('exempt_waiting_checkin_plural', {
				count: upcoming.absentExempt.length,
				value1: upcoming.absentExempt.length,
				value2: namesFor(upcoming.absentExempt)
			})}
		</p>
	{/if}
	<div class="work-section pool-options-card">
		<fieldset class="pool-options">
			<legend>
				{t('value1_fencers_value2_d90d06', {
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
		{t('pool_shuffle_label')}
	</label>
	<button class="button" data-draw onclick={() => draw(stage, shuffleSheet)}>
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
		.pools[data-view='sheet'] :global(.body),
		.pools[data-view='bouts']:not(.incomplete) :global(.body) {
			display: block;
		}
	}

	@media screen {
		.quietTools,
		.quietTools ~ :global(.pool-schedule),
		.quietTools ~ :global(.move:not(:has([role='alert']))),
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
	.work-tools .error {
		margin-bottom: 0;
	}
	.pool-pistes {
		max-width: 24rem;
	}
	.moves {
		font-size: var(--text-sm);
	}
	.pools {
		margin-top: var(--space-3);
	}
	.late {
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
