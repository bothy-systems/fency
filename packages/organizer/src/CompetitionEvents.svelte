<script lang="ts">
	import { ActionMenu, WeaponIcon } from '@fency/design/ui';
	import { isSeatedCategory, isSparringFormat, isTeamEvent } from '@fency/rules/events';
	import { tick } from 'svelte';
	import type { CompetitionController } from './controllers/competition.svelte.ts';
	import { phase } from './event/event-list.ts';
	import type { Readiness } from './event/readiness.ts';
	import type { Competition, CompetitionProgress } from './organizer.ts';
	import { progressLine } from './competition-tab.ts';
	import { useI18n } from './i18n/index.ts';
	import Rename from './Rename.svelte';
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
	const attention = $derived(
		events.filter((e) => tasks.get(e.id)?.attention || schedule.events.has(e.id)).length
	);
	const howFar = (progress: CompetitionProgress) => progressLine(t, progress);
	let filter = $state('all');
	let editing = $state('');
	const options = $derived(
		[
			{ key: 'all', label: t('fency_overview_filter_all'), count: events.length },
			{ key: 'attention', label: t('ux_attention'), count: attention },
			{
				key: 'running',
				label: t('in_progress_c1f88e'),
				count: events.filter((e) => phase(tasks.get(e.id)) === 'running').length
			},
			{
				key: 'finished',
				label: t('progress_over'),
				count: events.filter((e) => e.uploaded || tasks.get(e.id)?.part === 'results').length
			}
		].filter((option) => option.key === 'all' || (option.count && option.count < events.length))
	);
	$effect(() => {
		if (!options.some((option) => option.key === filter) || ctrl.form?.removing) filter = 'all';
	});
	$effect(() => {
		if (ctrl.done === 'added') filter = 'all';
	});
	const visible = $derived(
		events.filter((e) => {
			const task = tasks.get(e.id);
			return (
				filter === 'all' ||
				(filter === 'attention'
					? task?.attention || schedule.events.has(e.id)
					: e.uploaded
						? filter === 'finished'
						: phase(task) === filter)
			);
		})
	);
</script>

<div class="events-head">
	<h2 id="events-title">
		{t('events_8d14f6')}
		{#if options.length === 1}<span class="hint">({events.length})</span>{/if}
	</h2>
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
</div>
{#if events.length}
	<ul>
		{#each visible as event (event.id)}
			{@const task = tasks.get(event.id)}
			{@const url = pagePath('/competitions/' + competition.id + '/events/' + event.id)}
			{@const confirming = ctrl.form?.removing === event.id}
			{@const flag = schedule.events.get(event.id)}
			{@const slot = flag?.row ?? (schedule.next?.eventId === event.id ? schedule.next : undefined)}
			<li class:urgent={task?.attention} class:watch={!!flag}>
				<div class="event-info">
					<span class="event-title-row">
						<WeaponIcon weapon={event.weapon} size={16} />
						{#if event.uploaded}<strong>{title(event)}</strong>{:else}<a href={url}
								><strong>{title(event)}</strong></a
							>{/if}
						{#if isTeamEvent(event) && !/\bteam\b/i.test(event.category)}<span class="mode-tag"
								>{t('event_format_team_badge')}</span
							>{/if}
						{#if isSparringFormat(event.format)}<span class="mode-tag"
								>{t('event_format_sparring')}</span
							>{/if}
						{#if event.mode === 'seated' && !isSeatedCategory(event.category)}<span class="mode-tag"
								>{t('event_mode_seated')}</span
							>{/if}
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
				{:else if task}
					<a class="task" href={url + '#' + task.part}>
						<span
							>{task.short ?? task.say}{#if task.pool && slot?.assignment?.pool !== task.pool}
								· {t('pool_value1_29a55d', { value1: task.pool })}{/if}</span
						><span aria-hidden="true">→</span>
					</a>
				{:else}<small>{event.progress ? howFar(event.progress) : ''}</small>{/if}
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
{:else}
	<p class="empty">{t('no_events_yet_d091b9')}</p>
{/if}

<style>
	.slot {
		display: block;
		font-size: var(--text-sm);
		text-align: left;
		font-variant-numeric: tabular-nums;
		text-decoration: none;
		margin-inline-start: calc(var(--space-2) * 2 + 16px);
		margin-top: var(--space-1);
		font-weight: 400;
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

	.events-head,
	.views {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
	}
	.events-head {
		justify-content: space-between;
		margin-bottom: var(--space-2);
	}
	.events-head h2 {
		margin: 0;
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
		font-variant-numeric: tabular-nums;
	}
	ul {
		border-top: 1px solid var(--rule);
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-1) var(--space-3);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	li.urgent {
		background: var(--sun-soft);
		box-shadow: inset 3px 0 var(--sun-ink);
	}
	.event-title-row,
	.task {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.event-title-row {
		padding-inline-start: var(--space-2);
		flex-wrap: wrap;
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
		justify-content: flex-start;
		text-decoration: none;
		font-size: var(--text-sm);
		min-height: var(--target);
	}
	.urgent .task {
		color: var(--sun-ink);
		font-weight: 700;
	}
	li small {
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
		.task,
		li small {
			grid-column: 1/-1;
			padding-inline: calc(var(--space-2) * 2 + 16px) var(--space-2);
		}
	}
</style>
