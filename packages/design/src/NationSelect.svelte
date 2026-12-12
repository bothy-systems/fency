<script lang="ts">
	export type NationOption = {
		code: string;
		name: string;
		flag?: string;
		suggested?: boolean;
	};

	let {
		id,
		name,
		value = $bindable(''),
		nations,
		emptyLabel,
		suggestedLabel,
		allLabel,
		showFlags: _showFlags = false,
		disabled = false,
		required = false,
		autocomplete,
		ariaLabel,
		ariaLabelledby,
		ariaDescribedby,
		ariaInvalid,
		class: className = '',
		onchange
	}: {
		id?: string;
		name?: string;
		value?: string;
		nations: readonly NationOption[];
		emptyLabel?: string;
		suggestedLabel: string;
		allLabel: string;
		showFlags?: boolean;
		disabled?: boolean;
		required?: boolean;
		autocomplete?: import('svelte/elements').HTMLSelectAttributes['autocomplete'];
		ariaLabel?: string;
		ariaLabelledby?: string;
		ariaDescribedby?: string;
		ariaInvalid?: boolean | 'true' | 'false';
		class?: string;
		onchange?: (event: Event & { currentTarget: HTMLSelectElement }) => void;
	} = $props();

	const suggested = $derived(nations.filter((one) => one.suggested));
	const rest = $derived(nations.filter((one) => !one.suggested));
	const grouped = $derived(suggested.length > 0 && rest.length > 0);
</script>

<select
	{id}
	{name}
	bind:value
	{disabled}
	{required}
	{autocomplete}
	aria-label={ariaLabel}
	aria-labelledby={ariaLabelledby}
	aria-describedby={ariaDescribedby}
	aria-invalid={ariaInvalid}
	class={className || undefined}
	{onchange}
>
	{#if emptyLabel !== undefined}
		<option value="">{emptyLabel}</option>
	{/if}
	{#if grouped}
		<optgroup label={suggestedLabel}>
			{#each suggested as one (one.code)}
				<option value={one.code}>{one.name}</option>
			{/each}
		</optgroup>
		<optgroup label={allLabel}>
			{#each rest as one (one.code)}
				<option value={one.code}>{one.name}</option>
			{/each}
		</optgroup>
	{:else}
		{#each nations as one (one.code)}
			<option value={one.code}>{one.name}</option>
		{/each}
	{/if}
</select>
