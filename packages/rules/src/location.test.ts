import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locationOf } from './location.ts';

test('country codes become localised names without duplicate venue/country labels', () => {
	assert.equal(locationOf({ venue: 'Kuwait, KUW', country: 'KUW' }), 'Kuwait');
	assert.equal(locationOf({ venue: 'Kuwait, KUW', country: 'KUW' }, 'fr'), 'Koweït');
	assert.equal(locationOf({ venue: 'Kuwait, KW', country: 'KW' }, 'fr'), 'Koweït');
	assert.equal(locationOf({ venue: 'الكويت, KUW', country: 'KUW' }), 'Kuwait');
	assert.equal(locationOf({ venue: 'Deutschland, GER', country: 'GER' }, 'fr'), 'Allemagne');
	assert.equal(locationOf({ venue: 'Paris, FRA', country: 'FRA' }, 'fr'), 'Paris, France');
	assert.equal(locationOf({ venue: 'Unknown hall' }), 'Unknown hall');
	assert.equal(locationOf({ venue: 'Somewhere', country: 'XXX' }), 'Somewhere');
});

test('a city uses the viewer’s language and stale location evidence is never displayed', () => {
	const row = {
		venue: 'München, GER',
		country: 'GER',
		location: {
			venue: 'München, GER',
			country: 'GER',
			place: {
				country: 'DE',
				names: { en: 'Munich', fr: 'Munich', de: 'München' }
			}
		}
	};
	assert.equal(locationOf(row), 'Munich, Germany');
	assert.equal(locationOf(row, 'fr'), 'Munich, Allemagne');
	assert.equal(locationOf(row, 'de'), 'München, Deutschland');
	assert.equal(locationOf({ ...row, venue: 'Berlin, GER' }), 'Berlin, Germany');
	assert.equal(locationOf({ ...row, country: 'GBR' }), 'München, GER, United Kingdom');
});

test('all-lowercase city segments are title-cased while mixed-case names and state codes are kept', () => {
	assert.equal(
		locationOf({ venue: 'maplewood, NJ', country: 'USA' }, 'en-US'),
		'Maplewood, NJ, United States'
	);
	assert.equal(
		locationOf({ venue: 'san francisco, CA', country: 'USA' }, 'en-US'),
		'San Francisco, CA, United States'
	);
	assert.equal(
		locationOf({ venue: 'saint-denis, FRA', country: 'FRA' }, 'en-GB'),
		'Saint-Denis, France'
	);
	assert.equal(
		locationOf({ venue: 'McLean, VA', country: 'USA' }, 'en-US'),
		'McLean, VA, United States'
	);
	assert.equal(
		locationOf({ venue: 'st. louis, MO', country: 'USA' }),
		'St. Louis, MO, United States'
	);
});
