<script module lang="ts">
	import type { WorkingReferee } from '@fency/rules/pods';

	export type EventRef = WorkingReferee & {
		nation?: string;
		licence?: string;
		category?: string;
		weapons?: string;
	};
</script>

<script lang="ts">
	// Advance DE bout timetable (piste + clock times) and FIE neutral-nationality referee draw.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { DrawnTableau, Where } from '@fency/rules/competition';
	import type { CompetitionFormat } from '@fency/rules/events';
	import { put } from '@fency/rules/kept';
	import { drawTableReferees, parseWeapons, refereeDrawWrite } from '@fency/rules/referee-draw';
	import { randomId } from '@fency/rules/id';
	import { defaultBoutMinutes, scheduleTableau } from '@fency/rules/schedule';

	let {
		event,
		table,
		pistes,
		onaddpistes,
		refs,
		candidateIds,
		restMinutes,
		weapon,
		format,
		eventDate,
		videoFrom,
		onwrites
	}: {
		event: string;
		table: DrawnTableau;
		pistes: string[];
		onaddpistes: () => void;
		refs: EventRef[];
		candidateIds?: ReadonlySet<string>;
		restMinutes: number;
		weapon?: 'foil' | 'epee' | 'sabre';
		format?: CompetitionFormat | null;
		eventDate?: string;
		videoFrom?: number;
		onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
	} = $props();

	let scheduleStart = $state('');
	let boutMinutesDraft = $state<number | null>(null);
	const scheduleBoutMinutes = $derived(boutMinutesDraft ?? defaultBoutMinutes(weapon, format));
	let drawMessage = $state('');

	import SchedulePreview from './SchedulePreview.svelte';
	import {
		reviewSchedule,
		getReservations,
		availableOfficial,
		restIssues
	} from './schedule-review.ts';
	const reservations = getReservations();
	import { tableauBouts } from '@fency/rules/competition';
	let keep = $state(true);
	const proposals = $derived.by(() => {
		if (!scheduleStart || !pistes.length) return [];
		return scheduleTableau(table, pistes, {
			startTime: scheduleStart,
			boutMinutes: scheduleBoutMinutes,
			restMinutes,
			date: eventDate
		});
	});
	const labels = $derived(
		new Map(
			tableauBouts(table).map((b) => [
				b.place,
				[b.top?.fencer.name, b.bottom?.fencer.name].filter(Boolean).join(' / ') || b.key
			])
		)
	);
	const preview = $derived(
		reviewSchedule(
			proposals,
			tableauBouts(table),
			keep,
			scheduleBoutMinutes,
			proposals.length ? reservations() : [],
			pistes,
			eventDate
		)
	);
	const rest = $derived(
		restIssues(table, preview.changes, scheduleBoutMinutes, restMinutes, eventDate)
	);
	function scheduleAllBouts() {
		const scheduled = preview.changes;
		if (rest.length || preview.collisions.length) return;
		if (!scheduled.length) return;
		void onwrites(
			scheduled.map((w) => put('where', event, w.place, w.where)),
			false
		);
		drawMessage = t('de_schedule_done', { value1: scheduled.length });
	}

	const judgesFrom = $derived(table.judgesFrom ?? videoFrom);
	function drawRole(request: 'P' | 'V' | 'A' = 'P') {
		const pool = refs.map((ref) => ({ ...ref, weapons: parseWeapons(ref.weapons) }));
		const assigned = new Map<string, Where>();
		const available = availableOfficial(reservations(), eventDate);
		const roles: ('P' | 'V' | 'A')[] = [request];
		if (request === 'P') {
			if (videoFrom) roles.push('V');
			if (judgesFrom) roles.push('A');
		}
		const messages: string[] = [];
		const drawings: [string, unknown][] = [];
		for (const role of roles) {
			const result = drawTableReferees(table, pool, {
				candidateIds,
				weapon,
				role,
				assigned,
				available,
				onlyUnassigned: keep,
				defaultDate: eventDate,
				fromRound: role === 'V' ? videoFrom : role === 'A' ? judgesFrom : undefined,
				boutMinutes: scheduleBoutMinutes
			});
			for (const w of result.writes) assigned.set(w.place, w.where);
			if (result.audit.length)
				drawings.push(
					refereeDrawWrite(
						event,
						randomId(),
						role,
						result.submitted,
						result.audit.map((one) => ({ place: one.place, referee: one.refereeId }))
					)
				);
			const value1 = result.writes.length;
			const label =
				role === 'P'
					? ''
					: t(role === 'V' ? 'de_ref_draw_video' : 'de_ref_draw_assistants') + ' · ';
			messages.push(
				label +
					(result.conflicts.length
						? t('de_ref_draw_done_conflicts', { value1, value2: result.conflicts.length })
						: t(role === 'P' ? 'de_ref_draw_done' : 'de_ref_draw_role_done', { value1 }))
			);
			if (result.unfilled.length)
				messages.push(
					t('schedule_shortage') +
						' · ' +
						result.unfilled.map((place) => labels.get(place)).join(', ')
				);
		}
		// t.50.6: each draw stays on record, whatever then becomes of the appointments.
		if (drawings.length) void onwrites(drawings, true);
		if (assigned.size)
			void onwrites(
				[...assigned].map(([place, where]) => put('where', event, place, where)),
				false
			);
		drawMessage = messages.join(' ');
	}
