<script lang="ts">
	import { searchText } from './roster.ts';
	import type { Snippet } from 'svelte';
	// Where everyone finished, or stands so far, and the ways to take it away: on paper, as a
	// spreadsheet, and as the FIE's XML (which needs the whole event, so the page makes that).
	import { ActionMenu, Medal } from '@fency/design/ui';
	import AgeGroups from './AgeGroups.svelte';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { standings } from '@fency/rules/competition';
	import { resultsCsv, sport80Csv, usfaResultsCsv } from '@fency/rules/export';
	import { evaluateUsfaStandings } from '@fency/rules/usfa';

	let {
		bronzePending = false,
		closeout,
		notice,
		warning,
		results,
		saved = '',
		country = '',
		starts = '',
		category = '',
		ageGroups = [],
		print,
		certificates,
		csv,
		sport80,
		usfa,
		usfaResults,
		frd,
		xml,
		audit
	}: {
		bronzePending?: boolean;
		closeout?: Snippet;
		notice?: Snippet;
		warning?: string;
		saved?: string;
		results: ReturnType<typeof standings>;
		country?: string;
		starts?: string;
		category?: string;
		/** The youngest age of each group to rank apart (FIE o.118.5). */
		ageGroups?: number[];
		print: () => unknown;
		/** Open printable award certificates (e.g. places 1-8, individual and team members). */
		certificates?: () => unknown;
		/** Given the spreadsheet's text, to hand to the browser as a file. */
		csv: (text: string) => unknown;
		/** Given the British Fencing Sport:80 CSV text, to hand to the browser as a file. */
		sport80: (text: string) => unknown;
		/** Given the USA Fencing ratings summary CSV text, to hand to the browser as a file. */
		usfa?: (text: string) => unknown;
		/** Download the event as an official USA Fencing .results XML file. */
		usfaResults?: () => unknown;
		/** Download the event as an AskFRED .frd results XML file. */
		frd?: () => unknown;
		xml?: () => unknown;
		/** Download the Directoire Technique official audit pack (formula, lots, cards, classification). */
		audit?: () => unknown;
	} = $props();

	const countryCode = $derived(country.trim().toUpperCase());
	const isGbr = $derived(countryCode === 'GBR' || !countryCode);
	const isUsa = $derived(countryCode === 'USA');
	const eventYear = $derived(Number(starts.slice(0, 4)) || new Date().getUTCFullYear());
	const usfaEval = $derived.by(() => {
		if (warning || !results || !isUsa) return null;
		return evaluateUsfaStandings(results, { year: eventYear, category });
	});
	const showNation = $derived(
		!!results &&
			[...results.places, ...results.unplaced].some((row) => row.fencer.nation.trim() !== '')
	);
	const showRating = $derived(
		isUsa ||
			(!!results &&
				[...results.places, ...results.unplaced].some((row) => Boolean(row.fencer.rating)))
	);
	let field = $state<HTMLInputElement>();
	let query = $state('');
	const rows = $derived(results ? [...results.places, ...results.unplaced] : []);
	const terms = $derived(searchText(query).trim().split(/\s+/).filter(Boolean));
	const matches = $derived(
		new Set(
			rows
				.filter(({ fencer }) => {
					if (!terms.length) return true;
					const text = searchText([fencer.name, fencer.club, fencer.nation].join(' '));
					// “Club 3” must not pick up Club 13 or a 3 embedded in a name.
					return terms.every((term) =>
						/^\d+$/.test(term) ? text.split(/\s+/).includes(term) : text.includes(term)
					);
				})
				.map((row) => row.fencer.id)
		)
	);
</script>

