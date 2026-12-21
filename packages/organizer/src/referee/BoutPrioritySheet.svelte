<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	import type { BoutFencer } from './bout-scorer.svelte.ts';

	const { t } = useI18n();

	let {
		sides,
		order,
		tiedScore,
		ondraw,
		oncancel
	}: {
		sides: [BoutFencer, BoutFencer];
		order: [0 | 1, 0 | 1];
		tiedScore: number;
		ondraw: (side?: 0 | 1) => void;
		oncancel: () => void;
	} = $props();
</script>

<div class="card priority-sheet" role="region" aria-label={t('ref_priority_sheet_title')}>
	<h2>{t('ref_priority_sheet_title')}</h2>
	<p>{t('ref_priority_sheet_body', { value1: tiedScore })}</p>
	<button type="button" class="button primary-draw" onclick={() => ondraw()}>
		{t('ref_priority_draw_random')}
	</button>
	<div class="manual-row">
		{#each order as sideIndex (sideIndex)}
			<button type="button" class="button quiet" onclick={() => ondraw(sideIndex)}>
				{t('ref_priority_give', { value1: sides[sideIndex].name })}
			</button>
		{/each}
	</div>
	<button type="button" class="link-button cancel-link" onclick={oncancel}>
		{t('card_cancel')}
	</button>
</div>

<style>
	.priority-sheet {
		display: grid;
		gap: var(--space-2);
		border-color: var(--warn-border);
		background: var(--warn-soft);
	}

	.priority-sheet h2 {
		margin: 0;
		font-size: var(--text-lg);
	}

	.priority-sheet p {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.primary-draw {
		width: 100%;
		min-height: 3.25rem;
	}

	.manual-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
	}

	.manual-row .button {
		min-height: 2.8rem;
		overflow-wrap: anywhere;
		line-height: 1.2;
	}

	.cancel-link {
		justify-self: start;
	}
</style>
