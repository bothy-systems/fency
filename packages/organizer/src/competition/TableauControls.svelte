<script lang="ts">
	import { type Snippet, tick } from 'svelte';
	import { ActionMenu } from '@fency/design/ui';
	// Bout-committee tableau controls: Hold/Release from public live results + logged manual swaps.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import {
		canSwapInTableau,
		get,
		put,
		type DrawnTableau,
		type TableauSwap
	} from '@fency/rules/competition';
	import type { State } from '@fency/rules/kept';

	let {
		tools,
		secondary,
		confirming,
		compact,
		team = false,
		log,
		event,
		ordinal,
		table,
		onwrites
	}: {
		tools: Snippet;
		secondary: Snippet;
		confirming: boolean;
		compact: boolean;
		team?: boolean;
		log: State;
		event: string;
		ordinal: number;
		table: DrawnTableau;
		onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
	} = $props();

	let firstId = $state('');
	let secondId = $state('');
	let reason = $state('');
	let swapError = $state('');

	const swappable = $derived(table.seeds.filter((s) => !table.fencedIds.has(s.fencer.id)));

	function toggleHeld(held: boolean) {
		const current = get(log, 'tableau', event, ordinal);
		if (!current) return;
		const next = { ...current };
		if (held) next.held = true;
		else delete next.held;
		void onwrites([put('tableau', event, ordinal, next)], false);
	}

	function submitSwap(submitted: SubmitEvent) {
		submitted.preventDefault();
		swapError = '';
		const check = canSwapInTableau(table, firstId, secondId);
		if (!check.ok) {
			swapError =
				check.reason === 'fenced'
					? t(team ? 'team_tableau_swap_fenced_error' : 'tableau_swap_fenced_error')
					: '';
			return;
		}
		const existing: TableauSwap[] = get(log, 'swap', event, table.id) ?? [];
		const next: TableauSwap[] = [
			...existing,
			{ pair: [firstId, secondId], ...(reason.trim() ? { reason: reason.trim() } : {}) }
		];
		void onwrites([put('swap', event, table.id, next)], false);
		firstId = '';
		secondId = '';
		reason = '';
	}

	function undoSwap(index: number) {
		const existing: TableauSwap[] = get(log, 'swap', event, table.id) ?? [];
		const next = existing.filter((_, i) => i !== index);
		void onwrites([put('swap', event, table.id, next.length ? next : null)], false);
	}
	let swapping = $state(false);
	let swapForm = $state<HTMLFormElement>();
	async function startSwap() {
		swapping = true;
		await tick();
		swapForm?.querySelector('select')?.focus();
	}
</script>

{#if !compact}
	<div class="work-tools no-print">
		{@render tools()}
		{#if !confirming}<ActionMenu label={t('more_d47d7c')} align="end">
				{#if !table.held}<button type="button" onclick={() => toggleHeld(true)}
						>{t('tableau_hold_button')}</button
					>{/if}
				{#if swappable.length >= 2}<button type="button" onclick={startSwap}
						>{t(team ? 'team_tableau_swap_summary' : 'tableau_swap_summary')}</button
					>{/if}
				{@render secondary()}
			</ActionMenu>{/if}
	</div>
{/if}
<div class="tableau-controls no-print">
	{#if table.held}
		<p class="held-banner">
			<span role="status">{t('tableau_held_banner')}</span>
			<button type="button" class="button" onclick={() => toggleHeld(false)}>
				{t('tableau_release_button')}
			</button>
		</p>
	{/if}
	{#if !compact}
		{#if table.manualSwaps.length}
			<ul class="swap-list">
				{#each table.manualSwaps as swap (swap.index)}
					<li>
						<span>
							{t('tableau_swap_record', {
								value1: swap.pair[0].name,
								value2: swap.seedA,
								value3: swap.pair[1].name,
								value4: swap.seedB,
								value5: swap.reason ? ` (${swap.reason})` : ''
							})}
						</span>
						{#if !swap.fenced}
							<button type="button" class="link-button" onclick={() => undoSwap(swap.index)}>
								{t('tableau_swap_undo')}
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#if swappable.length >= 2}
			<details bind:open={swapping} class="work-fold swap-panel work-section">
				<summary>{t(team ? 'team_tableau_swap_summary' : 'tableau_swap_summary')}</summary>
				<form bind:this={swapForm} class="swap-form" onsubmit={submitSwap}>
					<label>
						<span>{t(team ? 'team_tableau_swap_first' : 'tableau_swap_first')}</span>
						<select bind:value={firstId} required>
							<option value=""></option>
							{#each swappable as entry (entry.fencer.id)}
								<option value={entry.fencer.id}>#{entry.seed} {entry.fencer.name}</option>
							{/each}
						</select>
					</label>
					<label>
						<span>{t(team ? 'team_tableau_swap_second' : 'tableau_swap_second')}</span>
						<select bind:value={secondId} required>
							<option value=""></option>
							{#each swappable as entry (entry.fencer.id)}
								<option value={entry.fencer.id} disabled={entry.fencer.id === firstId}
									>#{entry.seed} {entry.fencer.name}</option
								>
							{/each}
						</select>
					</label>
					<label>
						<span>{t('tableau_swap_reason')}</span>
						<input type="text" maxlength="200" bind:value={reason} />
					</label>
					<button
						type="submit"
						class="button quiet"
						disabled={!firstId || !secondId || firstId === secondId}
					>
						{t(team ? 'team_tableau_swap_apply' : 'tableau_swap_apply')}
					</button>
				</form>
				{#if swapError}
					<p class="error" role="alert">{swapError}</p>
				{/if}
			</details>
		{/if}
	{/if}
</div>

<style>
	.work-tools > :global(.action-menu:last-child) {
		margin-inline-start: auto;
	}
	.tableau-controls:not(:has(> :not(.swap-panel), > .swap-panel[open])),
	.swap-panel:not([open]) {
		display: none;
	}
	.tableau-controls {
		display: grid;
		gap: var(--space-2);
		margin-block: var(--space-2);
	}
	.held-banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--accent-border);
		border-radius: var(--radius-sm);
		background: var(--accent-soft);
	}
	.swap-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: var(--space-1);
		font-size: var(--text-sm);
	}
	.swap-list li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.swap-form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.swap-form label {
		display: grid;
		gap: 0.25rem;
		flex: 1 1 11rem;
		min-width: 0;
		max-width: 100%;
		font-size: var(--text-sm);
	}
</style>
