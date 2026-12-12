<script lang="ts">
	let {
		label,
		previous,
		next,
		summary,
		inset = false
	}: {
		label: string;
		previous?: { href: string; label: string } | null;
		next?: { href: string; label: string } | null;
		summary?: string;
		inset?: boolean;
	} = $props();
</script>

{#if previous || next}
	<nav class="pagination" class:inset aria-label={label}>
		{#if previous}<a href={previous.href} rel="prev">{previous.label}</a>{/if}
		{#if summary}<span>{summary}</span>{/if}
		{#if next}<a href={next.href} rel="next">{next.label}</a>{/if}
	</nav>
{/if}
