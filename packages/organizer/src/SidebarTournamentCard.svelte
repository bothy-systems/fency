<script lang="ts">
	// Scoped active-tournament card in the organizer sidebar: groups the tournament switcher,
	// Tournament overview, and its Competitions inside one bordered container so the
	// Tournament -> Competitions hierarchy is distinct from shared workspace items below.
	import { Icon, WeaponIcon } from '@fency/design/ui';
	import { eventTasks } from './competition/competition-list.ts';
	import { taskHash } from './competition/readiness.ts';
	import type { ShellController } from './controllers/shell.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	import { useEventProgress } from './navigation.ts';
	import type { CompetitionProgress } from './organizer.ts';
	import CompetitionSwitcher from './TournamentSwitcher.svelte';

	const live = useEventProgress();
	const { path: pagePath, title, t } = useI18n();

	let { ctrl }: { ctrl: ShellController } = $props();

	const project = eventTasks(t);
	const projected = $derived.by(() => {
		const id = ctrl.activeCompetition?.id;
		if (live.current && live.current.competition === id)
			return project(live.current.log, ctrl.events, live.current);
		if (live.overview && live.overview.id === id) return live.overview.tasks;
	});
	// Event pages release their live log before the next page has opened its copy.
	// Keep the last labels through that handoff, scoped to this competition.
	let last = $state.raw<{ id: string; tasks: NonNullable<typeof projected> }>();
	$effect(() => {
		const id = ctrl.activeCompetition?.id;
		if (id && projected) last = { id, tasks: projected };
		else if (!id || !ctrl.path.includes('/tournaments/' + id + '/competitions/')) last = undefined;
	});
	const tasks = $derived(
		projected ?? (last?.id === ctrl.activeCompetition?.id ? last?.tasks : undefined)
	);
	const activeEvents = $derived(ctrl.events.filter((one) => !one.uploaded));

	function poolProgress({ fenced, bouts }: { fenced: number; bouts: number }) {
		return t('pools_d46fbd') + ' · ' + fenced + '/' + bouts;
	}
	function stageLabel(stats: CompetitionProgress) {
		if (stats.over) return '✓';
		if (stats.sparringBouts) return t('sparring_bouts_tab') + ' ' + stats.sparringBouts;
		if (stats.ready !== null) return t('direct_elimination_0df0c0');
		if (stats.pools) return poolProgress(stats.pools);
		return t('shell_checkin') + ' ' + stats.here + '/' + stats.entered;
	}
</script>

