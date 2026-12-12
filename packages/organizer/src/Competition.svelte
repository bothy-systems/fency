<script lang="ts">
	// A competition, for its organisers: /competitions/[id]. Split into real, hash-backed tabs
	// (Events, Online entries, Registrations, Staff, Venue, Settings) so each concern stays focused
	// and balanced.
	import { isSeatedCategory, isSparringFormat, isTeamEvent } from '@fency/rules/events';
	import { readiness } from './event/readiness.ts';
	import VenueStatus from './VenueStatus.svelte';
	import { tick } from 'svelte';
	import { buildTimetable } from '@fency/rules/schedule';
	import AddEvent from './AddEvent.svelte';
	import { keepCompetitionTab, progressLine, revealAddEvent } from './competition-tab.ts';
	import CompetitionSettings from './CompetitionSettings.svelte';
	import StaffHandoff from './StaffHandoff.svelte';
	import CompetitionStaff from './CompetitionStaff.svelte';
	import CompetitionTimetable from './CompetitionTimetable.svelte';
	import CompetitionVenue from './CompetitionVenue.svelte';
	import CompetitionVisibility from './CompetitionVisibility.svelte';
	import { createCompetitionController } from './controllers/competition.svelte.ts';
	import EntrySettings from './EntrySettings.svelte';
	import EntrySettingsPreview from './EntrySettingsPreview.svelte';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, title, dates, t } = useI18n();
	import LocalServer from './LocalServer.svelte';
	import { useOrganizer, type CompetitionProgress } from './organizer.ts';
	import RegistrationsPanel from './RegistrationsPanel.svelte';
	import Rename from './Rename.svelte';
	import Unreachable from './Unreachable.svelte';

	let { id }: { id: string } = $props();
	const organizer = useOrganizer();
	const ctrl = createCompetitionController(() => id, organizer);
	let attentionOnly = $state(false);
	const tasks = $derived.by(() => {
		const map = new Map<string, ReturnType<typeof readiness>>();
		if (ctrl.tab === 'events' && ctrl.ready)
			for (const e of ctrl.data?.events ?? [])
				if (!e.uploaded) map.set(e.id, readiness(ctrl.log, e.id, isSparringFormat(e.format), t));
		return map;
	});
	const upcoming = $derived(
		ctrl.ready && ctrl.tab === 'events' && ctrl.data
			? buildTimetable(
					ctrl.log,
					ctrl.data.events.map((e) => ({ ...e, name: title(e) })),
					{ defaultDate: ctrl.data.competition.starts }
				).filter((row) => !row.done && row.time)
			: []
	);
	const overlaps = $derived.by(() => {
		const slots = new Set<string>();
		return upcoming.filter((row) => {
			if (!row.piste) return false;
			const slot = JSON.stringify([row.date, row.time, row.piste]);
			if (slots.has(slot)) return true;
			slots.add(slot);
			return false;
		});
	});
	let showAccount = $state(false);
	function revealForm() {
		showAccount = window.location.hash === '#account';
		revealAddEvent();
	}
	$effect(() => {
		if (ctrl.tab === 'events' && ctrl.data && ctrl.ready) revealForm();
	});
	function revealCreated(node: HTMLElement) {
		if (organizer.desktop.available) node.scrollIntoView({ block: 'nearest' });
	}
	const live = $derived(
		[...tasks.values()].some((x) => x.progress || x.target === 'score' || x.part === 'results')
	);
	const attention = $derived([...tasks.values()].filter((x) => x.attention).length);
	const howFar = (progress: CompetitionProgress) => progressLine(t, progress);

	$effect(() => ctrl.syncInitialTab());
	$effect(() => ctrl.connectCompetition());
	$effect(() => ctrl.connectVenues());
	$effect(() => ctrl.connectLogIfNeeded());
	let server = $state<LocalServer>();
	function join(ref?: string) {
		ctrl.openTab('venue');
		void server?.showJoin(ref);
	}
