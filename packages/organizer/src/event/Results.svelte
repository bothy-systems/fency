<script lang="ts">
	import type { Snippet } from 'svelte';
	// Where everyone finished, or stands so far, and the ways to take it away: on paper, as a
	// spreadsheet, and as the FIE's XML (which needs the whole event, so the page makes that).
	import { Medal } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { standings } from '@fency/rules/competition';
	import { resultsCsv, sport80Csv, usfaResultsCsv } from '@fency/rules/export';
	import { evaluateUsfaEvent } from '@fency/rules/usfa';

	let {
		closeout,
		results,
		saved = '',
		country = '',
		starts = '',
		category = '',
		print,
		csv,
		sport80,
		usfa,
		xml,
		audit
	}: {
		closeout?: Snippet;
		saved?: string;
		results: ReturnType<typeof standings>;
		country?: string;
		starts?: string;
		category?: string;
		print: () => unknown;
		/** Given the spreadsheet's text, to hand to the browser as a file. */
		csv: (text: string) => unknown;
		/** Given the British Fencing Sport:80 CSV text, to hand to the browser as a file. */
		sport80: (text: string) => unknown;
		/** Given the USA Fencing results CSV text, to hand to the browser as a file. */
		usfa?: (text: string) => unknown;
		xml?: () => unknown;
		/** Download the Directoire Technique official audit pack (formula, lots, cards, classification). */
		audit?: () => unknown;
	} = $props();

	const countryCode = $derived(country.trim().toUpperCase());
	const isGbr = $derived(countryCode === 'GBR' || !countryCode);
	const isUsa = $derived(countryCode === 'USA');
	const eventYear = $derived(Number(starts.slice(0, 4)) || new Date().getUTCFullYear());
	const usfaEval = $derived.by(() => {
		if (!results || !isUsa) return null;
		return evaluateUsfaEvent(
			results.places.map(({ place, fencer }) => ({
				id: fencer.id,
				place,
				rating: fencer.rating ?? null
			})),
			{ year: eventYear, category }
		);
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
</script>

{#if results && (results.places.length || results.unplaced.length)}
	<div data-part="results">
		<header>
			<div class="title-row">
				<h2 id="results">
					{t('results_219c4a')}
					<small class:final={results.final}
						>{results.final ? t('final_244363') : t('so_far_4e93f1')}</small
					>
					{#if usfaEval}
						<small class="usfa-rating" title={t('results_usfa_unofficial_note')}>
							{t('results_usfa_event_rating', { value1: usfaEval.actual })}
						</small>
					{/if}
				</h2>
				{@render closeout?.()}
			</div>
			<div class="tools filter-actions">
				<button class="button quiet" aria-label={t('print_the_results_e3f087')} onclick={print}>
					{t('results_action_print')}
				</button>
				<button
					class="link-button"
					aria-label={t('download_them_as_c3765d')}
					onclick={() => csv(resultsCsv(results))}
				>
					{t('results_action_csv')}
				</button>
				{#if isGbr}
					<button
						class="link-button"
						aria-label={t('download_for_sport80')}
						onclick={() => sport80(sport80Csv(results))}
					>
						{t('results_action_sport80')}
					</button>
				{:else if isUsa && usfa}
					<button
						class="link-button"
						aria-label={t('download_for_usfa')}
						onclick={() => usfa(usfaResultsCsv(results, { year: eventYear, category }))}
					>
						{t('results_action_usfa')}
					</button>
				{/if}
				{#if xml}
					<button class="link-button" aria-label={t('download_the_event_ee35ce')} onclick={xml}>
						{t('results_action_fie_xml')}
					</button>
				{/if}
				{#if audit}
					<button class="link-button" onclick={audit}>{t('results_dt_audit_report')}</button>
				{/if}
				<details class="more-exports">
					<summary>{t('results_other_federations')}</summary>
					<div class="more-export-list">
						{#if !isGbr}
							<button
								class="link-button"
								aria-label={t('download_for_sport80')}
								onclick={() => sport80(sport80Csv(results))}
							>
								{t('download_for_sport80')}
							</button>
						{/if}
						{#if !isUsa && usfa}
							<button
								class="link-button"
								aria-label={t('download_for_usfa')}
								onclick={() => usfa(usfaResultsCsv(results, { year: eventYear, category }))}
							>
								{t('download_for_usfa')}
							</button>
						{/if}
					</div>
				</details>
			</div>
		</header>
		{#if saved}<p class="hint no-print" aria-live="polite">{saved}</p>{/if}
		<div class="scroll">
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
					{#each [...results.places, ...results.unplaced] as result (result.fencer.id)}
						{@const place =
							'place' in result && typeof result.place === 'number' ? result.place : null}
						{@const earned = usfaEval?.earned.get(result.fencer.id)}
						<tr
							class:podium={place !== null && place <= 3}
							class:gold={place === 1}
							class:silver={place === 2}
							class:bronze={place === 3}
						>
							<td class="place"
								>{#if place !== null}<Medal {place} />{/if}</td
							>
							<th scope="row"
								>{result.fencer.name}{#if result.note}<span class="secondary">{result.note}</span
									>{/if}</th
							>
							{#if showRating}
								<td class="rating">
									{result.fencer.rating || 'U'}{#if earned}
										<span class="earned">→ {earned}</span>{/if}
								</td>
							{/if}
							{#if showNation}<td class="nation">{result.fencer.nation}</td>{/if}
							<td>{result.fencer.club}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
{/if}

<style>
	[data-part='results'] {
		max-width: 68rem;
	}
	header {
		margin-block: var(--space-4) var(--space-2);
	}
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1) var(--space-3);
		flex-wrap: wrap;
		margin-bottom: var(--space-2);
	}
	h2 {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	h2 small {
		padding: 0.25em 0.6em;
		border: 1px solid var(--sun-border);
		border-radius: var(--radius-xs);
		background: var(--sun-soft);
		color: var(--sun-ink);
		font: 600 var(--text-sm) / 1.3 var(--font-body);
		white-space: nowrap;
	}
	h2 small.final {
		background: var(--mint-soft);
		color: var(--good);
		border-color: var(--accent-border);
	}
	h2 small.usfa-rating {
		background: var(--surface);
		color: var(--ink);
		border-color: var(--rule);
	}
	.more-exports {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.more-exports summary {
		cursor: pointer;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.more-export-list {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--space-2);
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
	@media (max-width: 40rem) {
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
		.tools {
			display: none;
		}
	}
</style>
