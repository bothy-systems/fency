<script module lang="ts">
	const modalStack: symbol[] = [];
	let savedBodyOverflow = '';

	const FOCUSABLE =
		'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [tabindex]:not([tabindex="-1"])';

	function focusablesIn(root: HTMLElement): HTMLElement[] {
		return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
			(el) => !el.hasAttribute('hidden') && el.offsetParent !== null
		);
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Accessible overlay dialog with Escape dismissal, Tab focus trap, backdrop click, focus restore and print passthrough. */
	let {
		title = '',
		titleId = '',
		eyebrow = '',
		subtitle = '',
		closeLabel,
		showClose = true,
		maxWidth = '54rem',
		align = 'center',
		zIndex = 50,
		hideOnPrint = false,
		fullBleed = false,
		onclose,
		titleContent,
		headerExtra,
		children
	}: {
		title?: string;
		titleId?: string;
		eyebrow?: string;
		subtitle?: string;
		closeLabel: string;
		showClose?: boolean;
		maxWidth?: string;
		/** Use start for mode switches where the content height can change significantly. */
		align?: 'center' | 'start';
		zIndex?: number;
		hideOnPrint?: boolean;
		/** Child provides its own visible title and close button. */
		fullBleed?: boolean;
		onclose: () => void;
		titleContent?: Snippet;
		headerExtra?: Snippet;
		children: Snippet;
	} = $props();

	const fallbackTitleId = $props.id();
	const resolvedTitleId = $derived(titleId || fallbackTitleId);
	let dialogEl = $state<HTMLElement | null>(null);
	const token = Symbol('modal');

	$effect(() => {
		const previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		if (modalStack.length === 0) {
			savedBodyOverflow = document.body.style.overflow;
			document.body.style.overflow = 'hidden';
		}
		modalStack.push(token);
		dialogEl?.focus({ preventScroll: true });

		return () => {
			const idx = modalStack.lastIndexOf(token);
			if (idx >= 0) modalStack.splice(idx, 1);
			if (modalStack.length === 0) {
				document.body.style.overflow = savedBodyOverflow;
			}
			if (previousFocus && previousFocus.isConnected) {
				previousFocus.focus({ preventScroll: true });
			}
		};
	});

	function handleKeydown(ev: KeyboardEvent) {
		if (ev.defaultPrevented || modalStack.at(-1) !== token) return;
		if (ev.key === 'Escape') {
			ev.preventDefault();
			onclose();
			return;
		}
		if (ev.key === 'Tab' && dialogEl) {
			const nodes = focusablesIn(dialogEl);
			const first = nodes[0];
			const last = nodes.at(-1);
			if (!first || !last) {
				ev.preventDefault();
				dialogEl.focus({ preventScroll: true });
				return;
			}
			const active = document.activeElement;
			if (ev.shiftKey) {
				if (active === first || active === dialogEl || !dialogEl.contains(active)) {
					ev.preventDefault();
					last.focus();
				}
			} else if (active === last || !dialogEl.contains(active)) {
				ev.preventDefault();
				first.focus();
			}
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="modal-backdrop" class:fullBleed class:no-print={hideOnPrint} style:z-index={zIndex}>
	<button type="button" class="modal-scrim" tabindex="-1" aria-hidden="true" onclick={onclose}
	></button>
	<div
		bind:this={dialogEl}
		class="panel modal-dialog"
		class:anchored={align === 'start'}
		style:max-width={fullBleed ? 'none' : maxWidth}
		role="dialog"
		aria-modal="true"
		aria-labelledby={fullBleed ? undefined : resolvedTitleId}
		aria-label={fullBleed ? title : undefined}
		tabindex="-1"
	>
		{#if !fullBleed}<header class="modal-head">
				<div class="modal-title-col">
					{#if eyebrow}
						<p class="eyebrow">{eyebrow}</p>
					{/if}
					<h2 id={resolvedTitleId}>
						{#if titleContent}
							{@render titleContent()}
						{:else}
							{title}
						{/if}
					</h2>
					{#if subtitle}
						<p class="hint modal-subtitle">{subtitle}</p>
					{/if}
				</div>
				{#if headerExtra || showClose}<div class="modal-controls">
						{#if headerExtra}
							{@render headerExtra()}
						{/if}
						{#if showClose}<button type="button" class="link-button modal-close" onclick={onclose}
								>{closeLabel}</button
							>{/if}
					</div>{/if}
			</header>{/if}
		{@render children()}
	</div>
</div>

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		display: grid;
		place-items: center;
		padding: var(--space-3);
		overflow-y: auto;
	}
	.modal-scrim {
		position: fixed;
		inset: 0;
		border: 0;
		padding: 0;
		background: color-mix(in srgb, var(--ink) 45%, transparent);
		cursor: default;
	}
	.modal-dialog {
		position: relative;
		z-index: 1;
		width: 100%;
		max-height: 90vh;
		overflow-y: auto;
		padding: var(--space-3);
		background: var(--paper);
	}
	@media screen {
		.modal-dialog.anchored {
			align-self: start;
			scrollbar-gutter: stable;
		}
	}
	.modal-backdrop.fullBleed,
	.fullBleed .modal-dialog {
		padding: 0;
		max-height: 100dvh;
		border: 0;
		border-radius: 0;
	}
	.modal-dialog:focus:not(:focus-visible) {
		outline: none;
	}
	.modal-close {
		min-height: 1.5rem;
		padding-block: 0.15rem;
	}
	.modal-head {
		position: sticky;
		top: calc(var(--space-3) * -1);
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: flex-start;
		gap: var(--space-2);
		margin: calc(var(--space-3) * -1) calc(var(--space-3) * -1) var(--space-3);
		padding: var(--space-3) var(--space-3) var(--space-2);
		background: var(--paper);
		border-bottom: 1px solid var(--rule);
	}
	.modal-title-col {
		min-width: 0;
	}
	.modal-head h2 {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.modal-subtitle {
		margin: 0.25rem 0 0;
		max-width: none;
	}
	.modal-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		max-width: 100%;
	}
	@media print {
		.modal-backdrop {
			position: static;
			display: block;
			padding: 0;
			overflow: visible;
		}
		.modal-backdrop.no-print {
			display: none;
		}
		.modal-scrim,
		.modal-controls {
			display: none;
		}
		.modal-head {
			position: static;
			margin: 0 0 var(--space-3);
			padding: 0 0 var(--space-2);
		}
		.modal-dialog {
			max-width: none !important;
			max-height: none;
			overflow: visible;
			border: 0;
			padding: 0;
			background: #fff;
		}
	}
</style>
