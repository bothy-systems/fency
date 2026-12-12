<script lang="ts">
	export type JurisdictionOption = {
		id: string;
		label: string;
		group?: string;
	};

	let {
		id,
		name,
		value = $bindable(''),
		options,
		emptyLabel,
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
		options: readonly JurisdictionOption[];
		emptyLabel?: string;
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

	const groups = $derived([...Map.groupBy(options, (one) => one.group)]);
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
	{#each groups as [group, items] (group ?? '')}
		{#if group}
			<optgroup label={group}>
				{#each items as item (item.id)}
					<option value={item.id} selected={item.id === value}>{item.label}</option>
				{/each}
			</optgroup>
		{:else}
			{#each items as item (item.id)}
				<option value={item.id} selected={item.id === value}>{item.label}</option>
			{/each}
		{/if}
	{/each}
</select>
