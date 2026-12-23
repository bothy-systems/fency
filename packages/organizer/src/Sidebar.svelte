<script lang="ts">
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	const status = useDeskStatus();
	import { useEventProgress } from './navigation.ts';
	const live = useEventProgress();
	import type { CompetitionProgress } from './organizer.ts';

	import { taskHash } from './competition/readiness.ts';
	import { eventTasks } from './competition/competition-list.ts';
	import QuickActions from './QuickActions.svelte';
	// Active Competition Focus sidebar for both the desktop app and fency.events organizer pages.
	// A top competition switcher keeps the main navigation completely flat: overview, active events,
	// venue + live scoring machines, optional payouts, and a compact utility footer.
	import { Icon, WeaponIcon } from '@fency/design/ui';
	import CompetitionSwitcher from './TournamentSwitcher.svelte';
	import SidebarFooter from './SidebarFooter.svelte';
	import { useI18n } from './i18n/index.ts';
	import type { ShellController } from './controllers/shell.svelte.ts';

	const { locale, path: pagePath, title, t } = useI18n();

	let {
		ctrl,
		open = false,
		collapsed = $bindable(false),
		isMac = false,
		signOut
	}: {
		ctrl: ShellController;
		open?: boolean;
		collapsed?: boolean;
		isMac?: boolean;
		signOut?: () => unknown;
	} = $props();

	let commands: QuickActions;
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

<nav
	class="sidebar"
	class:open
	class:collapsed
	class:app={ctrl.app}
	class:mac={ctrl.app && isMac}
	id="sidebar"
	aria-label={t('your_competitions_f7d095')}
