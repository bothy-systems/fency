<script lang="ts">
	// Competition-wide printable timetable derived purely from scheduled pool and DE `where` entries.
	import { tick } from 'svelte';
	import { PrintHeader, printScoped, printTimestamp } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { title, dates, t } = useI18n();
	import type { EventFormat, EventParticipants, Gender, Weapon } from '@fency/rules/events';
	import type { State } from '@fency/rules/kept';
	import { buildTimetable } from '@fency/rules/schedule';
	import type { Competition } from './organizer.ts';

	let {
		log,
		competition,
		events
	}: {
		log: State;
		competition: Competition;
		events: {
			id: string;
			weapon: Weapon;
			gender: Gender;
			category: string;
			participants?: EventParticipants;
			format?: EventFormat;
		}[];
	} = $props();

	let sectionEl: HTMLElement | undefined;
	let printedAt = $state('');

	const rows = $derived(
		buildTimetable(
			log,
			events.map((ev) => ({
				id: ev.id,
				name: title(ev),
				weapon: ev.weapon,
				participants: ev.participants,
				format: ev.format
			})),
			{ defaultDate: competition.starts, includeHeld: true }
		)
	);
	const multiDay = $derived(new Set(rows.map((r) => r.date).filter(Boolean)).size > 1);
	const printMeta = $derived(
		[
			dates({ starts: competition.starts, ends: competition.ends || competition.starts }),
			competition.venue,
			printedAt ? t('print_printed_at', { value1: printedAt }) : ''
		]
			.filter(Boolean)
			.join(' · ')
	);

	async function printTimetable() {
		printedAt = printTimestamp();
		await tick();
		printScoped(sectionEl ?? null, { landscape: true });
	}
</script>

<section
	class="work-section timetable-panel"
	id="timetable"
	aria-labelledby="timetable-title"
	bind:this={sectionEl}
>
	<PrintHeader eyebrow={competition.name} title={t('timetable_title')} meta={printMeta} />
	<div class="panel-head no-print">
		<h2 id="timetable-title">{t('timetable_title')}</h2>
		{#if rows.length}
			<button type="button" class="button quiet" onclick={printTimetable}>
				{t('timetable_print')}
			</button>
		{/if}
	</div>
	{#if !rows.length}
		<p class="hint">{t('timetable_empty')}</p>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide timetable tables.) -->
		<div class="scroll" role="region" aria-label={t('timetable_title')} tabindex="0">
			<table>
				<thead>
					<tr>
						{#if multiDay}<th scope="col">{t('timetable_col_date')}</th>{/if}
						<th scope="col">{t('timetable_col_time')}</th>
						<th scope="col" class="n">{t('timetable_col_piste')}</th>
						<th scope="col">{t('timetable_col_event')}</th>
						<th scope="col">{t('timetable_col_round')}</th>
						<th scope="col">{t('timetable_col_detail')}</th>
						<th scope="col">{t('timetable_col_referee')}</th>
						<th scope="col">{t('timetable_col_status')}</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as row, i (`${row.eventId}-${row.label}-${row.piste}-${i}`)}
						<tr class:done={row.done}>
							{#if multiDay}<td class="num">{row.date}</td>{/if}
							<td class="num">{row.time}</td>
							<td class="n">{row.piste}</td>
							<td>{row.eventName}</td>
							<td>{row.label}</td>
							<td>{row.detail}</td>
							<td>{row.referee}</td>
							<td>{row.done ? t('timetable_status_done') : t('timetable_status_pending')}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	th,
	td {
		padding: var(--space-1) var(--space-2) var(--space-1) 0;
		text-align: left;
		border-bottom: 1px solid var(--rule);
		vertical-align: baseline;
	}
	thead th {
		color: var(--ink-soft);
		font-weight: 600;
		white-space: nowrap;
	}
	.num {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	tr.done {
		color: var(--ink-soft);
	}
	@media print {
		.scroll {
			overflow: visible;
		}
		table {
			font-size: 9pt;
		}
	}
</style>