{#if results && (results.places.length || results.unplaced.length)}
	<div data-part="results">
		<header>
			<div class="title-row">
				<h2 id="results">
					{t('results_219c4a')}
					<small class:final={results.final}
						>{results.final
							? t('final_244363')
							: bronzePending
								? t('bronze_pending')
								: t('so_far_4e93f1')}</small
					>
					{#if usfaEval}
						<small class="usfa-rating" title={t('results_usfa_unofficial_note')}>
							{t('results_usfa_event_rating', { value1: usfaEval.actual })}
						</small>
					{/if}
				</h2>
				<div class="result-tools no-print">
					{#if rows.length > 4 || query}
						<input
							bind:this={field}
							type="search"
							aria-label={t('ux_search')}
							placeholder={[
								t('name_dcd1d5'),
								t('club_72e81f'),
								...(showNation ? [t('nation_114113')] : [])
							].join(' · ')}
							bind:value={query}
						/>
					{/if}
					{#if !warning}<div class="work-tools">
							<button
								class="button quiet"
								aria-label={t('print_the_results_e3f087')}
								onclick={print}
							>
								{t('results_action_print')}
							</button>
							{#if certificates && results.places.length}
								<button type="button" class="button quiet" onclick={certificates}>
									{t('results_action_certificates')}
								</button>
							{/if}
							<ActionMenu label={t('results_export')}
								><button
									type="button"
									aria-label={t('download_them_as_c3765d')}
									onclick={() => csv(resultsCsv(results))}
								>
									{t('results_action_csv')}
								</button>
								{#if isGbr}
									<button
										type="button"
										aria-label={t('download_for_sport80')}
										onclick={() => sport80(sport80Csv(results))}
									>
										{t('results_action_sport80')}
									</button>
								{:else if isUsa}
									{#if usfaResults}
										<button type="button" onclick={usfaResults}>
											{t('results_action_usfa_results')}
										</button>
									{/if}
									{#if frd}
										<button type="button" aria-label={t('download_for_askfred')} onclick={frd}>
											{t('results_action_askfred')}
										</button>
									{/if}
									{#if usfa}
										<button
											type="button"
											aria-label={t('download_for_usfa')}
											onclick={() => usfa(usfaResultsCsv(results, { year: eventYear, category }))}
										>
											{t('results_action_usfa')}
										</button>
									{/if}
								{/if}
								{#if xml}
									<button type="button" aria-label={t('download_the_event_ee35ce')} onclick={xml}>
										{t('results_action_fie_xml')}
									</button>
								{/if}
								{#if audit}
									<button type="button" onclick={audit}>{t('results_dt_audit_report')}</button>
								{/if}

								{#if !isGbr || (!isUsa && (usfaResults || frd || usfa))}<small class="other"
										>{t('results_other_federations')}</small
									>{/if}
								{#if !isGbr}
									<button
										type="button"
										aria-label={t('download_for_sport80')}
										onclick={() => sport80(sport80Csv(results))}
									>
										{t('download_for_sport80')}
									</button>
								{/if}
								{#if !isUsa && usfaResults}
									<button type="button" onclick={usfaResults}>
										{t('results_action_usfa_results')}
									</button>
								{/if}
								{#if !isUsa && frd}
									<button type="button" aria-label={t('download_for_askfred')} onclick={frd}>
										{t('download_for_askfred')}
									</button>
								{/if}
								{#if !isUsa && usfa}
									<button
										type="button"
										aria-label={t('download_for_usfa')}
										onclick={() => usfa(usfaResultsCsv(results, { year: eventYear, category }))}
									>
										{t('download_for_usfa')}
									</button>
								{/if}
							</ActionMenu>
						</div>{/if}
				</div>
			</div>
			{#if warning}<p class="error" role="alert">{warning}</p>{:else}<div class="meta no-print">
					{@render closeout?.()}
					{#if terms.length}
						<span role="status">{matches.size} / {rows.length} · {t('results_full_output')}</span>
					{/if}
				</div>
			{/if}
		</header>
		{#if saved}<p class="hint no-print" aria-live="polite">{saved}</p>{/if}
		{@render notice?.()}
		{#if !matches.size}<p class="hint no-print">
				{t('find_fencer_none')}
				<button
					class="link-button"
					onclick={() => {
						query = '';
						field?.focus();
					}}>{t('import_clear')}</button
				>
			</p>{/if}
		<div class="scroll" class:empty={!matches.size}>
			<table class="browse-table">
				<thead>
					<tr>
						<th scope="col" class="place">{t('place_e9463d')}</th>
						<th scope="col">{t('name_dcd1d5')}</th>
						{#if showRating}<th scope="col" class="rating">{t('rating_field')}</th>{/if}
						{#if showNation}<th scope="col" class="nation">{t('nation_114113')}</th>{/if}
						<th scope="col">{t('club_72e81f')}</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as result (result.fencer.id)}
						{@const place =
							'place' in result && typeof result.place === 'number' ? result.place : null}
						{@const earned = usfaEval?.earned.get(result.fencer.id)}
						<tr
							class:filtered={!matches.has(result.fencer.id)}
							class:podium={!warning && place !== null && place <= 3}
							class:gold={!warning && place === 1}
							class:silver={!warning && place === 2}
							class:bronze={!warning && place === 3}
						>
							<td class="place"
								>{#if warning}{place ?? ''}{:else if place !== null}<Medal {place} />{/if}</td
							>
							<th class="work-name" scope="row"
								>{result.fencer.name}{#if result.note}<span class="secondary">{result.note}</span
									>{/if}</th
							>
							{#if showRating}
								<td class="rating">
									{result.fencer.rating || ''}{#if earned}
										<span class="earned">→ {earned}</span>{/if}
								</td>
							{/if}
							{#if showNation}<td class="nation">{result.fencer.nation}</td>{/if}
							<td class="work-meta">{result.fencer.club}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if ageGroups.length && !warning && results.final}
			<AgeGroups places={results.places} groups={ageGroups} year={eventYear} />
		{/if}
	</div>
{/if}

<style>
	[data-part='results'] {
		max-width: 68rem;
		container-type: inline-size;
	}
	header {
		margin-block: 0 var(--space-2);
	}
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1) var(--space-3);
		flex-wrap: wrap;
		margin-bottom: var(--space-2);
	}
	.result-tools {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.work-tools {
		margin: 0;
		min-width: 0;
	}
	input {
		min-width: 0;
		width: 15rem;
		max-width: 100%;
		flex: 1 1 auto;
		min-height: var(--target);
		font-size: inherit;
	}
	@container (max-width: 34rem) {
		.result-tools {
			width: 100%;
		}
		input {
			flex-basis: 7rem;
		}
	}
	.meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
		justify-content: space-between;
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	@media screen {
		.filtered,
		.empty {
			display: none;
		}
	}
	h2 {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	h2 small {
		color: var(--sun-ink);
		font: 600 var(--text-sm) / 1.3 var(--font-body);
		white-space: nowrap;
	}
	h2 small.final {
		color: var(--good);
	}
	h2 small.usfa-rating {
		color: var(--ink);
	}
	.other {
		display: block;
		font-size: var(--text-xs);
		color: var(--ink-soft);
		border-top: 1px solid var(--rule);
		padding: 0.5rem 0.75rem 0;
	}
	table {
		table-layout: fixed;
	}
	thead th:first-child {
		width: 4.5rem;
	}
	th.nation,
	td.nation {
		width: 5.5rem;
		font-variant-numeric: tabular-nums;
	}
	th.rating,
	td.rating {
		width: 7rem;
		font-variant-numeric: tabular-nums;
	}
	.earned {
		color: var(--good);
		font-weight: 700;
		margin-inline-start: 0.25rem;
	}
	tbody th,
	td {
		overflow-wrap: anywhere;
	}
	.place {
		font-weight: 700;
		text-align: center;
	}
	@container (max-width: 34rem) {
		table {
			table-layout: auto;
		}
		thead th:first-child,
		th.nation,
		td.nation,
		th.rating,
		td.rating {
			width: auto;
			white-space: nowrap;
		}
	}
	@media print {
		.scroll {
			overflow: visible;
			background: none;
		}
		header {
			margin-block: var(--space-2);
		}
		.work-tools {
			display: none;
		}
	}
</style>
