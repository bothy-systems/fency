<script lang="ts">
	import { tick } from 'svelte';
	import type { EntryColumn } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	import {
		badRank,
		type ImportReview,
		type ReviewRow,
		type Correction,
		type EditingRow
	} from './import-review.ts';
	const { t } = useI18n();
	let {
		review,
		columns,
		labels,
		onchangeRow,
		editing = $bindable()
	}: {
		review: ImportReview;
		columns: readonly EntryColumn[];
		labels: Map<EntryColumn, string>;
		onchangeRow: (index: number, change: Correction) => void;
		editing?: EditingRow;
	} = $props();
	const draft = $derived(editing?.cells ?? []);
	const pending = $derived(
		review.review.filter(
			(row) =>
				!row.skipped &&
				!row.exact &&
				(!row.entry || row.invalid.length || row.duplicate !== undefined || row.paired)
		)
	);
	const resolved = $derived(
		review.review.filter(
			(row) =>
				row.skipped ||
				row.exact ||
				(!row.paired && row.entry && !row.invalid.length && row.duplicate === undefined)
		)
	);
	async function edit(row: ReviewRow) {
		editing = { index: row.index, cells: [...row.cells] };
		await tick();
		const form = document.getElementById('edit-import-' + row.index);
		const field =
			form?.querySelector<HTMLInputElement>('input[aria-invalid=true]') ??
			form?.querySelector<HTMLInputElement>('input');
		field?.focus({ preventScroll: true });
		field?.select();
		form?.scrollIntoView({ block: 'center' });
	}
	function describe(row: ReviewRow) {
		const entry = row.entry;
		if (!entry) return row.cells.filter(Boolean).join(' · ');
		return [
			[entry.given, entry.family].filter(Boolean).join(' '),
			entry.club,
			entry.licence,
			entry.nation,
			entry.rank ? '#' + entry.rank : '',
			entry.dob,
			entry.homeNation,
			entry.division,
			entry.rating,
			entry.gender,
			entry.second,
			entry.third,
			entry.fourth,
			entry.fifth
		]
			.filter(Boolean)
			.join(' · ');
	}
	function reason(row: ReviewRow) {
		if (row.skipped) return t('import_col_ignore');
		if (!row.entry) return t('ux_missing', { value1: t('name_dcd1d5') });
		if (row.invalid.length)
			return row.invalid.map((i) => labels.get(columns[i] ?? '') + ' · ' + row.cells[i]).join(', ');
		if (row.duplicate !== undefined)
			return t('import_duplicate_row', {
				value1:
					review.rows.find((other) => other.index === row.duplicate)?.line ?? row.duplicate + 1
			});
		return row.paired ? t('ux_review') : t('ux_ready');
	}
	function save(event: SubmitEvent, index: number) {
		event.preventDefault();
		onchangeRow(index, { cells: draft.map((cell) => cell.trim()) });
		editing = undefined;
	}
</script>

{#snippet line(row: ReviewRow)}
	{@const label = t('import_row', { value1: row.line })}
	<div class="record" role="group" aria-label={label}>
		<strong>{label}</strong>
		<span>{describe(row)}</span>
		<span
			class:attention={!row.skipped &&
				!row.exact &&
				(!row.entry || row.invalid.length || row.duplicate !== undefined)}>{reason(row)}</span
		>
		<div class="row-actions">
			{#if row.skipped}
				<button
					type="button"
					class="link-button"
					disabled={editing !== undefined}
					onclick={() => onchangeRow(row.index, { skip: false })}
					>{t('backups_restore_point')}</button
				>
			{:else}
				{#if row.cells.length}<button
						type="button"
						class="link-button"
						disabled={editing !== undefined}
						onclick={() => edit(row)}>{t('team_edit_button')}</button
					>{/if}
				{#if !row.exact}<button
						type="button"
						class="link-button"
						disabled={editing !== undefined}
						onclick={() => onchangeRow(row.index, { skip: true })}>{t('import_col_ignore')}</button
					>{/if}
			{/if}
		</div>
		{#if editing?.index === row.index}
			<form id="edit-import-{row.index}" class="edit" onsubmit={(e) => save(e, row.index)}>
				{#each columns as column, i (i)}
					{#if column}<label
							>{labels.get(column)}
							<input
								type="text"
								bind:value={draft[i]}
								aria-invalid={badRank(column, draft[i]?.trim() ?? '')}
							/>
						</label>{/if}
				{/each}
				<div class="row-actions">
					<button class="button quiet">{t('save_these_f15a6c')}</button>
					<button type="button" class="link-button" onclick={() => (editing = undefined)}
						>{t('warn_edit_cancel')}</button
					>
				</div>
			</form>
		{/if}
	</div>
{/snippet}
<div class="review">
	{#if pending.length}<strong class="attention" role="status"
			>{t('ux_attention')} · {review.blockers}</strong
		>
		{#each pending as row (row.index)}{@render line(row)}{/each}{/if}
	{#if resolved.length}
		<details
			open={resolved.some((r) => r.index === editing?.index)}
			ontoggle={(e) => {
				if (!e.currentTarget.open && resolved.some((r) => r.index === editing?.index))
					editing = undefined;
			}}
		>
			<summary>{t('import_reviewed')} · {resolved.length}</summary>
			{#each resolved as row (row.index)}{@render line(row)}{/each}
		</details>
	{/if}
</div>

<style>
	.review {
		font-size: var(--text-sm);
		container-type: inline-size;
	}
	.attention {
		color: var(--sun-ink);
		font-weight: 700;
	}
	.record {
		display: grid;
		grid-template-columns: 5rem minmax(0, 2fr) minmax(0, 1fr) 8rem;
		gap: var(--space-2);
		align-items: center;
		overflow-wrap: anywhere;
		border-top: 1px solid var(--rule);
		padding-block: var(--space-1);
	}
	.review > strong,
	summary {
		display: block;
		padding-block: var(--space-1);
	}
	summary {
		display: list-item;
		cursor: pointer;
		color: var(--accent);
		font-weight: 600;
	}
	.row-actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		flex-wrap: wrap;
	}
	.edit {
		grid-column: 1/-1;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(10rem, 100%), 1fr));
		gap: var(--space-2);
		align-items: end;
		padding-block: var(--space-1);
	}
	.edit label {
		min-width: 0;
		display: grid;
		gap: var(--space-1);
		font-weight: 600;
	}
	.edit input {
		min-width: 0;
		width: 100%;
		font-size: inherit;
	}
	.edit .row-actions {
		grid-column: 1/-1;
		justify-content: flex-start;
		align-items: center;
	}
	@container (max-width:40rem) {
		.record {
			grid-template-columns: auto minmax(0, 1fr);
			gap: var(--space-1) var(--space-2);
		}
		.record span:nth-child(3) {
			grid-column: 1/-1;
		}
		.row-actions {
			grid-column: 1/-1;
			justify-content: flex-start;
		}
	}
</style>
