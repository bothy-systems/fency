<script lang="ts">
	// Competition-wide printable timetable derived purely from scheduled pool and DE `where` entries.
	import { tick } from 'svelte';
	import { findSlots, timetableIndex } from './timetable-search.ts';
	import {
		EmptyState,
		ListViewport,
		PrintHeader,
		printScoped,
		printTimestamp
	} from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';

	import { poolTab, deTab } from './competition/bouts.ts';
	const { dates, label: say, locale, t, path } = useI18n();
	const formatDay = (iso: string) => {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
		return new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric'
		});
	};
	const formatRound = (label: string) => {
		const trimmed = label.trim();
		const poolMatch = /^Pool\s+(\d+)$/i.exec(trimmed);
		if (poolMatch?.[1]) return t('pool_value1_29a55d', { value1: poolMatch[1] });
		if (/^(?:Third|3rd)\s+place$/i.test(trimmed)) return `${t('3rd_c0d751')} ${t('place_e9463d')}`;
		return say(label);
	};
	const formatDetail = (detail: string) => {
		const countMatch = /^(\d+)\s+fencers$/i.exec(detail.trim());
		if (countMatch) return `${countMatch[1]} ${t('fencers_7be305')}`;
		if (detail.includes(' vs ')) return detail.replace(' vs ', ` ${t('v_4c9448')} `);
		return detail;
	};
	import type { TimetableEntry } from '@fency/rules/schedule';
	import { stageKey } from '@fency/rules/forecast';
	import type { LiveSchedule } from './live-schedule.ts';
	import type { Competition } from './organizer.ts';
	let {
		rows,
		schedule,
		competition,
		conflictView = false
	}: {
		rows: TimetableEntry[];

		schedule: LiveSchedule;
		competition: Competition;
		conflictView?: boolean;
	} = $props();

	let sectionEl: HTMLElement | undefined;
	let printedAt = $state('');

	let onlyIssues = $state(false);
	$effect(() => {
		onlyIssues = conflictView;
	});
	const issues = $derived(schedule.issues);
	const flags = $derived(schedule.flags);

	$effect(() => {
		if (!flags.size) onlyIssues = false;
	});
	let query = $state('');
	let search = $state<HTMLInputElement>();
	const index = $derived(timetableIndex(rows));
	const matches = $derived(findSlots(index, query, t('timetable_col_piste')));
	function slotLink(row: TimetableEntry) {
		const round = row.assignment?.ordinal ?? 1;
		return (
			path('/tournaments/' + competition.id + '/competitions/' + row.eventId) +
			'#' +
			(row.kind === 'pool' ? poolTab(round) : deTab(round)) +
			'/' +
			encodeURIComponent(row.assignment?.pool ?? row.assignment?.bout ?? '')
		);
	}
	const multiDay = $derived(new Set(rows.map((r) => r.date).filter(Boolean)).size > 1);
	// A search can narrow a busy timetable to a single round. Its finish
	// still accounts for parallel pistes hidden by that search.
	const stageFinish = $derived.by(() => {
		if (onlyIssues) return;
		const active = rows.filter((row) => !row.done && matches.has(row));
		const first = active[0];
		if (!first || active.length < 2) return;
		const finish = schedule.stageEnds.get(first);
		if (!finish || rows.some((row) => matches.has(row) && stageKey(row) !== stageKey(first)))
			return;
		return (multiDay || finish.date !== first.date ? finish.date + ' ' : '') + finish.time;
	});
	const count = $derived(
		onlyIssues ? [...flags.keys()].filter((row) => matches.has(row)).length : matches.size
	);
	function reset() {
		query = '';
		onlyIssues = false;
		search?.focus();
	}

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
	<h2 class="tab-heading no-print" id="timetable-title">{t('timetable_title')}</h2>
	{#if !rows.length}
		<EmptyState message={t('timetable_empty')} />
	{:else}
		<ListViewport offset="calc(var(--pane-top, 0px) + var(--competition-bar-height, 0px))">
			{#snippet controls()}
				<div class="lookup aligned-fields dense">
					<input
						type="search"
						bind:this={search}
						bind:value={query}
						placeholder={t('timetable_search')}
						aria-label={t('timetable_search')}
					/>
					<span class="total" class:sr-only={count === rows.length} role="status"
						>{count} / {rows.length}</span
					>
					{#if stageFinish}<span class="forecast no-print"
							>{t('timetable_stage_finish', { value1: stageFinish })}</span
						>{/if}
					{#if flags.size}
						<div class="warnings no-print">
							<label
								><input type="checkbox" bind:checked={onlyIssues} />{t('ux_attention')} · {flags.size}</label
							>
						</div>
					{/if}
					<button
						type="button"
						class="button quiet field-action print-timetable"
						onclick={printTimetable}
					>
						{count === rows.length
							? t('timetable_print')
							: t('timetable_print_all', { value1: rows.length })}
					</button>
				</div>
			{/snippet}
			{#if !count}<p class="no-print empty">
					{t('not_found_e3ebaa')}
					<button type="button" class="link-button" onclick={reset}>{t('import_clear')}</button>
				</p>{/if}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide timetable tables.) -->
			<div
				class="scroll"
				class:filtered={!count}
				role="region"
				aria-label={t('timetable_title')}
				tabindex="0"
			>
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
							{@const status = row.done
								? t('timetable_status_done')
								: row.time
									? t('timetable_status_pending')
									: t('timetable_piste_assigned')}
							{@const issue = issues.get(row)}
							{@const end = schedule.ends.get(row)}
							{@const found = matches.get(row)}
							{@const crewText = (row.assignment?.where.assistants ?? [])
								.map((a) => `${a.role === 'V' ? 'V: ' : 'A: '}${a.referee}`)
								.filter(Boolean)}
							{@const assistants = [
								...new Set([...(issue?.officials ?? []), ...(found?.assistants ?? [])])
							].filter((name) => name !== row.referee)}
							<tr
								class:done={row.done}
								data-slot={i}
								class:flag={flags.has(row)}
								class:filtered={!found || (onlyIssues && !flags.has(row))}
							>
								{#if multiDay}<td class="num day">{formatDay(row.date)}</td>{/if}
								<td class="num">{row.time || '–'}</td>
								<td class="n" class:busy={issue?.piste}
									><span class="mobile">{t('timetable_col_piste')} </span>{row.piste || '–'}</td
								>
								<td class="event"
									><a class="work-action" href={slotLink(row)}>{row.eventName}</a></td
								>
								<td class="round">{formatRound(row.label)}</td>
								<td class="detail"
									>{formatDetail(row.detail)}{#if row.kind === 'pool' && found?.names.length}<strong
											class="no-print matched">{found.names.join(', ')}</strong
										>{/if}</td
								>
								<td
									class="ref"
									class:unassigned={!row.referee && !assistants.length}
									class:busy={issue?.officials.size}
									><span class="mobile">{t('timetable_col_referee')} · </span>{row.referee ||
										'–'}{#if crewText.length}<span class="crew-print"
											>{' · '}{crewText.join(', ')}</span
										>{:else}{#each assistants as name (name)}
											<span>{' · '}{name}</span>{/each}{/if}</td
								>
								<td class="status">
									<span class="print-status"
										>{issue?.clashes.some((c) => !c.projected) ? t('ux_attention') : status}</span
									>
									<span class="no-print"
										>{flags.get(row) ?? (end ? '' : status)}{#if end}{flags.has(row)
												? ' · '
												: ''}{t('timetable_finish', {
												value1: (end.date === row.date ? '' : end.date + ' ') + end.time
											})}{/if}</span
									>
									{#each issue?.clashes ?? [] as clash (clash.other)}
										{@const other = clash.other}
										<a class="clash no-print" href={slotLink(other)}
											>{[
												other.date !== row.date ? other.date : '',
												other.time,
												other.eventId !== row.eventId ? other.eventName : '',
												other.label
											]
												.filter(Boolean)
												.join(' · ')}</a
										>
									{/each}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div></ListViewport
		>
	{/if}
</section>

<style>
	.clash {
		display: block;
		font-weight: 400;
		font-size: var(--text-sm);
		color: inherit;
		text-decoration: underline;
	}
	.lookup {
		width: 100%;
	}
	.lookup,
	.empty {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding-block-end: var(--space-2);
		font-size: var(--text-sm);
	}
	.lookup input[type='search'] {
		flex: 1 1 12rem;
		min-width: 0;
		max-width: 28rem;
		font-size: inherit;
	}
	.print-timetable {
		margin-inline-start: auto;
		font-size: inherit;
	}
	.forecast {
		overflow-wrap: anywhere;
		color: var(--ink-soft);
		font-variant-numeric: tabular-nums;
	}
	.total {
		color: var(--ink-soft);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.matched {
		display: block;
		color: var(--accent);
		max-width: 26rem;
	}

	.warnings {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
		margin-block: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.warnings label {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		font-weight: 700;
		color: var(--sun-ink);
		cursor: pointer;
	}
	.mobile {
		display: none;
	}
	td {
		overflow-wrap: anywhere;
	}
	@media screen {
		.print-status {
			display: none;
		}
		.filtered {
			display: none !important;
		}
		.flag {
			background: var(--sun-soft);
		}
		.flag .status,
		.busy {
			font-weight: 700;
			color: var(--sun-ink);
		}
		th:first-child,
		td:first-child {
			padding-inline-start: var(--space-2);
		}
	}
	@media screen {
		.timetable-panel {
			container-type: inline-size;
		}
	}
	@container (max-width: 48rem) {
		.warnings {
			order: 1;
			flex-basis: 100%;
		}
		.ref.unassigned {
			display: none;
		}
		table,
		tbody {
			display: block;
		}
		thead {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		tr {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			gap: var(--space-1) var(--space-2);
			padding: var(--space-2);
			border-bottom: 1px solid var(--rule);
		}
		tbody tr td,
		tbody tr td:first-child {
			padding: 0;
			border: none;
		}
		.mobile {
			margin-inline-end: 0.35em;
			display: inline;
		}
		.event,
		.ref,
		.status,
		.day {
			grid-column: 1/-1;
		}
		.detail,
		.n {
			text-align: end;
		}
		.ref,
		.detail,
		.status {
			color: var(--ink-soft);
		}
		.event {
			font-weight: 700;
		}
	}
	@media print {
		a {
			color: inherit;
			text-decoration: none;
		}
		.flag .status {
			font-weight: 700;
		}
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	th,
	td {
		padding: var(--space-1) var(--space-2) var(--space-1) 0;
		text-align: start;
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
