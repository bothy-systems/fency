<script lang="ts">
	import { nextScore } from './score-navigation.ts';
	import { ScoreToolbar } from '@fency/design/ui';
	import type { DrawnPools } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		drawn,
		round,
		view = $bindable(),
		incomplete = $bindable()
	}: { drawn: DrawnPools; round: number; view: string; incomplete: boolean } = $props();
	$effect(() => {
		try {
			view = localStorage.getItem('fency-pool-view') ?? 'all';
		} catch {
			/* Optional desk preference. */
		}
	});
	function setView(value: string) {
		view = value;
		try {
			localStorage.setItem('fency-pool-view', value);
		} catch {
			/* Use this view for this round. */
		}
	}
	const outstanding = $derived(
		drawn.pools.map((p) => p.bouts.filter((b) => !b.annulled && !b.result).length)
	);
	const showJumps = $derived(
		incomplete ? outstanding.filter(Boolean).length > 1 : drawn.pools.length > 1
	);
	function caption(i: number) {
		const piste = drawn.pools[i]?.where.piste;
		return [
			t('pool_value1_29a55d', { value1: i + 1 }),
			piste && t('piste_value1_53dc37', { value1: piste }),
			outstanding[i] || '✓'
		]
			.filter(Boolean)
			.join(' · ');
	}
	function jump(number: number) {
		const el = document.getElementById('pool-card-' + round + '-' + number);
		const field = el && nextScore(el);
		(field ?? el)?.scrollIntoView({ block: 'center' });
		field?.focus({ preventScroll: true });
	}
</script>

<ScoreToolbar>
	<select
		aria-label={t('pools_ux_view')}
		value={view}
		onchange={(e) => setView(e.currentTarget.value)}
	>
		<option value="all">{t('fency_overview_filter_all')}</option>
		<option value="sheet">{t('pools_ux_view')}</option>
		<option value="bouts">{t('sparring_bouts_tab')}</option>
	</select>
	{#if drawn.bouts > drawn.fenced || incomplete}
		<label><input type="checkbox" bind:checked={incomplete} /> {t('ux_incomplete')}</label>
	{/if}
	{#if showJumps}
		{@const many = outstanding.filter((n) => n || !incomplete).length > 4}
		<select
			class="picker"
			class:many
			aria-label={t('pools_d46fbd')}
			onchange={(e) => {
				const picker = e.currentTarget;
				const n = Number(picker.value);
				picker.value = '';
				if (n) jump(n);
			}}
		>
			<option value="">{t('pools_d46fbd')}</option>
			{#each outstanding as count, i (i)}
				{#if !incomplete || count}<option value={i + 1}>{caption(i)}</option>{/if}
			{/each}
		</select>
		{#if !many}
			{#each outstanding as count, i (i)}
				{#if !incomplete || count}
					<button type="button" class="jump" class:done={!count} onclick={() => jump(i + 1)}
						>{caption(i)}</button
					>
				{/if}
			{/each}
		{/if}
	{/if}
</ScoreToolbar>

<style>
	.picker:not(.many) {
		display: none;
	}
	.done {
		color: var(--ink-soft);
	}
	@media (max-width: 64rem) {
		.jump {
			display: none;
		}
		.picker:not(.many) {
			display: block;
		}
		.picker {
			flex: 1;
			min-width: 5rem;
			max-width: 12rem;
		}
	}
	select {
		width: auto;
		max-width: 100%;
		min-width: 7rem;
	}
	label {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin-inline: 0.5rem auto;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	label:has(:checked) {
		color: var(--accent);
		font-weight: 600;
	}
	.jump:hover,
	.jump:focus-visible {
		background: var(--accent-soft);
	}
	button {
		font: inherit;
		cursor: pointer;
		color: var(--accent);
		background: none;
		border: 0;
		padding: 0.45rem 0.65rem;
		border-radius: var(--radius-xs);
		flex: none;
		font-size: var(--text-sm);
	}
</style>
