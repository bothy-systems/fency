import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compose, fieSizes } from './pools.ts';
import { checkScore, promoted, rank } from './ranking.ts';
import { sheet } from './orders.ts';

test('a stale pool layout cannot drop entrants or exhaust the seed queue', () => {
	const entrants = Array.from({ length: 7 }, (_, i) => ({
		id: String(i),
		rank: i + 1,
		groups: {}
	}));
	for (const banded of [false, true]) {
		for (const sizes of [[3, 3], [4, 4], [], [3.5, 3.5], [7, 0]]) {
			assert.throws(() => compose(entrants, sizes, [], { banded }), RangeError);
		}
		assert.deepEqual(
			compose(entrants, [4, 3], [], { banded }).pools.map((p) => p.length),
			[4, 3]
		);
	}
});

test('FIE o.67.1 sizes use sevens wherever possible and never a short pool', () => {
	for (let count = 0; count <= 512; count++) {
		const layout = fieSizes(count);
		if (count === 0 || Math.floor(count / 6) < Math.ceil(count / 7)) {
			assert.equal(layout, null);
			continue;
		}
		assert.ok(layout);
		assert.equal(layout.length, Math.ceil(count / 7));
		assert.equal(
			layout.reduce((sum, n) => sum + n, 0),
			count
		);
		assert.ok(layout.every((n) => n === 6 || n === 7));
	}
});

test('o.73.3 expands a tied cut only if a place is available', () => {
	const lines = [{ place: 1 }, { place: 1 }, { place: 3 }];
	assert.deepEqual(promoted(lines, 0), []);
	assert.deepEqual(promoted(lines, 1), lines.slice(0, 2));
	assert.deepEqual(promoted(lines, 4), lines);
});

test('t.38.2.c records a priority victory without awarding an extra hit', () => {
	for (let score = 0; score < 5; score++) {
		assert.equal(checkScore([score, score], 'right'), null);
		const [winner] = rank(
			['a', 'b'],
			[{ left: 'a', right: 'b', score: [score, score], winner: 'right' }]
		);
		assert.equal(winner?.id, 'b');
		assert.equal(winner.scored, score);
		assert.equal(winner.indicator, 0);
	}
	assert.ok(checkScore([5, 5], 'right'));
});

function* partitions(n: number, max: number): Generator<number[]> {
	if (!n) yield [];
	for (let count = 1; count <= Math.min(max, n); count++) {
		for (const rest of partitions(n - count, count)) yield [count, ...rest];
	}
}

test('o.70.1 compatriots finish their mutual bouts before meeting outsiders in all six- and seven-person splits', () => {
	for (const size of [6, 7]) {
		for (const split of partitions(size, size)) {
			const entrants = split.flatMap((count, i) =>
				Array.from({ length: count }, (_, j) => ({ id: i + '-' + j, team: String(i) }))
			);
			const teamOf = new Map(entrants.map(({ id, team }) => [id, team]));
			const { order, bouts } = sheet(entrants);
			const used = new Set<string>();
			for (const [a, b] of bouts) {
				const first = order[a - 1]!;
				const second = order[b - 1]!;
				if (teamOf.get(first) !== teamOf.get(second)) {
					used.add(first);
					used.add(second);
				} else if (split[Number(teamOf.get(first))]! <= size / 2) {
					assert.ok(!used.has(first) && !used.has(second), split.join('+'));
				}
			}
		}
	}
});
