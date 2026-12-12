<script lang="ts">
	// Edits an event's pricing: either a positive single fee
	// or an early / standard / late pricing schedule. Writes hidden `entryFee` and `priceTiers`
	// inputs in minor units so the surrounding form posts plain FormData.
	import { untrack } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import type { Price } from './entry-offer.ts';
	import {
		validatePriceTiers,
		type PriceTier,
		type PriceTierKind
	} from '@fency/rules/entry-pricing';
	import { isoToLocalInput, localInputToIso } from '@fency/rules/local-datetime';
	import { decimalMoney, minorUnitsOf } from '@fency/organizer/money';

	let {
		draft = $bindable(null),
		idPrefix,
		currency,
		initialFee = null,
		initialTiers = null
	}: {
		draft: Price | null;
		idPrefix: string;
		currency: string;
		initialFee?: number | null;
		initialTiers?: PriceTier[] | null;
	} = $props();

	type DraftTier = { kind: PriceTierKind; major: string; until: string };

	const toMinor = (major: string | number | null | undefined, curr: string): number | null => {
		if (major === null || major === undefined) return null;
		const trimmed = String(major).trim();
		if (!trimmed) return null;
		const parsed = Number(trimmed);
		if (!Number.isFinite(parsed) || parsed < 0) return null;
		return Math.round(parsed * 10 ** minorUnitsOf(curr));
	};

	const initMode = untrack(() => (initialTiers?.length ? 'tiered' : 'simple'));
	let mode = $state<'simple' | 'tiered'>(initMode);
	let simpleMajor = $state(
		untrack(() => (initialFee !== null ? decimalMoney(initialFee, currency) : ''))
	);
	let tiers = $state<DraftTier[]>(
		untrack(() =>
			initialTiers?.length
				? initialTiers.map((tier) => ({
						kind: tier.kind,
						major: decimalMoney(tier.amount, currency),
						until: isoToLocalInput(tier.until)
					}))
				: [
						{
							kind: 'early',
							major: initialFee !== null ? decimalMoney(initialFee, currency) : '',
							until: ''
						},
						{
							kind: 'standard',
							major: initialFee !== null ? decimalMoney(initialFee, currency) : '',
							until: ''
						}
					]
		)
	);

	const step = $derived(minorUnitsOf(currency) === 0 ? '1' : '0.01');
	const code = $derived(currency.toUpperCase());
	const tzLabel = $derived(Intl.DateTimeFormat().resolvedOptions().timeZone);

	const serializedTiers = $derived.by(() => {
		if (mode !== 'tiered') return '';
		const built = tiers.map((tier, index) => ({
			kind: tier.kind,
			amount: toMinor(tier.major, currency),
			until: index === tiers.length - 1 ? null : localInputToIso(tier.until)
		}));
		return JSON.stringify(built);
	});

	const serializedFee = $derived.by(() => {
		if (mode === 'tiered') return '';
		const minor = toMinor(simpleMajor, currency);
		return minor === null ? '' : String(minor);
	});

	$effect(() => {
		if (mode === 'simple') {
			draft =
				Number(serializedFee) > 0 ? { entryFee: Number(serializedFee), priceTiers: null } : null;
			return;
		}
		const result = validatePriceTiers(JSON.parse(serializedTiers));
		draft = result.ok ? { entryFee: null, priceTiers: result.tiers } : null;
	});
	const addTier = () => {
		if (tiers.length >= 6) return;
		const nextKind: PriceTierKind = tiers.some((one) => one.kind === 'standard')
			? 'late'
			: 'standard';
		tiers = [...tiers, { kind: nextKind, major: tiers.at(-1)?.major ?? '', until: '' }];
	};

	const removeTier = (index: number) => {
		if (tiers.length <= 1) return;
		tiers = tiers.filter((_, i) => i !== index);
	};
</script>

<input type="hidden" name="entryFee" value={serializedFee} />
<input type="hidden" name="priceTiers" value={serializedTiers} />

<fieldset class="pricing-mode">
	<legend class="sr-only">{t('entries_fee_label', { currency: code })}</legend>
	<label class="choice">
		<input type="radio" name={`${idPrefix}-mode`} value="simple" bind:group={mode} />
		{t('entries_price_simple')}
	</label>
	<label class="choice">
		<input type="radio" name={`${idPrefix}-mode`} value="tiered" bind:group={mode} />
		{t('entries_price_tiered')}
	</label>
