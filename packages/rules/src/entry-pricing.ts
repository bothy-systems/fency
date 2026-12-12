// Pure entry pricing, early/standard/late tier resolution, entry windows, and Stripe Connect
// country/currency tables. Zero external dependencies so server, organizer, and tests share it.

export const PRICE_TIER_KINDS = ['early', 'standard', 'late'] as const;
export type PriceTierKind = (typeof PRICE_TIER_KINDS)[number];

export type PriceTier = {
	kind: PriceTierKind;
	/** Entry fee in the competition currency's smallest Stripe unit, >= 0. */
	amount: number;
	/** ISO-8601 timestamp when this tier ends (inclusive); null on the final tier. */
	until: string | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isTierKind = (value: unknown): value is PriceTierKind =>
	typeof value === 'string' && (PRICE_TIER_KINDS as readonly string[]).includes(value);

const validTimestamp = (value: unknown): string | null => {
	if (typeof value !== 'string' || !value.trim()) return null;
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
};

/**
 * Validates and normalizes an ordered list of early/standard/late pricing tiers.
 * Rules: 1–6 tiers, non-negative integer amounts, strictly increasing `until` timestamps on every
 * tier before the last, and `until: null` on the final tier.
 */
export function validatePriceTiers(
	raw: unknown
): { ok: true; tiers: PriceTier[] } | { ok: false; reason: string } {
	if (!Array.isArray(raw) || raw.length === 0 || raw.length > 6)
		return { ok: false, reason: 'tiers_count' };
	const tiers: PriceTier[] = [];
	let previousEnd = -Infinity;
	for (let i = 0; i < raw.length; i++) {
		const item = raw[i];
		if (!isRecord(item)) return { ok: false, reason: 'tier_shape' };
		if (!isTierKind(item.kind)) return { ok: false, reason: 'tier_kind' };
		if (
			typeof item.amount !== 'number' ||
			!Number.isSafeInteger(item.amount) ||
			item.amount < 0 ||
			item.amount > 100_000_000
		)
			return { ok: false, reason: 'tier_amount' };
		const isLast = i === raw.length - 1;
		if (isLast) {
			if (item.until !== null && item.until !== undefined)
				return { ok: false, reason: 'final_tier_until' };
			tiers.push({ kind: item.kind, amount: item.amount, until: null });
		} else {
			const until = validTimestamp(item.until);
			if (!until) return { ok: false, reason: 'tier_until' };
			const ms = Date.parse(until);
			if (ms <= previousEnd) return { ok: false, reason: 'tier_order' };
			previousEnd = ms;
			tiers.push({ kind: item.kind, amount: item.amount, until });
		}
	}
	return { ok: true, tiers };
}

/** Builds the same replacement tiers for the organiser review and the bulk date update. */
export function datedPriceTiers(
	event: { priceTiers: PriceTier[] | null; entryFee: number | null },
	earlyDate: Date | null,
	standardDate: Date | null
): PriceTier[] | null {
	if (!earlyDate && !standardDate) return null;
	const existing = event.priceTiers ?? [];
	const baseAmount =
		existing.find((tier) => tier.kind === 'standard')?.amount ??
		event.entryFee ??
		existing[0]?.amount;
	if (baseAmount === undefined || baseAmount === null) return null;
	const earlyAmount = existing.find((tier) => tier.kind === 'early')?.amount ?? baseAmount;
	const lateAmount = existing.find((tier) => tier.kind === 'late')?.amount ?? baseAmount;

	const tiers: PriceTier[] = [];
	if (earlyDate) {
		tiers.push({ kind: 'early', amount: earlyAmount, until: earlyDate.toISOString() });
	}
	if (standardDate) {
		tiers.push(
			{ kind: 'standard', amount: baseAmount, until: standardDate.toISOString() },
			{ kind: 'late', amount: lateAmount, until: null }
		);
	} else {
		tiers.push({ kind: 'standard', amount: baseAmount, until: null });
	}

	return tiers;
}

export type ActivePrice = {
	amount: number;
	tier: PriceTierKind | '';
	next: { kind: PriceTierKind; amount: number; at: string } | null;
};

/**
 * Resolves the active entry price at `now`, plus the next scheduled price change if any.
 * Returns null if online entries are disabled for the event.
 */
export function activePrice(
	config: { entryFee: number | null; priceTiers?: PriceTier[] | null },
	now: Date = new Date()
): ActivePrice | null {
	const tiers = config.priceTiers;
	if (tiers && tiers.length > 0) {
		const nowMs = now.getTime();
		for (let i = 0; i < tiers.length; i++) {
			const current = tiers[i];
			if (!current) continue;
			if (current.until === null || nowMs <= Date.parse(current.until)) {
				const following = tiers[i + 1];
				return {
					amount: current.amount,
					tier: current.kind,
					next:
						following && current.until
							? { kind: following.kind, amount: following.amount, at: current.until }
							: null
				};
			}
		}
		const last = tiers.at(-1);
		if (last) return { amount: last.amount, tier: last.kind, next: null };
	}
	if (config.entryFee !== null && config.entryFee >= 0)
		return { amount: config.entryFee, tier: '', next: null };
	return null;
}

export type EntryWindowState = 'upcoming' | 'open' | 'closed';

/**
 * Whether entries are upcoming, currently open, or closed at `now`.
 * When `entriesCloseAt` is omitted, entries close at the end of `starts` (UTC).
 */
export function entryWindowState(input: {
	entriesOpenAt?: Date | string | null;
	entriesCloseAt?: Date | string | null;
	starts: string;
	now?: Date;
}): EntryWindowState {
	const nowMs = (input.now ?? new Date()).getTime();
	const openMs =
		input.entriesOpenAt instanceof Date
			? input.entriesOpenAt.getTime()
			: input.entriesOpenAt
				? Date.parse(input.entriesOpenAt)
				: null;
	if (openMs !== null && Number.isFinite(openMs) && nowMs < openMs) return 'upcoming';

	const closeMs =
		input.entriesCloseAt instanceof Date
			? input.entriesCloseAt.getTime()
			: input.entriesCloseAt
				? Date.parse(input.entriesCloseAt)
				: Date.parse(`${input.starts}T23:59:59Z`);
	if (Number.isFinite(closeMs) && nowMs > closeMs) return 'closed';
	return 'open';
}

/** Remaining open places on an event, or null when capacity is unlimited. */
export const placesRemaining = (capacity: number | null, taken: number): number | null =>
	capacity === null ? null : Math.max(0, capacity - Math.max(0, taken));

/** Countries supported for Stripe Connect v2 organiser payout accounts, with default currency. */
export const PAYOUT_COUNTRIES = [
	{ code: 'GB', currency: 'gbp' },
	{ code: 'IE', currency: 'eur' },
	{ code: 'FR', currency: 'eur' },
	{ code: 'DE', currency: 'eur' },
	{ code: 'IT', currency: 'eur' },
	{ code: 'ES', currency: 'eur' },
	{ code: 'NL', currency: 'eur' },
	{ code: 'BE', currency: 'eur' },
	{ code: 'AT', currency: 'eur' },
	{ code: 'PT', currency: 'eur' },
	{ code: 'FI', currency: 'eur' },
	{ code: 'GR', currency: 'eur' },
	{ code: 'CH', currency: 'chf' },
	{ code: 'SE', currency: 'sek' },
	{ code: 'NO', currency: 'nok' },
	{ code: 'DK', currency: 'dkk' },
	{ code: 'PL', currency: 'pln' },
	{ code: 'HU', currency: 'huf' },
	{ code: 'US', currency: 'usd' },
	{ code: 'CA', currency: 'cad' },
	{ code: 'AU', currency: 'aud' },
	{ code: 'NZ', currency: 'nzd' },
	{ code: 'JP', currency: 'jpy' },
	{ code: 'SG', currency: 'sgd' }
] as const;

export type PayoutCountry = (typeof PAYOUT_COUNTRIES)[number]['code'];

export const SUPPORTED_CURRENCIES = [
	...new Set(PAYOUT_COUNTRIES.map((country) => country.currency))
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

const countrySet = new Set<string>(PAYOUT_COUNTRIES.map((country) => country.code));
const currencySet = new Set<string>(SUPPORTED_CURRENCIES);

export const isPayoutCountry = (value: string): value is PayoutCountry =>
	countrySet.has(value.trim().toUpperCase());

export const isSupportedCurrency = (value: string): value is SupportedCurrency =>
	currencySet.has(value.trim().toLowerCase());

export const currencyForCountry = (country: string): SupportedCurrency =>
	PAYOUT_COUNTRIES.find((one) => one.code === country.trim().toUpperCase())?.currency ?? 'gbp';

/**
 * Flat platform fee per paid competition entry in each currency's smallest Stripe unit
 * (£1.50 / $2.00 equivalent), absorbed by the organiser.
 */
export const FLAT_ENTRY_FEES: Record<SupportedCurrency, number> = {
	gbp: 150,
	eur: 175,
	chf: 175,
	sek: 2000,
	nok: 2000,
	dkk: 1300,
	pln: 800,
	huf: 70000,
	usd: 200,
	cad: 275,
	aud: 300,
	nzd: 325,
	jpy: 300,
	sgd: 250
};

/** Flat per-entry platform fee in Stripe minor units for `currency` (defaults to GBP: £1.50). */
export const flatEntryFee = (currency = 'gbp'): number => {
	const code = currency.trim().toLowerCase();
	return isSupportedCurrency(code) ? FLAT_ENTRY_FEES[code] : FLAT_ENTRY_FEES.gbp;
};

/**
 * Fency's application fee for a single paid entry (in Stripe minor units, e.g. pence/cents).
 * Always an integer in [0, amount]; 0 for free or non-positive entries.
 */
export const applicationFee = (amount: number, currency = 'gbp'): number =>
	Number.isSafeInteger(amount) && amount > 0 ? Math.min(flatEntryFee(currency), amount) : 0;

/**
 * Total Fency application fee across every entry in an order: flat fee per paid entry
 * (free entries incur 0).
 */
export const orderApplicationFee = (amounts: readonly number[], currency = 'gbp'): number =>
	amounts.reduce((sum, amount) => sum + applicationFee(amount, currency), 0);
