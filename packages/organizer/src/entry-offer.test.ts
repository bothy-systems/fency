import { describe, expect, it } from 'vitest';
import { datedPriceTiers } from '@fency/rules/entry-pricing';
import { entryMode, entryOffer, readPrice, type Price } from './entry-offer.ts';

const now = new Date('2026-05-01T00:00Z');
const counts = { confirmed: 2, pending: 1, offered: 1, waitlisted: 3 };
const window = {
	starts: '2026-06-20',
	entriesOpenAt: '2026-05-15T00:00Z',
	entriesCloseAt: '2026-06-01T00:00Z'
};
const price: Price = {
	entryFee: 3000,
	priceTiers: [
		{ kind: 'early', amount: 0, until: '2026-05-10T00:00Z' },
		{ kind: 'standard', amount: 3000, until: '2026-06-11T00:00Z' },
		{ kind: 'late', amount: 3500, until: null }
	]
};
describe('entry preview', () => {
	it('distinguishes disabled, free and paid entries even during a free early period', () => {
		const form = new FormData();
		form.set('entryFee', '');
		expect(entryMode(readPrice(form)!)).toBe('off');
		form.set('entryFee', '0');
		expect(entryMode(readPrice(form)!)).toBe('free');
		expect(entryMode(price)).toBe('paid');
	});
	it('uses the opening price and omits changes after close', () => {
		const offer = entryOffer(price, null, counts, false, window, now);
		expect(offer).toMatchObject({
			state: 'upcoming',
			remaining: null,
			current: { amount: 3000, next: null }
		});
		expect(entryOffer(price, null, counts, false, window, new Date('2026-06-07')).state).toBe(
			'closed'
		);
	});
	it('counts held places but never counts the waiting list as entered', () => {
		expect(entryOffer(price, 4, counts, true, window, now)).toMatchObject({
			remaining: 0,
			waiting: true
		});
		expect(entryOffer(price, 3, counts, false, window, now)).toMatchObject({
			remaining: 0,
			waiting: false
		});
		expect(entryOffer(price, 5, counts, true, window, now)).toMatchObject({
			remaining: 1,
			waiting: false
		});
	});
	it('previews bulk dates with the existing tier amounts and skips disabled events', () => {
		expect(datedPriceTiers(price, now, null)).toEqual([
			{ kind: 'early', amount: 0, until: now.toISOString() },
			{ kind: 'standard', amount: 3000, until: null }
		]);
		expect(datedPriceTiers({ entryFee: null, priceTiers: null }, now, null)).toBeNull();
	});
});
