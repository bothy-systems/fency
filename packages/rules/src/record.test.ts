import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headToHead, nth, recordOf, styleOf } from './record.ts';
import { mostly } from './events.ts';

const result = (starts: string, place: number | null, of: number) => ({
	starts,
	place,
	of,
	competition: `Open ${starts}`,
	event: 'Senior Men’s Foil',
	slug: `open-${starts}`
});

test('places are said as they are read', () => {
	assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(nth), [
		'1st',
		'2nd',
		'3rd',
		'4th',
		'11th',
		'12th',
		'13th',
		'21st',
		'22nd',
		'101st'
	]);
});

test('the record counts podiums and wins, and finds the best place', () => {
	const record = recordOf([
		result('2026-03-01', 3, 40),
		result('2025-03-01', 1, 12),
		result('2024-03-01', null, 30),
		result('2024-01-01', 9, 9)
	]);
	assert.equal(record.results, 4);
	assert.equal(record.podiums, 2);
	assert.equal(record.wins, 1);
	assert.deepEqual(record.best, { place: '1st', at: 'Open 2025-03-01', of: 12 });
});

test('the best finish uses placing before field size, including small fields', () => {
	const best = (...rows: ReturnType<typeof result>[]) => recordOf(rows).best;
	// A third place remains better than ninth in a larger field.
	assert.equal(best(result('2024-01-01', 3, 14), result('2025-01-01', 9, 55))?.of, 14);
	// A win of 170 over a win of 59.
	assert.equal(best(result('2024-01-01', 1, 59), result('2025-01-01', 1, 170))?.of, 170);
	// Small-field wins count too.
	assert.equal(best(result('2024-01-01', 1, 5), result('2025-01-01', 4, 40))?.of, 5);
	assert.equal(best(result('2024-01-01', 3, 5))?.place, '3rd');
	assert.equal(best(result('2026-09-29', 3, 9), result('2026-10-29', 1, 7))?.place, '1st');
});

test('a point is where in its field and when: first at the top, last at the bottom', () => {
	const { points, years } = recordOf([result('2026-01-01', 1, 10), result('2024-01-01', 10, 10)]);
	assert.deepEqual(
		points.map((p) => [p.x, p.y]),
		[
			[1, 0],
			[0, 1]
		]
	);
	assert.deepEqual(
		years.map((y) => y.year),
		[2025, 2026]
	);
	// One place in a field of one says nothing about where they finished.
	assert.equal(recordOf([result('2026-01-01', 1, 1)]).points.length, 0);
});

const bout = (won: boolean, mine: number, theirs: number, round: string, weapon = 'foil') => ({
	won,
	mine,
	theirs,
	round,
	weapon
});

test('two fencers’ bouts are a head to head: won, lost, touches, pools and tables, weapons', () => {
	assert.deepEqual(
		headToHead([
			bout(true, 5, 4, 'Pool 3'),
			bout(false, 12, 15, 'Table of 16'),
			bout(true, 15, 14, 'Final'),
			bout(true, 5, 1, 'Pool 1', 'epee'),
			{ won: null, mine: null, theirs: null, round: 'Pool 2', weapon: 'foil' }
		]),
		{
			won: 3,
			lost: 1,
			scored: 37,
			received: 34,
			pools: { won: 2, lost: 0 },
			tables: { won: 1, lost: 1 },
			weapons: [
				{ weapon: 'foil', won: 2, lost: 1 },
				{ weapon: 'epee', won: 1, lost: 0 }
			],
			close: 2
		}
	);
});

test('a fencer’s style: pools and tables, touches in an average bout, one-touch bouts, by season', () => {
	const style = styleOf([
		{ won: true, mine: 5, theirs: 4, round: 'Pool 1', weapon: 'foil', starts: '2026-09-10' },
		{ won: false, mine: 3, theirs: 5, round: 'Pool 1', weapon: 'foil', starts: '2026-09-10' },
		{ won: true, mine: 15, theirs: 14, round: 'Table of 32', weapon: 'foil', starts: '2026-09-11' },
		{ won: false, mine: 9, theirs: 15, round: 'Final', weapon: 'foil', starts: '2026-03-01' }
	]);
	assert.deepEqual(style.pools, {
		won: 1,
		lost: 1,
		scored: 4,
		received: 4.5,
		closeWon: 1,
		closeLost: 0
	});
	assert.deepEqual(style.tables, {
		won: 1,
		lost: 1,
		scored: 12,
		received: 14.5,
		closeWon: 1,
		closeLost: 0
	});
	// September 2026 is the 2027 season; March 2026 the 2026.
	assert.deepEqual(
		style.seasons.map((s) => [s.season, s.bouts, s.tables.won]),
		[
			[2027, 3, 1],
			[2026, 1, 0]
		]
	);
});

const run = (weapon: 'foil' | 'sabre', starts: string) => ({
	weapon,
	gender: 'women' as const,
	starts
});

test('a run of results says what it mostly was, and over which years', () => {
	assert.equal(
		mostly([run('foil', '2026-03-01'), run('sabre', '2016-01-01'), run('foil', '2015-05-01')]),
		'Women’s Foil, 2015–2026'
	);
	assert.equal(mostly([run('foil', '2026-03-01')]), 'Women’s Foil, 2026');
	assert.equal(mostly([]), '');
});
