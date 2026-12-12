<script lang="ts">
	// A competition's name, place and dates, as the forms that set one up and change one ask them.
	import { Autocomplete, JurisdictionSelect, NationSelect } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import { guessNation, orderedNations } from '@fency/rules/nations';
	const { t, locale } = useI18n();
	import { COMPETITION_SCOPES, type CompetitionScope } from '@fency/rules/events';
	import { filterJurisdictionOptions } from '@fency/rules/geography';
	import type { Venue } from './organizer.ts';
	type Values = {
		name?: string;
		venue?: string;
		country?: string | null;
		jurisdiction?: string | null;
		scope?: CompetitionScope;
		starts?: string;
		ends?: string;
	};
	let {
		details,
		venues = [],
		compact = false,
		initialDays = 1
	}: {
		details?: Values | null;
		venues?: Venue[];
		compact?: boolean;
		initialDays?: number;
	} = $props();

	let start = $state<HTMLInputElement>();
	import { localDay, saturday, duration } from './competition-start.ts';
	const days = $derived(
		details?.starts && details.ends
			? duration({ starts: details.starts, ends: details.ends })
			: initialDays
	);
	let pickedCountry = $state<string | null>(null);
	const countryValue = $derived(
		pickedCountry !== null ? pickedCountry : details ? (details.country ?? '') : guessNation()
	);
	let pickedJurisdiction = $state<string | null>(null);
	const jurisdictionValue = $derived(
		pickedJurisdiction !== null ? pickedJurisdiction : (details?.jurisdiction ?? '')
	);
	const jurisdictionOptions = $derived(countryValue ? filterJurisdictionOptions(countryValue) : []);
	let pickedScope = $state<CompetitionScope | null>(null);
	const scopeValue = $derived<CompetitionScope>(
		pickedScope ?? (details?.scope === 'club' ? 'club' : 'tournament')
	);
	let typedVenue = $state<string | null>(null);
	const venueValue = $derived(typedVenue !== null ? typedVenue : (details?.venue ?? ''));
	const matchedVenue = $derived(
		venues.find((one) => one.name.trim().toLowerCase() === venueValue.trim().toLowerCase()) ?? null
	);
	const nations = $derived(
		orderedNations({ locale, preferred: [details?.country, pickedCountry] })
	);
	const venueOptions = $derived(
		venues.map((saved) => ({
			value: saved.name,
			detail: saved.pistes.length
				? t('venue_pistes_count_plural', { count: saved.pistes.length })
				: undefined
		}))
	);

	function onVenueInput(value: string) {
		typedVenue = value;
		const matched = venues.find(
			(one) => one.name.trim().toLowerCase() === value.trim().toLowerCase()
		);
		if (matched?.country) pickedCountry = matched.country;
		if (matched?.jurisdiction) pickedJurisdiction = matched.jurisdiction;
	}

	function pickDay(day: string) {
		if (!start) return;
		start.value = day;
		start.dispatchEvent(new Event('input', { bubbles: true }));
	}
	function pickVenue(saved: Venue) {
		typedVenue = saved.name;
		if (saved.country) pickedCountry = saved.country;
		if (saved.jurisdiction) pickedJurisdiction = saved.jurisdiction;
	}
</script>

