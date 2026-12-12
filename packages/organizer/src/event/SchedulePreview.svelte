<script lang="ts">
	import type { reviewSchedule } from './schedule-review.ts';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		preview,
		keep = $bindable(),
		labels,
		total
	}: {
		preview: ReturnType<typeof reviewSchedule>;
		keep: boolean;
		labels: Map<string, string>;
		total: number;
	} = $props();
</script>

{#if total}
	<div class="review">
		<label><input type="checkbox" bind:checked={keep} /> {t('ux_preserve')}</label>
		<details>
			<summary
				>{t('ux_preview')} · {preview.changes.length} / {total}
				{#if preview.changes.length}
					· {preview.changes[0]?.where.time} – {preview.changes.at(-1)?.where.time}{/if}</summary
			>
			<ul>
				{#each preview.changes as row (row.place)}
					{@const old = preview.existing.get(row.place)}
					<li>
						<strong>{labels.get(row.place)}</strong> ·
						{#if old?.time || old?.piste}{old.time} {old.piste} →
						{/if}
						{row.where.time} · {t('timetable_col_piste')}
						{row.where.piste}
						{row.where.referee}
					</li>{/each}
			</ul>
		</details>
		{#if preview.overlaps.length}<p class="hint" role="status">
				<strong>{t('plan_overlaps')}</strong> · {preview.overlaps.join(', ')}
			</p>{/if}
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
	ul {
		max-height: 14rem;
		overflow: auto;
	}
	summary {
		cursor: pointer;
	}
</style>
