import assert from 'node:assert/strict';
import { test } from 'node:test';
import { competitionToday } from './details.ts';

test('creation validates the local calendar day on either side of UTC midnight', () => {
	const form = new FormData();
	const now = Date.parse('2027-01-01T02:30:00Z');
	assert.equal(competitionToday(form, now), '2027-01-01');
	form.set('timezoneOffset', '480');
	assert.equal(competitionToday(form, now), '2026-12-31');
	form.set('timezoneOffset', '-840');
	assert.equal(competitionToday(form, Date.parse('2026-12-31T12:30:00Z')), '2027-01-01');
	for (const value of ['721', '-841', '30.5', 'invalid']) {
		form.set('timezoneOffset', value);
		assert.equal(competitionToday(form, now), '2027-01-01');
	}
});
