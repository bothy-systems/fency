<script lang="ts">
	import { ActionMenu, WeaponIcon } from '@fency/design/ui';
	import { isSeatedCategory, isSparringFormat, isTeamEvent } from '@fency/rules/events';
	import type { UsfaResultsOutput } from '@fency/rules/export';
	import { usfaResultsFilename } from '@fency/rules/usfa';
	import { tick } from 'svelte';
	import type { CompetitionController } from './controllers/competition.svelte.ts';
	import { competitionReadiness } from './competition-readiness.ts';
	import { taskHash, type Readiness } from './event/readiness.ts';
	import { buildCompetitionUsfaResults } from './event/team-export.ts';
	import UsfaResultsNotice from './event/UsfaResultsNotice.svelte';
	import { useOrganizer, type Competition, type CompetitionProgress } from './organizer.ts';
	const organizer = useOrganizer();
	import { progressLine } from './competition-tab.ts';
	import { useI18n } from './i18n/index.ts';
	import Rename from './Rename.svelte';
	import { saveWithReceipt } from './save.ts';
	const { path: pagePath, title, t } = useI18n();
	import type { LiveSchedule } from './live-schedule.ts';
	import type { TimetableEntry } from '@fency/rules/schedule';
	let {
		schedule,
		review,
		ctrl,
		tasks,
		competition
	}: {
		schedule: LiveSchedule;
		review: (row: TimetableEntry, onlyIssues?: boolean) => void;
		ctrl: CompetitionController;
		tasks: ReadonlyMap<string, Readiness>;
		competition: Competition;
	} = $props();
	const events = $derived(ctrl.data?.events ?? []);
	const isUsa = $derived((competition.country ?? '').trim().toUpperCase() === 'USA');
	const hasFinishedUsfaEvents = $derived(
		isUsa &&
			ctrl.ready &&
			events.some(
				(e) =>
					!e.uploaded &&
					!isTeamEvent(e) &&
					!isSparringFormat(e.format) &&
					tasks.get(e.id)?.part === 'results'
			)
	);
	let usfaPending = $state.raw<UsfaResultsOutput | null>(null);
	let usfaSaved = $state('');
	async function saveUsfaResults(filename: string, output: UsfaResultsOutput) {
		const state = await saveWithReceipt(filename, 'application/xml', output.xml);
		if (state) {
			usfaSaved = t('usfa_results_exported', {
				value1: output.eventsExported,
				value2: filename
			});
		}
	}
	async function exportTournamentUsfaResults(confirmedXml?: string) {
		if (!ctrl.data) return;
		const refs = ctrl.data.referees.map((ref) => ({
			id: ref.id,
			label: ref.name || ref.email,
			nation: ref.nation,
			club: ref.club,
			licence: ref.licence,
			category: ref.category
		}));
		const output = buildCompetitionUsfaResults(ctrl.log, competition, events, refs, title);
		if (!output.eventsExported) return;
		const filename = usfaResultsFilename(competition.name, competition.starts);
		if (output.errors.length && confirmedXml !== output.xml) {
			usfaPending = output;
			return;
		}
		usfaPending = null;
		await saveUsfaResults(filename, output);
	}
	function actions(task: Readiness | undefined, slot?: TimetableEntry) {
		if (!task) return [];
		const next = {
			hash: taskHash(task),
			label: [
				task.short ?? task.say,
				task.pool && slot?.assignment?.pool !== task.pool
					? t('pool_value1_29a55d', { value1: task.pool })
					: ''
			]
				.filter(Boolean)
				.join(' · '),
			alert: false
		};
		const checks = [];
		if (task.checkSeason)
			checks.push({ hash: '#format/checks', label: t('entry_check_season'), alert: true });
		if (task.pendingReviews)
			checks.push({
				hash: '#entries/review',
				label: t('entry_checks') + ' · ' + t('ref_review') + ' (' + task.pendingReviews + ')',
				alert: true
			});
		return task.target === 'draw' ? [...checks, next] : [next, ...checks];
	}
	const groups = $derived(competitionReadiness(events, tasks, schedule));
	const howFar = (progress: CompetitionProgress) => progressLine(t, progress);
	let filter = $state<keyof typeof groups>('all');
	let editing = $state('');
	const options = $derived(
		(
			[
				{ key: 'all', label: t('fency_overview_filter_all') },
				{ key: 'attention', label: t('ux_attention') },
				{ key: 'draw', label: t('overview_ready_draw') },
				{ key: 'running', label: t('in_progress_c1f88e') },
				{ key: 'finished', label: t('progress_over') }
			] as const
		)
			.map((option) => ({ ...option, count: groups[option.key].length }))
			.filter(
				(option) =>
					option.key === 'all' ||
					(option.key === 'attention' &&
						groups.attention.some((event, i) => event.id !== events[i]?.id)) ||
					(option.count && option.count < events.length)
			)
	);
	$effect(() => {
		if (!options.some((option) => option.key === filter) || ctrl.form?.removing) filter = 'all';
	});
	$effect(() => {
		if (ctrl.createdIds.size) filter = 'all';
	});
	const visible = $derived(groups[filter]);
	function revealCreated(node: HTMLElement) {
		if (organizer.desktop.available && !ctrl.form?.problem)
			node.scrollIntoView({ block: 'nearest' });
	}