>
	<div class="top">
		<div class="title-row">
			<button
				type="button"
				class="toggle"
				aria-controls="navigation"
				aria-expanded={!collapsed}
				title={t('shell_sidebar')}
				aria-label={t('shell_sidebar')}
				onclick={() => (collapsed = !collapsed)}><Icon name="panel" size={17} /></button
			>
			{#if ctrl.app}
				<!-- Where the window is dragged from, beside/under macOS traffic lights. -->
				<div class="drag" data-tauri-drag-region>
					<span class="wordmark" data-tauri-drag-region
						>{t('fency_f11a5b')}<em>{t('events_2478cc')}</em></span
					>
				</div>
			{/if}
		</div>
		{#if ctrl.activeCompetition}
			<div class="switch"><CompetitionSwitcher {ctrl} /></div>
		{/if}
		<a
			class="nav-row new new-tournament"
			href={pagePath('/tournaments/new')}
			aria-current={ctrl.here('/tournaments/new')}
			><span class="row-icon"><Icon name="plus" size={15} /></span><span class="truncate"
				>{t('sidebar_new_tournament')}</span
			></a
		>
	</div>

	<div class="body" id="navigation">
		<button class="nav-row launcher no-print" onclick={() => commands.open()} aria-haspopup="dialog"
			><Icon name="search" size={15} />{t('ux_commands')}
			<kbd>{isMac ? '⌘K' : locale.startsWith('de') ? 'Strg + K' : 'Ctrl + K'}</kbd></button
		>

		{#if ctrl.activeCompetition}
			{@const compBase = `/tournaments/${ctrl.activeCompetition.id}`}
			<div class="section">
				<a class="nav-row" href={pagePath(compBase) + '#events'} aria-current={ctrl.here(compBase)}>
					<span class="row-icon"><Icon name="overview" size={15} /></span>
					<span class="truncate">{t('sidebar_overview')}</span>
				</a>
			</div>

			<div class="section">
				<div class="section-head">
					<span class="work-kicker">{t('events_8d14f6')}</span>
					{#if activeEvents.length}<a
							class="section-plus"
							href={pagePath(compBase) + '#add-event'}
							aria-label={t('add_an_event_e72b77')}
							title={t('add_an_event_e72b77')}
						>
							<Icon name="plus" size={14} />
						</a>{/if}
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
					<a class="nav-row new" href={pagePath(compBase) + '#add-event'}
						><span class="row-icon"><Icon name="plus" size={15} /></span>{t(
							'add_an_event_e72b77'
						)}</a
					>
				{/if}
			</div>
		{/if}

		<div class="section">
			<div class="section-head">
				<span class="work-kicker">{t('comp_tab_venue')}</span>
				{#if ctrl.venues.length > 0}
					<a class="section-all" href={pagePath('/venues')} aria-current={ctrl.here('/venues')}
						>{t('derive_preset_all', { value1: ctrl.venues.length })}</a
					>
				{/if}
			</div>

			{#if ctrl.activeVenue}
				{@const venueBase = `/venues/${ctrl.activeVenue.id}`}
				<ul class="nav-list">
					<li>
						<a
							class="nav-row"
							href={pagePath(venueBase)}
							aria-current={ctrl.here(venueBase)}
							title={ctrl.activeVenue.name}
						>
							<span class="row-icon"><Icon name="venue" size={15} /></span>
							<span class="event-copy">
								<span class="truncate">{ctrl.activeVenue.name}</span>
								{#if ctrl.activeVenue.pistes.length > 0}
									<span class="event-detail work-caption" aria-hidden="true"
										>{t('venue_pistes_count_plural', {
											count: ctrl.activeVenue.pistes.length
										})}</span
									>
								{/if}
							</span>
						</a>
					</li>
					{#if ctrl.app}
						<li>
							<a
								class="nav-row"
								href={pagePath(`${venueBase}/machines`)}
								aria-current={ctrl.here(`${venueBase}/machines`)}
								title={t('scoring_machines')}
							>
								<span class="row-icon"><Icon name="machines" size={15} /></span>
								<span class="truncate">{t('scoring_machines')}</span>
								{#if status.activePisteCount > 0}
									<span class="row-meta live"
										>{t('sidebar_machines_live', { value1: status.activePisteCount })}</span
									>
								{:else if status.machinesOk}
									<span class="row-meta live">{t('readiness_cyrano_ok')}</span>
								{:else}
									<span class="row-meta">{t('de_threshold_off')}</span>
								{/if}
							</a>
						</li>
					{/if}
				</ul>
			{:else}
				<a
					class="nav-row new"
					href={pagePath('/venues/new')}
					aria-current={ctrl.here('/venues/new')}
					><span class="row-icon"><Icon name="plus" size={15} /></span>{t('venue_add')}</a
				>
			{/if}
		</div>

		{#if ctrl.showPayouts}
			<div class="section">
				<div class="section-head">
					<a
						class="section-title-link work-kicker"
						href={pagePath('/payouts')}
						aria-current={ctrl.here('/payouts')}>{t('your_payouts')}</a
					>
					{#if ctrl.payouts.length}<a
							class="section-plus"
							href={pagePath('/payouts/new')}
							aria-label={t('payout_add')}
							title={t('payout_add')}
						>
							<Icon name="plus" size={14} />
						</a>{/if}
				</div>
				{#if ctrl.payouts.length}
					<ul class="nav-list">
						{#each ctrl.payouts as payout (payout.id)}
							{@const base = `/payouts/${payout.id}`}
							<li>
								<a
									class="nav-row"
									href={pagePath(base)}
									aria-current={ctrl.here(base)}
									title={payout.name}
								>
									<span class="row-icon"><Icon name="payout" size={15} /></span>
									<span class="truncate">{payout.name}</span>
								</a>
							</li>
						{/each}
					</ul>
				{:else}
					<a
						class="nav-row new"
						href={pagePath('/payouts/new')}
						aria-current={ctrl.here('/payouts/new')}
						><span class="row-icon"><Icon name="plus" size={15} /></span>{t('payout_add')}</a
					>
				{/if}
			</div>
		{/if}
	</div>

	<SidebarFooter {ctrl} {signOut} />
</nav>
<QuickActions bind:this={commands} />

<style>
	.sidebar {
		position: sticky;
		top: 0;
		height: 100dvh;
		display: flex;
		flex-direction: column;
		min-width: 0;
		border-inline-end: 1px solid var(--rule);
		background: var(--surface);
		font-size: var(--text-sm);
		user-select: none;
	}
	.sidebar:not(.app) {
		height: auto;
		max-height: 100dvh;
	}
	.top {
		padding: var(--space-1);
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		flex-shrink: 0;
	}
	.title-row {
		display: flex;
		align-items: center;
	}
	.toggle {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		color: var(--ink-soft);
		background: transparent;
		cursor: pointer;
	}
	.toggle:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.drag {
		flex: 1;
		padding-inline-end: 0.55rem;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		min-height: 1.25rem;
	}
	.sidebar.mac .top {
		/* Leave room for macOS traffic lights under titleBarStyle: Overlay. */
		padding-top: 0.25rem;
	}
	.sidebar.mac .drag {
		min-height: 1.5rem;
		padding-inline-start: 0;
	}
	.wordmark {
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--ink-soft);
	}
	.wordmark em {
		font-style: normal;
		color: var(--accent);
	}
	.body {
		flex: 1 1 auto;
		overflow-y: auto;
		padding: 0 var(--space-1) var(--space-1);
		display: flex;
		flex-direction: column;
		gap: 0;
		min-height: 0;
	}
	.section + .section {
		margin-top: var(--space-2);
	}
	.section {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		padding-inline: 0.55rem;
		margin-bottom: 0.1rem;
	}
	.section-title-link {
		text-decoration: none;
	}
	.section-title-link:hover {
		color: var(--ink);
	}
	.section-all {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--good);
		text-decoration: none;
	}
	.section-all:hover {
		text-decoration: underline;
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
	.row-meta.stage {
		max-width: 100%;
		white-space: normal;
		overflow-wrap: anywhere;
		margin-inline-start: auto;
	}
	.nav-row {
		min-height: var(--target);
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.4rem 0.55rem;
		border-inline-start: 3px solid transparent;
		color: var(--ink);
		text-decoration: none;
		min-width: 0;
	}
	.sidebar.app a {
		cursor: default;
	}
	.launcher {
		background: transparent;
		border: 0;
		border-inline-start: 3px solid transparent;
		font: inherit;
		color: var(--ink-soft);
		text-align: start;
		cursor: pointer;
	}
	.launcher kbd {
		margin-inline-start: auto;
		font: inherit;
		font-size: var(--text-xs);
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
	.row-icon {
		display: inline-flex;
		color: var(--ink-soft);
		flex-shrink: 0;
	}
	.nav-row[aria-current='page'] .row-icon {
		color: var(--accent);
	}
	.truncate {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.row-meta {
		font-size: var(--text-xs);
		color: var(--ink-soft);
		white-space: nowrap;
		flex-shrink: 0;
	}
	.row-meta.live {
		color: var(--good);
		font-weight: 600;
	}
	@media (pointer: coarse) {
		.nav-row {
			padding-block: 0.65rem;
		}
	}
	@media (width > 48rem) {
		.mac .title-row {
			flex-direction: row-reverse;
		}
		.mac .drag {
			padding-inline-start: 4.8rem;
		}
		.collapsed .top {
			padding-inline: 0;
			align-items: center;
		}
		.collapsed.mac .top {
			padding-top: 2rem;
		}
		.collapsed :is(.switch, .new-tournament, .drag, .section),
		.collapsed :global(.sidebar-footer),
		.collapsed .launcher {
			display: none;
		}
		.collapsed .body {
			padding: 0;
		}
	}
	@media (max-width: 48rem) {
		.title-row {
			display: none;
		}
		.nav-row {
			min-height: var(--target);
		}
		.sidebar {
			display: none;
			position: static;
			height: auto;
			max-height: none;
			border-inline-end: 0;
			border-bottom: 1px solid var(--rule);
		}
		.sidebar.open {
			display: flex;
		}
		.body {
			overflow-y: visible;
		}
	}
	@media print {
		.sidebar {
			display: none;
		}
	}
</style>
