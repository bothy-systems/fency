<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		entered,
		present,
		filter = $bindable()
	}: { entered: number; present: number; filter: 'all' | 'here' | 'missing' } = $props();
</script>

<div class="scope-size" data-widest={t('ux_missing', { value1: entered })}>
	<select class="scope" aria-label={t('here_aa3b17')} bind:value={filter}>
		<option value="all">{t('fency_overview_filter_all')} ({entered})</option>
		<option value="here">{t('here_aa3b17')} ({present})</option>
		<option value="missing">{t('ux_missing', { value1: entered - present })}</option>
	</select>
</div>

<style>
	.scope-size {
		display: grid;
		font-size: var(--text-sm);
		min-width: 0;
	}
	.scope-size::after {
		content: attr(data-widest);
		visibility: hidden;
		height: 0;
		font-variant-numeric: tabular-nums;
		padding-inline: 2rem;
	}
	.scope {
		font-variant-numeric: tabular-nums;
		width: auto;
		max-width: 100%;
		min-height: var(--target);
		font-size: var(--text-sm);
	}
	@container roster (max-width: 40rem) {
		.scope {
			width: 100%;
			min-width: 0;
		}
	}
</style>
