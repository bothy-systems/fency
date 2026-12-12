<script lang="ts">
	import type { Snippet } from 'svelte';
	let { children, stack = false }: { children: Snippet; stack?: boolean | 'always' } = $props();
</script>

<div class={['input-action', stack === true && 'stack', stack === 'always' && 'stack-always']}>
	{@render children()}
</div>
