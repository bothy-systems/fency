<script lang="ts">
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	const status = useDeskStatus();
	import QuickActions from './QuickActions.svelte';
	// Active Competition Focus sidebar for both the desktop app and fency.events organizer pages.
	// A top competition switcher keeps the main navigation completely flat: overview, active events,
	// venue + live scoring machines, optional payouts, and a compact utility footer.
	import { Icon, WeaponIcon } from '@fency/design/ui';
	import CompetitionSwitcher from './CompetitionSwitcher.svelte';
	import SidebarFooter from './SidebarFooter.svelte';
	import { useI18n } from './i18n/index.ts';
	import type { ShellController } from './controllers/shell.svelte.ts';

	const { path: pagePath, title, t } = useI18n();

	let {
		ctrl,
		open = false,
		isMac = false,
		signOut
	}: {
		ctrl: ShellController;
		open?: boolean;
		isMac?: boolean;
		signOut?: () => unknown;
	} = $props();

	const activeEvents = $derived(ctrl.events.filter((one) => !one.uploaded));
</script>

<nav
	class="sidebar"
	class:open
	class:app={ctrl.app}
	class:mac={ctrl.app && isMac}
	id="sidebar"
	aria-label={t('your_competitions_f7d095')}
>
	<div class="top">
		{#if ctrl.app}
			<!-- Where the window is dragged from, beside/under macOS traffic lights. -->
			<div class="drag" data-tauri-drag-region>
				<span class="wordmark" data-tauri-drag-region
					>{t('fency_f11a5b')}<em>{t('events_2478cc')}</em></span
				>
			</div>
		{/if}
		<CompetitionSwitcher {ctrl} />
	</div>

	<div class="body">
		{#if ctrl.app}<QuickActions mac={isMac} />{/if}
		{#if ctrl.activeCompetition}
			{@const compBase = `/competitions/${ctrl.activeCompetition.id}`}
			<div class="section">
				<a class="nav-row" href={pagePath(compBase)} aria-current={ctrl.here(compBase)}>
					<span class="row-icon"><Icon name="overview" size={15} /></span>
					<span class="truncate">{t('sidebar_overview')}</span>
				</a>
			</div>

			<div class="section">
				<div class="section-head">
					<span class="section-title">{t('events_8d14f6')}</span>
					<a
						class="section-plus"
						href={pagePath(compBase)}
						aria-label={t('add_an_event_e72b77')}
						title={t('add_an_event_e72b77')}
					>
						<Icon name="plus" size={14} />
					</a>
				</div>
				{#if activeEvents.length}
					<ul class="nav-list">
						{#each activeEvents as event (event.id)}
							{@const eventTitle = title(event)}
							{@const eventHref = `${compBase}/events/${event.id}`}
							<li>
								<a
									class="nav-row"
									href={pagePath(eventHref)}
									aria-current={ctrl.here(eventHref)}
									title={eventTitle}
								>
									<span class="row-icon"><WeaponIcon weapon={event.weapon} size={15} /></span>
									<span class="truncate">{eventTitle}</span>
									{#if event.progress}
										{@const stats = event.progress}
										<span class="row-meta" aria-hidden="true"
											>{stats.over
												? '✓'
												: stats.pools && stats.ready === null
													? stats.pools.fenced + '/' + stats.pools.bouts
													: (stats.ready ?? stats.here + '/' + stats.entered)}</span
										>
									{/if}
								</a>
							</li>
						{/each}
					</ul>
				{:else}
					<a class="nav-row new" href={pagePath(compBase)}>+ {t('add_an_event_e72b77')}</a>
				{/if}
			</div>
		{/if}

		<div class="section">
			<div class="section-head">
				<span class="section-title">{t('comp_tab_venue')}</span>
				{#if ctrl.venues.length > 0}
					<a class="section-all" href={pagePath('/venues')} aria-current={ctrl.here('/venues')}
						>{t('derive_preset_all', { value1: ctrl.venues.length })}</a
					>
				{:else}
					<a
						class="section-plus"
						href={pagePath('/venues/new')}
						aria-label={t('venue_add')}
						title={t('venue_add')}
					>
						<Icon name="plus" size={14} />
					</a>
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
							<span class="truncate">{ctrl.activeVenue.name}</span>
							{#if ctrl.activeVenue.pistes.length > 0}
								<span class="row-meta" aria-hidden="true"
									>{t('venue_pistes_count_plural', { count: ctrl.activeVenue.pistes.length })}</span
								>
							{/if}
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
					aria-current={ctrl.here('/venues/new')}>+ {t('venue_add')}</a
				>
			{/if}
		</div>

		{#if ctrl.showPayouts}
			<div class="section">
				<div class="section-head">
					<a
						class="section-title-link"
						href={pagePath('/payouts')}
						aria-current={ctrl.here('/payouts')}>{t('your_payouts')}</a
					>
					<a
						class="section-plus"
						href={pagePath('/payouts/new')}
						aria-label={t('payout_add')}
						title={t('payout_add')}
					>
						<Icon name="plus" size={14} />
					</a>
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
						aria-current={ctrl.here('/payouts/new')}>+ {t('payout_add')}</a
					>
				{/if}
			</div>
		{/if}
	</div>

	<SidebarFooter {ctrl} {signOut} />
</nav>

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
		padding: var(--space-2);
		border-bottom: 1px solid var(--rule);
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		flex-shrink: 0;
	}
	.drag {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		min-height: 1.25rem;
	}
	.sidebar.mac .top {
		/* Leave room for macOS traffic lights under titleBarStyle: Overlay. */
		padding-top: 0.75rem;
	}
	.sidebar.mac .drag {
		min-height: 1.5rem;
		padding-inline-start: 4.5rem;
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
		padding: var(--space-2) var(--space-1);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-height: 0;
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
	.section-title,
	.section-title-link {
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-soft);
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
	.nav-row {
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
		font-size: 0.72rem;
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
	@media (max-width: 48rem) {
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
