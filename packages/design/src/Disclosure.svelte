<script lang="ts">
	import type { Snippet } from 'svelte';
	/** A compact, keyboard-accessible summary. Mount expensive content only while expanded. */
	let {
		label,
		detail,
		children,
		open = $bindable(false)
	}: { label: string; detail?: string; children: Snippet; open?: boolean } = $props();
</script>

<details bind:open>
	<summary
		><span
			><strong>{label}</strong>{#if detail}<small>{detail}</small>{/if}</span
		></summary
	>
	{#if open}<div>{@render children()}</div>{/if}
</details>

<style>
	details {
		border-block-start: 1px solid var(--rule);
		min-width: 0;
	}
	summary {
		cursor: pointer;
		display: flex;
		gap: var(--space-1);
		align-items: baseline;
		padding-block: var(--space-2);
		font-size: var(--text-sm);
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary::before {
		content: '▶' / '';
		font-size: 0.7em;
	}
	details[open] summary::before {
		transform: rotate(90deg);
	}
	span {
		display: flex;
		align-items: baseline;
		flex: 1;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		justify-content: space-between;
		overflow-wrap: anywhere;
	}
	strong {
		font-weight: 600;
	}
	small {
		font: inherit;
		font-weight: 400;
		color: var(--ink-soft);
		font-variant-numeric: tabular-nums;
	}
	div {
		padding-block-end: var(--space-2);
	}
</style>
