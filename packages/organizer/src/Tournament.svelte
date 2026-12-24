<script lang="ts">
	// A competition, for its organisers: /tournaments/[id]. Split into real, hash-backed tabs
	// (Events, Online entries, Registrations, Staff, Venue, Settings) so each concern stays focused
	// and balanced.
	import { eventTasks, phase } from './competition/competition-list.ts';
	import { Badge, PageHead } from '@fency/design/ui';
	import { revealTab, useEventProgress } from './navigation.ts';

	import VenueStatus from './VenueStatus.svelte';
	import { tick } from 'svelte';
	import { timetableReservations } from '@fency/rules/resources';
	import { liveSchedule } from './live-schedule.ts';
	import { buildTimetable, type TimetableEntry } from '@fency/rules/schedule';
	import AddEvent from './AddCompetition.svelte';
	import { keepCompetitionTab, revealAddEvent } from './tournament-tab.ts';
	import CompetitionSettings from './TournamentSettings.svelte';
	import StaffHandoff from './StaffHandoff.svelte';
	import { fencers as eventFencers } from '@fency/rules/competition';
	import RefereeRoster from './competition/RefereeRoster.svelte';
	import CompetitionStaff from './TournamentStaff.svelte';
	import CompetitionTimetable from './TournamentTimetable.svelte';
	import CompetitionVenue from './TournamentVenue.svelte';
	import CompetitionVisibility from './TournamentVisibility.svelte';
	import { createCompetitionController } from './controllers/tournament.svelte.ts';
	import EntrySettings from './EntrySettings.svelte';
	import EntrySettingsPreview from './EntrySettingsPreview.svelte';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, title, dates, t } = useI18n();
	import LocalServer from './LocalServer.svelte';
	import { useOrganizer } from './organizer.ts';
	import RegistrationsPanel from './RegistrationsPanel.svelte';
	import ScanCheckIn from './ScanCheckIn.svelte';
	import CompetitionEvents from './TournamentCompetitions.svelte';
	import Unreachable from './Unreachable.svelte';

	let { id }: { id: string } = $props();
	const organizer = useOrganizer();
	const ctrl = createCompetitionController(() => id, organizer);
	const nav = useEventProgress();
	const project = eventTasks(t);
	const tasks = $derived(
		ctrl.ready && ctrl.data
			? project(ctrl.log, ctrl.data.events, undefined, ctrl.data.competition)
			: new Map<string, import('./competition/readiness.ts').Readiness>()
	);
	$effect(() => {
		if (!ctrl.ready) return;
		nav.overview = { id, tasks };
		return () => {
			nav.overview = null;
		};
	});
	const scheduledEvents = $derived(
		ctrl.data
			? ctrl.data.events.filter((e) => !e.uploaded).map((e) => ({ ...e, name: title(e) }))
			: []
	);
	const rows = $derived(
		ctrl.ready && ctrl.data && (ctrl.tab === 'events' || ctrl.tab === 'timetable')
			? buildTimetable(ctrl.log, scheduledEvents, {
					defaultDate: ctrl.data.competition.starts,
					includeAssignments: true,
					includeUnscheduled: true,
					includeHeld: true,
					includeParticipants: true
				}).filter((row) => row.time || !row.done)
			: []
	);
	const calendar = $derived(
		rows.length ? timetableReservations(rows, { state: ctrl.log, events: scheduledEvents }) : []
	);
	let now = $state(new Date());
	const refresh = () => {
		now = new Date();
	};
	const scheduled = $derived(rows.some((row) => row.time && !row.done));
	$effect(() => {
		if (!scheduled) return;
		refresh();
		const timer = setInterval(refresh, 15000);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', refresh);
		};
	});
	const schedule = $derived(liveSchedule(rows, calendar, now, t));
	let toolbarHeight = $state(0);
	let conflictView = $state(false);
	async function review(row: TimetableEntry, onlyIssues = true) {
		const index = rows.indexOf(row);
		conflictView = onlyIssues;
		ctrl.openTab('timetable');
		await tick();
		const link = document.querySelector<HTMLElement>('#timetable tr[data-slot="' + index + '"] a');
		link?.focus({ preventScroll: true });
		link?.scrollIntoView({ block: 'center' });
	}
	let showAccount = $state(false);
	function revealForm() {
		showAccount = window.location.hash === '#account';
		revealAddEvent();
	}
	$effect(() => {
		if (ctrl.tab === 'events' && ctrl.data && ctrl.ready) revealForm();
	});
	const live = $derived([...tasks.values()].some((x) => phase(x) !== 'setup'));

	$effect(() => ctrl.syncInitialTab());
	$effect(() => ctrl.connectCompetition());
	$effect(() => ctrl.connectVenues());
	// The scanner and sidebar progress belong to the whole competition, across every tab.
	$effect(() => ctrl.session.connect());
	let server = $state<LocalServer>();
	function join(ref?: string) {
		ctrl.openTab('venue');
		void server?.showJoin(ref);
	}
	const fencerClubs = $derived.by(() => {
		const log = ctrl.log;
		return log && ctrl.data
			? ctrl.data.events.flatMap((event) =>
					eventFencers(log, event.id).map((person) => person.club)
				)
			: [];
	});
