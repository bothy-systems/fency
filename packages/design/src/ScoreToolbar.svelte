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
		margin-bottom: var(--space-1);
		border-bottom: 1px solid var(--rule);
		background: var(--paper);
	}
	.scroll {
		flex-wrap: nowrap;
		overflow-x: auto;
		white-space: nowrap;
		padding-inline: 3px;
		/* Local covers hide each edge shadow at the corresponding scroll limit. */
		background:
			linear-gradient(to right, var(--paper) 50%, transparent) left / 28px 100% local,
			linear-gradient(to left, var(--paper) 50%, transparent) right / 28px 100% local,
			linear-gradient(to right, rgb(0 0 0 / 12%), transparent) left / 14px 100%,
			linear-gradient(to left, rgb(0 0 0 / 12%), transparent) right / 14px 100% var(--paper);
		background-repeat: no-repeat;
	}
	.score-toolbar :global(input[type='search']),
	.score-toolbar :global(select) {
		min-height: 2.375rem;
		font-size: var(--text-sm);
	}
	@media screen and (min-width: 65rem) and (min-height: 40rem) {
		.score-toolbar {
			position: sticky;
			top: calc(var(--pane-top, 0px) + var(--event-bar-height, 3.6rem));
			z-index: 1;
		}
	}
</style>
