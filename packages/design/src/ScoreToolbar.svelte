<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		children,
		actions,
		scroll = false
	}: { children: Snippet; actions?: Snippet; scroll?: boolean } = $props();
</script>

<div class="score-toolbar no-print" class:scroll>
	{@render children()}
	{#if actions}<div class="work-tools actions">{@render actions()}</div>{/if}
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
	/* A sticky toolbar is a stacking context. Its dialog must cover the tabs and action bar too. */
	.score-toolbar:has(:global([aria-modal='true'])) {
		z-index: 50;
	}
	.actions {
		/* Account for assignment controls before they disappear on first score. */
		flex: 0 1 auto;
		min-width: min(100%, 37rem);
		justify-content: flex-end;
		margin: 0 0 0 auto;
		gap: var(--space-1) var(--space-3);
	}
	.actions :global(> .link-button) {
		display: inline-flex;
		align-items: center;
		margin-inline-start: 0;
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
