import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryClassification, classificationAt, readRatingReport } from './classification.ts';
import { compareRank, isRanked } from './competition.ts';
import { get, put } from './kept.ts';
import { Log } from './log.ts';

test('USA Fencing §2.1.4 changes on August 1 and resets the year at each step', () => {
	assert.equal(classificationAt('B2020', '2024-07-31'), 'B20');
	assert.equal(classificationAt('B20', '2024-08-01'), 'C24');
	assert.equal(classificationAt('B20', '2028-08-01'), 'D28');
	assert.equal(classificationAt('B20', '2036-08-01'), 'U');
	assert.equal(classificationAt('E22', '2026-07-31'), 'E22');
	assert.equal(classificationAt('E22', '2026-08-01'), 'U');
	assert.equal(classificationAt('U', '2026-08-01'), 'U');
	for (const value of ['', 'A', 'A27', 'bad'])
		assert.equal(classificationAt(value, '2026-08-01'), '');
	assert.equal(entryClassification('A2022', '2026-08-01'), 'B26');
	assert.equal(entryClassification('A27', '2026-08-01'), '');
	assert.equal(entryClassification('A', '2026-08-01'), 'A');
	assert.equal(classificationAt('B25', '2026-02-30'), '');
});

test('reports survive the event log without entering the seed order', () => {
	const report = readRatingReport({
		weapon: 'epee',
		event: '12345678-1234-1234-1234-123456789012',
		observed: '2023-01-01',
		reported: 'B20',
		asOf: '2026-10-01'
	});
	assert.equal(report?.effective, 'C24');
	assert.equal(readRatingReport({ ...report, observed: '2027-01-01' }), undefined);
	const log = new Log('desk');
	const entry = {
		given: 'Test',
		family: 'ONE',
		club: '',
		nation: 'USA',
		licence: '123456789',
		rank: null,
		ratingReport: report
	};
	log.write(...put('fencer', 'event', 'one', entry));
	const saved = get(log.read(), 'fencer', 'event', 'one');
	assert.deepEqual(saved, entry);
	assert.equal(isRanked(entry), false);
	assert.ok(compareRank({ rating: 'E26' }, entry) < 0);
	assert.ok(compareRank({ ...entry, rating: 'A26' }, { rating: 'E26' }) < 0);
});
