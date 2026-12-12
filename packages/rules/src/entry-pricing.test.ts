import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	activePrice,
	applicationFee,
	currencyForCountry,
	entryWindowState,
	FLAT_ENTRY_FEES,
	flatEntryFee,
	isPayoutCountry,
	isSupportedCurrency,
	orderApplicationFee,
	placesRemaining,
	validatePriceTiers
} from './entry-pricing.ts';

test('applicationFee and orderApplicationFee charge a flat fee per paid entry by currency, capped at entry amount', () => {
	assert.equal(FLAT_ENTRY_FEES.gbp, 150);
	assert.equal(FLAT_ENTRY_FEES.usd, 200);
	assert.equal(flatEntryFee('gbp'), 150);
	assert.equal(flatEntryFee('USD'), 200);
	assert.equal(flatEntryFee('eur'), 175);
	assert.equal(flatEntryFee('jpy'), 300);
	assert.equal(flatEntryFee('huf'), 70000);
	assert.equal(flatEntryFee('unknown'), 150);

	// Single entries: free/non-positive -> 0, paid -> flat fee, tiny paid -> capped at amount
	assert.equal(applicationFee(0, 'gbp'), 0);
	assert.equal(applicationFee(-100, 'gbp'), 0);
	assert.equal(applicationFee(3500, 'gbp'), 150);
	assert.equal(applicationFee(3500, 'usd'), 200);
	assert.equal(applicationFee(100, 'gbp'), 100);
	assert.equal(applicationFee(150, 'usd'), 150);

	// Multi-entry orders: charged per paid entry, skipping free entries
	assert.equal(orderApplicationFee([3000, 3500], 'gbp'), 300);
	assert.equal(orderApplicationFee([3000, 0], 'gbp'), 150);
	assert.equal(orderApplicationFee([0, 0], 'gbp'), 0);
	assert.equal(orderApplicationFee([4000, 4000], 'usd'), 400);
	assert.equal(orderApplicationFee([100, 3000], 'gbp'), 250);
});

test('validatePriceTiers accepts ordered early/standard/late tiers and rejects malformed schedules', () => {
	const good = validatePriceTiers([
		{ kind: 'early', amount: 3000, until: '2027-04-01T23:59:59Z' },
		{ kind: 'standard', amount: 3500, until: '2027-05-01T23:59:59Z' },
		{ kind: 'late', amount: 4500, until: null }
	]);
	assert.equal(good.ok, true);
	if (good.ok) {
		assert.equal(good.tiers.length, 3);
		assert.equal(good.tiers[0]?.until, '2027-04-01T23:59:59.000Z');
		assert.equal(good.tiers[2]?.until, null);
	}

	// Out of chronological order
	assert.equal(
		validatePriceTiers([
			{ kind: 'early', amount: 3000, until: '2027-05-01T23:59:59Z' },
			{ kind: 'standard', amount: 3500, until: '2027-04-01T23:59:59Z' },
			{ kind: 'late', amount: 4500, until: null }
		]).ok,
		false
	);

	// Non-null until on last tier
	assert.equal(
		validatePriceTiers([{ kind: 'standard', amount: 3500, until: '2027-05-01T00:00:00Z' }]).ok,
		false
	);

	// Missing until on non-final tier, negative amount, empty array
	assert.equal(
		validatePriceTiers([
			{ kind: 'early', amount: 3000, until: null },
			{ kind: 'late', amount: 4500, until: null }
		]).ok,
		false
	);
	assert.equal(validatePriceTiers([{ kind: 'standard', amount: -1, until: null }]).ok, false);
	assert.equal(validatePriceTiers([]).ok, false);
});

test('activePrice resolves flat fee, disabled event, and early/standard/late transitions with next price', () => {
	assert.equal(activePrice({ entryFee: null }), null);
	assert.deepEqual(activePrice({ entryFee: 0 }), { amount: 0, tier: '', next: null });
	assert.deepEqual(activePrice({ entryFee: 3500 }), { amount: 3500, tier: '', next: null });

	const priceTiers = [
		{ kind: 'early' as const, amount: 3000, until: '2027-04-01T23:59:59.000Z' },
		{ kind: 'standard' as const, amount: 3500, until: '2027-05-01T23:59:59.000Z' },
		{ kind: 'late' as const, amount: 4500, until: null }
	];

	assert.deepEqual(activePrice({ entryFee: 3500, priceTiers }, new Date('2027-03-15T12:00:00Z')), {
		amount: 3000,
		tier: 'early',
		next: { kind: 'standard', amount: 3500, at: '2027-04-01T23:59:59.000Z' }
	});
	// Exact boundary is inclusive
	assert.equal(
		activePrice({ entryFee: 3500, priceTiers }, new Date('2027-04-01T23:59:59.000Z'))?.tier,
		'early'
	);
	assert.deepEqual(activePrice({ entryFee: 3500, priceTiers }, new Date('2027-04-02T00:00:00Z')), {
		amount: 3500,
		tier: 'standard',
		next: { kind: 'late', amount: 4500, at: '2027-05-01T23:59:59.000Z' }
	});
	assert.deepEqual(activePrice({ entryFee: 3500, priceTiers }, new Date('2027-05-05T10:00:00Z')), {
		amount: 4500,
		tier: 'late',
		next: null
	});
});

test('entryWindowState and placesRemaining handle open/close/start boundaries', () => {
	const config = {
		starts: '2027-05-15',
		entriesOpenAt: '2027-03-01T09:00:00Z',
		entriesCloseAt: '2027-05-10T23:59:59Z'
	};
	assert.equal(entryWindowState({ ...config, now: new Date('2027-02-28T12:00:00Z') }), 'upcoming');
	assert.equal(entryWindowState({ ...config, now: new Date('2027-04-01T12:00:00Z') }), 'open');
	assert.equal(entryWindowState({ ...config, now: new Date('2027-05-11T00:00:00Z') }), 'closed');
	// Without explicit close timestamp, closes after start day
	assert.equal(
		entryWindowState({ starts: '2027-05-15', now: new Date('2027-05-15T12:00:00Z') }),
		'open'
	);
	assert.equal(
		entryWindowState({ starts: '2027-05-15', now: new Date('2027-05-16T00:00:01Z') }),
		'closed'
	);

	assert.equal(placesRemaining(null, 50), null);
	assert.equal(placesRemaining(42, 30), 12);
	assert.equal(placesRemaining(42, 45), 0);
});

test('payout country and currency tables map defaults cleanly', () => {
	assert.equal(isPayoutCountry('GB'), true);
	assert.equal(isPayoutCountry('fr'), true);
	assert.equal(isPayoutCountry('ZZ'), false);
	assert.equal(isSupportedCurrency('gbp'), true);
	assert.equal(isSupportedCurrency('EUR'), true);
	assert.equal(isSupportedCurrency('xyz'), false);
	assert.equal(currencyForCountry('GB'), 'gbp');
	assert.equal(currencyForCountry('DE'), 'eur');
	assert.equal(currencyForCountry('JP'), 'jpy');
});
