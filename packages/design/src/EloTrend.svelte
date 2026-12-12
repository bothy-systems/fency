<script lang="ts">
	import ChartTooltip from './ChartTooltip.svelte';
	/** A preview of real season scores, beside the link to the full chart and table. */
	let { ratings, label }: { ratings: { season: number; rating: number }[]; label: string } =
		$props();
	const points = $derived.by(() => {
		const low = Math.min(...ratings.map((r) => r.rating));
		const range = Math.max(...ratings.map((r) => r.rating)) - low;
		const first = ratings[0]?.season ?? 0;
		const years = Math.max(1, (ratings.at(-1)?.season ?? first) - first);
		return ratings.map((r) => ({
			...r,
			x: 3 + ((r.season - first) / years) * 94,
			y: range ? 29 - ((r.rating - low) / range) * 26 : 16
		}));
	});
</script>

{#if ratings.length > 1}
	<span class="trend" role="group" aria-label={label}>
		<svg viewBox="0 0 100 32" aria-hidden="true">
			<path d="M3 29H97" stroke="var(--control-border)" />
			<polyline points={points.map((p) => `${p.x},${p.y}`).join(' ')} />
			{#each points.slice(0, -1) as p (p.season)}
				<circle class="mid" cx={p.x} cy={p.y} r="1.6" />
			{/each}
			<circle cx={points.at(-1)?.x} cy={points.at(-1)?.y} r="2.5" />
		</svg>
		{#each points as p (p.season)}
			<span class="point" style:left="{p.x}%" style:top="{(p.y / 32) * 100}%">
				<ChartTooltip
					label={`${p.season - 1}–${String(p.season).slice(2)} · ${Math.round(p.rating)}`}
				/>
			</span>
		{/each}
	</span>
{/if}

<style>
	.trend {
		position: relative;
		display: inline-block;
		width: 6rem;
		height: 2rem;
	}
	.point {
		position: absolute;
		width: 1.5rem;
		height: 1.5rem;
		margin: -0.75rem;
	}
	svg {
		width: 6rem;
		height: 2rem;
		overflow: visible;
	}
	polyline {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linejoin: round;
	}
	circle {
		fill: var(--ink);
	}
	circle.mid {
		fill: var(--accent);
	}
</style>
