<script lang="ts">
	import { classification, type Decision, type DrawnTableau } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		review,
		proposed,
		save
	}: {
		review: NonNullable<DrawnTableau['review']>;
		proposed: string;
		save: (d: Decision) => Promise<void>;
	} = $props();
	// The parent keys drafts by the exact result and ruling under review.
	import { untrack } from 'svelte';
	let excluded = $state(
		untrack(() => [
			...new Set([...(review.decision?.excluded ?? []), ...(proposed ? [proposed] : [])])
		])
	);
	let points = $state(untrack(() => [...(review.decision?.points ?? [])]));
	let bronze = $state(untrack(() => review.decision?.bronze ?? ''));
	let busy = $state(false);
	const decision = $derived({ basis: review.basis, excluded, points, ...(bronze && { bronze }) });
	const projection = $derived(
		classification(review.rows, new Set(review.removed), review.order, true, decision)
	);
	const projected = $derived(new Map(projection.places.map((row) => [row.fencer.id, row.place])));
	const first = $derived(Math.min(...projection.vacancies.map((row) => row.place)));
	const showPoints = $derived(
		review.rows.some((row) => row.place > first && projected.has(row.fencer.id))
	);
	async function submit() {
		const { pending, decision: applied } = projection.review;
		if (busy || pending || !applied) return;
		busy = true;
		try {
			await save(applied);
		} finally {
			busy = false;
		}
	}
</script>

<details class="no-print" open={!!proposed || review.pending}>
	<summary>{t('review_classification')}</summary>
	{#if showPoints}<p>{t('points_help')}</p>{/if}
	<table>
		<thead
			><tr
				><th>{t('fencer_464e1e')}</th><th>{t('excluded_bef1fd')}</th>{#if showPoints}<th
						>{t('points_received')}</th
					>{/if}<th>{t('place_e9463d')}</th></tr
			></thead
		>
		<tbody>
			{#each review.rows as row (row.fencer.id)}
				{@const id = row.fencer.id}
				{@const place = projected.get(id)}
				<tr>
					<th scope="row">{row.fencer.name}</th>
					<td
						>{#if review.removed.includes(id)}{t('excluded_bef1fd')}{:else}<input
								type="checkbox"
								aria-label={t('exclude_value1_d36c44', { value1: row.fencer.name })}
								value={id}
								bind:group={excluded}
							/>{/if}</td
					>
					{#if showPoints}<td
							>{#if place !== undefined && row.place > first}<input
									type="checkbox"
									aria-label={t('points_received') + ' · ' + row.fencer.name}
									value={id}
									bind:group={points}
								/>{/if}</td
						>
					{/if}<td
						>{row.place}{#if place !== row.place}
							→ {place ?? t('excluded_bef1fd')}{/if}</td
					>
				</tr>
			{/each}
		</tbody>
	</table>
	{#if projection.review.unresolved}
		<label
			>{t('higher_third')}<select bind:value={bronze}
				><option value="">–</option>
				{#each projection.review.thirds as row (row.fencer.id)}<option value={row.fencer.id}
						>{row.fencer.name}</option
					>{/each}</select
			></label
		>
	{/if}
	{#if projection.review.conflict}<p role="alert">
			{t('points_received')} · {t('ref_review')}
		</p>{/if}
	<button type="button" class="button" disabled={busy || projection.review.pending} onclick={submit}
		>{t('save_these_f15a6c')}</button
	>
</details>

<style>
	details {
		margin-block: var(--space-3);
		overflow: auto;
	}
	table {
		width: 100%;
		margin-block: var(--space-2);
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		text-align: center;
		padding: var(--space-1);
		border-bottom: 1px solid var(--rule);
	}
	th:first-child {
		text-align: left;
	}
	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-block: var(--space-2);
	}
</style>
