<script lang="ts">
	// Creating a saved venue: /venues/new.
	import { JurisdictionSelect, NationSelect, PageHead } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, t, locale } = useI18n();
	import { filterJurisdictionOptions } from '@fency/rules/geography';
	import { guessNation, orderedNations } from '@fency/rules/nations';
	import { formPayload, type CreateVenueAnswer } from './data/api.ts';
	import PistesEditor from './PistesEditor.svelte';
	import { useOrganizer } from './organizer.ts';

	const organizer = useOrganizer();
	let form = $state<Partial<CreateVenueAnswer>>();
	let pickedCountry = $state<string | null>(null);
	const countryValue = $derived(
		pickedCountry !== null ? pickedCountry : form ? (form.country ?? '') : guessNation()
	);
	let pickedJurisdiction = $state<string | null>(null);
	const jurisdictionValue = $derived(
		pickedJurisdiction !== null ? pickedJurisdiction : (form?.jurisdiction ?? '')
	);
	const jurisdictionOptions = $derived(countryValue ? filterJurisdictionOptions(countryValue) : []);
	const nations = $derived(orderedNations({ locale, preferred: [form?.country, pickedCountry] }));

	let saving = $state(false);
	let failed = $state(false);
	async function create(event: SubmitEvent) {
		const { body } = formPayload(event);
		if (saving) return;
		saving = true;
		failed = false;
		try {
			const { ok, answer } = await organizer.api.venues.create(body);
			if (ok) await organizer.goto(pagePath(`/venues/${answer.id}`));
			else form = answer;
		} catch {
			failed = true;
		} finally {
			saving = false;
		}
	}
	let running = $state(false);
	$effect(() => {
		running = true;
	});
</script>

<svelte:head><title>{t('venue_add_title')}</title></svelte:head>

<main class="wrap column page-body">
	<PageHead title={t('venue_add')} back={{ href: pagePath('/venues'), label: t('your_venues') }} />
	{#if running}
		<form class="work-section" onsubmit={create}>
			{#if !failed && form?.problem}<p class="error" role="alert">{say(form.problem)}</p>{/if}
			<div class="field">
				<label for="venue-name">{t('venue_name_label')}</label>
				<input
					id="venue-name"
					name="name"
					required
					maxlength="200"
					defaultValue={form?.name ?? ''}
				/>
			</div>
			<div class="field">
				<label for="venue-country">{t('country_701d02')}</label>
				<span class="hint" id="venue-country-hint">{t('venue_country_hint')}</span>
				<NationSelect
					id="venue-country"
					name="country"
					ariaDescribedby="venue-country-hint"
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
					<label for="venue-jurisdiction"
						>{countryValue === 'GBR'
							? t('region_or_home_nation')
							: countryValue === 'USA'
								? t('division_field')
								: t('region_field')}</label
					>
					<span class="hint" id="venue-jurisdiction-hint">{t('competition_region_hint')}</span>
					<JurisdictionSelect
						id="venue-jurisdiction"
						name="jurisdiction"
						ariaDescribedby="venue-jurisdiction-hint"
						value={jurisdictionValue}
						options={jurisdictionOptions}
						emptyLabel="–"
						onchange={(picked) => (pickedJurisdiction = picked.currentTarget.value)}
					/>
				</div>
			{/if}
			<div class="field">
				<PistesEditor initial={form?.pistes ?? []} idPrefix="new-venue-pistes" />
			</div>
			<div class="filter-actions">
				{#if failed}<p class="error" role="alert">{t('this_laptop_couldnt_3f25c8')}</p>{/if}
				<button class="button" disabled={saving}
					>{saving ? t('saving_23e392') : t('venue_save_button')}</button
				>
			</div>
		</form>
	{/if}
</main>