</script>

<svelte:head
	><title
		>{t('value1_fencyevents_8ca481', {
			value1: ctrl.data?.competition.name ?? nav.routeTitle?.(id) ?? t('your_competitions_f7d095')
		})}</title
	></svelte:head
>
<svelte:document onsubmit={(submitted) => keepCompetitionTab(submitted, id, ctrl.tab)} />
<svelte:window
	onhashchange={() => {
		ctrl.onHash();
		if (ctrl.tab !== 'timetable') conflictView = false;
		if (ctrl.ready) revealForm();
	}}
/>

{#if ctrl.failed && !ctrl.data}<Unreachable onretry={ctrl.retry} />{/if}

{#if ctrl.data}
	{@const competition = ctrl.data.competition}
	<main class="wrap page-body" style:--competition-bar-height={toolbarHeight + 'px'}>
		<header class="toolbar" bind:offsetHeight={toolbarHeight}>
			<PageHead
				title={competition.name}
				back={{ href: pagePath('/tournaments'), label: t('your_competitions_f7d095') }}
				intro={[dates(competition), competition.venue].filter(Boolean).join(', ')}
			>
				{#snippet status()}
					{#if ctrl.signedIn}
						{#if competition.published}
							<a
								class="public"
								href={`${organizer.base}${pagePath('/live/' + competition.slug)}`}
								target={organizer.base && '_blank'}
							>
								<Badge tone={competition.test ? 'neutral' : 'good'}
									><span>{t('published_2ef42e')}</span>{#if competition.test}
										· {t('comp_status_test')}{/if} <span aria-hidden="true">↗</span></Badge
								>
							</a>
						{:else}
							<Badge>{t('not_published_c65200')}</Badge>
						{/if}
					{/if}
				{/snippet}
				{#snippet actions()}
					{#if ctrl.ready && ctrl.data}
						<ScanCheckIn
							log={ctrl.log}
							events={ctrl.data.events}
							aliases={ctrl.data.aliases}
							set={(changes) => ctrl.session.write(changes)}
							unsaved={ctrl.session.unsaved}
						/>
					{/if}
				{/snippet}
			</PageHead>

			<nav class="browse-tabs" aria-label={t('on_this_page_b5658f')}>
				{#each ctrl.tabs as item (item.id)}
					<a
						href="#{item.id}"
						use:revealTab={ctrl.tab === item.id}
						aria-current={ctrl.tab === item.id ? 'page' : undefined}
						onclick={(event) => {
							event.preventDefault();
							conflictView = false;
							ctrl.openTab(item.id);
						}}
					>
						<span data-tab-label={item.label}>{item.label}</span>
					</a>
				{/each}
			</nav>
		</header>
		{#if !ctrl.createdIds.size && ctrl.done && ctrl.done in ctrl.doneLabels && !ctrl.form}
			<p class="note" role="status">{ctrl.doneLabels[ctrl.done]}</p>
		{/if}
		{#if ctrl.form?.problem && ctrl.form.action !== 'add'}<p class="error" role="alert">
				{say(ctrl.form.problem)}
			</p>{/if}

		{#if ctrl.tab === 'events'}
			<div class="columns">
				<section class="work-section events" id="events" aria-labelledby="events-title">
					<CompetitionEvents {schedule} {review} {ctrl} {tasks} {competition} />
					<svelte:element this={live ? 'details' : 'div'} id="add-event"
						>{#if live}<summary>{t('add_an_event_e72b77')}</summary
							>{/if}{#key id + ':' + ctrl.creation}<AddEvent
								problem={ctrl.form?.action === 'add' ? ctrl.form.problem : undefined}
								competitionId={id}
								events={ctrl.data.events}
								desktop={organizer.desktop.available}
								categories={ctrl.data.categories}
								country={ctrl.data.competition.country}
								scope={ctrl.data.competition.scope}
								onsubmit={async (event) => {
									await ctrl.act('add')(event);
									return ctrl.createdIds.size;
								}}
							/>{/key}</svelte:element
					>
				</section>

				<aside class="management">
					{#if (!organizer.desktop.available || showAccount) && !ctrl.signedIn && organizer.lan?.()?.mode !== 'client'}
						<!-- On this device alone until someone signs in: other people come with an account. -->
						<section class="work-section" id="account" aria-labelledby="account-title">
							<h2 class="work-name" id="account-title">{t('local_only')}</h2>
							<p class="work-meta">{t('local_competition_help')}</p>
							{#if organizer.signIn}
								<button class="button quiet small" onclick={organizer.signIn}
									>{t('local_sign_in')}</button
								>
							{:else}
								<a class="button quiet small" href={pagePath('/sign-in?next=/tournaments')}
									>{t('local_sign_in')}</a
								>
							{/if}
						</section>
					{:else if ctrl.signedIn}
						<CompetitionVisibility
							events={ctrl.data.events}
							session={ctrl.session}
							{competition}
							dateLine={[dates(competition), competition.venue].filter(Boolean).join(' · ')}
							onPublish={ctrl.act('publish')}
						/>
					{/if}
				</aside>
			</div>
		{:else if ctrl.tab === 'entries' && ctrl.showEntries}
			<div>
				<EntrySettings
					{id}
					slug={competition.slug}
					name={competition.name}
					dateLine={[dates(competition), competition.venue].filter(Boolean).join(' · ')}
					starts={competition.starts}
					published={competition.published}
					onOpenLive={() => {
						ctrl.openTab('events');
						window.history.replaceState(window.history.state, '', '#visibility');
					}}
				/>
			</div>
		{:else if ctrl.tab === 'entries' && ctrl.showEntriesPreview}
			<div>
				<EntrySettingsPreview competitionId={id} />
			</div>
		{:else if ctrl.tab === 'registrations' && ctrl.showEntries}
			<RegistrationsPanel
				starts={competition.starts}
				{id}
				published={competition.published}
				slug={competition.slug}
				name={competition.name}
				dateLine={[dates(competition), competition.venue].filter(Boolean).join(' · ')}
				onOpenEntries={() => ctrl.openTab('entries')}
			/>
		{:else if ctrl.tab === 'staff' && (!ctrl.signedIn || organizer.lan?.()?.mode === 'client')}
			<RefereeRoster
				{fencerClubs}
				inline
				competitionId={id}
				country={competition.country}
				settled={ctrl.rosterReady}
				people={ctrl.data.referees
					.filter((person) => !person.desk && person.name)
					.map((person) => ({
						...person,
						label: person.name,
						club: person.club ?? '',
						here: true
					}))}
			/>
		{:else if ctrl.tab === 'staff'}
			<StaffHandoff data={ctrl.data} session={ctrl.session} {join} />
			<CompetitionStaff
				{fencerClubs}
				settled={ctrl.rosterReady}
				{competition}
				organisers={ctrl.data.organisers}
				referees={ctrl.data.referees}
				events={ctrl.data.events}
				log={ctrl.log}
				inviting={ctrl.form?.inviting ?? ''}
				refereeing={ctrl.form?.refereeing ?? ''}
				act={ctrl.act}
			/>
		{:else if ctrl.tab === 'timetable'}
			<CompetitionTimetable {conflictView} {rows} {schedule} {competition} />
		{:else if ctrl.tab === 'settings'}
			<CompetitionSettings
				data={ctrl.data}
				venues={ctrl.venues}
				changing={ctrl.form?.changing}
				act={ctrl.act}
			/>
		{/if}

		<!-- Kept mounted on desktop so LocalServer's LAN metadata sync stays live across tabs. -->
		{#if ctrl.hasLocalServer || ctrl.tab === 'venue'}
			<div class="tab-stack" hidden={ctrl.tab !== 'venue'}>
				{#if ctrl.tab === 'venue'}
					{#if !ctrl.signedIn && ctrl.hasLocalServer}<StaffHandoff
							data={ctrl.data}
							session={ctrl.session}
							{join}
						/>{/if}
					<CompetitionVenue {competition} venues={ctrl.venues} act={ctrl.act} />
					{#if organizer.desktop.available}
						<VenueStatus
							{competition}
							session={ctrl.session}
							open={async (tab, id) => {
								ctrl.openTab(tab);
								await tick();
								const el = document.getElementById(id);
								if (el) {
									el.tabIndex = -1;
									el.focus({ preventScroll: true });
									el.scrollIntoView({ block: 'start' });
								}
							}}
						/>
					{/if}
				{/if}

				{#if ctrl.hasLocalServer}
					<LocalServer
						bind:this={server}
						{competition}
						events={ctrl.data.events}
						organisers={ctrl.data.organisers}
						referees={ctrl.data.referees}
						screens={ctrl.venues.find((v) => v.id === competition.place)?.screens ?? []}
					/>
				{/if}
			</div>
		{/if}
	</main>
{/if}

<style>
	#account h2 {
		margin-bottom: var(--space-1);
	}

	#add-event {
		scroll-margin-block-start: 10rem;
	}
	details#add-event :global(.add-event:not(.multiple) .panel-head h3) {
		display: none;
	}
	.columns:has(.management:empty),
	.columns:has(:global(.add-event.multiple)) {
		grid-template-columns: minmax(0, 1fr);
	}
	.note,
	.error {
		max-width: none;
	}
	/* The toolbar already supplies the gap before the active panel. */
	.toolbar + :global(.work-section) {
		margin-block-start: 0;
	}
	.columns,
	.management,
	.tab-stack {
		display: grid;
		gap: var(--space-3);
		align-items: start;
	}
	.tab-stack[hidden] {
		display: none;
	}
	@media (min-width: 60rem) {
		.columns {
			grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
		}
	}
	h2 {
		margin: 0 0 var(--space-2);
	}
	.public {
		text-decoration: none;
	}
	.public:hover {
		text-decoration: underline;
	}
	.toolbar :global(.screen-head) {
		margin-bottom: 0;
	}
	.events {
		container-type: inline-size;
		min-width: 0;
	}
	.management p {
		margin-block: var(--space-2);
	}
</style>
