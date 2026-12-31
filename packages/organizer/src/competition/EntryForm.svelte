<script lang="ts">
	import { flushSync, untrack } from 'svelte';
	import { entryColumns } from './entry-fields.ts';
	import { localDay } from '../tournament-start.ts';
	import {
		BirthDate,
		ConfirmChange,
		Autocomplete,
		type AutocompleteOption
	} from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t, locale } = useI18n();
	import { PLACES, put, type Fencer, type Details } from '@fency/rules/competition';
	import { federationSnapshot, type Gender } from '@fency/rules/events';
	import { homeNationOptions } from '@fency/rules/geography';
	import { hasRegions } from '@fency/rules/regions';
	import {
		fencerSuggestionNames,
		fencerSuggestionOptions,
		lookupClubRegion,
		mergeClubOptions,
		nationAutocompleteOptions,
		type FencerSuggestion
	} from '../autocomplete.ts';
	import RegionInput from '../RegionInput.svelte';
	import EntryMatch from './EntryMatch.svelte';
	import { entryMatches } from './roster.ts';
	import { readEntryForm } from './bouts.ts';
	import FromCountry from './FromCountry.svelte';

	import {
		entryFields,
		applySuggestion,
		fieldPlaceholder,
		fieldAutocomplete,
		type SuggestedFields,
		type entryDraft
	} from './entry-draft.ts';
	let {
		saved,
		directory = $bindable(),
		lookup,
		onstart,
		eventDate,
		event,
		gender,
		bf,
		country,
		shown,
		entered,
		changing,
		fixed,
		ready,
		drawnIn,
		set,
		id,
		ask,
		oncancel
	}: {
		saved: ReturnType<typeof entryDraft>;
		directory?: HTMLInputElement;
		lookup: string;
		onstart: () => void;
		eventDate: string;
		event: string;
		gender: Gender;
		bf: boolean;
		country: string;
		shown: number;
		entered: Fencer[];
		changing: Fencer | undefined;
		fixed: boolean;
		ready: boolean;
		drawnIn: Set<string>;
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
		ask: (path: string) => Promise<Response>;
		oncancel: () => void;
	} = $props();

	const initial = untrack(() => entryFields(changing));
	const resume = untrack(() => saved.read());
	let restored = $state(!!resume);
	const original = resume?.original ?? JSON.stringify(initial);
	let draft = $state(resume?.fields ?? initial);
	let expanded = $state(resume?.expanded ?? !!initial.ratingReport);
	let suggested = $state.raw<SuggestedFields | undefined>(resume?.suggested);
	let confirmation: ReturnType<typeof ConfirmChange>;
	const dirty = $derived(JSON.stringify(draft) !== original);
	const protectedFields = ['club', 'division', 'rating', ...PLACES] as const;
	const stale = $derived.by(() => {
		if (!changing) return false;
		const live = entryFields(changing);
		if (JSON.stringify(live) !== original) return true;
		// A second desk may have drawn pools since the form was opened.
		return fixed && protectedFields.some((key) => draft[key] !== live[key]);
	});
	$effect(() => {
		if (dirty)
			saved.save({
				id: changing?.id,
				original,
				fields: $state.snapshot(draft),
				expanded,
				suggested
			});
		else saved.clear();
	});
	export async function discard() {
		if (dirty && !(await confirmation.ask(t('entry_discard_question'), []))) return false;
		saved.clear();
		return true;
	}
	async function close() {
		if (!(await discard())) return;
		if (!changing) {
			draft = entryFields();
			suggested = undefined;
		}
		oncancel();
	}
	const regionCountry = $derived(draft.nation.trim().toUpperCase() || country);
	const isUsa = $derived(regionCountry.trim().toUpperCase() === 'USA');
	const showRating = $derived(
		isUsa ||
			Boolean(draft.rating || draft.ratingReport) ||
			entered.some((fencer) => Boolean(fencer.rating)) ||
			Boolean(changing?.rating)
	);
	const showRegion = $derived(
		showRating ||
			hasRegions(regionCountry) ||
			entered.some((fencer) => Boolean(fencer.division)) ||
			Boolean(changing?.division) ||
			Boolean(draft.division)
	);
	const homeNations = $derived(homeNationOptions(regionCountry));
	const showHomeNation = $derived(
		homeNations.length > 0 ||
			entered.some((fencer) => Boolean(fencer.homeNation)) ||
			Boolean(changing?.homeNation) ||
			Boolean(draft.homeNation)
	);

	let countryClubs = $state<string[]>([]);
	let clubRegions = $state<Record<string, string>>({});
	let fetchedCountry = '';
	$effect(() => {
		const code = country.trim().toUpperCase();
		if (!ready || !code || code === fetchedCountry) return;
		fetchedCountry = code;
		void ask(`/clubs?nation=${encodeURIComponent(code)}`)
			.then(async (response) => {
				if (!response.ok) return;
				const body = (await response.json()) as {
					clubs?: string[];
					clubRegions?: Record<string, string>;
				};
				if (Array.isArray(body.clubs)) countryClubs = body.clubs;
				if (body.clubRegions && typeof body.clubRegions === 'object') {
					clubRegions = body.clubRegions;
				}
			})
			.catch(() => {});
	});

	// Debounced inline fencer lookup while typing a family name (non-intrusive: never hijacks Enter).
	let inlineMatches = $state<FencerSuggestion[]>([]);
	let lookupSeq = 0;
	let suppressLookupFor = '';
	$effect(() => {
		const family = draft.family.trim();
		const given = draft.given.trim();
		const query = [given, family].filter(Boolean).join(' ');
		const nation = draft.nation.trim().toUpperCase() || country.trim().toUpperCase();
		if (!ready || changing || family.length < 3 || query === suppressLookupFor) {
			lookupSeq++;
			inlineMatches = [];
			return;
		}
		inlineMatches = [];
		const seq = ++lookupSeq;
		const params = new URLSearchParams({ q: query, country });
		const timer = setTimeout(() => {
			if (/^[A-Z]{3}$/.test(nation)) params.set('nation', nation);
			void ask(`/fencers?${params}`)
				.then(async (response) => {
					if (!response.ok || seq !== lookupSeq) return;
					const body = (await response.json()) as { fencers?: FencerSuggestion[] };
					if (seq === lookupSeq && Array.isArray(body.fencers)) {
						inlineMatches = body.fencers;
					}
				})
				.catch(() => {});
		}, 250);
		return () => clearTimeout(timer);
	});
	const fencerDropdown = $derived(fencerSuggestionOptions(inlineMatches));

	const clubOptions = $derived(
		mergeClubOptions(
			entered.map((fencer) => fencer.club),
			countryClubs,
			clubRegions
		)
	);
	const enteredRegions = $derived(entered.map((fencer) => fencer.division));
	const nationOptions = $derived(
		nationAutocompleteOptions({
			locale,
			preferred: [country, ...entered.map((fencer) => fencer.nation)],
			nearbyGroup: t('country_group_nearby'),
			allGroup: t('country_group_all')
		})
	);
	import { entryClassification } from '@fency/rules/classification';
	import EntryRating from './EntryRating.svelte';
	const FIELDS = $derived(entryColumns(t, shown, isUsa, showRegion, showHomeNation, showRating));
	const ranked = (field: string) => PLACES.some((place) => place === field);

	function pickClub(option: AutocompleteOption) {
		const region = lookupClubRegion(option.value, clubRegions);
		if (region && !draft.division.trim()) {
			draft.division = region;
		}
	}

	function pickFencer(option: AutocompleteOption) {
		const key = `${option.value}\0${option.label ?? option.value}\0${option.detail ?? ''}`;
		const picked = fencerDropdown.byOption.get(key);
		if (!picked) return;
		const { given, family } = fencerSuggestionNames(picked);
		suppressLookupFor = [given, family].filter(Boolean).join(' ');
		draft.family = family;
		draft.given = given;
		suggested = applySuggestion(draft, picked, clubRegions, suggested);
		if (draft.division || draft.ratingReport || draft.homeNation) expanded = true;
		inlineMatches = [];
	}

	let review = $state<{ draft: string; candidate: Details }>();
	let formElement: HTMLFormElement;
	const matches = $derived(
		review?.draft === JSON.stringify(draft)
			? entryMatches(entered, review.candidate, suggested)
			: []
	);
	function checkExisting(one: Fencer) {
		if (!ready || one.present || drawnIn.has(one.id)) return;
		void set([put('present', event, one.id, true)]);
		saved.clear();
		draft = entryFields();
		oncancel();
	}
	function add(submitted: SubmitEvent) {
		submitted.preventDefault();
		submitEntry(submitted.currentTarget as HTMLFormElement);
	}
	function submitEntry(form: HTMLFormElement, distinct = false) {
		if (!ready || stale || !form.reportValidity()) return;
		const fencer = readEntryForm(form, FIELDS, changing);
		if (!fencer) return;
		Object.assign(fencer, federationSnapshot(fencer, changing?.federationKeys ?? suggested?.keys));
		if (!fixed && fencer.rating && fencer.rating !== changing?.rating)
			fencer.rating = entryClassification(fencer.rating, eventDate);
		if (draft.ratingReport && fencer.licence === (changing ?? suggested)?.licence)
			fencer.ratingReport = draft.ratingReport;
		if (!changing && !distinct && entryMatches(entered, fencer, suggested).length) {
			review = { draft: JSON.stringify(draft), candidate: fencer };
			flushSync();
			form.querySelector('.matches')?.scrollIntoView({ block: 'nearest' });
			return;
		}
		review = undefined;
		if (!changing) onstart();
		void set([put('fencer', event, changing?.id ?? id(), fencer)]);
		form.reset();
		suppressLookupFor = '';
		inlineMatches = [];
		saved.clear();
		restored = false;
		if (!changing) {
			draft = entryFields();
			suggested = undefined;
		}
		if (changing) oncancel();
		else form.family.focus();
	}
