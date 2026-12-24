<script lang="ts">
	import type { Snippet } from 'svelte';

	/** The top of every working screen: the way back, its title and state, what it is, and its actions. */
	let {
		title,
		back,
		intro = '',
		status,
		actions
	}: {
		title: string;
		/** The screen this one was opened from. A top-level list has none. */
		back?: { href: string; label: string };
		intro?: string;
		status?: Snippet;
		actions?: Snippet;
	} = $props();
</script>

<header class="screen-head">
	{#if back}
		<p class="crumb no-print">
			<a href={back.href}><span aria-hidden="true">←&nbsp;</span>{back.label}</a>
		</p>
	{/if}
	<div class="row">
		<div class="title">
			<h1>{title}</h1>
			{@render status?.()}
		</div>
		{#if actions}<div class="actions">{@render actions()}</div>{/if}
	</div>
	{#if intro}<p class="intro">{intro}</p>{/if}
</header>

<style>
	.screen-head {
		max-width: none;
		margin-bottom: var(--space-3);
	}
	.crumb {
		margin-bottom: var(--space-0);
	}
	.row,
	.title,
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-2);
	}
	.row {
		justify-content: space-between;
		min-height: calc(var(--target) + 2px);
	}
	.title {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.row .title h1 {
		margin: 0;
	}
	.intro {
		margin: var(--space-0) 0 0;
		color: var(--ink-soft);
	}
</style>
