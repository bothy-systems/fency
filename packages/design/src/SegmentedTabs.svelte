<script module lang="ts">
	import type { BadgeTone } from './Badge.svelte';

	export type SegmentedTab<T extends string = string> = {
		value: T;
		label: string;
		id?: string;
		controls?: string;
		count?: number;
		countTone?: BadgeTone;
	};
</script>

<script lang="ts" generics="T extends string">
	/**
	 * Accessible client-side tab switcher with roving tabindex and Arrow/Home/End keyboard navigation.
	 * Use `variant="tabs"` for underlined panel tabs and `variant="segmented"` for compact view switchers.
	 */
	let {
		items,
		value = $bindable(),
		label,
		variant = 'segmented',
		onchange,
		class: className = ''
	}: {
		items: readonly SegmentedTab<T>[];
		value: T;
		label: string;
		variant?: 'tabs' | 'segmented';
		onchange?: (next: T) => void;
		class?: string;
	} = $props();

	let tablist = $state<HTMLDivElement | null>(null);
	const activeIndex = $derived(
		Math.max(
			0,
			items.findIndex((item) => item.value === value)
		)
	);

	function select(next: T) {
		if (next === value) return;
		value = next;
		onchange?.(next);
	}

	function handleKeydown(ev: KeyboardEvent, index: number) {
		if (!items.length) return;
		let targetIndex: number | null = null;
		if (ev.key === 'ArrowRight') {
			targetIndex = (index + 1) % items.length;
		} else if (ev.key === 'ArrowLeft') {
			targetIndex = (index - 1 + items.length) % items.length;
		} else if (ev.key === 'Home') {
			targetIndex = 0;
		} else if (ev.key === 'End') {
			targetIndex = items.length - 1;
		}
		if (targetIndex === null) return;
		ev.preventDefault();
		const target = items[targetIndex];
		if (!target) return;
		select(target.value);
		const buttons = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
		buttons?.[targetIndex]?.focus();
	}
</script>

<div
	bind:this={tablist}
	class={[variant === 'tabs' ? 'fency-tabs' : 'fency-segmented', className]}
	role="tablist"
	aria-label={label}
>
	{#each items as item, index (item.value)}
		{@const active = item.value === value}
		<button
			type="button"
			id={item.id}
			role="tab"
			aria-selected={active}
			aria-controls={item.controls}
			tabindex={index === activeIndex ? 0 : -1}
			class:active
			onclick={() => select(item.value)}
			onkeydown={(ev) => handleKeydown(ev, index)}
		>
			<span>{item.label}</span>
			{#if item.count !== undefined}
				<span
					class={['tab-count', item.countTone && item.countTone !== 'neutral' && item.countTone]}
				>
					{item.count}
				</span>
			{/if}
		</button>
	{/each}
</div>

<style>
	.fency-tabs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		border-bottom: 1px solid var(--rule);
	}
	.fency-tabs button {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0 0 0.5rem;
		margin-bottom: -1px;
		border: 0;
		border-bottom: 2px solid transparent;
		background: none;
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}
	.fency-tabs button:hover {
		color: var(--ink);
	}
	.fency-tabs button.active {
		color: var(--ink);
		border-bottom-color: var(--ink);
	}
	.fency-tabs button:focus-visible {
		outline-offset: 2px;
		border-radius: var(--radius-xs);
	}

	.fency-segmented {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		padding: 2px;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
	}
	.fency-segmented button {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		min-height: 2rem;
		padding: 0.25rem 0.7rem;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		white-space: nowrap;
	}
	.fency-segmented button:hover {
		color: var(--ink);
	}
	.fency-segmented button.active {
		background: var(--card);
		border-color: var(--control-border);
		color: var(--ink);
		box-shadow: var(--shadow);
	}

	.tab-count {
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
		color: var(--ink-soft);
		font-weight: 600;
	}
	.tab-count.warn {
		padding: 0 0.35rem;
		border-radius: var(--radius-xs);
		background: var(--sun-soft);
		color: var(--sun-ink);
		font-weight: 700;
	}
	.tab-count.good {
		padding: 0 0.35rem;
		border-radius: var(--radius-xs);
		background: var(--mint-soft);
		color: var(--good);
		font-weight: 700;
	}
	.tab-count.bad {
		padding: 0 0.35rem;
		border-radius: var(--radius-xs);
		background: var(--bad-soft);
		color: var(--bad);
		font-weight: 700;
	}
	.tab-count.accent {
		padding: 0 0.35rem;
		border-radius: var(--radius-xs);
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 700;
	}
</style>