</script>

<!-- One place to add a fencer: found by name in a country's results, or typed in. -->
<ConfirmChange
	destructive
	eyebrow={changing?.name ?? t('import_add_one')}
	bind:this={confirmation}
	confirm={t('entry_discard')}
	cancel={t('card_cancel')}
/>
<section
	oninput={() => {
		if (!changing) onstart();
	}}
	class="work-section work-rule entry-form"
	aria-labelledby="adding"
>
	<div class="form-title">
		<h3 id="adding">{changing?.name ?? t('import_add_one')}</h3>
		{#if restored && dirty && !stale}<small role="status">{t('entry_resumed')}</small>{/if}
		{#if !changing && (entered.length || dirty)}<button
				type="button"
				class="link-button"
				onclick={close}>{dirty ? t('entry_discard') : t('derive_close')}</button
			>{/if}
	</div>
	{#if !changing}
		<fieldset disabled={!ready} aria-label={t('add_from_country')}>
			<FromCountry
				bind:directory
				{lookup}
				{onstart}
				{event}
				{country}
				{bf}
				{entered}
				{set}
				{id}
				{ask}
			/>
		</fieldset>
	{/if}
	{#if stale}<p class="error" role="alert">{t('entry_stale')}</p>
	{/if}
	<form bind:this={formElement} id="fencer" onsubmit={add}>
		{#if fixed}<p class="hint">
				{t('entry_locked_fields')} · {FIELDS.filter(([field]) =>
					protectedFields.some((key) => key === field)
				)
					.map(([, label]) => label)
					.join(', ')}
			</p>{/if}
		<div class="entry-fields aligned-fields" class:compact={!expanded && !changing}>
			{#each FIELDS as [field, label, length] (field)}
				{@const fieldDisabled = !ready || (fixed && protectedFields.some((key) => key === field))}
				<div
					class="entry-field"
					class:wide={field === 'dob' || (field === 'rating' && !!draft.ratingReport)}
					class:extra={!['family', 'given', 'club', 'nation', 'licence'].includes(field) &&
						!(showRating && field === 'rating')}
				>
					<label class="work-label" for={field === 'dob' ? 'birth-date' : field}>{label}</label>
					{#if field === 'family'}
						<Autocomplete
							id={field}
							name={field}
							options={fencerDropdown.options}
							filter={false}
							minChars={3}
							preferAbove
							pattern=".*\S.*"
							required
							autocomplete="family-name"
							ariaLabel={label}
							maxlength={length}
							bind:value={draft.family}
							oninput={() => (suppressLookupFor = '')}
							onselect={pickFencer}
							disabled={fieldDisabled}
						/>
					{:else if field === 'given'}
						<input
							id={field}
							name={field}
							aria-label={label}
							maxlength={length}
							autocomplete="given-name"
							bind:value={draft.given}
							disabled={fieldDisabled}
						/>
					{:else if field === 'division'}
						<RegionInput
							id={field}
							name={field}
							country={regionCountry}
							prioritized={enteredRegions}
							ariaLabel={label}
							maxlength={length}
							bind:value={draft.division}
							disabled={fieldDisabled}
						/>
					{:else if field === 'club'}
						<Autocomplete
							id={field}
							name={field}
							options={clubOptions}
							ariaLabel={label}
							maxlength={length}
							bind:value={draft.club}
							onselect={pickClub}
							disabled={fieldDisabled}
						/>
					{:else if field === 'nation'}
						<Autocomplete
							id={field}
							name={field}
							options={nationOptions}
							ariaLabel={label}
							maxlength={length}
							placeholder={fieldPlaceholder(field, !!changing, country)}
							bind:value={draft.nation}
							disabled={fieldDisabled}
						/>
					{:else if field === 'homeNation'}
						<select
							id={field}
							name={field}
							aria-label={label}
							bind:value={draft.homeNation}
							disabled={fieldDisabled}
						>
							<option value="">–</option>
							{#each homeNations.length ? homeNations : homeNationOptions('GBR') as opt (opt.code)}
								<option value={opt.code}>{opt.name}</option>
							{/each}
						</select>
					{:else if field === 'licence'}
						<input
							id={field}
							name={field}
							aria-label={label}
							maxlength={length}
							bind:value={draft.licence}
							disabled={fieldDisabled}
						/>
					{:else if field === 'dob'}
						<BirthDate
							id="birth-date"
							name={field}
							bind:value={draft.dob}
							max={localDay(new Date())}
							disabled={fieldDisabled}
							yearOnlyLabel={t('birth_year_only')}
							oninvalid={() => flushSync(() => (expanded = true))}
						/>
					{:else if field === 'rating'}
						<EntryRating
							{eventDate}
							{label}
							{length}
							placeholder={fieldPlaceholder(field, !!changing, country)}
							report={draft.ratingReport}
							bind:value={draft.rating}
							disabled={fieldDisabled}
						/>
					{:else}
						<input
							id={field}
							name={field}
							aria-label={label}
							maxlength={length}
							autocomplete={fieldAutocomplete(field)}
							inputmode={ranked(field) ? 'numeric' : undefined}
							oninvalid={() => flushSync(() => (expanded = true))}
							pattern={ranked(field) ? '0*[1-9][0-9]*' : undefined}
							title={ranked(field) ? label + ' > 0' : undefined}
							placeholder={fieldPlaceholder(field, !!changing, country)}
							bind:value={draft[field]}
							disabled={fieldDisabled}
						/>
					{/if}
				</div>
			{/each}
			{#if gender === 'mixed' || changing?.gender}
				<div class="entry-field">
					<label class="work-label" for="entry-gender">{t('derive_gender_field')}</label>
					<select
						id="entry-gender"
						name="gender"
						aria-label={t('derive_gender_field')}
						bind:value={draft.gender}
						disabled={!ready}
					>
						<option value=""></option>
						<option value="women">{t('womens_8e2d68')}</option>
						<option value="men">{t('mens_21c6a0')}</option>
					</select>
				</div>
			{/if}
		</div>

		{#if matches.length}
			<EntryMatch
				{matches}
				{drawnIn}
				check={checkExisting}
				distinct={() => submitEntry(formElement, true)}
			/>
		{/if}
		<div class="filter-actions">
			{#if !matches.length}<button class="button quiet" disabled={!ready || stale}
					>{changing ? t('save_the_change_d4566a') : t('add_this_fencer_858b00')}</button
				>{/if}
			{#if !changing}
				<button
					type="button"
					class="link-button"
					aria-expanded={expanded}
					onclick={() => (expanded = !expanded)}>{t('more_d47d7c')} {expanded ? '−' : '+'}</button
				>
			{:else}
				<button type="button" class="link-button" onclick={close}>
					{t('leave_them_as_32512b')}
				</button>
			{/if}
			{#if changing && !stale && !drawnIn.has(changing.id)}
				<button
					type="button"
					class="link-button danger"
					aria-label={t('remove_value1_0ab4d0', { value1: changing.name })}
					onclick={() => {
						saved.clear();
						void set([put('fencer', event, changing.id, null)]);
						oncancel();
					}}>{t('remove_c3812f')}</button
				>
			{/if}
			<label class="check withheld">
				<input type="checkbox" name="withheld" bind:checked={draft.withheld} disabled={!ready} />
				<span>{t('name_not_published_b5ee23')}</span>
				<span class="sr-only"> ({t('keep_their_name_ec9a9b')})</span>
			</label>
		</div>
	</form>
</section>

<style>
	.entry-form {
		display: grid;
		gap: var(--space-2);
		margin: 0 0 var(--space-3);
	}
	.form-title {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.form-title small {
		color: var(--ink-soft);
	}
	.form-title button {
		margin-inline-start: auto;
	}
	.entry-form h3 {
		margin: 0;
	}
	.entry-form fieldset,
	.withheld {
		margin: 0;
	}
	.entry-fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.compact .extra {
		display: none;
	}
	.entry-field {
		min-width: 0;
	}
	.entry-field > label {
		display: block;
		margin-bottom: var(--space-1);
	}
	.entry-fields {
		container-type: inline-size;
	}
	@container (min-width: 16rem) {
		.wide {
			grid-column: span 2;
		}
	}
	.entry-fields input:disabled {
		color: var(--ink-soft);
		border-style: dashed;
	}
	.withheld {
		font-size: var(--text-sm);
	}
	fieldset {
		min-width: 0;
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		border: 0;
	}
</style>
