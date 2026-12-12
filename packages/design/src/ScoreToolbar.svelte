<script lang="ts">
	import type { Snippet } from 'svelte';
	let { children, scroll = false }: { children: Snippet; scroll?: boolean } = $props();
</script>

<div class="score-toolbar no-print" class:scroll>
	{@render children()}
</div>

<style>
	.score-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		padding-block: var(--space-1);
		margin-bottom: var(--space-2);
		border-bottom: 1px solid var(--rule);
		background: var(--paper);
	}
	.scroll {
		flex-wrap: nowrap;
		overflow-x: auto;
		white-space: nowrap;
		padding-inline: 3px;
	}
	.score-toolbar :global(input[type='search']),
	.score-toolbar :global(select) {
		min-height: 2.375rem;
		font-size: var(--text-sm);
	}
	@media screen and (min-width: 65rem) and (min-height: 40rem) {
		.score-toolbar {
			position: sticky;
			top: calc(var(--pane-top, 0px) + 3.6rem);
			z-index: 1;
		}
	}
</style>
