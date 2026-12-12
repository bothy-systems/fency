<script lang="ts">
	import ChartTooltip from './ChartTooltip.svelte';
	/** A proportion shown as a horizontal bar beside its figure, with an optional reference mark. */
	let {
		value,
		text,
		label = text,
		tone = 'var(--ink)',
		even
	}: {
		/** Share out of 100. */
		value: number;
		/** Figure written beside the bar. */
		text: string;
		/** Accessible label shown in the bar's tooltip. */
		label?: string;
		/** Fill colour for the bar. */
		tone?: string;
		/** Optional reference mark position out of 100 (for example 50% for even). */
		even?: number;
	} = $props();
</script>

<span class="share-bar">
	<span class="bar">
		<ChartTooltip {label}>
			<svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
				<rect width="100" height="10" class="track" />
				<rect width={value} height="10" style:fill={tone} />
				{#if even !== undefined}
					<line x1={even} x2={even} y1="0" y2="10" class="even-halo" />
					<line x1={even} x2={even} y1="0" y2="10" class="even" />
				{/if}
			</svg>
		</ChartTooltip>
	</span>
	{text}
</span>

<style>
	.share-bar {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		white-space: nowrap;
	}
	.bar {
		display: flex;
		align-items: center;
		width: 8rem;
		height: 1.5rem;
		flex: none;
	}
	svg {
		width: 100%;
		height: 0.55rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		overflow: hidden;
	}
	.track {
		fill: var(--surface);
	}
	.even-halo {
		stroke: var(--card);
		stroke-width: 3.5;
		vector-effect: non-scaling-stroke;
	}
	.even {
		stroke: var(--ink);
		stroke-width: 1.5;
		vector-effect: non-scaling-stroke;
	}
	@media (max-width: 40rem) {
		.bar {
			width: 4.5rem;
		}
	}
</style>