</script>

<svelte:head
	><title>{t('value1_fencyevents_8ca481', { value1: ctrl.data?.competition.name ?? '' })}</title
	></svelte:head
>
<svelte:document onsubmit={(submitted) => keepCompetitionTab(submitted, id, ctrl.tab)} />
<svelte:window
	onhashchange={() => {
		ctrl.onHash();
		if (ctrl.ready) revealForm();
	}}
/>

{#if ctrl.failed && !ctrl.data}<Unreachable onretry={ctrl.retry} />{/if}

{#if ctrl.data}
	{@const competition = ctrl.data.competition}
	<main class="wrap page-body">
		<header class="toolbar">
			<h1>{competition.name}</h1>
			<div class="meta-bar">
				<p class="intro">
					{dates(competition)}{#if competition.venue}, {competition.venue}{/if}
				</p>
				{#if ctrl.signedIn}
					<div class="status-meta">
						{#if competition.published}
							<a
								class="pill"
								class:live={!competition.test}
								href={`${organizer.base}${pagePath('/live/' + competition.slug)}`}
								target={organizer.base && '_blank'}
							>
								{competition.test ? t('comp_status_test') : t('published_2ef42e')} ↗
							</a>
						{:else}
							<span class="pill">{t('not_published_c65200')}</span>
						{/if}
					</div>
				{/if}
			</div>

			<nav class="browse-tabs" aria-label={t('on_this_page_b5658f')}>
				{#each ctrl.tabs as item (item.id)}
					<a
						href="#{item.id}"
						aria-current={ctrl.tab === item.id ? 'page' : undefined}
						onclick={(event) => {
							event.preventDefault();
							ctrl.openTab(item.id);
						}}
					>
						{item.label}
					</a>
				{/each}
			</nav>
		</header>
		{#if ctrl.tab === 'events' && (ctrl.done === 'added' || ctrl.form?.problem) && ctrl.createdEvents.length}
			<div class="note created" role="status" use:revealCreated>
				<strong>{t('added_aa4a51')}</strong>
				{#each ctrl.createdEvents as added (added.id)}
					{@const detail = [
						isTeamEvent(added)
							? t('event_format_team_badge')
							: isSparringFormat(added.format)
								? t('event_format_sparring')
								: '',
						added.mode === 'seated' ? t('event_mode_seated') : ''
					]
						.filter(Boolean)
						.join(' · ')}
					<div>
						<span id={'created-' + added.id}>{title(added)}</span>
						{#if detail}<span class="created-detail">{detail}</span>{/if}
						{#if !added.uploaded}<a
								aria-describedby={'created-' + added.id}
								href={pagePath('/competitions/' + competition.id + '/events/' + added.id)}
								>{t('venue_screen_open')}</a
							>{/if}
					</div>
				{/each}
			</div>
		{:else if ctrl.done && ctrl.done in ctrl.doneLabels && !ctrl.form}
			<p class="note" role="status">{ctrl.doneLabels[ctrl.done]}</p>
		{/if}
		{#if ctrl.form?.problem}<p class="error" role="alert">{say(ctrl.form.problem)}</p>{/if}

		{#if ctrl.tab === 'events'}
			{#if upcoming[0]}<p>
					<a href="#timetable"
						>{t('timetable_title')} · {upcoming[0].date}
						{upcoming[0].time} · {upcoming[0].eventName} · {upcoming[0].piste}</a
					>
					{#if overlaps.length}<strong class="error"
							>{t('ux_attention')} · {overlaps
								.map((r) => r.time + ' ' + r.piste)
								.join(', ')}</strong
						>{/if}
				</p>{/if}
			<div class="columns">
				<section class="work-section events" id="events" aria-labelledby="events-title">
					<h2 id="events-title">
						{t('events_8d14f6')} <span class="hint">({ctrl.data.events.length})</span>
					</h2>
					{#if ctrl.data.events.length}
						{#if attention && ctrl.data.events.length > 1}<label class="check"
								><input type="checkbox" bind:checked={attentionOnly} />{t('ux_attention')} ({attention})</label
							>{/if}
						<ul>
							{#each ctrl.data.events.filter((e) => !attentionOnly || !attention || tasks.get(e.id)?.attention) as event (event.id)}
								{@const task = tasks.get(event.id)}
								<li class:confirming={ctrl.form?.removing === event.id}>
									{#if event.uploaded}
										<!-- Run in other software: it has its results, and nothing to do here. -->
										<span>
											<span class="event-title-row">
												<strong>{title(event)}</strong>
												{#if isTeamEvent(event) && !/\bteam\b/i.test(event.category)}<span
														class="mode-tag">{t('event_format_team_badge')}</span
													>{/if}
												{#if isSparringFormat(event.format)}<span class="mode-tag"
														>{t('event_format_sparring')}</span
													>{/if}
												{#if event.mode === 'seated' && !isSeatedCategory(event.category)}<span
														class="mode-tag">{t('event_mode_seated')}</span
													>{/if}
											</span>
											<small>{t('results_uploaded_df621e')}</small>
										</span>
									{:else}
										<span>
											<span class="event-title-row">
												<a
													href={pagePath('/competitions/' + competition.id + '/events/' + event.id)}
													><strong>{title(event)}</strong></a
												>
												{#if isTeamEvent(event) && !/\bteam\b/i.test(event.category)}<span
														class="mode-tag">{t('event_format_team_badge')}</span
													>{/if}
												{#if isSparringFormat(event.format)}<span class="mode-tag"
														>{t('event_format_sparring')}</span
													>{/if}
												{#if event.mode === 'seated' && !isSeatedCategory(event.category)}<span
														class="mode-tag">{t('event_mode_seated')}</span
													>{/if}
											</span>
											{#if task}
												<a
													class="task"
													class:attention={task.attention}
													href={pagePath(
														'/competitions/' + competition.id + '/events/' + event.id
													) +
														'#' +
														task.part}
													>{task.say}{#if task.pool}
														· {t('pool_value1_29a55d', { value1: task.pool })}{/if} →</a
												>
												{#if task.progress}<progress
														aria-label={task.say}
														max={task.progress.bouts}
														value={task.progress.fenced}
													></progress>{/if}
											{:else if event.progress}<small>{howFar(event.progress)}</small>{/if}
											<Rename {event} send={ctrl.act('rename')} />
										</span>
									{/if}
									<form onsubmit={ctrl.act('remove')}>
										<input type="hidden" name="id" value={event.id} />
										{#if ctrl.form?.removing === event.id}
											<label class="sure">
												<input type="checkbox" name="sure" value="yes" required />
												<span role="alert">{t('this_event_has_2f2074')}</span>
											</label>
										{/if}
										<button
											class="link-button"
											aria-label={t('remove_value1_0ab4d0', { value1: title(event) })}
										>
											{ctrl.form?.removing === event.id
												? t('yes_remove_it_1ca134')
												: t('remove_c3812f')}
										</button>
									</form>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="empty">{t('no_events_yet_d091b9')}</p>
					{/if}

					<svelte:element this={live ? 'details' : 'div'} id="add-event"
						>{#if live}<summary>{t('add_an_event_e72b77')}</summary
							>{/if}{#key id + ':' + ctrl.creation}<AddEvent
								competitionId={id}
								events={ctrl.data.events}
								desktop={organizer.desktop.available}
								categories={ctrl.data.categories}
								country={ctrl.data.competition.country}
								scope={ctrl.data.competition.scope}
								onsubmit={ctrl.act('add')}
							/>{/key}</svelte:element
					>
				</section>

				<aside class="management">
					{#if (!organizer.desktop.available || showAccount) && !ctrl.signedIn && organizer.lan?.()?.mode !== 'client'}
						<!-- On this device alone until someone signs in: other people come with an account. -->
						<section class="work-section" id="account" aria-labelledby="account-title">
							<h2 id="account-title">{t('local_only')}</h2>
							<p>{t('local_competition_help')}</p>
							{#if organizer.signIn}
								<button class="button" onclick={organizer.signIn}>{t('local_sign_in')}</button>
							{:else}
								<a class="button" href={pagePath('/sign-in?next=/competitions')}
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
			<div class="wide-form">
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
			<div class="wide-form">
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
		{:else if ctrl.tab === 'staff' && ctrl.signedIn}
			<StaffHandoff data={ctrl.data} session={ctrl.session} {join} />
			<CompetitionStaff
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
			<CompetitionTimetable log={ctrl.log} {competition} events={ctrl.data.events} />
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
			<div class="tab-stack venue-stack" hidden={ctrl.tab !== 'venue'}>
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
	.events:has(:global(.add-event.multiple)) .empty {
		display: none;
	}
	.created {
		margin-bottom: var(--space-3);
		scroll-margin-top: 12rem;
		display: grid;
		gap: var(--space-1) var(--space-3);
		grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr) auto;
		align-items: baseline;
		container-type: inline-size;
	}
	.created > div {
		display: grid;
		grid-template-columns: subgrid;
		grid-column: 2/-1;
		align-items: baseline;
		overflow-wrap: anywhere;
	}
	.created-detail {
		font-size: var(--text-sm);
		font-weight: 400;
	}
	.created a {
		grid-column: -2/-1;
		grid-row: 1;
		justify-self: end;
	}
	@container (max-width: 34rem) {
		.created > div {
			grid-column: 1/-1;
			grid-template-columns: minmax(0, 1fr) auto;
			column-gap: var(--space-2);
		}
		.created-detail {
			grid-column: 1;
		}
	}
	.task {
		display: block;
		font-size: var(--text-sm);
		margin-block: 0.35rem;
	}
	.task.attention {
		color: var(--sun-ink);
		background: var(--sun-soft);
		padding: 0.25rem 0.5rem;
	}
	.events progress {
		display: block;
		height: 0.35rem;
		width: min(20rem, 100%);
		accent-color: var(--accent);
		margin-bottom: 0.5rem;
	}

	.note,
	.error {
		max-width: none;
	}
	.meta-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-1) var(--space-3);
	}
	.intro {
		margin: 0;
		color: var(--ink-soft);
	}
	.status-meta {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-sm);
	}
	.pill,
	.mode-tag {
		display: inline-flex;
		align-items: center;
		padding: 0.15rem 0.55rem;
		border: 0;
		border-radius: var(--radius-xs);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
		background: var(--surface);
		text-decoration: none;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.mode-tag {
		padding-inline: 0.5rem;
		line-height: 1.2;
	}
	.pill.live {
		color: var(--good);
		background: var(--mint-soft);
	}
	a.pill:hover {
		background: var(--hover);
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
	.wide-form {
		max-width: 58rem;
	}
	.venue-stack {
		max-width: 56rem;
	}
	h2 {
		margin: 0 0 var(--space-2);
	}
	ul {
		margin: 0 0 var(--space-3);
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
	}
	li > :first-child {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	li form {
		flex-shrink: 0;
	}
	li.confirming {
		flex-direction: column;
		align-items: stretch;
	}
	li .link-button {
		font-size: var(--text-sm);
		font-weight: 400;
		color: var(--ink-soft);
	}
	li small {
		display: block;
		color: var(--ink-soft);
	}
	.event-title-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}
	.events .event-title-row > a {
		font-size: var(--text-lg);
	}
	.management p {
		margin-block: var(--space-2);
	}
	.sure {
		margin-bottom: var(--space-3);
	}
</style>
