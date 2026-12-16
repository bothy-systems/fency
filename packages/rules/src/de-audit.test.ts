import assert from 'node:assert/strict';
import { test } from 'node:test';
import { places, play, playPlacements, qualifiers } from './tableau.ts';
import { playRepechage } from './repechage.ts';

const field = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));

test('o.82.4.a: an unfenced branch can still change every quarter-final placing', () => {
	const seeds = field(16);
	const early = { '16/1': '1', '16/2': '8', '8/1': '1' };
	assert.equal(places(seeds, early).has('8'), false);
	const results = {
		...early,
		'16/3': '5',
		'16/4': '4',
		'16/5': '3',
		'16/6': '6',
		'16/7': '7',
		'16/8': '2',
		'8/2': '4',
		'8/3': '3',
		'8/4': '2',
		'4/1': '1'
	};
	const final = places(seeds, results);
	assert.equal(final.get('8'), 8);
	assert.equal(final.get('4'), 3);
});

test('preliminary DE before repêchage waits for all branches and uses pre-lot ranking', () => {
	const seeds = field(64);
	const results: Record<string, string> = { '64/1': '1', '64/2': '32', '32/1': '1' };
	assert.equal(playRepechage(seeds, results, 16).placed.has('32'), false);
	const rank = new Map(seeds.map((id, i) => [id, 64 - i]));
	for (const size of [64, 32]) {
		const round = playRepechage(seeds, results, 16).mainTables.find((r) => r.length === size / 2);
		assert.ok(round);
		for (const bout of round) {
			const [a, b] = bout.fencers;
			assert.ok(a && b);
			results[bout.key] = String(Math.min(Number(a), Number(b)));
		}
	}
	const final = playRepechage(seeds, results, 16, 1, rank);
	assert.equal(final.placed.get('32'), 17);
	assert.equal(final.placed.get('17'), 32);
});

test('o.87.3: a vacant exempt slot opposite a bye settles without a phantom opponent', () => {
	const seeds = ['', '2', '3', '4', '5', '6', '7'];
	const early = play(seeds);
	assert.equal(early[0]?.[0]?.bye, true);
	assert.equal(early[1]?.[0]?.bye, undefined);
	assert.equal(early[1]?.[0]?.winner, null);
	const results = { '8/2': '4', '8/3': '3', '8/4': '2', '4/2': '2', '2/1': '2' };
	const main = play(seeds, results);
	assert.equal(main[1]?.[0]?.bye, true);
	assert.equal(main[1]?.[0]?.winner, '4');
	assert.deepEqual(qualifiers(seeds, results), { finished: true, winners: ['2'] });
	assert.deepEqual(qualifiers(seeds, results, 4), { finished: true, winners: ['2', '3', '4'] });
	assert.deepEqual([...places(seeds, results).entries()].toSorted(), [
		['2', 1],
		['3', 3],
		['4', 2],
		['5', 4],
		['6', 5],
		['7', 6]
	]);
	const playoff = playPlacements(main, { 'p/5-8/4/2': '6', 'p/5-6/2/1': '5' }, 8);
	assert.deepEqual([...playoff.placed.entries()].toSorted(), [
		['3', 3],
		['5', 4],
		['6', 5],
		['7', 6]
	]);
	assert.ok(playoff.tables.every((t) => t.bouts.every((b) => b.bye || b.winner)));
});

test('a settled empty half does not create a phantom finalist or a third place', () => {
	const seeds = ['', '2', '3', ''];
	const result = places(seeds, { '4/2': '2' });
	assert.equal(result.get('2'), 1);
	assert.equal(result.get('3'), 2);
});

test('o.82.4.b: the pre-lot ranking orders losers in a DE without pools', () => {
	const ranking = new Map(field(8).map((id, index) => [id, index + 1]));
	const seeds = ['1', '2', '3', '4', '6', '5', '8', '7'];
	const results = { '8/1': '1', '8/2': '4', '8/3': '3', '8/4': '2' };
	assert.deepEqual(
		[...places(seeds, results, 1, ranking)],
		[
			['5', 5],
			['6', 6],
			['7', 7],
			['8', 8]
		]
	);
});
