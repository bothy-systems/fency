<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		label,
		children,
		align = 'center'
	}: { label: string; children?: Snippet; align?: 'start' | 'center' | 'end' } = $props();
	const id = $props.id();
	const anchor = `--chart-${id.replaceAll(':', '')}`;
	let dismissed = $state(false);
	let hovered = $state(false);
	let targetEl = $state<HTMLSpanElement | null>(null);

	const onPointerEnter = () => {
		hovered = true;
		dismissed = false;
	};
	const onPointerLeave = () => {
		hovered = false;
		dismissed = false;
	};

	$effect(() => {
		const el = targetEl;
		if (!el) return;
		el.addEventListener('pointerenter', onPointerEnter);
		el.addEventListener('pointerleave', onPointerLeave);
		return () => {
			el.removeEventListener('pointerenter', onPointerEnter);
			el.removeEventListener('pointerleave', onPointerLeave);
		};
	});
</script>

<svelte:window
	onkeydown={(ev) => {
		if (ev.key === 'Escape' && hovered && !dismissed) {
			ev.preventDefault();
			dismissed = true;
		}
	}}
/>

<span
	bind:this={targetEl}
	class="target"
	class:start={align === 'start'}
	class:end={align === 'end'}
	class:dismissed
	data-chart-tooltip
>
	<button
		type="button"
		aria-label={label}
		style:anchor-name={anchor}
		onfocus={() => (dismissed = false)}
		onblur={() => (dismissed = false)}
		onkeydown={(ev) => {
			if (ev.key === 'Escape' && !dismissed) {
				ev.preventDefault();
				ev.stopPropagation();
				dismissed = true;
			}
		}}
	>
		{#if children}{@render children()}{/if}
	</button>
	<span {id} role="tooltip" style:position-anchor={anchor}>{label}</span>
</span>

<style>
	.target {
		position: relative;
		display: inline-flex;
		width: 100%;
		height: 100%;
	}
	button {
		display: inline-flex;
		align-items: center;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: help;
	}
	button:focus-visible {
		outline: 4px solid var(--ink);
		outline-offset: 3px;
		border-radius: var(--radius-sm);
	}
	[role='tooltip'] {
		display: none;
		position: absolute;
		z-index: 10;
		bottom: 100%;
		left: 50%;
		translate: -50% 0;
		width: max-content;
		max-width: min(22rem, calc(100vw - 1rem));
		padding: 0.4rem 0.65rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--ink);
		color: var(--paper);
		font: 400 var(--text-sm) / 1.4 var(--font-body);
		text-align: left;
		white-space: normal;
		box-shadow: 0 3px 12px color-mix(in srgb, var(--ink) 16%, transparent);
	}
	.start [role='tooltip'] {
		left: 0;
		translate: 0 0;
	}
	.end [role='tooltip'] {
		left: auto;
		right: 0;
		translate: 0 0;
	}
	.target:not(.dismissed, [data-dismissed]):hover > [role='tooltip'],
	.target:not(.dismissed, [data-dismissed]):focus-within > [role='tooltip'] {
		display: block;
	}
	/* Fixed anchors escape the scrolling bars and tables without adding page scripts. */
	@supports (position-area: top) {
		[role='tooltip'] {
			position: fixed;
			inset: auto;
			translate: none;
			position-area: top;
			position-try-fallbacks: flip-block, flip-inline;
		}
		.start [role='tooltip'],
		.end [role='tooltip'] {
			inset: auto;
			translate: none;
		}
	}
</style>
