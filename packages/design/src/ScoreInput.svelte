<script lang="ts">
	/** Place inside a fencer's label. The enclosing form owns score validation and submission. */
	let {
		name,
		value,
		max,
		disabled,
		compact = false
	}: {
		name: string;
		value: string | number;
		max?: number;
		disabled?: boolean;
		compact?: boolean;
	} = $props();
</script>

<input
	class="score-input"
	class:compact
	{name}
	type="number"
	min="0"
	{max}
	inputmode="numeric"
	{disabled}
	{value}
/>

<style>
	input.score-input {
		flex: none;
		width: 3.2rem;
		min-height: max(var(--target), 2.75rem);
		padding: 0.1em 0.3em;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	input.compact {
		width: 2.75rem;
		font-weight: 600;
	}
	@media screen {
		input.score-input {
			appearance: textfield;
			scroll-margin-block: min(23vh, 10rem);
			border: 1px solid var(--control-border);
		}
		input::-webkit-inner-spin-button,
		input::-webkit-outer-spin-button {
			appearance: none;
		}
	}
	@media print {
		input.score-input {
			border: 0;
		}
	}
</style>
