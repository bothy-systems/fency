import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	canonicalRegion,
	filterOptions,
	hasRegions,
	orderedCategories,
	orderedRegions,
	usaRatings
} from './regions.ts';

test('hasRegions recognises curated fencing federations by IOC or ISO code', () => {
	assert.equal(hasRegions('GBR'), true);
	assert.equal(hasRegions('GB'), true);
	assert.equal(hasRegions('USA'), true);
	assert.equal(hasRegions('FRA'), true);
	assert.equal(hasRegions('IRL'), true);
	assert.equal(hasRegions('SUI'), true);
	assert.equal(hasRegions('NZL'), true);
	assert.equal(hasRegions('KOR'), true);
	assert.equal(hasRegions('BRA'), true);
	assert.equal(hasRegions('RSA'), true);
	assert.equal(hasRegions('ZZZ'), false);
});

test('canonicalRegion normalizes slugs, keywords and Home Nation fallback areas', () => {
	assert.equal(canonicalRegion('GBR', 'south-east', 'England'), 'South East');
	assert.equal(canonicalRegion('GBR', 'west-midlands', 'England'), 'West Midlands');
	assert.equal(canonicalRegion('GBR', 'london', 'England'), 'London');
	assert.equal(canonicalRegion('GBR', '', 'Scotland'), 'Scotland');
	assert.equal(canonicalRegion('GBR', '', 'Wales'), 'Wales');
	assert.equal(canonicalRegion('GBR', '', 'Northern Ireland'), 'Northern Ireland');
	assert.equal(canonicalRegion('GBR', '', 'England'), '');
	assert.equal(canonicalRegion('USA', 'NorCal'), 'Northern California');
	assert.equal(canonicalRegion('NED', '', 'Netherlands'), '');
	assert.equal(canonicalRegion('ZZZ', 'Custom Region'), 'Custom Region');
});

test('orderedRegions returns British regions and Home Nations with in-event regions prioritized first', () => {
	const regions = orderedRegions('GBR', { prioritized: ['Yorkshire', 'Custom Region'] });
	assert.equal(regions[0]?.value, 'Yorkshire');
	assert.equal(regions[0]?.detail, 'England');
	assert.equal(regions[1]?.value, 'Custom Region');
	assert.ok(regions.some((r) => r.value === 'Scotland' && r.detail === 'Home Nation'));
	// Deduplicates case-insensitively.
	assert.equal(regions.filter((r) => r.value === 'Yorkshire').length, 1);
});

test('orderedRegions orders USA, Canada, Australia, Brazil and Mexico divisions by browser timezone', () => {
	const westCoast = orderedRegions('USA', { timeZone: 'America/Los_Angeles' });
	assert.equal(westCoast[0]?.value, 'Northern California');
	assert.ok(westCoast.slice(0, 12).some((r) => r.value === 'Western Washington'));

	const eastCoast = orderedRegions('USA', { timeZone: 'America/New_York' });
	assert.equal(eastCoast[0]?.value, 'Metropolitan NYC');

	const central = orderedRegions('USA', { timeZone: 'America/Chicago' });
	assert.equal(central[0]?.value, 'Illinois');

	const mountain = orderedRegions('USA', { timeZone: 'America/Denver' });
	assert.equal(mountain[0]?.value, 'Colorado');

	const bc = orderedRegions('CAN', { timeZone: 'America/Vancouver' });
	assert.equal(bc[0]?.value, 'British Columbia');

	const wa = orderedRegions('AUS', { timeZone: 'Australia/Perth' });
	assert.equal(wa[0]?.value, 'Western Australia');

	const recife = orderedRegions('BRA', { timeZone: 'America/Recife' });
	assert.equal(recife[0]?.value, 'Pernambuco');

	const tijuana = orderedRegions('MEX', { timeZone: 'America/Tijuana' });
	assert.equal(tijuana[0]?.value, 'Baja California');
});

test('filterOptions ranks exact, alias, prefix, word-start and substring matches while preserving smart order', () => {
	const gbr = orderedRegions('GBR');
	// Alias match: "Cambridgeshire" matches Eastern
	assert.equal(filterOptions(gbr, 'cambridge')[0]?.value, 'Eastern');
	// Word-start match: "Midlands" matches West Midlands before East Midlands (catalogue order)
	const midlands = filterOptions(gbr, 'midlands');
	assert.deepEqual(
		midlands.map((r) => r.value),
		['West Midlands', 'East Midlands']
	);

	// Diacritic-insensitive matching for French regions
	const fra = orderedRegions('FRA');
	assert.equal(filterOptions(fra, 'ile')[0]?.value, 'Île-de-France');
	assert.equal(filterOptions(fra, 'paris')[0]?.value, 'Île-de-France');

	// USA alias match: "NorCal" and "SoCal"
	const usa = orderedRegions('USA', { timeZone: 'America/New_York' });
	assert.equal(filterOptions(usa, 'norcal')[0]?.value, 'Northern California');
	assert.equal(filterOptions(usa, 'socal')[0]?.value, 'Southern California');

	// Swiss and Irish aliases
	assert.equal(filterOptions(orderedRegions('SUI'), 'geneva')[0]?.value, 'Genève');
	assert.equal(filterOptions(orderedRegions('IRL'), 'dublin')[0]?.value, 'Leinster');
});

test('orderedCategories tailors suggestions to USA vs international conventions', () => {
	const us = orderedCategories('USA');
	assert.ok(us.slice(0, 6).some((c) => c.value === 'Div 1'));
	const uk = orderedCategories('GBR', ['U16']);
	assert.equal(uk[0]?.value, 'U16');
	assert.ok(uk.some((c) => c.value === 'U17'));
});

test('usaRatings starts with the requested season and ends with Unrated', () => {
	const ratings = usaRatings(2026, 8);
	assert.ok(!ratings.some((o) => o.value === 'E22'));
	assert.ok(usaRatings(2026, 7).some((o) => o.value === 'E22'));
	assert.equal(ratings[0]?.value, 'A26');
	assert.equal(ratings.at(-1)?.value, 'U');
});
