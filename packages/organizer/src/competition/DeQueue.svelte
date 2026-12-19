<script lang="ts">
	import { ScoreToolbar, SegmentedTabs } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let field = $state<HTMLInputElement>();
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
		<div class="lookup">
			<input
				bind:this={field}
				data-queue-search
				type="search"
				aria-label={t('ux_search')}
				placeholder={t('de_find_bout') + ' · #12'}
				bind:value={search}
			/>
			<span class="found" aria-live="polite"
				>{#if search.trim() && found}{found} / {ready}{/if}</span
			>
		</div>
	{/if}
	{#if waiting}<small>{t('machine_waiting')} · {waiting}</small>{/if}
</ScoreToolbar>
{#if queue && !found}
	<p class="hint no-print" role="status">
		{t('ux_ready')} · {search ? '0 / ' + ready : 0}
		{#if search}<button
				class="link-button"
				onclick={() => {
					search = '';
					field?.focus();
				}}>{t('import_clear')}</button
			>
		{:else}<button class="link-button" onclick={() => onchange(false)}>{t('tableau_e86755')}</button
			>{/if}
	</p>
{/if}

<style>
	.found {
		font-size: var(--text-sm);
		color: var(--ink-soft);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		min-width: 7ch;
	}
	small {
		color: var(--ink-soft);
		margin-inline-start: auto;
	}
	.lookup {
		display: flex;
		align-items: center;
		width: min(19rem, 100%);
		gap: var(--space-1);
	}
	input {
		min-width: 0;
		flex: 1;
	}
	@media (max-width: 48rem) {
		.lookup {
			order: 2;
			flex: 1 1 100%;
		}
	}
</style>
