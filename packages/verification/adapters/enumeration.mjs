// August 2026 FIE Organisation o.67–74, o.76–82 and o.99.3.
// Technical t.38 and t.41. See packages/fency/rules/docs/fie/README.md.
import assert from 'node:assert/strict';
import { fieSizes, serpentine } from '@fency/rules/pools';
import { orders } from '@fency/rules/orders';
import { play, places } from '@fency/rules/tableau';
import { rank, checkScore, promoted } from '@fency/rules/ranking';
import { RELAY_ORDER, checkRelayLeg } from '@fency/rules/team';
for (let n = 0; n <= 512; n++) {
	const sizes = fieSizes(n);
	let k = 1;
	while (7 * k < n) k++;
	if (n < 6 * k) {
		assert.equal(sizes, null);
		continue;
	}
	assert.equal(sizes.length, k);
	assert.ok(sizes.every((x) => x === 6 || x === 7));
	const slots = serpentine(sizes);
	assert.equal(slots.length, n);
	for (let i = 0; i < k; i++) assert.equal(slots.filter((x) => x === i).length, sizes[i]);
	for (let i = 0; i < 6 * k; i++)
		assert.equal(slots[i], Math.floor(i / k) % 2 ? k - 1 - (i % k) : i % k);
}
for (let n = 3; n <= 16; n++) {
	const pairs = new Set(orders[n].map(([a, b]) => [a, b].toSorted((x, y) => x - y).join('-')));
	assert.equal(orders[n].length, (n * (n - 1)) / 2);
	for (let a = 1; a <= n; a++) for (let b = a + 1; b <= n; b++) assert.ok(pairs.has(a + '-' + b));
}
const ids = ['a', 'b', 'c'];
function outcomes(left, right) {
	const choices = [];
	for (let a = 0; a <= 5; a++)
		for (let b = 0; b <= 5; b++)
			for (const winner of ['left', 'right']) {
				const legal = a === b ? a < 5 : a > b === (winner === 'left');
				assert.equal(checkScore([a, b], winner) === null, legal);
				if (legal) choices.push({ left, right, score: [a, b], winner });
			}
	return choices;
}
let pools = 0;
const [ab, bc, ca] = [outcomes('a', 'b'), outcomes('b', 'c'), outcomes('c', 'a')];
for (const x of ab)
	for (const y of bc)
		for (const z of ca)
			for (const absent of ['', ...ids]) {
				const bouts = [x, y, z],
					rows = rank(ids, bouts, absent ? [absent] : []);
				const active = ids.filter((id) => id !== absent);
				const expected = active.map((id) => {
					const relevant = bouts.filter(
						(b) => b.left !== absent && b.right !== absent && (b.left === id || b.right === id)
					);
					const v = relevant.filter((b) => b[b.winner] === id).length;
					const hits = relevant.reduce((t, b) => t + b.score[+(b.right === id)], 0);
					const against = relevant.reduce((t, b) => t + b.score[+(b.left === id)], 0);
					return { id, key: v * 10000 + (hits - against) * 100 + hits, v, hits, against };
				});
				assert.equal(rows.length, active.length);
				for (const e of expected) {
					const line = rows.find((r) => r.id === e.id);
					assert.equal(line.bouts, active.length - 1);
					assert.equal(line.victories, e.v);
					assert.equal(line.scored, e.hits);
					assert.equal(line.received, e.against);
					assert.equal(line.indicator, e.hits - e.against);
					const place = 1 + expected.filter((o) => o.key > e.key).length;
					assert.equal(line.place, place);
					for (let k = 0; k <= active.length; k++)
						assert.equal(promoted(rows, k).includes(line), place <= k);
				}
				pools++;
			}
let draws = 0;
const maxDraw = Number(process.argv[2]);
for (let n = 2; n <= maxDraw; n++)
	for (let mask = 0; mask < 2 ** (n - 1); mask++) {
		const seeds = Array.from({ length: n }, (_, i) => String(i + 1)),
			results = {};
		let played = 0;
		for (let d = 0; d < Math.ceil(Math.log2(n)); d++) {
			const round = play(seeds, results)[d];
			const participants = round.flatMap((b) => b.fencers.filter(Boolean));
			assert.equal(new Set(participants).size, participants.length);
			for (const b of round) {
				if (b.bye) {
					assert.equal(d, 0);
					assert.ok(+b.winner <= round.length * 2 - n);
					continue;
				}
				assert.ok(b.fencers.every(Boolean));
				results[b.key] = b.fencers[(mask >> played++) & 1];
			}
		}
		assert.equal(played, n - 1);
		const p = places(seeds, results);
		assert.equal(p.size, n);
		assert.equal(p.get(results['2/1']), 1);
		assert.equal([...p.values()].filter((x) => x === 1).length, 1);
		draws++;
	}
assert.equal(new Set(RELAY_ORDER.map((x) => x.join('-'))).size, 9);
let legs = 0;
for (let k = 1; k <= 9; k++)
	for (let a = 0; a <= k * 5 + 1; a++)
		for (let b = 0; b <= k * 5 + 1; b++)
			for (const endedBy of ['time', 'target', 'overtime_priority', 'overtime_hit'])
				for (const priority of [undefined, 0, 1]) {
					const prev = [(k - 1) * 5, Math.max(0, (k - 1) * 5 - 2)],
						top = Math.max(a, b),
						limit = k * 5;
					const expected =
						a >= prev[0] &&
						b >= prev[1] &&
						(endedBy === 'time'
							? top < limit && (k < 9 || a !== b)
							: endedBy === 'target'
								? top === limit && (k < 9 || a !== b)
								: k === 9 &&
									priority !== undefined &&
									(endedBy === 'overtime_priority'
										? a === b && top < limit
										: Math.abs(a - b) === 1 &&
											Math.min(a, b) >= Math.max(...prev) &&
											top <= limit));
					assert.equal(
						checkRelayLeg(k, { cumulative: [a, b], endedBy, priority }, prev).length === 0,
						expected,
						JSON.stringify({ k, a, b, priority, endedBy })
					);
					legs++;
				}
// Assertions above run for every scenario. Report actual search sizes separately.
for (const [id, count, invariant] of [
	['poolResults', pools, 'rankingAfterExclusion'],
	['drawResults', draws, 'uniqueChampion'],
	['relayResults', legs, 'legalCumulativeScore']
])
	process.stdout.write(JSON.stringify({ id, count, invariant }) + '\n');
