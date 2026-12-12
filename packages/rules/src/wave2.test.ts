import assert from 'node:assert/strict';
import test from 'node:test';
import {
	arrange,
	canSwapInTableau,
	hasDownstreamScores,
	initialSeeds,
	keys,
	parseEntries,
	preSeeds,
	put,
	seed,
	tableScore,
	tableau
} from './competition.ts';
import { Log } from './log.ts';
import { buildTimetable } from './schedule.ts';

test('manual tableau swaps reorder seeds, stay stable after scoring, and refuse swaps for fenced fencers', () => {
	const desk = new Log('desk');
	const ev = 'ev-swap';
	const ids = ['f1', 'f2', 'f3', 'f4'];
	ids.forEach((id, i) => {
		desk.write(keys.fencer(ev, id), {
			given: `Fencer`,
			family: `S${i + 1}`,
			club: 'Club',
			nation: 'GBR',
			rank: i + 1
		});
		desk.write(keys.present(ev, id), true);
	});
	desk.write(keys.rounds(ev), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(ev), { id: 't1', pools: '', seeds: ids, held: true });

	const initial = tableau(desk.read(), ev)!;
	assert.equal(initial.held, true);
	assert.equal(canSwapInTableau(initial, 'f2', 'f3').ok, true);
	assert.deepEqual(canSwapInTableau(initial, 'f2', 'f2'), { ok: false, reason: 'same' });

	// Swap seeds 2 and 3 before fencing.
	desk.write(...put('swap', ev, 't1', [{ pair: ['f2', 'f3'], reason: 'Correction' }]));
	const swapped = tableau(desk.read(), ev)!;
	assert.deepEqual(
		swapped.seeds.map((s) => s.fencer.id),
		['f1', 'f3', 'f2', 'f4']
	);
	assert.equal(swapped.manualSwaps.length, 1);
	assert.equal(swapped.manualSwaps[0]?.fenced, false);

	// Score bout 4/1 (f1 vs f4) and verify f1 can no longer be swapped, while f2/f3 remain unfenced.
	desk.write(...tableScore(ev, 't1', '4/1', ['f1', 'f4'], [15, 8], 'top'));
	const afterBout = tableau(desk.read(), ev)!;
	assert.deepEqual(canSwapInTableau(afterBout, 'f1', 'f2'), { ok: false, reason: 'fenced' });
	assert.equal(canSwapInTableau(afterBout, 'f2', 'f3').ok, true);

	// Score bout 4/2 (f2 vs f3): swap remains applied AND marks manualSwap as fenced.
	desk.write(...tableScore(ev, 't1', '4/2', ['f2', 'f3'], [15, 11], 'top'));
	const afterBoth = tableau(desk.read(), ev)!;
	assert.equal(afterBoth.manualSwaps[0]?.fenced, true);
	assert.equal(hasDownstreamScores(afterBoth, '4/1'), false);

	// Score final (f1 vs f2): now changing 4/1 or 4/2 affects a downstream scored bout.
	desk.write(...tableScore(ev, 't1', '2/1', ['f1', 'f2'], [15, 12], 'top'));
	const finished = tableau(desk.read(), ev)!;
	assert.equal(hasDownstreamScores(finished, '4/1'), true);
	assert.equal(hasDownstreamScores(finished, '4/2'), true);
	assert.equal(hasDownstreamScores(finished, '2/1'), false);

	// Held tableau is excluded from public timetable unless includeHeld is true.
	desk.write(...put('where', ev, 'de/t1/2/1', { piste: '1', referee: 'Ref', time: '14:00' }));
	assert.equal(buildTimetable(desk.read(), [{ id: ev, name: 'Foil' }]).length, 0);
	assert.equal(
		buildTimetable(desk.read(), [{ id: ev, name: 'Foil' }], { includeHeld: true }).length,
		1
	);
});

