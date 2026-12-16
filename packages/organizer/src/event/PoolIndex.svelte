<script lang="ts">
	import { usePoolDrafts } from './pool-drafts.ts';
	import { tick, onMount, type Snippet } from 'svelte';
	import { focusScore, nextScore } from './score-navigation.ts';
	import { ScoreToolbar, SegmentedTabs } from '@fency/design/ui';
	import type { DrawnPools } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		drawn,
		target,
		actions: more,
		tag,
		schedule,
		assignments,
		printSheets,
		round,
		panel,
		view = $bindable(),
		incomplete = $bindable()
	}: {
		actions: Snippet;
		tag: string;
		schedule?: Snippet;
		assignments: Snippet<[boolean]>;
		printSheets: () => void;
		drawn: DrawnPools;
		target: number;
		round: number;
		panel: string;
		view: string;
		incomplete: boolean;
	} = $props();
	const drafts = usePoolDrafts();
	onMount(() => {
		// Another event can change the preferred view while this bout is unfinished.
		try {
			const saved = localStorage.getItem('fency-pool-view');
			const preferred = saved === 'sheet' || saved === 'bouts' ? saved : 'all';
			view = preferred === 'all' ? preferred : (drafts.viewFor(drawn, target) ?? preferred);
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
		const remaining = outstanding[i];
		return [
			t('pool_value1_29a55d', { value1: i + 1 }),
			piste && t('piste_value1_53dc37', { value1: piste }),
			remaining ? t('ux_remaining', { value1: remaining }) : '✓'
		]
			.filter(Boolean)
			.join(' · ');
	}
	function jump(number: number) {
		const el = document.getElementById('pool-card-' + round + '-' + number);
		const field = el && nextScore(el);
		(field ?? el)?.scrollIntoView({ block: 'center' });
		focusScore(field);
	}
	let scheduleDraw = $state<string>();
	async function toggleSchedule(draw: string) {
		scheduleDraw = scheduleDraw === draw ? undefined : draw;
		if (!scheduleDraw) return;
		await tick();
		// The toolbar can be pinned while the start of the round is offscreen.
		document.getElementById('schedule' + tag)?.scrollIntoView({ block: 'nearest' });
	}
	const expanded = $derived(scheduleDraw === drawn.draw);
</script>

<ScoreToolbar>
	{#snippet actions()}{@render assignments(false)}
		<button class="link-button" onclick={printSheets}>{t('print_the_pool_076170')}</button>
		{#if schedule}
			<button
				type="button"
				class="link-button schedule-toggle"
				aria-expanded={expanded}
				aria-controls="schedule{tag}"
				onclick={() => toggleSchedule(drawn.draw)}>{t('pool_schedule_heading')}</button
			>
		{/if}
		{@render more()}{/snippet}
	<SegmentedTabs
		label={t('pools_d46fbd')}
		value={view}
		items={[
			{ id: panel + '-all', controls: panel, value: 'all', label: t('fency_overview_filter_all') },
			{ id: panel + '-sheet', controls: panel, value: 'sheet', label: t('pools_ux_view') },
			{ id: panel + '-bouts', controls: panel, value: 'bouts', label: t('sparring_bouts_tab') }
		]}
		onchange={setView}
	/>
	<label
		><input type="checkbox" bind:checked={incomplete} disabled={drawn.bouts === drawn.fenced} />
		{t('ux_incomplete')}</label
	>
	{#if showJumps}
		{@const many = outstanding.filter((n) => n || !incomplete).length > 2}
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

{#if schedule}
	<div
		id="schedule{tag}"
		class="schedule no-print"
		hidden={!expanded}
		role="region"
		aria-label={t('pool_schedule_heading')}
	>
		{#if drawn.fenced}<div class="work-tools assignments">
				{@render assignments(true)}
			</div>{/if}
		{@render schedule()}
	</div>
{/if}

<style>
	@media screen {
		.schedule-toggle::after {
			content: '▾' / '';
			margin-inline-start: var(--space-1);
		}
		.schedule-toggle[aria-expanded='true']::after {
			content: '▴' / '';
		}
		.schedule {
			scroll-margin-top: calc(var(--pane-top, 0px) + var(--event-bar-height, 3.6rem) + 7rem);
			padding-block: var(--space-2);
			border-bottom: 1px solid var(--rule);
		}
		.assignments:empty {
			display: none;
		}
	}
	.picker:not(.many) {
		display: none;
	}
	.done {
		color: var(--ink-soft);
	}
	@media (max-width: 90rem) {
		.jump {
			display: none;
		}
		.picker:not(.many) {
			display: block;
		}
		.picker {
			flex: 1;
			min-width: 5rem;
			max-width: 8rem;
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
		margin-inline-end: var(--space-1);
		font-size: var(--text-sm);
		cursor: pointer;
		font-weight: 600;
	}
	label:has(:disabled) {
		cursor: default;
		color: var(--ink-soft);
	}
	label:has(:checked) {
		color: var(--accent);
	}
	.jump:hover,
	.jump:focus-visible {
		background: var(--accent-soft);
	}
	button.jump {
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