<div class="section tournament-scope">
	<div class="section-head">
		<span class="work-kicker">{t('competition_449303')}</span>
		{#if ctrl.activeCompetition}
			<a
				class="section-all new-tournament"
				href={pagePath('/tournaments/new')}
				aria-label={t('sidebar_new_tournament')}
				title={t('sidebar_new_tournament')}
				aria-current={ctrl.here('/tournaments/new')}
			>
				<Icon name="plus" size={13} /><span>{t('sidebar_new_short')}</span>
			</a>
		{/if}
	</div>

	{#if ctrl.activeCompetition}
		{@const compBase = `/tournaments/${ctrl.activeCompetition.id}`}
		<div class="tournament-card">
			<div class="card-head">
				<CompetitionSwitcher {ctrl} />
			</div>
			<div class="card-body">
				<a class="nav-row" href={pagePath(compBase) + '#events'} aria-current={ctrl.here(compBase)}>
					<span class="row-icon"><Icon name="overview" size={15} /></span>
					<span class="truncate">{t('sidebar_overview')}</span>
				</a>

				<div class="card-subhead">
					<span class="work-kicker">{t('events_8d14f6')}</span>
					{#if activeEvents.length}
						<a
							class="section-plus"
							href={pagePath(compBase) + '#add-event'}
							aria-label={t('add_an_event_e72b77')}
							title={t('add_an_event_e72b77')}
						>
							<Icon name="plus" size={14} />
						</a>
					{/if}
				</div>

				{#if activeEvents.length}
					<ul class="nav-list">
						{#each activeEvents as event (event.id)}
							{@const eventTitle = title(event)}
							{@const task = tasks?.get(event.id)}
							{@const detail =
								task?.short ?? task?.say ?? (event.progress ? stageLabel(event.progress) : '')}
							{@const multiple = activeEvents.length > 1}
							{@const complete = task ? task.part === 'results' : event.progress?.over}
							{@const explain = multiple && !complete && detail}
							{@const eventHref = `${compBase}/competitions/${event.id}`}
							<li>
								<a
									class="nav-row"
									href={pagePath(eventHref) + (task ? taskHash(task) : '')}
									onclick={(e) => {
										if (
											task &&
											!e.metaKey &&
											!e.ctrlKey &&
											!e.shiftKey &&
											!e.altKey &&
											live.current?.id === event.id
										)
											live.current.open(task.part);
									}}
									data-stage={detail}
									aria-label={eventTitle}
									aria-describedby={detail ? 'stage-' + event.id : undefined}
									class:multiple
									class:urgent={task?.attention}
									aria-current={ctrl.here(eventHref)}
									title={detail ? eventTitle + ' · ' + detail : eventTitle}
								>
									<span class="row-icon"><WeaponIcon weapon={event.weapon} size={15} /></span>
									<span class="event-copy">
										<span class="truncate">{eventTitle}</span>
										{#if detail}<span
												hidden={!explain}
												class="event-detail work-caption"
												id="stage-{event.id}"
												>{task?.progress ? poolProgress(task.progress) : detail}</span
											>{/if}
									</span>
									{#if multiple && complete}
										<span class="row-meta stage" aria-hidden="true">✓</span>
									{/if}
								</a>
							</li>
						{/each}
					</ul>
				{:else}
					<a class="nav-row new" href={pagePath(compBase) + '#add-event'}>
						<span class="row-icon"><Icon name="plus" size={15} /></span>{t('add_an_event_e72b77')}
					</a>
				{/if}
			</div>
		</div>
	{:else}
		<a
			class="nav-row new tournament-empty"
			href={pagePath('/tournaments/new')}
			aria-current={ctrl.here('/tournaments/new')}
		>
			<span class="row-icon"><Icon name="plus" size={15} /></span><span class="truncate"
				>{t('sidebar_new_tournament')}</span
			>
		</a>
	{/if}
</div>

<style>
	.section {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		padding-inline: 0.55rem;
	}
	.new-tournament {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		padding: 0.1rem 0.25rem;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--good);
		text-decoration: none;
	}
	.new-tournament:hover {
		text-decoration: underline;
	}
	.new-tournament[aria-current='page'] {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.tournament-card {
		background: var(--card);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		margin-inline: 0.2rem;
	}
	.card-head {
		border-bottom: 1px solid var(--rule);
	}
	.card-body {
		padding-block: 0.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}
	.card-subhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		padding: 0.35rem 0.55rem 0.1rem;
	}
	.section-plus {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.35rem;
		height: 1.35rem;
		color: var(--good);
		text-decoration: none;
	}
	.section-plus:hover {
		background: var(--hover);
	}
	.nav-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}
	.nav-row {
		min-height: var(--target);
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.38rem 0.55rem;
		border-inline-start: 3px solid transparent;
		color: var(--ink);
		text-decoration: none;
		min-width: 0;
	}
	.nav-row:hover {
		background: var(--hover);
	}
	.nav-row[aria-current='page'] {
		background: var(--accent-soft);
		border-inline-start-color: var(--accent);
		color: var(--ink);
		font-weight: 600;
	}
	.nav-row.new {
		color: var(--good);
		font-weight: 600;
	}
	.nav-row.new .row-icon {
		color: currentColor;
	}
	.tournament-empty {
		margin-inline: 0.2rem;
		justify-content: center;
		background: var(--card);
		border: 1px dashed var(--control-border);
		border-radius: var(--radius-sm);
	}
	.tournament-empty[aria-current='page'] {
		border-style: solid;
		border-color: var(--accent);
	}
	.row-icon {
		display: inline-flex;
		color: var(--ink-soft);
		flex-shrink: 0;
	}
	.nav-row[aria-current='page'] .row-icon {
		color: var(--accent);
	}
	.event-copy {
		display: grid;
		flex: 1;
		min-width: 0;
		gap: var(--space-0);
	}
	/* Keep the pointer on the same event through navigation and live updates. */
	.multiple .event-copy {
		min-height: calc(1.5em + var(--space-0) + 1.35 * var(--text-xs));
		align-content: center;
	}
	.event-detail {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: 400;
		color: var(--ink-soft);
	}
	.urgent .event-detail {
		color: var(--sun-ink);
		font-weight: 600;
	}
	.event-detail::first-letter {
		text-transform: uppercase;
	}
	.truncate {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.row-meta.stage {
		font-size: var(--text-xs);
		color: var(--ink-soft);
		margin-inline-start: auto;
		flex-shrink: 0;
	}
	@media (pointer: coarse) {
		.nav-row {
			padding-block: 0.6rem;
		}
	}
</style>
