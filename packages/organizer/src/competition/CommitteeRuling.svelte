<script lang="ts">
	import { untrack } from 'svelte';
	import type { BarrageState, KeptRuling } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		draw,
		ruling,
		resolveTie
	}: {
		draw: string;
		ruling: NonNullable<BarrageState['ruling']>;
		resolveTie: (draw: string, value: KeptRuling) => Promise<void>;
	} = $props();
	let reason = $state(untrack(() => ruling.reason));
	let selected = $state(untrack(() => [...ruling.selected]));
</script>

<details open={!ruling.selected.length} class="no-print">
	<summary>{t('committee_ruling')}</summary>
	<fieldset>
		<legend>{t('committee_ruling')} · {selected.length} / {ruling.spots}</legend>
		{#each ruling.tied as fencer (fencer.id)}
			<label class="inline-check"
				><input
					type="checkbox"
					value={fencer.id}
					bind:group={selected}
					disabled={selected.length >= ruling.spots && !selected.includes(fencer.id)}
				/>{fencer.name}</label
			>
		{/each}
		<label>{t('ruling_reason')} <input bind:value={reason} maxlength="300" /></label>
		<button
			type="button"
			class="button"
			disabled={selected.length !== ruling.spots || !reason.trim()}
			onclick={() => resolveTie(draw, { basis: ruling.basis, selected, reason: reason.trim() })}
			>{t('save_these_f15a6c')}</button
		>
	</fieldset>
</details>

<style>
	fieldset {
		border: 0;
		padding: 0;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	details {
		margin-block: var(--space-3);
	}
</style>
