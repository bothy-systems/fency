<script lang="ts">
	import { flagUrl } from './flags.ts';

	let {
		code,
		label = '',
		class: className = ''
	}: {
		code: string | null | undefined;
		label?: string;
		class?: string;
	} = $props();

	const src = $derived(flagUrl(code));
</script>

{#if src}<img
		class={className ? `flag-icon ${className}` : 'flag-icon'}
		{src}
		alt={label}
		aria-hidden={label ? undefined : 'true'}
		width="20"
		height="15"
		decoding="async"
	/>{/if}
