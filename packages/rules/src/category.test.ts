import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanCategory } from './category.ts';

test('imported categories have consistent spacing, Unicode and initial capital', () => {
	for (const value of ['serdülő', ' Serdülő ', 'serdu\u0308lo\u030b', '\tserdülő\u00a0']) {
		assert.equal(cleanCategory(value), 'Under 15');
	}
	assert.equal(cleanCategory(' senior  Team '), 'Senior Team');
	for (const value of ['U17', 'Y14', 'VET', 'Vet Combined', 'Under 23', 'Para U23']) {
		assert.equal(cleanCategory(value), value);
		assert.equal(cleanCategory(cleanCategory(value)), value);
	}
});

test('known Hungarian categories use English database values without guessing ambiguous ages', () => {
	assert.equal(cleanCategory('SERDÜLŐ'), 'Under 15');
	assert.equal(cleanCategory('serdülő team'), 'Under 15 Team');
	assert.equal(cleanCategory('újonc'), 'Under 14');
	assert.equal(cleanCategory('kadet'), 'Cadet');
	assert.equal(cleanCategory('felnőtt'), 'Senior');
	assert.equal(cleanCategory('gyermek'), 'Gyermek');
	assert.equal(cleanCategory(cleanCategory('serdülő')), 'Under 15');
});
