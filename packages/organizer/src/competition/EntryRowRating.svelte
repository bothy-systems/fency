<script lang="ts">
	import type { Fencer } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		fencer,
		pending,
		set
	}: {
		fencer: Fencer;
		pending?: { effective: string; write: [string, unknown] };
		set: (sets: [string, unknown][]) => unknown;
	} = $props();
</script>

{#if fencer.rating}
	<span class="rating-flag">{fencer.rating}</span>
{:else if fencer.ratingReport}
	<span class="rating-flag">
		{t('classification_report', { value1: fencer.ratingReport.reported })} · {fencer.ratingReport
			.observed}
	</span>
	{#if pending}
		<button
			type="button"
			class="link-button accept-rating no-print"
			aria-label="{t('classification_accept_one', { value1: pending.effective })} · {fencer.name}"
			onclick={() => void set([pending.write])}
		>
			{t('classification_accept_one', { value1: pending.effective })}
		</button>
	{/if}
{/if}

<style>
	.rating-flag {
		display: inline-flex;
		align-items: center;
		padding: 0.1rem 0.45rem;
		border-radius: 999px;
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1.3;
		white-space: nowrap;
		color: var(--ink-soft);
		background: var(--surface);
	}
	.accept-rating {
		font-size: var(--text-xs);
		white-space: nowrap;
	}
</style>
