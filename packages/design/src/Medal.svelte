<script lang="ts">
	// A place: 1st, 2nd and 3rd on a medal's colour, the place written on it so colour isn't
	// all that says it.
	let { place, label = String(place) }: { place: number; label?: string } = $props();
</script>

<strong
	class:medal={place <= 3}
	class:gold={place === 1}
	class:silver={place === 2}
	class:bronze={place === 3}>{label}</strong
>

<style>
	/* Wide enough for 1st, 2nd and 3rd (and localized ordinals) to match width everywhere. */
	.medal {
		min-width: 3.4em;
	}
</style>
