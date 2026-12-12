<script module lang="ts">
	export type BadgeTone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad';
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Semantic status badge, tag, or pill. Always paired with words, never colour alone. */
	let {
		tone = 'neutral',
		pill = false,
		size = 'sm',
		title,
		class: className = '',
		children
	}: {
		tone?: BadgeTone;
		pill?: boolean;
		size?: 'sm' | 'xs';
		title?: string;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<span
	class={['badge', tone !== 'neutral' && tone, pill && 'pill', size === 'xs' && 'xs', className]}
	{title}
>
	{@render children()}
</span>
