<script lang="ts">
	import { ActionMenu, ScoreToolbar } from '@fency/design/ui';
	import { canStart } from './readiness.ts';
	// The direct elimination: making the tableau from the pools' ranking (or from those here),
	// its bouts and their scores, its papers, and throwing it away. The page keeps the log, and
	// does what's asked of it here.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { Snippet } from 'svelte';
	import {
		cutKeep,
		tableauBouts,
		tableauRounds,
		type Card,
		type DeStage,
		type Fencer,
		type Out,
		type SeedingConfig,
		type Where
	} from '@fency/rules/competition';
	import type { State } from '@fency/rules/kept';
	import { isTeamFormat, type CompetitionFormat } from '@fency/rules/events';
	import type { WorkingReferee } from '@fency/rules/pods';
	import BoutSlips from './BoutSlips.svelte';
	import CallRoom from './CallRoom.svelte';
	import DePistes from './DePistes.svelte';
	import { createEliminationController, type EliminationBout } from './elimination.svelte.ts';
	import Tableau from './Tableau.svelte';
	import TableauControls from './TableauControls.svelte';

	let {
		entrySeeds,
		log,
		event,
		stage,
		totalDe,
		entered,
		present,
		unassigned,
		markAbsent,
		seeding,
		exemptNow,
		venuePistes = [],
		workingRefs = [],
		weapon,
		format,
		eventDate,
		heading,
		thrown,
		cards,
		unsigned,
		make,
		restore,
		discard,
		where,
		onwrites,
		onbranch,
		score,
		oncard,
		onback,
		give,
		paper,
		sourceOrder = [],
		onderive,
		derive,
		onopenmatch
	}: {
		entrySeeds: ReadonlyMap<string, number>;
		log: State;
		event: string;
		stage: DeStage;
		totalDe: number;
		entered: Fencer[];
		present: Fencer[];
		unassigned: Fencer[];
		markAbsent: (id: string) => void;
		seeding?: SeedingConfig;
		exemptNow: string[];
		venuePistes?: string[];
		workingRefs?: (WorkingReferee & {
			nation?: string;
			licence?: string;
			category?: string;
			weapons?: string;
		})[];
		weapon?: 'foil' | 'epee' | 'sabre';
		format?: CompetitionFormat | null;
		eventDate?: string;
		/** The event's name, for the bout slips. */
		heading: string;
		/** A tableau was thrown away, and can be brought back. */
		thrown: boolean;
		cards: (Card & { id: string; name: string })[];
		/** Who was given nothing, said under the buttons that give work out. */
		unsigned: Snippet;
		make: (submitted?: SubmitEvent) => unknown;
		restore: () => unknown;
		discard: () => unknown;
		where: (bout: { place: string }, where: Where) => unknown;
		onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
		onbranch: (bout: EliminationBout) => unknown;
		/** A bout's score, for its two fencers top then bottom: no winner takes it back. */
		score: (
			key: string,
			pair: [string, string],
			hits: [number, number] | null,
			winner?: 'top' | 'bottom',
			out?: Out
		) => unknown;
		oncard: (fencer: string, colour: Card['colour'], at: string) => unknown;
		onback: (card: string) => unknown;
		/** The buttons that give the ready bouts wanting them referees and pistes. */
		give: Snippet<[EliminationBout[], string]>;
		paper: (part: string) => unknown;
		sourceOrder?: string[];
		onderive?: () => unknown;
		derive?: Snippet;
		onopenmatch?: (tableId: string, bout: EliminationBout, heading: string) => unknown;
	} = $props();

	const team = $derived(Boolean(onopenmatch) || isTeamFormat(format));
	const ctrl = createEliminationController({
		entrySeeds: () => entrySeeds,
		log: () => log,
		event: () => event,
		stage: () => stage,
		present: () => present,
		exemptNow: () => exemptNow,
		sourceOrder: () => sourceOrder,
		seeding: () => seeding,
		isTeam: () => team,
		score: (key, pair, hits, winner, out) => score(key, pair, hits, winner, out),
		onwrites: (writes, silent) => onwrites(writes, silent)
	});
	const panel = $props.id();
	import { searchText } from './roster.ts';
	import DeQueue from './DeQueue.svelte';
	let dispatch = $state<ReturnType<typeof DePistes>>();
	const resting = $derived(new Set(dispatch?.resting().map((item) => item.boutKey)));
	let focused = $state(false);
	let search = $state('');
	const queue = $derived(focused && !!ctrl.table && !ctrl.table.finished);
	const available = $derived(ctrl.table?.ready.filter((b) => !b.bye && !resting.has(b.key)) ?? []);
	const terms = $derived(searchText(search).trim().split(/\s+/));
	const matches = $derived(
		new Set(
			available
				.filter((b) => {
					const text = searchText(
						[
							b.top?.fencer.name,
							b.bottom?.fencer.name,
							b.where.piste,
							b.where.time,
							b.where.referee
						].join(' ')
					);
					return terms.every((term) =>
						term.startsWith('#') ? term === '#' + b.number : text.includes(term)
					);
				})
				.map((b) => b.key)
		)
	);
