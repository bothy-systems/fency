<script lang="ts">
	/** Official Fency pine-green square sword emblem. */
	let { size = 28 }: { size?: number } = $props();
</script>

<svg aria-hidden="true" width={size} height={size} viewBox="0 0 64 64" class="brand-mark">
	<rect width="64" height="64" fill="var(--accent)" />
	<g transform="rotate(-45 32 32)" fill="var(--card)" stroke="var(--card)" stroke-linecap="round">
		<path d="M27 32h31" stroke-width="3.5" />
		<path d="M8 32h13" stroke-width="6.5" />
		<path d="M21 20.5a11.5 11.5 0 0 1 0 23z" stroke-width="2" stroke-linejoin="round" />
	</g>
</svg>

<style>
	.brand-mark {
		display: block;
		flex: none;
	}
</style>
