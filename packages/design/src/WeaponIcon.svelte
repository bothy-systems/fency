<script lang="ts">
	/**
	 * Custom fencing weapon icons (foil, epee, sabre) drawn on a 24x24 grid at Lucide's
	 * 2px round-cap stroke weight along Fency's 45-degree blade axis. Always decorative
	 * beside a weapon label.
	 */
	let {
		weapon,
		size = 16,
		colored = true,
		class: className = ''
	}: {
		weapon: string;
		size?: number;
		colored?: boolean;
		class?: string;
	} = $props();

	const kind = $derived(weapon.toLowerCase());
	const classes = $derived(
		['ui-icon', 'weapon-icon', colored ? 'colored' : '', kind, className].filter(Boolean).join(' ')
	);
</script>

{#if kind === 'foil' || kind === 'epee' || kind === 'sabre'}
	<svg
		class={classes}
		viewBox="0 0 24 24"
		width={size}
		height={size}
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<g transform="rotate(-45 12 12)">
			{#if kind === 'foil'}
				<path d="M1 12h6.8" />
				<path d="M7.8 8.3a1.6 3.7 0 0 1 0 7.4" />
				<path d="M9.4 12H23.2" />
			{:else if kind === 'epee'}
				<path d="M1 12h5.2" />
				<path d="M6.2 6.2a5.8 5.8 0 0 1 0 11.6Z" />
				<path d="M12 12h11.2" />
			{:else}
				<path d="M1.8 12h6.7" />
				<path d="M8.5 8.5v4c0 3.7-2.6 5.5-5.7 4.4-.7-.25-1-1-1-1.9V12" />
				<path d="M8.5 12h14.7" />
			{/if}
		</g>
	</svg>
{/if}
