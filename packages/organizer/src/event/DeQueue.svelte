<script lang="ts">
	import { ScoreToolbar, SegmentedTabs } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		panel,
		queue,
		ready,
		waiting,
		found,
		search = $bindable(),
		onchange
	}: {
		panel: string;
		queue: boolean;
		ready: number;
		waiting: number;
		found: number;
		search: string;
		onchange: (value: boolean) => void;
	} = $props();
</script>

<ScoreToolbar>
	<SegmentedTabs
		label={t('direct_elimination_0df0c0')}
		value={queue ? 'ready' : 'tableau'}
		items={[
			{ id: panel + '-all', controls: panel, value: 'tableau', label: t('tableau_e86755') },
			{ id: panel + '-ready', controls: panel, value: 'ready', label: t('ux_ready'), count: ready }
		]}
		onchange={(value) => onchange(value === 'ready')}
	/>
	{#if queue}
		<input
			data-queue-search
			type="search"
			aria-label={t('ux_search')}
			placeholder={t('de_find_bout')}
			bind:value={search}
		/>
	{/if}
	{#if waiting}<small>{t('machine_waiting')} · {waiting}</small>{/if}
</ScoreToolbar>
{#if queue && !found}
	<p class="hint no-print" role="status">
		{t('ux_ready')} · 0
		{#if search}<button class="link-button" onclick={() => (search = '')}
				>{t('fency_overview_filter_all')}</button
			>
		{:else}<button class="link-button" onclick={() => onchange(false)}>{t('tableau_e86755')}</button
			>{/if}
	</p>
{/if}

<style>
	small {
		color: var(--ink-soft);
		margin-left: auto;
	}
	input {
		width: min(17rem, 100%);
	}
</style>
