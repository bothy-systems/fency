<script lang="ts">
	// Competition-wide printable timetable derived purely from scheduled pool and DE `where` entries.
	import { tick } from 'svelte';
	import { findSlots, timetableIndex } from './timetable-search.ts';
	import { ListViewport, PrintHeader, printScoped, printTimestamp } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import { timetableIssues } from './event/schedule-review.ts';
	import { poolTab, deTab } from './event/bouts.ts';
	const { title, dates, t, path } = useI18n();
	import type { EventFormat, EventParticipants, Gender, Weapon } from '@fency/rules/events';
	import type { State } from '@fency/rules/kept';
	import { buildTimetable } from '@fency/rules/schedule';
	import type { Competition } from './organizer.ts';

	let {
		log,
		competition,
		events,
		conflictView = false
	}: {
		conflictView?: boolean;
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
			{
				defaultDate: competition.starts,
				includeHeld: true,
				includeAssignments: true,
				includeParticipants: true
			}
		)
	);
	let onlyIssues = $state(false);
	$effect(() => {
		onlyIssues = conflictView;
	});
	const issues = $derived(timetableIssues(rows));

	$effect(() => {
		if (!issues.size) onlyIssues = false;
	});
	let query = $state('');
	let search = $state<HTMLInputElement>();
	const index = $derived(timetableIndex(rows));
	const matches = $derived(findSlots(index, query, t('timetable_col_piste')));
	const count = $derived(
		onlyIssues ? [...issues.keys()].filter((row) => matches.has(row)).length : matches.size
	);
	function reset() {
		query = '';
		onlyIssues = false;
		search?.focus();
	}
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
				{t('timetable_print') + (count !== rows.length ? ' (' + rows.length + ')' : '')}
			</button>
		{/if}
	</div>
	{#if !rows.length}
		<p class="hint">{t('timetable_empty')}</p>
	{:else}
		<ListViewport offset="calc(var(--pane-top, 0px) + var(--competition-bar-height, 0px))">
			{#snippet controls()}
				<div class="lookup">
					<input
						type="search"
						bind:this={search}
						bind:value={query}
						placeholder={t('timetable_search')}
						aria-label={t('timetable_search')}
					/>
					<span class="total" role="status">{count} / {rows.length}</span>
					{#if issues.size}
						<div class="warnings no-print">
							<label
								><input type="checkbox" bind:checked={onlyIssues} />{t('ux_attention')} · {issues.size}</label
							>
							<span>{t('schedule_estimate')}</span>
						</div>
					{/if}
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
							{@const issue = issues.get(row)}
							{@const found = matches.get(row)}
							{@const assistants = [
								...new Set([...(issue?.officials ?? []), ...(found?.assistants ?? [])])
							].filter((name) => name !== row.referee)}
							{@const round = row.assignment?.ordinal ?? 1}
							<tr
								class:done={row.done}
								class:flag={!!issue}
								class:filtered={!found || (onlyIssues && !issue)}
							>
								{#if multiDay}<td class="num day">{row.date}</td>{/if}
								<td class="num">{row.time}</td>
								<td class="n" class:busy={issue?.piste}
									><span class="mobile">{t('timetable_col_piste')} </span>{row.piste || '–'}</td
								>
								<td class="event"
									><a
										href={path('/competitions/' + competition.id + '/events/' + row.eventId) +
											'#' +
											(row.kind === 'pool' ? poolTab(round) : deTab(round))}>{row.eventName}</a
									></td
								>
								<td class="round">{row.label}</td>
								<td class="detail"
									>{row.detail}{#if row.kind === 'pool' && found?.names.length}<strong
											class="no-print matched">{found.names.join(', ')}</strong
										>{/if}</td
								>
								<td class="ref" class:busy={issue?.officials.size}
									><span class="mobile">{t('timetable_col_referee')} · </span>{row.referee ||
										'–'}{#each assistants as name (name)}
										<span class:no-print={!issue?.officials.has(name)}>· {name}</span>{/each}</td
								>
								<td class="status"
									>{#if issue}{[
											issue.piste ? t('timetable_col_piste') : '',
											issue.officials.size ? t('timetable_col_referee') : ''
										]
											.filter(Boolean)
											.join(' + ')} · {t('ux_review')}{:else}{row.done
											? t('timetable_status_done')
											: t('timetable_status_pending')}{/if}</td
								>
							</tr>
						{/each}
					</tbody>
				</table>
			</div></ListViewport
		>
	{/if}
</section>

<style>
	.lookup,
	.empty {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding-block: var(--space-1) var(--space-2);
		font-size: var(--text-sm);
	}
	.lookup input[type='search'] {
		flex: 1 1 14rem;
		min-width: 0;
		max-width: 28rem;
		font-size: inherit;
		min-height: 2.375rem;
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
	@media screen and (max-width: 48rem) {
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
