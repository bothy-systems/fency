import {
	activePrice,
	entryWindowState,
	placesRemaining,
	validatePriceTiers,
	type PriceTier
} from '@fency/rules/entry-pricing';
import { formatMoney } from '@fency/organizer/money';
import type { EntryEventConfig, EntrySettingsData } from './data/api.ts';

export type ReviewChange = (title: string, lines: string[]) => Promise<boolean>;
export type Price = { entryFee: number | null; priceTiers: PriceTier[] | null };
export const paid = (p: Price) =>
	(p.entryFee ?? 0) > 0 || !!p.priceTiers?.some((tier) => tier.amount > 0);
export const taken = ({ confirmed, pending, offered }: EntryEventConfig['counts']) =>
	confirmed + pending + offered;

export function entryOffer(
	price: Price,
	capacity: number | null,
	counts: EntryEventConfig['counts'],
	waitlist: boolean,
	window: { starts: string; entriesOpenAt: string | null; entriesCloseAt: string | null },
	now: Date
) {
	const state = entryWindowState({ ...window, now });
	const at = state === 'upcoming' && window.entriesOpenAt ? new Date(window.entriesOpenAt) : now;
	const current = activePrice(price, at);
	const closes = Date.parse(window.entriesCloseAt ?? window.starts + 'T23:59:59Z');
	if (current?.next && Date.parse(current.next.at) >= closes) current.next = null;
	const remaining = placesRemaining(capacity, taken(counts));
	return { current, state, remaining, waiting: remaining === 0 && waitlist };
}

export function readPrice(body: FormData): Price | null {
	const raw = body.get('priceTiers');
	if (raw) {
		const result = validatePriceTiers(JSON.parse(String(raw)));
		return result.ok ? { entryFee: null, priceTiers: result.tiers } : null;
	}
	const fee = body.get('entryFee');
	return { entryFee: fee ? Number(fee) : null, priceTiers: null };
}
export function priceLines(price: Price, currency: string, off: string, locale: string) {
	const money = (n: number) => formatMoney(n, currency, locale);
	return price.priceTiers?.length
		? price.priceTiers
				.map(
					(tier) =>
						money(tier.amount) +
						(tier.until
							? ' → ' +
								new Date(tier.until).toLocaleString(locale, {
									dateStyle: 'medium',
									timeStyle: 'short'
								})
							: '')
				)
				.join(' · ')
		: price.entryFee === null
			? off
			: money(price.entryFee);
}
export function access(data: EntrySettingsData, starts: string, now: Date) {
	const state = entryWindowState({ ...data.settings, starts, now });
	const at =
		state === 'upcoming' && data.settings.entriesOpenAt
			? new Date(data.settings.entriesOpenAt)
			: now;
	const prices = data.events.map((e) => activePrice(e, at));
	const enabled = prices.some((p) => p !== null);
	const needs = prices.some((p) => (p?.amount ?? 0) > 0);
	const ready = !!data.attachedPayout?.stripeReady && (data.stripeOn || data.stripeStub);
	return {
		ready,
		enabled,
		state,
		blocked: needs && !ready,
		available: enabled && (!needs || ready) && state === 'open'
	};
}
export type EntryMode = 'off' | 'free' | 'paid';
export function entryMode(event: Price): EntryMode {
	return event.priceTiers?.length || paid(event)
		? 'paid'
		: event.entryFee === null
			? 'off'
			: 'free';
}
