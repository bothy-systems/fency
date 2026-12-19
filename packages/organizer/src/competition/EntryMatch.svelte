<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	import type { Fencer } from '@fency/rules/competition';
	const { t } = useI18n();
	let {
		matches,
		drawnIn,
		check,
		distinct
	}: {
		matches: Fencer[];
		drawnIn: Set<string>;
		check: (one: Fencer) => void;
		distinct: () => void;
	} = $props();
</script>

<div class="matches" role="alert">
	<strong>{t('entry_possible')}</strong>
	{#each matches as one (one.id)}
		<div>
			<span>{[one.name, one.club, one.nation, one.licence].filter(Boolean).join(' · ')}</span>
			{#if one.present || drawnIn.has(one.id)}
				<strong>{t('here_aa3b17')} ✓</strong>
			{:else}
				<button type="button" class="button quiet" onclick={() => check(one)}
					>{t('entry_check')}</button
				>
			{/if}
		</div>
	{/each}
	<button type="button" class="link-button" onclick={distinct}>{t('entry_namesake')}</button>
</div>

<style>
	.matches {
		border-inline-start: 3px solid var(--ink);
		padding-inline-start: var(--space-2);
		margin-block: var(--space-2);
	}
	.matches div {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-block: var(--space-1);
		overflow-wrap: anywhere;
	}
</style>