</script>

<details class="schedule-setup">
	<summary>{t('de_schedule_heading')}</summary>
	<div class="schedule-fields aligned-fields dense">
		{#if pistes.length}
			<label>
				<span>{t('de_schedule_start_label')}</span>
				<input class="clock" type="time" bind:value={scheduleStart} />
			</label>
			<label>
				<span>{t('de_schedule_bout_minutes')}</span>
				<input
					class="minutes"
					type="number"
					min="5"
					max="150"
					value={scheduleBoutMinutes}
					oninput={(e) => {
						const n = Number(e.currentTarget.value);
						boutMinutesDraft = Number.isFinite(n) && n >= 5 ? n : null;
					}}
				/>
			</label>
		{:else}
			<button type="button" class="button quiet field-action" onclick={onaddpistes}
				>{t('schedule_add_pistes')}</button
			>
		{/if}
		<SchedulePreview
			{labels}
			{preview}
			bind:keep
			total={proposals.length}
			showKeep={!!refs.length}
		/>
		{#if pistes.length}{#if rest.length}<p role="alert" class="error">
					{t('de_autopilot_rest_label')} · {rest.join(', ')}
				</p>{/if}<button
				type="button"
				class="button quiet field-action"
				disabled={!preview.changes.length || !!preview.collisions.length || !!rest.length}
				onclick={scheduleAllBouts}
			>
				{t('de_schedule_apply')}
			</button>{/if}
	</div>
	{#if refs.length}
		<div class="ref-draw-row">
			<button type="button" class="button quiet" onclick={() => drawRole()}>
				{t('de_ref_draw_apply')}
			</button>
			{#if videoFrom}
				<button type="button" class="button quiet" onclick={() => drawRole('V')}>
					{t('de_ref_draw_video')}
				</button>
			{/if}
			{#if judgesFrom}<button type="button" class="button quiet" onclick={() => drawRole('A')}>
					{t('de_ref_draw_assistants')}
				</button>
			{/if}
		</div>
	{/if}
	{#if drawMessage}
		<p class="hint" role="status">{drawMessage}</p>
	{/if}
</details>

<style>
	.schedule-setup {
		padding: var(--space-2) 0;
		border-top: 1px solid var(--rule);
	}
	.schedule-setup .hint {
		margin: var(--space-1) 0 0;
	}
	.schedule-fields,
	.ref-draw-row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.schedule-fields label {
		display: grid;
		gap: 0.25rem;
		font-size: var(--text-sm);
	}
	.schedule-fields .clock,
	.schedule-fields .minutes {
		width: 5.5rem;
		font-variant-numeric: tabular-nums;
	}
</style>
