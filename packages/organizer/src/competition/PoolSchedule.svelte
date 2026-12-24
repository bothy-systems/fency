<script lang="ts">
	// Advance pool wave/flight scheduler, multi-trial wave-aware referee draw, and DT layout report.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { DrawnPools } from '@fency/rules/competition';
	import { slug, title as canonicalTitle } from '@fency/rules/events';
	import { poolLayoutReport } from '@fency/rules/export';
	import { put } from '@fency/rules/kept';
	import { drawPoolReferees, parseWeapons, refereeDrawWrite } from '@fency/rules/referee-draw';
	import { randomId } from '@fency/rules/id';
	import { poolPicks } from './give.ts';
	import { defaultPoolWaveMinutes, schedulePools } from '@fency/rules/schedule';
	import { save } from '../save.ts';
	import type { EventData } from './Competition.svelte';
	import type { EventRef } from './DeSchedule.svelte';

	let {
		data,
		pistesHref,
		drawn,
		round,
		refs = [],
		startTime = $bindable(),
		onwrites
	}: {
		data: EventData;
		pistesHref: string;
		drawn: DrawnPools;
		round: number;
		refs?: EventRef[];
		startTime?: string;
		onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
	} = $props();

	const event = $derived(data.event.id);
	const pistes = $derived(data.competition.pistes ?? []);
	const enoughPistes = $derived(pistes.length >= (drawn.pools.some((p) => p.second) ? 2 : 1));
	const weapon = $derived(data.event.weapon);
	const format = $derived(data.event.format);
	const eventDate = $derived(data.competition.starts);
	const competitionName = $derived(data.competition.name);
	const eventTitle = $derived(canonicalTitle(data.event));
	const reportSlug = $derived(slug(eventTitle));

	const maxPoolSize = $derived(
		drawn.pools.reduce((max, pool) => Math.max(max, pool.fencers.length), 0)
	);

	let waveMinutesDraft = $state<number | null>(null);
	const waveMinutes = $derived(
		waveMinutesDraft ?? defaultPoolWaveMinutes(maxPoolSize || 6, weapon, format)
	);
	let flightsDraft = $state<number>();
	let statusMessage = $state('');

	import SchedulePreview from './SchedulePreview.svelte';
	import { reviewSchedule, getReservations, availableOfficial } from './schedule-review.ts';
	const reservations = getReservations();

	let keep = $state(true);
	const proposals = $derived.by(() => {
		if (!startTime || !enoughPistes) return [];

		const flights =
			flightsDraft && Number.isFinite(flightsDraft) && flightsDraft >= 1
				? Math.floor(flightsDraft)
				: undefined;
		return schedulePools(drawn, pistes, {
			startTime,
			waveMinutes,
			...(flights ? { flights } : {}),
			date: eventDate
		});
	});
	const labels = $derived.by(() => {
		const places = new Map<string, string>();
		drawn.pools.forEach((pool, i) => {
			const label = t('pool_value1_29a55d', { value1: i + 1 });
			places.set(pool.place, label);
			if (pool.second) places.set(pool.second.place, label + ' (2)');
		});
		return places;
	});
	const preview = $derived(
		reviewSchedule(
			proposals,
			drawn.pools.flatMap((p) => (p.second ? [p, p.second] : [p])),
			keep,
			Math.max(15, Math.round(waveMinutes)),
			proposals.length ? reservations() : [],
			pistes,
			eventDate
		)
	);
	function applySchedule() {
		const scheduled = preview.changes;
		if (preview.collisions.length) return;
		if (!scheduled.length) return;
		void onwrites(
			scheduled.map((w) => put('where', event, w.place, w.where)),
			false
		);
		statusMessage = t('pool_schedule_done', { value1: scheduled.length });
	}

	function drawRefs() {
		const pool = refs.map((ref) => ({
			...ref,
			weapons: parseWeapons(ref.weapons)
		}));
		if (!pool.length) return;
		const result = drawPoolReferees(drawn, pool, {
			available: availableOfficial(reservations(), eventDate),
			onlyUnassigned: keep,
			defaultDate: eventDate,
			weapon,
			waveMinutes
		});
		const filled = new Set(result.writes.map((w) => w.place));
		const missing = drawn.pools
			.flatMap((p) => (p.second ? [p, p.second] : [p]))
			.filter(
				(slot) => !filled.has(slot.place) && !slot.where.referee.trim() && !slot.where.official
			);
		if (result.writes.length) {
			// t.50.6: the draw stays on record, whatever then becomes of the appointments.
			void onwrites(
				[refereeDrawWrite(event, randomId(), 'P', result.submitted, poolPicks(result.writes))],
				true
			);
			void onwrites(
				result.writes.map((w) => put('where', event, w.place, w.where)),
				false
			);
		}
		statusMessage = result.conflicts.length
			? t('pool_ref_draw_done_conflicts', {
					value1: result.writes.length,
					value2: result.conflicts.length
				})
			: t('pool_ref_draw_done', { value1: result.writes.length });
		if (missing.length)
			statusMessage +=
				' ' +
				t('schedule_shortage') +
				' · ' +
				missing.map((slot) => labels.get(slot.place)).join(', ');
	}

	function downloadLayoutReport() {
		const text = poolLayoutReport(
			{
				competitionName,
				eventTitle,
				round
			},
			drawn
		);
		const suffix = round > 1 ? `-r${round}` : '';
		save(`${reportSlug}${suffix}-pool-layout.txt`, 'text/plain;charset=utf-8', text);
	}
</script>

<div class="pool-schedule">
	<div class="schedule-fields aligned-fields dense">
		{#if enoughPistes}
			<label>
				<span>{t('pool_schedule_start_label')}</span>
				<input type="time" bind:value={startTime} />
			</label>
			<label>
				<span>{t('pool_schedule_wave_minutes')}</span>
				<input
					type="number"
					min="15"
					max={Math.max(240, defaultPoolWaveMinutes(maxPoolSize, weapon, format))}
					value={waveMinutes}
					oninput={(e) => {
						const n = Number(e.currentTarget.value);
						waveMinutesDraft = Number.isFinite(n) && n >= 15 ? n : null;
					}}
				/>
			</label>
			<label>
				<span>{t('pool_schedule_flights_label')}</span>
				<input
					type="number"
					min="1"
					max={Math.max(1, drawn.pools.length)}
					placeholder={t('pool_schedule_flights_auto')}
					bind:value={flightsDraft}
				/>
			</label>
		{:else}
			<a class="button quiet field-action" href={pistesHref}>{t('schedule_add_pistes')}</a>
		{/if}
		<SchedulePreview
			showKeep={!!refs.length}
			{labels}
			{preview}
			bind:keep
			total={proposals.length}
		/>{#if enoughPistes}<button
				type="button"
				class="button quiet field-action"
				disabled={!preview.changes.length || !!preview.collisions.length}
				onclick={applySchedule}
			>
				{t('pool_schedule_apply')}
			</button>{/if}
		{#if refs.length}
			<button type="button" class="button quiet field-action" onclick={drawRefs}>
				{t('pool_ref_draw_apply')}
			</button>
		{/if}
		<button type="button" class="button quiet field-action" onclick={downloadLayoutReport}>
			{t('pool_layout_report')}
		</button>
	</div>
	{#if statusMessage}
		<p class="hint" role="status">{statusMessage}</p>
	{/if}
</div>

<style>
	.pool-schedule .hint {
		margin: var(--space-2) 0 0;
	}
	.schedule-fields {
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
	.schedule-fields input[type='number'] {
		width: 6.5rem;
	}
</style>
