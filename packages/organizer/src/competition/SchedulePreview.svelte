<script lang="ts">
	import type { reviewSchedule } from './schedule-review.ts';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		preview,
		showKeep,
		keep = $bindable(),
		labels,
		total
	}: {
		showKeep: boolean;
		preview: ReturnType<typeof reviewSchedule>;
		keep: boolean;
		labels: Map<string, string>;
		total: number;
	} = $props();
</script>

{#if total || showKeep}
	<div class="review">
		<label><input type="checkbox" bind:checked={keep} /> {t('ux_preserve')}</label>
		{#if total}<details>
				<summary
					>{t('ux_preview')} · {preview.changes.length} / {total}
					{#if preview.changes.length}
						· {preview.changes[0]?.where
							.time}{#if preview.changes[0]?.where.time !== preview.changes.at(-1)?.where.time}
							– {preview.changes.at(-1)?.where.time}{/if}{/if}</summary
				>
				{#if preview.changes.length}
					<div class="scroll">
						<table>
							<thead
								><tr
									><th>{t('timetable_col_round')}</th><th>{t('timetable_col_time')}</th><th
										>{t('timetable_col_piste')}</th
									><th>{t('timetable_col_referee')}</th></tr
								></thead
							><tbody>
								{#each preview.changes as row (row.place)}
									{@const old = preview.existing.get(row.place)}
									<tr
										><th scope="row">{labels.get(row.place)}</th>
										<td
											>{#if old?.time && old.time !== row.where.time}{old.time} →
											{/if}{row.where.time}</td
										>
										<td
											>{#if old?.piste && old.piste !== row.where.piste}{old.piste} →
											{/if}{row.where.piste}</td
										>
										<td>{row.where.referee || '–'}</td></tr
									>
								{/each}</tbody
							>
						</table>
					</div>{/if}
			</details>{/if}
		{#if preview.moved.size}<p class="hint">
				{t('schedule_alternative')} · {[...preview.moved]
					.map(
						([place]) =>
							labels.get(place) +
							' (' +
							t('timetable_col_piste') +
							' ' +
							preview.changes.find((row) => row.place === place)?.where.piste +
							')'
					)
					.join(', ')}
			</p>{/if}
		{#if preview.overlaps.length || preview.officials.length}
			<div class="issues" role="status">
				<strong>{t('schedule_estimate')}</strong>
				{#if preview.overlaps.length}<div>
						{t('timetable_col_piste')} · {preview.overlaps.join(', ')}
					</div>{/if}
				{#if preview.officials.length}<div>
						{t('timetable_col_referee')} · {preview.officials.join(', ')}
					</div>{/if}
			</div>{/if}
		{#if preview.collisions.length}<p class="error" role="alert">
				{t('ux_attention')} · {preview.collisions.join(', ')}
			</p>{/if}
	</div>
{/if}

<style>
	.review {
		flex-basis: 100%;
		font-size: var(--text-sm);
	}
	.issues {
		color: var(--sun-ink);
		background: var(--sun-soft);
		padding: var(--space-2);
		margin-top: var(--space-1);
		overflow-wrap: anywhere;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: inherit;
		font-variant-numeric: tabular-nums;
	}
	td,
	th {
		text-align: start;
		padding: var(--space-1);
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	thead {
		color: var(--ink-soft);
	}
	.review {
		min-width: 0;
	}
	.scroll {
		max-height: 14rem;
		overflow: auto;
	}
	summary {
		cursor: pointer;
	}
</style>
