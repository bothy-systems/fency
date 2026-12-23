<script lang="ts">
	import { InputAction } from '@fency/design/ui';
	import type { DrawnPools, Fencer } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		drawn,
		unassigned,
		laterDrawn,
		team = false,
		late,
		markAbsent
	}: {
		drawn: DrawnPools;
		unassigned: Fencer[];
		laterDrawn: 'pools' | 'de' | null;
		team?: boolean;
		late: (draws: string, fencer: string, pool: number) => unknown;
		markAbsent: (id: string) => void;
	} = $props();
	const smallest = $derived(
		drawn.pools.reduce(
			(least, pool, at) =>
				pool.fencers.length < (drawn.pools[least]?.fencers.length ?? Infinity) ? at : least,
			0
		)
	);
	const available = (number: number) => (drawn.pools[number]?.fencers.length ?? 16) < 16;
</script>

{#each unassigned as fencer (fencer.id)}
	<form
		class="late"
		data-late
		tabindex="-1"
		onsubmit={(sent) => {
			sent.preventDefault();
			const pool = sent.currentTarget.pool?.value;
			if (!laterDrawn && pool && available(Number(pool)))
				void late(drawn.draw, fencer.id, Number(pool));
		}}
	>
		{#if laterDrawn}
			<span role="alert"
				>{t('value1_is_here_eae9af', {
					value1: fencer.name,
					value2: laterDrawn === 'pools' ? t('round_2_is_f502bc') : t('the_tableau_is_b555c1'),
					value3: laterDrawn === 'pools' ? t('the_later_draws_ed8994') : t('the_tableau_f7d6c0')
				})}</span
			>
		{:else}
			<span role="alert">{t('value1_is_here_12158d', { value1: fencer.name })}</span>
			{#if available(smallest)}
				<div class="assign">
					<label class="sr-only" for="late-pool-{fencer.id}">{t('add_them_to_9972b7')}</label>
					<InputAction
						><select id="late-pool-{fencer.id}" name="pool" value={smallest}>
							{#each drawn.pools as pool, number (number)}
								<option value={number} disabled={pool.fencers.length >= 16}>
									{t(team ? 'team_pool_count_lower' : 'pool_value1_value2_c088ff', {
										value1: number + 1,
										value2: pool.fencers.length
									})}
								</option>
							{/each}
						</select>
						<button class="button">{t('add_value1_470600', { value1: fencer.name })}</button
						></InputAction
					>
				</div>
			{:else}
				<span>{t('late_full')}</span>
			{/if}
		{/if}
		<button type="button" class="link-button" onclick={() => markAbsent(fencer.id)}
			>{t('late_absent')}</button
		>
	</form>
{/each}

<style>
	.late {
		background: var(--sun-soft);
		border-inline-start: 3px solid var(--sun-ink);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
		padding: var(--space-2);
	}
	.assign {
		min-width: 0;
	}
</style>
