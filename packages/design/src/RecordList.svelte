<script lang="ts" generics="T extends { id: string }">
	import type { Snippet } from 'svelte';

	/** The one list of things you can open: name, what it is, and its state, a rule between each. */
	let {
		label,
		items,
		href,
		name,
		level = 2,
		detail,
		meta,
		status
	}: {
		label: string;
		items: readonly T[];
		href: (item: T) => string;
		name: (item: T) => string;
		level?: 2 | 3;
		detail?: Snippet<[T]>;
		meta?: Snippet<[T]>;
		status?: Snippet<[T]>;
	} = $props();
</script>

<ul aria-label={label}>
	{#each items as item (item.id)}
		<li>
			<div class="identity">
				<svelte:element this={`h${level}`} class="work-title"
					><a href={href(item)}>{name(item)}</a></svelte:element
				>
				{@render detail?.(item)}
			</div>
			<div class="meta work-meta">{@render meta?.(item)}</div>
			<div class="status">{@render status?.(item)}</div>
		</li>
	{/each}
</ul>

<style>
	ul {
		container-type: inline-size;
		margin: 0 0 var(--space-3);
		padding: 0;
		list-style: none;
		border-block-start: 1px solid var(--rule);
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 32% 20%;
		align-items: baseline;
		gap: var(--space-1) var(--space-2);
		padding-block: var(--space-2);
		border-block-end: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	.identity,
	.meta,
	.status {
		display: grid;
		gap: var(--space-0);
		min-width: 0;
	}
	.identity > :global(:first-child) {
		margin: 0;
	}
	.meta {
		font-variant-numeric: tabular-nums;
	}
	.status {
		justify-items: end;
		gap: var(--space-1);
	}
	@container (max-width: 42rem) {
		li {
			grid-template-columns: minmax(0, 1fr);
		}
		.status {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
		}
	}
</style>
