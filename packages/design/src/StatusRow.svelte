<script lang="ts">
	import type { Snippet } from 'svelte';
	let { label, children, action }: { label: string; children: Snippet; action?: Snippet } =
		$props();
</script>

<div class="status-row">
	<strong>{label}</strong>
	<div class="detail">{@render children()}</div>
	{#if action}<div class="action">{@render action()}</div>{/if}
</div>

<style>
	.status-row {
		display: grid;
		grid-template-columns: minmax(9rem, 26%) minmax(0, 1fr) auto;
		align-items: center;
		column-gap: var(--space-2);
		row-gap: var(--space-1);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.detail {
		display: flex;
		align-items: baseline;
		gap: var(--space-1);
		flex-wrap: wrap;
		color: var(--ink-soft);
	}
	.action {
		text-align: end;
	}
	@media (max-width: 56rem) {
		.status-row {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.detail {
			grid-column: 1/-1;
			grid-row: 2;
		}
		.action {
			grid-column: 2;
			grid-row: 1;
		}
	}
</style>
