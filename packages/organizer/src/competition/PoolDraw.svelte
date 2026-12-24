<script lang="ts">
	// The last step before a round's pools are drawn: how their sheets are ordered, whether a
	// redraw takes the free pistes, and the draw itself.
	import { useI18n } from '../i18n/index.ts';

	let {
		total,
		round,
		team,
		official,
		redraw,
		capacity,
		draw
	}: {
		total: number;
		round: number;
		team: boolean;
		/** An FIE competition, whose pool sheets are in an order drawn by lot. */
		official: boolean;
		/** This round was drawn before, and its scores can be restored. */
		redraw: boolean;
		/** How many pistes the tournament has. */
		capacity: number;
		draw: (shuffleSheet: boolean, assignPistes: boolean) => void;
	} = $props();
	const { t } = useI18n();
	let assignPistes = $state(false);
	// FIE o.68.3 requires sheet lots for official events. Local events can retain seed order.
	let shuffleSheet = $derived(official);
</script>

<label>
	<input type="checkbox" bind:checked={shuffleSheet} />
	{t(team ? 'team_pool_shuffle_label' : 'pool_shuffle_label')}
</label>
{#if redraw}
	<p class="hint">{t('redraw_pistes')}</p>
	{#if capacity}<label
			><input type="checkbox" bind:checked={assignPistes} />{t('free_pistes')}</label
		>{/if}
{/if}
<button
	class="button"
	data-draw
	onclick={() => {
		draw(shuffleSheet, redraw && assignPistes);
		assignPistes = false;
	}}
>
	{t('draw_value1_831f85', {
		value1: total > 1 ? t('round_value1_c8a753', { value1: round }) : t('the_pools_ce5934')
	})}
</button>

<style>
	label {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-bottom: var(--space-2);
		font-size: var(--text-sm);
	}
</style>