<div class={compact ? 'field-grid pair' : 'stack'}>
	<div class="field">
		<label for="name">{t('the_competitions_name_cca4a3')}</label>
		<input id="name" name="name" required maxlength="100" defaultValue={details?.name ?? ''} />
	</div>
	<div class="field">
		<label for="scope">{t('competition_scope_label')}</label>
		<span class="hint" id="scope-hint">{t('competition_scope_hint')}</span>
		<select
			id="scope"
			name="scope"
			aria-describedby="scope-hint"
			value={scopeValue}
			onchange={(changed) => {
				pickedScope = changed.currentTarget.value === 'club' ? 'club' : 'tournament';
			}}
		>
			{#each Object.keys(COMPETITION_SCOPES) as value (value)}
				<option {value}
					>{t(value === 'club' ? 'competition_scope_club' : 'competition_scope_tournament')}</option
				>
			{/each}
		</select>
	</div>
</div>
<div class="field">
	<label for="venue">{t('where_it_is_751c66')}</label>
	<span class="hint" id="venue-hint">{t('the_hall_and_87f936')}</span>
	{#if venues.length > 0 && venues.length <= 6 && (!compact || !matchedVenue)}
		<div class="venue-picks" role="group" aria-label={t('saved_venues_pick')}>
			{#each venues as saved (saved.id)}
				<button
					type="button"
					class="venue-chip"
					aria-pressed={matchedVenue?.id === saved.id}
					onclick={() => pickVenue(saved)}
				>
					<span>{saved.name}</span>
					{#if saved.pistes.length}
						<span class="chip-meta">
							{t('venue_pistes_count_plural', { count: saved.pistes.length })}
						</span>
					{/if}
				</button>
			{/each}
		</div>
	{/if}
	<Autocomplete
		id="venue"
		name="venue"
		maxlength={200}
		ariaDescribedby="venue-hint"
		value={venueValue}
		options={venueOptions}
		oninput={onVenueInput}
	/>
	{#if venues.length}
		{#if matchedVenue}
			<p class="venue-status linked" role="status">
				{#if matchedVenue.pistes.length}
					{t('venue_linked_pistes', {
						value1: t('venue_pistes_count_plural', { count: matchedVenue.pistes.length })
					})}
				{:else}
					{t('venue_linked_saved')}
				{/if}
			</p>
		{:else if venueValue.trim()}
			<p class="venue-status unmatched" role="status">{t('venue_not_saved_note')}</p>
		{/if}
	{/if}
</div>
<div class={compact ? 'field-grid pair' : 'stack'}>
	<div class="field">
		<label for="country">{t('country_701d02')}</label>
		<span class="hint" id="country-hint">{t('competition_country_hint')}</span>
		<NationSelect
			id="country"
			name="country"
			ariaDescribedby="country-hint"
			value={countryValue}
			{nations}
			emptyLabel="–"
			suggestedLabel={t('country_group_nearby')}
			allLabel={t('country_group_all')}
			onchange={(picked) => {
				pickedCountry = picked.currentTarget.value;
				pickedJurisdiction = '';
			}}
		/>
	</div>
	{#if jurisdictionOptions.length}
		<div class="field">
			<label for="jurisdiction"
				>{countryValue === 'GBR'
					? t('region_or_home_nation')
					: countryValue === 'USA'
						? t('division_field')
						: t('region_field')}</label
			>
			<span class="hint" id="jurisdiction-hint">{t('competition_region_hint')}</span>
			<JurisdictionSelect
				id="jurisdiction"
				name="jurisdiction"
				ariaDescribedby="jurisdiction-hint"
				value={jurisdictionValue}
				options={jurisdictionOptions}
				emptyLabel="–"
				onchange={(picked) => (pickedJurisdiction = picked.currentTarget.value)}
			/>
		</div>
	{/if}
</div>
<div class={compact ? 'field-grid pair dates' : 'days'}>
	<div class="field">
		<label for="starts">{t('first_day_6c0f6d')}</label>
		<input
			bind:this={start}
			id="starts"
			name="starts"
			type="date"
			required
			defaultValue={details?.starts || saturday(new Date())}
		/>
		<div class="date-options">
			<button
				type="button"
				class="link-button"
				onclick={() => {
					pickDay(localDay(new Date()));
				}}>{t('ux_today')}</button
			>
			<button
				type="button"
				class="link-button"
				onclick={() => {
					pickDay(saturday(new Date(), true));
				}}>{t('start_saturday')}</button
			>
		</div>
	</div>
	<div class="field">
		<label for="days">{t('how_many_days_bead77')}</label>
		<input
			id="days"
			name="days"
			type="number"
			min="1"
			max="31"
			required
			inputmode="numeric"
			defaultValue={days}
		/>
	</div>
</div>

<style>
	.stack {
		display: contents;
	}
	.pair {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
		align-items: start;
		gap: var(--space-3);
		margin-bottom: var(--space-3);
	}
	.pair.dates {
		margin-bottom: 0;
	}
	.pair > .field {
		margin: 0;
		min-width: 0;
	}
	.pair > .field > .hint {
		order: 1;
	}
	.pair > .field :is(input, select) {
		min-width: 0;
		max-width: 100%;
	}

	.date-options {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		font-size: var(--text-sm);
		margin-top: var(--space-1);
	}
	.venue-picks {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin: 0.25rem 0 0.5rem;
	}

	.venue-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.35rem 0.65rem;
		font: 600 var(--text-sm) / 1.2 var(--font-body);
		color: var(--ink);
		background: var(--card);
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		cursor: pointer;
	}

	.venue-chip:hover {
		background: var(--hover);
	}

	.venue-chip[aria-pressed='true'] {
		color: var(--accent);
		background: var(--accent-soft);
		border-color: var(--accent-border);
	}

	.chip-meta {
		font-weight: 400;
		color: var(--ink-soft);
	}

	.venue-chip[aria-pressed='true'] .chip-meta {
		color: var(--accent);
	}

	.venue-status {
		margin: 0.35rem 0 0;
		font-size: var(--text-sm);
	}

	.venue-status.linked {
		color: var(--accent);
	}

	.venue-status.unmatched {
		color: var(--sun-ink);
	}

	.days {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		gap: var(--space-2);
	}
	.days :is(.field, input) {
		min-width: 0;
	}
	@media (max-width: 30rem) {
		.days {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