</script>

<h2 id={ctrl.tabId} class="ranked tab-heading">
	{totalDe > 1 ? t('de_round_name', { value1: stage.ordinal }) : t('direct_elimination_0df0c0')}
</h2>
{#if !ctrl.table && thrown}
	<p class="tools">
		<button class="link-button" onclick={restore}>
			{t('bring_back_the_5c0ee4')}
		</button>
	</p>
{/if}
{#if ctrl.table && stage.stage === 1}
	<!-- With no earlier stage the tableau is all there is to join: before a bout is fenced it's
		     made again with them in; after, only by throwing it away. -->
	{@const fenced = tableauBouts(ctrl.table).some((bout) => bout.winner && !bout.bye)}
	{#each unassigned as fencer (fencer.id)}
		<p class="late error" data-late tabindex="-1">
			<span role="alert">
				{t('value1_is_here_3e142b', { value1: fencer.name })}
				{#if fenced}
					{t('bouts_have_been_fe701e')}
				{/if}
			</span>
			{#if !fenced}
				<button class="button quiet" onclick={() => make()}>
					{t('make_the_tableau_2588d5', { value1: fencer.name })}
				</button>
			{/if}
			<button class="link-button" onclick={() => markAbsent(fencer.id)}>{t('late_absent')}</button>
		</p>
	{/each}
{/if}
{#if ctrl.table}
	{@const table = ctrl.table}
	{#if table.stale}
		<p class="error" role="alert" data-redraw tabindex="-1">
			{ctrl.before?.from === 'de' ? t('de_stale_stage') : t('the_pools_scores_a543f7')}
		</p>
	{/if}
	{#if !table.finished}
		<DeQueue
			{panel}
			{queue}
			ready={available.length}
			waiting={Math.max(0, table.remaining - available.length)}
			found={matches.size}
			bind:search
			onchange={(value) => {
				focused = value;
				search = '';
			}}
		/>
	{:else}
		<ScoreToolbar>
			<div class="finished-table">
				<strong>{t('tableau_e86755')}</strong>
				<span
					>{t('pool_all_in', {
						value1: tableauBouts(table).filter((bout) => !bout.bye && bout.winner).length
					})}</span
				>
			</div>
		</ScoreToolbar>
	{/if}
	<TableauControls
		{log}
		{event}
		ordinal={stage.ordinal}
		{table}
		{team}
		{onwrites}
		confirming={ctrl.asking}
		compact={queue && !ctrl.asking}
	>
		{#snippet tools()}
			<ActionMenu label={t('results_action_print')}>
				<button type="button" onclick={() => paper(`tableau${ctrl.tag}`)}
					>{t('print_the_tableau_527f30')}</button
				>
				<button
					type="button"
					disabled={!table.ready.length}
					onclick={() => paper(`slips${ctrl.tag}`)}
				>
					{t('print_value1_bout_02184a_plural', {
						value1: table.ready.length,
						count: table.ready.length
					})}
				</button>
			</ActionMenu>
			{#if !table.finished}
				{@render give(table.ready, t('give_the_ready_a23b7d'))}
				<button
					type="button"
					class="link-button plan"
					aria-expanded={ctrl.podsOpen}
					onclick={() => (ctrl.podsOpen = !ctrl.podsOpen)}
				>
					{workingRefs.length
						? ctrl.autopilotOn
							? t('de_pods_button_refs_active')
							: t('de_pods_button_refs')
						: ctrl.autopilotOn
							? t('de_pods_button_active')
							: t('de_pods_button')}
				</button>
				{#if onopenmatch}
					<button
						type="button"
						class="button quiet"
						disabled={!table.ready.length}
						onclick={ctrl.drawReadySides}
					>
						{t('team_draw_sides_button')}
					</button>
				{/if}
			{/if}
			{#if ctrl.asking}
				<span class="error confirmation">
					<span role="alert">{t('this_removes_the_ac2e4e')}</span>
					<button class="button quiet" onclick={() => (discard(), (ctrl.asking = false))}>
						{t('yes_throw_the_129fb5')}
					</button>
					<button class="link-button" onclick={() => (ctrl.asking = false)}
						>{t('keep_it_fdce5d')}</button
					>
				</span>
			{/if}
			{#if ctrl.sidesDrawnCount > 0}
				<span class="hint" role="status">
					{t('team_sides_drawn_status', { value1: ctrl.sidesDrawnCount })}
				</span>
			{/if}
		{/snippet}
		{#snippet secondary()}
			{#if onderive && (table.advancing.length > 0 || table.places.length >= 2)}
				<button type="button" onclick={onderive}>{t('derive_button')}</button>
			{/if}
			<button
				class="danger"
				type="button"
				onclick={() =>
					tableauBouts(table).some((bout) => bout.winner && !bout.bye)
						? (ctrl.asking = true)
						: discard()}
			>
				{t('throw_this_tableau_e66e86')}
			</button>
		{/snippet}
	</TableauControls>
	{@render derive?.()}
	{#if !table.finished}
		<DePistes
			bind:this={dispatch}
			{log}
			{event}
			{table}
			{venuePistes}
			{workingRefs}
			{weapon}
			{format}
			{eventDate}
			videoFrom={stage.spec.videoFrom}
			open={ctrl.podsOpen}
			onopen={() => (ctrl.podsOpen = true)}
			onclose={() => (ctrl.podsOpen = false)}
			{onwrites}
		/>
	{/if}
	{#if stage.spec.callRoomFrom}
		<CallRoom
			{event}
			{table}
			{team}
			callRoomFrom={stage.spec.callRoomFrom}
			callRoomMinutes={stage.spec.callRoomMinutes}
			videoFrom={stage.spec.videoFrom}
			{onwrites}
		/>
	{/if}
	{#if table.to > 1 && tableauRounds(table).length === 0}
		<p class="work-section">
			{t(team ? 'team_de_advancing_all' : 'de_advancing_all', {
				value1: table.advancing.length,
				value2: table.to
			})}
		</p>
	{:else if table.to > 1 && table.finished}
		<p class="work-section">
			{t(team ? 'team_de_advancing_done' : 'de_advancing_done', {
				value1: table.advancing.length
			})}
		</p>
	{/if}
	{#if tableauRounds(table).length > 0}
		<div
			id={panel}
			role={table.finished ? undefined : 'tabpanel'}
			aria-labelledby={table.finished ? undefined : panel + (queue ? '-ready' : '-all')}
			data-part="tableau{ctrl.tag}"
			class:queue
		>
			<Tableau
				advantage={ctrl.advantage}
				{queue}
				{resting}
				{matches}
				{table}
				target={ctrl.target}
				{format}
				ordinal={stage.ordinal}
				{totalDe}
				videoFrom={stage.spec.videoFrom}
				{cards}
				onwhere={where}
				{onbranch}
				onscore={ctrl.score}
				{oncard}
				{onback}
				onopenmatch={onopenmatch
					? (bout, boutHeading) => onopenmatch(table.id, bout, boutHeading)
					: undefined}
			/>
		</div>
	{/if}
	{@render unsigned()}

	<BoutSlips
		advantage={ctrl.advantage}
		{entrySeeds}
		{log}
		{event}
		{table}
		target={ctrl.target}
		{heading}
		tag={ctrl.tag}
		isTeam={team}
		{format}
	/>
{:else if canStart(stage, ctrl.upcoming.order.length)}
	{@const all = ctrl.upcoming.order.length}
	{@const size = Math.max(2, 2 ** Math.ceil(Math.log2(all)))}
	{@const joining = ctrl.upcoming.joining.length}
	<form class="through work-section" onsubmit={make}>
		{#if ctrl.before?.from === 'pools'}
			{@const cut = cutKeep(ctrl.before.cut, ctrl.before.ranking.length)}
			{@const going = ctrl.upcoming.throughCount}
			{@const last = ctrl.before.ranking[cut - 1]?.place}
			<p>
				{t(team ? 'team_go_into_tableau' : 'value1_fencers_go_a76e5b', {
					value1:
						going === ctrl.before.ranking.length
							? t('all_value1_5b827d', { value1: going })
							: t('value1_of_value2_882c45', {
									value1: going,
									value2: ctrl.before.ranking.length
								}),
					value2: joining ? t('behind_the_value1_88fc94', { value1: joining }) : ''
				})}
			</p>
			{#if ctrl.before.ranking.some((line, i, ranking) => i > 0 && line.place <= cut && ranking[i - 1]?.place === line.place)}
				<p>{t('de_tied_seeds')}</p>
			{/if}
			<!-- A tie at the cut sends everyone level through, which can double the table: said, with
			     what the first table then is, before the tableau is made. -->
			{#if going > cut}
				<p>
					{t('the_cut_is_301822', {
						value1: cut,
						value2: ctrl.before.ranking.filter((line) => line.place === last).length,
						value3: last
					})}
				</p>
			{/if}
			{#if all < size && (!stage.spec.to || all > stage.spec.to)}
				<p>
					{t('that_makes_a_7ad14d_plural', {
						value1: size,
						value2: size - all,
						count: size - all,
						value4: all - size / 2,
						value5: all - size / 2 === 1 ? t('bout_3c9175') : t('bouts_0ec172'),
						value6: size / 2
					})}
				</p>
			{/if}
		{:else if ctrl.before?.from === 'de'}
			<p>
				{t(team ? 'team_de_from_de' : 'de_from_de', {
					value1: ctrl.upcoming.throughCount,
					value2: joining ? t('behind_the_value1_88fc94', { value1: joining }) : ''
				})}
			</p>
			{#if all < size && (!stage.spec.to || all > stage.spec.to)}
				<p>
					{t('that_makes_a_7ad14d_plural', {
						value1: size,
						value2: size - all,
						count: size - all,
						value4: all - size / 2,
						value5: all - size / 2 === 1 ? t('bout_3c9175') : t('bouts_0ec172'),
						value6: size / 2
					})}
				</p>
			{/if}
		{:else}
			<p>{t(team ? 'team_all_go_into_tableau' : 'all_value1_fencers_39eabd', { value1: all })}</p>
		{/if}
		{#if ctrl.upcoming.absentExempt.length}
			<p class="hint">
				{t(team ? 'team_exempt_waiting_checkin_plural' : 'exempt_waiting_checkin_plural', {
					count: ctrl.upcoming.absentExempt.length,
					value1: ctrl.upcoming.absentExempt.length,
					value2: entered
						.filter((fencer) => ctrl.upcoming.absentExempt.includes(fencer.id))
						.toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
						.map((fencer) => fencer.name)
						.join(', ')
				})}
			</p>
		{/if}
		<button class="button" data-draw>{t('make_the_tableau_2fea26')}</button>
	</form>
{:else}
	<p>
		{#if stage.stage === 1}
			{t(team ? 'team_de_tick_at_least' : 'tick_at_least_15d3e7')}
		{:else if !ctrl.before}
			{t('de_wait_draw')}
		{:else if ctrl.before.from === 'pools'}
			{t('the_tableau_is_f21911', { value1: ctrl.before.remaining })}
		{:else}
			{t('de_wait_stage', { value1: ctrl.before.remaining })}
		{/if}
	</p>
{/if}

<style>
	.finished-table {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-sm);
		min-height: 2.375rem;
	}
	.finished-table span {
		color: var(--good);
	}
	.plan::after {
		content: '▾' / '';
		margin-inline-start: var(--space-1);
	}
	.plan[aria-expanded='true']::after {
		content: '▴' / '';
	}
	@media screen {
		[data-part^='tableau'] {
			container: tableau / inline-size;
		}
	}

	.through {
		max-width: var(--form);
	}
	.late {
		margin-top: var(--space-2);
	}
	.error {
		margin-bottom: var(--space-2);
	}
	.confirmation {
		margin-bottom: 0;
	}
</style>
