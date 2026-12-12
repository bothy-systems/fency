<script lang="ts">
	// Competition-wide referee workload breakdown (pools, DE bouts, estimated hours) + CSV export.
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import {
		slug,
		type EventFormat,
		type EventParticipants,
		type Gender,
		type Weapon
	} from '@fency/rules/events';
	import { refereeUsageCsv } from '@fency/rules/export';
	import type { State } from '@fency/rules/kept';
	import { refereeUsage } from '@fency/rules/referee-draw';
	import type { Competition, CompetitionPerson } from './organizer.ts';
	import { save } from './save.ts';

	let {
		log,
		competition,
		events,
		referees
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
		referees: CompetitionPerson[];
	} = $props();

	const rows = $derived(
		refereeUsage(
			log,
			events.map((ev) => ({
				id: ev.id,
				weapon: ev.weapon,
				participants: ev.participants,
				format: ev.format
			})),
			referees.map((ref) => ({
				id: ref.id,
				label: ref.name || ref.email,
				club: ref.club ?? '',
				nation: ref.nation,
				category: ref.category
			})),
			competition.starts
		)
	);

	const multiDay = $derived(new Set(rows.map((r) => r.date).filter(Boolean)).size > 1);
	const hasAssistants = $derived(rows.some((r) => r.videoBouts > 0 || r.assistantBouts > 0));

	function downloadCsv() {
		if (!rows.length) return;
		const csv = refereeUsageCsv(rows);
		save(`${slug(competition.name || 'competition')}-referee-usage.csv`, 'text/csv', csv);
	}
</script>

<section class="work-section usage-panel" id="referee-usage" aria-labelledby="referee-usage-title">
	<div class="panel-head">
		<h2 id="referee-usage-title">{t('referee_usage_title')}</h2>
		{#if rows.length}
			<button type="button" class="button quiet" onclick={downloadCsv}>
				{t('referee_usage_csv')}
			</button>
		{/if}
	</div>
	{#if !rows.length}
		<p class="hint">{t('referee_usage_empty')}</p>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide referee usage tables.) -->
		<div class="scroll" role="region" aria-label={t('referee_usage_title')} tabindex="0">
			<table>
				<thead>
					<tr>
						{#if multiDay}<th scope="col">{t('timetable_col_date')}</th>{/if}
						<th scope="col">{t('referee_usage_col_referee')}</th>
						<th scope="col" class="num">{t('referee_usage_col_pools')}</th>
						<th scope="col" class="num">{t('referee_usage_col_de')}</th>
						{#if hasAssistants}
							<th scope="col" class="num">{t('referee_usage_col_video')}</th>
							<th scope="col" class="num">{t('referee_usage_col_assist')}</th>
						{/if}
						<th scope="col" class="num">{t('referee_usage_col_hours')}</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as row (`${row.date}:${row.refereeId || row.refereeName}`)}
						<tr>
							{#if multiDay}<td class="date">{row.date}</td>{/if}
							<td>
								<strong>{row.refereeName}</strong>{#if row.nation}<span class="hint"
										>{' · '}{row.nation}</span
									>{/if}{#if row.category}<span class="hint">{' '}({row.category})</span>{/if}
							</td>
							<td class="num">{row.pools}</td>
							<td class="num">{row.deBouts}</td>
							{#if hasAssistants}
								<td class="num">{row.videoBouts}</td>
								<td class="num">{row.assistantBouts}</td>
							{/if}
							<td class="num">{(row.estimatedMinutes / 60).toFixed(1)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	.usage-panel {
		margin-top: var(--space-3);
	}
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
	.date {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
</style>