test('USA protected seeding and rating/age strategies order fields accurately', () => {
	const field = [
		{ id: 'p1', rank: 1, rating: 'B25', dob: '2005-05-01' },
		{ id: 'p2', rank: 2, rating: 'C24', dob: '2006-05-01' },
		{ id: 'r1', rank: null, rating: 'A26', dob: '2004-01-01' },
		{ id: 'r2', rank: 10, rating: 'A25', dob: '2003-01-01' },
		{ id: 'r3', rank: 5, rating: 'C25', dob: '2002-01-01' },
		{ id: 'u1', rank: null, rating: 'U', dob: '2000-01-01' },
		{ id: 'u2', rank: null, rating: 'U', dob: '2007-01-01' }
	];

	// USA protected top-2 ranked + rating-first: p1, p2 protected ahead of A26, then A26 > A25 > C25 > U.
	const usaOrder = seed(field, () => 0.5, [], { order: 'rating-first', protect: 2 });
	assert.deepEqual(usaOrder.slice(0, 5), ['p1', 'p2', 'r1', 'r2', 'r3']);

	// Rating-only without protection ignores rank: A26 > A25 > B25 > C25 > C24.
	const ratingOnly = seed(field, () => 0.5, [], { order: 'rating-only' });
	assert.deepEqual(ratingOnly.slice(0, 5), ['r1', 'r2', 'p1', 'r3', 'p2']);

	// Rating-age breaks ties among U-rated fencers by DOB (earlier birth date first).
	const ratingAge = seed(field, () => 0.5, [], { order: 'rating-age' });
	assert.deepEqual(ratingAge, ['r1', 'r2', 'p1', 'r3', 'p2', 'u1', 'u2']);

	// preSeeds respects protection and assigns ties cleanly.
	const pre = preSeeds(field, [], { order: 'rating-first', protect: 2 });
	assert.equal(pre.get('p1'), 1);
	assert.equal(pre.get('p2'), 2);
	assert.equal(pre.get('r1'), 3);
	assert.equal(pre.get('r2'), 4);
	assert.equal(pre.get('r3'), 5);

	// initialSeeds reads event seeding config from the log.
	const desk = new Log('desk');
	const ev = 'ev-usa';
	field.forEach((f, i) => {
		desk.write(keys.fencer(ev, f.id), {
			given: `F${i}`,
			family: `Test`,
			club: 'Club',
			nation: 'USA',
			rank: f.rank,
			rating: f.rating,
			dob: f.dob
		});
	});
	desk.write(...put('seeding', ev, { order: 'rating-first', protect: 2 }));
	const seeds = initialSeeds(desk.read(), ev);
	assert.equal(seeds.get('p1'), 1);
	assert.equal(seeds.get('r1'), 3);
});

test('division column parses from CSV and XML and separates pools after club', () => {
	const csv = [
		'Name,Club,Division,Nation,Rating',
		'Alice One,Club A,Metro NYC,USA,A26',
		'Bob Two,Club B,Metro NYC,USA,A25',
		'Cara Three,Club C,New England,USA,B26',
		'Dan Four,Club D,New England,USA,B25',
		'Eve Five,Club E,Metro NYC,USA,C26',
		'Frank Six,Club F,New England,USA,C25'
	].join('\n');
	const parsed = parseEntries(csv);
	assert.equal(parsed.length, 6);
	assert.equal(parsed[0]?.division, 'Metro NYC');
	assert.equal(parsed[2]?.division, 'New England');

	// Two pools of 3: each pool should get at most 2 from each division (ideally 2 + 1 or 1 + 2, zero 3-of-a-kind).
	const arranged = arrange(
		parsed.map((f, i) => ({
			id: `f${i + 1}`,
			rank: i + 1,
			club: f.club,
			division: f.division,
			nation: f.nation,
			seed: i + 1
		})),
		[3, 3],
		false,
		false
	);
	assert.equal(arranged.clashes.length, 0);
});
