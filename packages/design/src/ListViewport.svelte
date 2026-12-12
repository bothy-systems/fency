<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	/** Keep filters within a long list, below the host page's measured navigation. */
	let {
		offset = '0px',
		controls,
		children
	}: { offset?: string; controls: Snippet; children: Snippet } = $props();
	let height = $state(0);
	let viewport = $state(0);
	let toolbar = $state<HTMLDivElement>();
	let toolHeight = $state(0);
	const long = $derived(viewport > 0 && height > viewport);
	async function filtered() {
		if (!toolbar || !long) return;
		const node = toolbar;
		const top = parseFloat(getComputedStyle(node).top);
		await tick();
		// A short match list can move the active search box above the visible page.
		if (node.contains(document.activeElement) && node.getBoundingClientRect().top < top - 1)
			node.scrollIntoView({ block: 'start' });
	}
</script>

<svelte:window bind:innerHeight={viewport} />
<div
	class="list-viewport"
	class:long
	bind:offsetHeight={height}
	style:--list-offset={offset}
	style:--tools-height={toolHeight + 'px'}
>
	<div
		class="list-toolbar"
		bind:this={toolbar}
		bind:offsetHeight={toolHeight}
		oninput={filtered}
		onchange={filtered}
	>
		{@render controls()}
	</div>
	{@render children()}
</div>

<style>
	.list-viewport {
		min-width: 0;
	}
	.list-toolbar {
		margin-block: 0;
		background: var(--paper);
	}
	@media screen and (min-width: 65rem) and (min-height: 40rem) {
		.long .list-toolbar {
			position: sticky;
			top: var(--list-offset);
			z-index: 1;
			box-shadow: 0 1px var(--rule);
		}
		.long :global(:focus) {
			scroll-margin-top: calc(var(--list-offset) + var(--tools-height));
		}
	}
	@media print {
		.list-toolbar {
			display: none;
		}
	}
</style>
