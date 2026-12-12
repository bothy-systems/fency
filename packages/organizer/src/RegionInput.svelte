<script lang="ts">
	// Standard fencing region / division autocomplete input, ordered by already-entered regions
	// in the event, then the user's timezone (for multi-timezone nations like USA, CAN, AUS),
	// then the federation's regional catalogue.
	import { Autocomplete } from '@fency/design/ui';
	import { orderedRegions } from '@fency/rules/regions';

	let {
		id,
		name = 'division',
		value = $bindable(''),
		country = '',
		prioritized = [],
		placeholder,
		required = false,
		disabled = false,
		maxlength = 80,
		ariaLabel,
		ariaDescribedby,
		oninput
	}: {
		id?: string;
		name?: string;
		value?: string;
		country?: string | null;
		prioritized?: readonly (string | null | undefined)[];
		placeholder?: string;
		required?: boolean;
		disabled?: boolean;
		maxlength?: number;
		ariaLabel?: string;
		ariaDescribedby?: string;
		oninput?: (value: string) => void;
	} = $props();

	const options = $derived(orderedRegions(country, { prioritized }));
</script>

<Autocomplete
	{id}
	{name}
	bind:value
	{options}
	{placeholder}
	{required}
	{disabled}
	{maxlength}
	{ariaLabel}
	{ariaDescribedby}
	{oninput}
/>
