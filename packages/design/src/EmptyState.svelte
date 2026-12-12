<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Calm empty-state panel with optional heading, message and primary action. */
	let {
		title = '',
		headingLevel = 2,
		message = '',
		class: className = '',
		children,
		action
	}: {
		title?: string;
		headingLevel?: 2 | 3 | 4;
		message?: string;
		class?: string;
		children?: Snippet;
		action?: Snippet;
	} = $props();
</script>

<div class={['panel', 'empty-state', className]}>
	{#if title}
		<svelte:element this={`h${headingLevel}`}>{title}</svelte:element>
	{/if}
	{#if message}
		<p>{message}</p>
	{/if}
	{#if children}
		{@render children()}
	{/if}
	{#if action}
		<div class="empty-action">
			{@render action()}
		</div>
	{/if}
</div>

<style>
	.empty-action {
		margin-top: var(--space-0);
	}
</style>