</fieldset>

{#if mode === 'simple'}
	<div class="field">
		<label for={`${idPrefix}-fee`}>{t('entries_fee_label', { currency: code })}</label>
		<input
			id={`${idPrefix}-fee`}
			type="number"
			min={step}
			required
			{step}
			value={simpleMajor}
			oninput={(e) => (simpleMajor = e.currentTarget.value)}
		/>
	</div>
{:else}
	<div class="tiers">
		{#each tiers as tier, index (index)}
			{@const isLast = index === tiers.length - 1}
			<div class="tier-row">
				<div class="field">
					<label for={`${idPrefix}-kind-${index}`}>{t('entries_tier_kind_label')}</label>
					<select id={`${idPrefix}-kind-${index}`} bind:value={tier.kind}>
						<option value="early">{t('entry_tier_early')}</option>
						<option value="standard">{t('entry_tier_standard')}</option>
						<option value="late">{t('entry_tier_late')}</option>
					</select>
				</div>
				<div class="field">
					<label for={`${idPrefix}-amount-${index}`}
						>{t('entries_fee_label', { currency: code })}</label
					>
					<input
						id={`${idPrefix}-amount-${index}`}
						type="number"
						min="0"
						{step}
						required
						value={tier.major}
						oninput={(e) => (tier.major = e.currentTarget.value)}
					/>
				</div>
				<div class="field">
					{#if isLast}
						<span class="label">{t('entries_tier_until_label')}</span>
						<span class="hint until-close">{t('entries_tier_until_close')}</span>
					{:else}
						<label for={`${idPrefix}-until-${index}`}>{t('entries_tier_until_label')}</label>
						<input
							id={`${idPrefix}-until-${index}`}
							type="datetime-local"
							required
							bind:value={tier.until}
						/>
					{/if}
				</div>
				{#if tiers.length > 1}
					<button type="button" class="link-button remove" onclick={() => removeTier(index)}>
						{t('remove_c3812f')}
					</button>
				{/if}
			</div>
		{/each}
		<p class="hint">{t('entries_timezone_hint', { tz: tzLabel })}</p>
		{#if tiers.length < 6}
			<button type="button" class="button quiet" onclick={addTier}>
				{t('entries_add_tier_button')}
			</button>
		{/if}
	</div>
{/if}

<style>
	.pricing-mode {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		border: 0;
		padding: 0;
		margin: 0 0 var(--space-2);
	}
	.choice {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-weight: 500;
	}
	.tiers .hint {
		margin: 0;
	}
	.tiers .button {
		justify-self: start;
	}
	.tiers {
		display: grid;
		gap: var(--space-2);
		margin-bottom: 0;
	}
	.tier-row {
		display: grid;
		grid-template-columns: minmax(9rem, 1fr) minmax(8rem, 0.9fr) minmax(13rem, 1.4fr) auto;
		gap: var(--space-2);
		align-items: end;
		padding: var(--space-2) 0 0;
		border-top: 1px solid var(--rule);
	}
	.tier-row :global(.field) {
		margin: 0;
		min-width: 0;
	}
	@container (width > 44rem) {
		.tier-row {
			grid-template-rows: auto auto;
			row-gap: var(--space-1);
		}
		.tier-row .field {
			display: grid;
			grid-template-rows: subgrid;
			grid-row: span 2;
			align-self: stretch;
		}
		.tier-row label,
		.tier-row .label {
			margin: 0;
			align-self: end;
		}
		.tier-row input,
		.tier-row select,
		.tier-row .until-close {
			height: 100%;
			min-width: 0;
		}
		.tier-row .remove {
			grid-row: 2;
			grid-column: 4;
			align-self: center;
		}
	}
	@container (max-width: 44rem) {
		.tier-row {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@container (max-width: 31rem) {
		.tier-row {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.label {
		display: block;
		font-weight: 600;
		margin-bottom: var(--space-1);
		font-size: inherit;
	}
	.until-close {
		display: flex;
		align-items: center;
		min-height: var(--target);
	}
	.remove {
		display: inline-flex;
		align-items: center;
		min-height: var(--target);
		justify-self: start;
		font-size: var(--text-sm);
	}
</style>
