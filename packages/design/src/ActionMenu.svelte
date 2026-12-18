<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		label,
		ariaLabel,
		compact = false,
		children,
		align = 'start'
	}: {
		label: string;
		ariaLabel?: string;
		compact?: boolean;
		children: Snippet;
		align?: 'start' | 'end';
	} = $props();
	let root: HTMLDetailsElement;
	let trigger: HTMLElement;
	let list: HTMLDivElement;
	let open = $state(false);
	// Native toggle events are queued. Install dismissal handlers before the next keypress.
	function toggle(event: MouseEvent) {
		event.preventDefault();
		// Safari may leave the previous input focused. Commit its edit before
		// evaluating menu actions such as discarding a draw with scores.
		if (!open) trigger.focus({ preventScroll: true });
		open = !open;
	}
	function close() {
		open = false;
		trigger.focus({ preventScroll: true });
	}
	function position() {
		const rect = trigger.getBoundingClientRect();
		const edge = 8;
		const left = align === 'end' ? rect.right - list.offsetWidth : rect.left;
		list.style.left =
			Math.max(
				edge,
				Math.min(left, document.documentElement.clientWidth - list.offsetWidth - edge)
			) + 'px';
		const above = rect.top - edge;
		const below = window.innerHeight - rect.bottom - edge;
		const up = below < list.scrollHeight + 6 && above > below;
		list.style.maxHeight = Math.max(0, (up ? above : below) - 6) + 'px';
		list.style.top = (up ? rect.top - list.offsetHeight - 6 : rect.bottom + 6) + 'px';
	}
	function outside(e: Event) {
		if (!e.composedPath().includes(root)) open = false;
	}
	function select(e: MouseEvent) {
		if (
			e.target instanceof Element &&
			list.contains(e.target) &&
			e.target.closest('button:not(:disabled),a[href]')
		)
			close();
	}
	function escape(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			close();
		}
	}
	$effect(() => {
		if (!open) return;
		position();
		document.addEventListener('pointerdown', outside);
		document.addEventListener('focusin', outside);
		// Let the action run before dismissing its menu and restoring focus.
		document.addEventListener('click', select);
		document.addEventListener('keydown', escape, true);
		window.addEventListener('resize', position);
		window.addEventListener('scroll', position, true);
		return () => {
			document.removeEventListener('pointerdown', outside);
			document.removeEventListener('focusin', outside);
			document.removeEventListener('click', select);
			document.removeEventListener('keydown', escape, true);
			window.removeEventListener('resize', position);
			window.removeEventListener('scroll', position, true);
		};
	});
</script>

<details class="action-menu no-print" bind:this={root} bind:open>
	<summary
		bind:this={trigger}
		onmousedown={(event) => {
			// A blur can reflow the toolbar. Transfer focus on click, after pointerup.
			if (event.button === 0) event.preventDefault();
		}}
		onclick={toggle}
		class:compact
		aria-label={ariaLabel ?? (compact ? label : undefined)}
		title={compact ? label : undefined}>{compact ? '···' : label}</summary
	>
	<div bind:this={list}>{@render children()}</div>
</details>

<style>
	summary {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		min-height: var(--target);
		padding-inline: 0.75em;
		font: 600 var(--text-sm)/1.25 var(--font-body);
		border: 1px solid var(--rule);
		list-style: none;
		cursor: pointer;
	}
	.compact {
		min-width: var(--target);
		border-color: transparent;
		color: var(--ink-soft);
		letter-spacing: 0.08em;
		font-weight: 700;
	}
	.compact::after {
		content: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover,
	details[open] summary {
		background: var(--hover);
	}
	summary::after {
		content: '▾' / '';
		color: var(--ink-soft);
	}
	div {
		position: fixed;
		z-index: 40;
		overflow: auto;
		min-width: min(12rem, calc(100vw - 1rem));
		max-width: min(24rem, calc(100vw - 1rem));
		background: var(--paper);
		border: 1px solid var(--rule);
		box-shadow: 0 4px 12px rgb(0 0 0 / 10%);
		padding: var(--space-0);
	}
	div :global(:is(button, a)) {
		display: flex;
		align-items: center;
		min-height: var(--target);
		width: 100%;
		padding: 0.5rem 0.75rem;
		text-align: start;
		font: 500 var(--text-sm)/1.3 var(--font-body);
		text-decoration: none;
		color: var(--ink);
		background: transparent;
		border: none;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	div :global(:is(button, a):hover:not(:disabled, :focus-visible)) {
		background: var(--hover);
	}
	div :global(.danger) {
		color: var(--bad);
	}
	div :global(.danger:not(:first-child)) {
		border-top: 1px solid var(--rule);
	}
	div :global(:disabled) {
		opacity: 0.55;
		cursor: default;
	}
</style>
