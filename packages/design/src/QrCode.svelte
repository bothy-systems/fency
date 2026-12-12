<script lang="ts">
	// Pure client-side SVG QR code using uqr (works offline with zero network calls and no @html).
	import { qrMatrix } from './qr.ts';

	let {
		value,
		label = '',
		decorative = false,
		size = 180
	}: {
		value: string;
		label?: string;
		decorative?: boolean;
		size?: number;
	} = $props();

	const matrix = $derived(qrMatrix(value));
</script>

<svg
	class="qr"
	viewBox="0 0 {matrix.size} {matrix.size}"
	width={size}
	height={size}
	role={decorative ? undefined : 'img'}
	aria-label={decorative ? undefined : label || value}
	aria-hidden={decorative ? 'true' : undefined}
	shape-rendering="crispEdges"
>
	<rect width={matrix.size} height={matrix.size} fill="#ffffff" />
	{#each matrix.data as row, y (y)}
		{#each row as dark, x (x)}
			{#if dark}
				<rect {x} {y} width="1" height="1" fill="#111111" />
			{/if}
		{/each}
	{/each}
</svg>

<style>
	.qr {
		display: block;
		max-width: 100%;
		height: auto;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: #ffffff;
	}
</style>
