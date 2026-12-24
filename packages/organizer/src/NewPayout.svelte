<script lang="ts">
	// Creating a Stripe Connect payout account: /payouts/new.
	import { PageHead } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, t, locale } = useI18n();
	import {
		currencyForCountry,
		PAYOUT_COUNTRIES,
		SUPPORTED_CURRENCIES
	} from '@fency/rules/entry-pricing';
	import { guessNation, isoOf, orderedCountriesByIso } from '@fency/rules/nations';
	import { formPayload, type CreatePayoutAnswer } from './data/api.ts';
	import { useOrganizer } from './organizer.ts';

	const organizer = useOrganizer();
	const rankedCountries = $derived(
		orderedCountriesByIso(
			PAYOUT_COUNTRIES.map((one) => one.code),
			{ locale }
		).map((one) => ({
			code: one.iso,
			label: `${one.name} (${one.iso})`,
			suggested: one.suggested
		}))
	);
	const suggestedCountries = $derived(rankedCountries.filter((one) => one.suggested));
	const otherCountries = $derived(rankedCountries.filter((one) => !one.suggested));

	const guessPayoutCountry = () => {
		const iso = isoOf(guessNation());
		return PAYOUT_COUNTRIES.some((one) => one.code === iso) ? iso : 'GB';
	};

	let form = $state<Partial<CreatePayoutAnswer>>();
	let country = $state('GB');
	let currency = $state('gbp');
	const orderedCurrencies = $derived.by(() => {
		const preferred = currencyForCountry(country);
		return [preferred, ...SUPPORTED_CURRENCIES.filter((code) => code !== preferred)];
	});
	let running = $state(false);
	$effect(() => {
		if (!running) {
			const guessed = guessPayoutCountry();
			country = guessed;
			currency = currencyForCountry(guessed);
			running = true;
		}
	});

	function onCountryChange(event: Event) {
		const selected = (event.currentTarget as HTMLSelectElement).value;
		country = selected;
		currency = currencyForCountry(selected);
	}

	async function create(event: SubmitEvent) {
		const { body } = formPayload(event);
		const { ok, answer } = await organizer.api.payouts.create(body);
		if (ok) await organizer.goto(pagePath(`/payouts/${answer.id}`));
		else form = answer;
	}
</script>

<svelte:head><title>{t('payout_add_title')}</title></svelte:head>

<main class="wrap column page-body">
	<PageHead
		title={t('payout_add')}
		back={{ href: pagePath('/payouts'), label: t('your_payouts') }}
		intro={t('payout_fee_summary')}
	/>
	{#if running}
		<form class="work-section" onsubmit={create}>
			{#if form?.problem}<p class="error" role="alert">{say(form.problem)}</p>{/if}
			<div class="field">
				<label for="payout-name">{t('payout_name_label')}</label>
				<span class="hint" id="payout-name-hint">{t('payout_name_hint')}</span>
				<input
					id="payout-name"
					name="name"
					required
					maxlength="120"
					autocomplete="organization"
					aria-describedby="payout-name-hint"
					defaultValue={form?.name ?? ''}
				/>
			</div>
			<div class="field">
				<label for="payout-country">{t('country_701d02')}</label>
				<select
					id="payout-country"
					name="country"
					value={country}
					onchange={onCountryChange}
					required
				>
					{#if suggestedCountries.length && otherCountries.length}
						<optgroup label={t('country_group_nearby')}>
							{#each suggestedCountries as one (one.code)}
								<option value={one.code}>{one.label}</option>
							{/each}
						</optgroup>
						<optgroup label={t('country_group_all')}>
							{#each otherCountries as one (one.code)}
								<option value={one.code}>{one.label}</option>
							{/each}
						</optgroup>
					{:else}
						{#each rankedCountries as one (one.code)}
							<option value={one.code}>{one.label}</option>
						{/each}
					{/if}
				</select>
			</div>
			<div class="field">
				<label for="payout-currency">{t('payout_currency_label')}</label>
				<select id="payout-currency" name="currency" bind:value={currency} required>
					{#each orderedCurrencies as code (code)}
						<option value={code}>{code.toUpperCase()}</option>
					{/each}
				</select>
			</div>
			<div class="filter-actions">
				<button class="button">{t('payout_save_button')}</button>
			</div>
		</form>
	{/if}
</main>
