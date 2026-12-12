<script module lang="ts">
	export type NoticeTone = 'info' | 'good' | 'warn' | 'bad';
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Inline callout or status banner with optional trailing actions. */
	let {
		tone = 'info',
		role,
		class: className = '',
		children,
		actions
	}: {
		tone?: NoticeTone;
		role?: 'status' | 'alert' | 'note' | 'none';
		class?: string;
		children: Snippet;
		actions?: Snippet;
	} = $props();

	const surfaceClass = $derived(
		tone === 'bad' ? 'error' : tone === 'good' ? 'note' : tone === 'warn' ? 'warning' : 'callout'
	);

	const resolvedRole = $derived(
		role ?? (tone === 'bad' ? 'alert' : tone === 'info' ? 'note' : 'status')
	);
</script>

<div class={['notice', surfaceClass, className]}>
	<div class="notice-body" role={resolvedRole === 'none' ? undefined : resolvedRole}>
		{@render children()}
	</div>
	{#if actions}
		<div class="notice-actions">
			{@render actions()}
		</div>
	{/if}
</div>

<style>
	.notice {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		width: 100%;
		font-size: var(--text-sm);
	}
	.notice-body {
		flex: 1 1 16rem;
		min-width: 0;
	}
	.notice-body :global(p:last-child),
	.notice-body :global(ul:last-child) {
		margin-bottom: 0;
	}
	.notice-body :global(p) {
		max-width: none;
	}
	.notice-actions {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		flex-shrink: 0;
	}
	.notice-actions :global(form) {
		margin: 0;
	}
</style>
