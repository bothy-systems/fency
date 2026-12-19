<script lang="ts">
	import { Autocomplete } from '@fency/design/ui';
	import { usaRatings } from '@fency/rules/regions';
	import {
		entryClassification,
		classificationAt,
		type RatingReport
	} from '@fency/rules/classification';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		eventDate,
		label,
		length,
		placeholder,
		value = $bindable(''),
		disabled,
		report
	}: {
		eventDate: string;
		label: string;
		length: number;
		placeholder?: string;
		value: string;
		disabled: boolean;
		report?: RatingReport;
	} = $props();
	const options = $derived(
		usaRatings(Number(eventDate.slice(0, 4)), Number(eventDate.slice(5, 7)))
	);
	const effective = $derived(
		report && report.observed < eventDate ? classificationAt(report.reported, eventDate) : ''
	);
	const adjusted = $derived(entryClassification(value, eventDate));
</script>

<Autocomplete
	id="rating"
	name="rating"
	{options}
	ariaLabel={label}
	maxlength={length}
	{placeholder}
	bind:value
	{disabled}
/>
{#if !disabled && value && adjusted !== value}<small class="hint"
		>{eventDate} → {adjusted || t('seeding_protect_none')}</small
	>{/if}
{#if report}
	<div class="evidence">
		<small class="hint"
			>{t('classification_report', { value1: report.reported })} · {report.source ?? ''} · {report.observed}</small
		>
		{#if effective && !disabled && !value}
			<a href="https://member.usafencing.org/search/members" target="_blank" rel="noreferrer"
				>{t('classification_authority')}</a
			>
			<button type="button" class="link-button" onclick={() => (value = effective)}
				>{t('classification_confirm', { value1: effective })}</button
			>
		{/if}
	</div>
{/if}

<style>
	.evidence {
		display: grid;
		gap: var(--space-1);
		justify-items: start;
		overflow-wrap: anywhere;
		margin-top: var(--space-1);
		font-size: var(--text-sm);
	}
	.evidence button {
		text-align: start;
	}
</style>
