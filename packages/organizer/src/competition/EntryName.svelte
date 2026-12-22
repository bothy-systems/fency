<script lang="ts">
	// Interactive entry name button displaying seeded (First LAST) or alphabetical (LAST First) order.
	let {
		given,
		family,
		givenFirst = false,
		label,
		onclick
	}: {
		given: string;
		family: string;
		givenFirst?: boolean;
		label: string;
		onclick: () => void;
	} = $props();
</script>

<button class="name" aria-label={label} {onclick}>
	<strong class="work-name"
		>{#if givenFirst}{given} <span class="family">{family}</span>{:else}<span class="family"
				>{family}</span
			>
			{given}{/if}</strong
	>
</button>

<style>
	.name {
		padding: 0.2rem 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.name:hover strong,
	.name:focus-visible strong {
		text-decoration: underline;
	}
	.family {
		text-transform: uppercase;
	}
</style>
