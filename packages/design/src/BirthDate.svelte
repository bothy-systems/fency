<script lang="ts">
	import { untrack } from 'svelte';
	let {
		id,
		name,
		value = $bindable(''),
		max,
		yearOnlyLabel,
		disabled = false,
		oninvalid
	}: {
		id: string;
		name: string;
		value?: string;
		max: string;
		yearOnlyLabel: string;
		disabled?: boolean;
		oninvalid?: () => void;
	} = $props();

	// Display recognised imports in the native picker, preserving the original value until edited.
	function displayDate(raw: string) {
		const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
		const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
		if (!iso && !local) return '';
		const year = iso?.[1] ?? local?.[3],
			month = iso?.[2] ?? local?.[2],
			day = iso?.[3] ?? local?.[1];
		const date = year + '-' + month?.padStart(2, '0') + '-' + day?.padStart(2, '0');
		const parsed = new Date(date);
		return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : '';
	}
	const date = $derived(displayDate(value));
	let yearOnly = $state(untrack(() => /^\d{1,4}$/.test(value)));
	const legacy = $derived(value !== '' && !date && !yearOnly);
	let lastDate = $state('');
	function toggle(checked: boolean) {
		yearOnly = checked;
		if (checked) {
			lastDate = date;
			value = date.slice(0, 4);
		} else value = lastDate.slice(0, 4) === value ? lastDate : '';
	}
</script>

<input type="hidden" {name} {value} />
{#if yearOnly}
	<input
		{id}
		type="number"
		min="1000"
		max={max.slice(0, 4)}
		step="1"
		inputmode="numeric"
		autocomplete="bday-year"
		{value}
		oninput={(e) => (value = e.currentTarget.value)}
		{oninvalid}
		{disabled}
	/>
{:else if legacy}
	<input
		{id}
		type="text"
		maxlength="20"
		{value}
		oninput={(e) => (value = e.currentTarget.value)}
		{disabled}
	/>
{:else}
	<input
		{id}
		type="date"
		min="1000-01-01"
		{max}
		autocomplete="bday"
		value={date}
		oninput={(e) => (value = e.currentTarget.value)}
		{oninvalid}
		{disabled}
	/>
{/if}
{#if !legacy}
	<label class="check"
		><input
			type="checkbox"
			checked={yearOnly}
			onchange={(e) => toggle(e.currentTarget.checked)}
			{disabled}
		/>{yearOnlyLabel}</label
	>
{/if}

<style>
	input[type='date'] {
		min-width: 0;
		width: 100%;
		font-variant-numeric: tabular-nums;
		padding-inline: 0.45rem;
	}
	.check {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-top: var(--space-1);
		font-size: var(--text-sm);
		font-weight: 400;
	}
</style>