</script>

<div class="events-head">
	<h2 id="events-title" class="tab-heading">
		{t('events_8d14f6')}
		{#if options.length === 1}<span class="hint">({events.length})</span>{/if}
	</h2>
	{#if ctrl.createdIds.size > 1}<span class="confirmation" role="status" use:revealCreated>
			{t('events_added_count', { count: ctrl.createdIds.size })}
		</span>{/if}
	{#if hasFinishedUsfaEvents}
		<button type="button" class="button quiet" onclick={() => exportTournamentUsfaResults()}>
			{t('usfa_results_tournament_button')}
		</button>
	{/if}
</div>
{#if usfaSaved}<p class="hint" aria-live="polite">{usfaSaved}</p>{/if}
{#if usfaPending}
	<UsfaResultsNotice
		issues={usfaPending.errors}
		showEvent
		onDownloadAnyway={() => {
			if (!usfaPending) return;
			const output = usfaPending;
			usfaPending = null;
			void exportTournamentUsfaResults(output.xml);
		}}
		onDismiss={() => (usfaPending = null)}
	/>
{/if}
{#if options.length > 1}<div class="views" role="group" aria-labelledby="events-title">
		{#each options as option (option.key)}
			<button
				type="button"
				class:attention={option.key === 'attention'}
				aria-pressed={filter === option.key}
				onclick={() => (filter = option.key)}>{option.label} <span>{option.count}</span></button
			>
		{/each}
	</div>{/if}
{#if events.length}
	<ul>
		{#each visible as event (event.id)}
			{@const task = tasks.get(event.id)}
			{@const url = pagePath('/competitions/' + competition.id + '/events/' + event.id)}
			{@const confirming = ctrl.form?.removing === event.id}
			{@const flag = schedule.events.get(event.id)}
			{@const slot = flag?.row ?? (schedule.next?.eventId === event.id ? schedule.next : undefined)}
			{@const context =
				title(event) + (isTeamEvent(event) ? ' · ' + t('event_format_team_badge') : '')}
			{@const [primary, ...secondary] = actions(task, slot)}
			<li
				class:created={ctrl.createdIds.has(event.id)}
				class:urgent={task?.attention}
				class:watch={!!flag || !!task?.pendingReviews || task?.checkSeason}
			>
				<div class="event-info">
					<span class="event-title-row">
						<WeaponIcon weapon={event.weapon} size={16} />
						<span class="event-name"
							>{#if event.uploaded}<strong class="work-title">{title(event)}</strong>{:else}<a
									href={url}><strong class="work-title">{title(event)}</strong></a
								>{/if}
							{#if ctrl.createdIds.size === 1 && ctrl.createdIds.has(event.id)}
								<span class="confirmation sr-only" role="status" use:revealCreated
									>{t('added_aa4a51')}</span
								>
							{/if}
							{#if isTeamEvent(event) && !/\bteam\b/i.test(event.category)}<span class="mode-tag"
									>{t('event_format_team_badge')}</span
								>{/if}
							{#if isSparringFormat(event.format)}<span class="mode-tag"
									>{t('event_format_sparring')}</span
								>{/if}
							{#if event.mode === 'seated' && !isSeatedCategory(event.category)}<span
									class="mode-tag">{t('event_mode_seated')}</span
								>{/if}</span
						>
					</span>
					{#if slot}
						<button
							class="link-button slot"
							class:alert={!!flag}
							onclick={() => review(slot, !!flag)}
						>
							{[
								slot === schedule.next ? t('desk_next_start') : '',
								(slot.date === schedule.today ? '' : slot.date + ' ') + slot.time,
								slot.label,
								slot.piste && !flag?.includesPiste
									? t('timetable_col_piste') + ' ' + slot.piste
									: '',
								flag?.reason
							]
								.filter(Boolean)
								.join(' · ')} →
						</button>
					{/if}
				</div>
				{#if event.uploaded}<small>{t('results_uploaded_df621e')}</small>
				{:else if primary}<div class="actions">
						<a class="task work-action" class:alert={primary.alert} href={url + primary.hash}
							><span
								>{primary.label}{#if primary.alert}<span class="sr-only">
										· {context}</span
									>{/if}</span
							><span class="forward-arrow" aria-hidden="true">→</span></a
						>
						{#each secondary as action (action.hash)}
							<a class="slot work-meta" class:alert={action.alert} href={url + action.hash}
								>{action.label}<span class="sr-only"> · {context}</span><span
									class="forward-arrow"
									aria-hidden="true">→</span
								></a
							>
						{/each}
					</div>{:else}<small>{event.progress ? howFar(event.progress) : ''}</small>{/if}
				<ActionMenu compact align="end" label={t('ux_more') + ' · ' + title(event)}>
					{#if !event.uploaded}<button
							type="button"
							onclick={async () => {
								ctrl.cancelRemoval();
								editing = event.id;
								await tick();
								document.getElementById('category-' + event.id)?.focus();
							}}>{t('event_rename')}</button
						>{/if}
					{#if !confirming}<form onsubmit={ctrl.act('remove')}>
							<input type="hidden" name="id" value={event.id} />
							<button
								class="danger"
								aria-label={t('remove_value1_0ab4d0', { value1: title(event) })}
								>{t('remove_c3812f')}</button
							>
						</form>{/if}
				</ActionMenu>
				{#if confirming}
					<form class="edit" onsubmit={ctrl.act('remove')}>
						<input type="hidden" name="id" value={event.id} />
						<label class="check"
							><input type="checkbox" name="sure" value="yes" required /><span role="alert"
								>{t('this_event_has_2f2074')}</span
							></label
						>
						<button
							class="link-button"
							aria-label={t('remove_value1_0ab4d0', { value1: title(event) })}
							>{t('yes_remove_it_1ca134')}</button
						>
						<button type="button" class="link-button" onclick={() => ctrl.cancelRemoval()}
							>{t('warn_edit_cancel')}</button
						>
					</form>
				{:else if editing === event.id}
					<div class="edit">
						<Rename
							{event}
							send={async (e) => {
								await ctrl.act('rename')(e);
								if (!ctrl.form?.problem) editing = '';
							}}
							cancel={() => (editing = '')}
						/>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.events-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.events-head :global(.tab-heading) {
		margin-bottom: 0;
	}
	.slot {
		display: block;
		font-size: var(--text-sm);
		text-align: start;
		font-variant-numeric: tabular-nums;
		text-decoration: none;
		margin-inline-start: calc(var(--space-2) * 2 + 16px);
		margin-top: var(--space-1);
		font-weight: 400;
	}
	.actions .slot {
		margin: 0;
		min-height: var(--target);
		display: flex;
		gap: var(--space-1);
		align-items: center;
	}
	.slot.alert {
		color: var(--sun-ink);
	}
	.slot:hover {
		text-decoration: underline;
	}
	li.watch {
		box-shadow: inset 3px 0 var(--sun-ink);
	}
	.mode-tag {
		color: var(--ink-soft);
		font-size: var(--text-xs);
		font-weight: 600;
	}
	ul {
		margin: 0 0 var(--space-3);
		padding: 0;
		list-style: none;
	}

	.views {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);

		margin-bottom: var(--space-2);
	}
	.views button {
		background: none;
		color: var(--ink-soft);
		border: none;
		border-bottom: 3px solid transparent;
		min-height: var(--target);
		font: inherit;
		font-size: var(--text-sm);
		cursor: pointer;
		padding: 0;
	}
	.views button:hover {
		color: var(--accent);
	}
	.views button[aria-pressed='true'] {
		color: var(--ink);
		border-bottom-color: currentColor;
		font-weight: 700;
	}
	.views .attention {
		color: var(--sun-ink);
	}
	.views span {
		margin-inline-start: 0.25em;
		font-weight: 400;
		font-variant-numeric: tabular-nums;
	}
	ul {
		border-top: 1px solid var(--rule);
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--space-1) var(--space-3);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	.confirmation {
		margin-inline-end: auto;
		color: var(--accent);
		scroll-margin-top: 12rem;
	}
	@media (prefers-reduced-motion: no-preference) {
		li.created:not(.urgent),
		li.created.urgent .event-title-row {
			animation: highlight 3s ease-out;
		}
	}
	@keyframes highlight {
		0%,
		40% {
			background-color: var(--accent-soft);
		}
		100% {
			background-color: transparent;
		}
	}
	li.urgent {
		background: var(--sun-soft);
		box-shadow: inset 3px 0 var(--sun-ink);
	}
	.event-title-row {
		display: grid;
		grid-template-columns: 16px minmax(0, 1fr);
		align-items: center;
		column-gap: var(--space-2);
		min-height: var(--target);
		padding-inline-start: var(--space-2);
	}
	.event-name {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-1);
		line-height: 1.25;
	}
	.event-title-row a {
		color: var(--ink);
		text-decoration: none;
	}
	.event-title-row a:hover,
	.task:hover span:first-child {
		text-decoration: underline;
	}
	.task {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		text-decoration: none;
		min-height: var(--target);
	}
	.urgent .task,
	.task.alert {
		color: var(--sun-ink);
		font-weight: 700;
	}
	li small {
		min-height: var(--target);
		display: flex;
		align-items: center;
		color: var(--ink-soft);
	}
	.edit {
		grid-column: 1/-1;
		padding: var(--space-2);
	}
	.edit button + button {
		margin-inline-start: var(--space-3);
	}
	@container (max-width:28rem) {
		li {
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 0 var(--space-1);
		}
		li :global(.action-menu) {
			grid-column: 2;
			grid-row: 1;
		}
		.actions,
		li small {
			grid-column: 1/-1;
			padding-inline: calc(var(--space-2) * 2 + 16px) var(--space-2);
		}
	}
</style>
