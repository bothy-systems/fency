import { boutRoundOrder, PLACING_WIN_SHARE, placingPairs, rateBout } from '@fency/rules/rating';
import { classification } from '@fency/rules/reclassify';
import { rank } from '@fency/rules/ranking';
import { model } from './model.mjs';
// Follow the sequential rating engine's public sort and update functions.
// Changing the spelling or input order must preserve the chronological result.
function rate(bouts) {
	const ratings = new Map();
	for (const b of bouts) rateBout(ratings, b);
	return ['a', 'b', 'c', 'd'].map((id) => ratings.get(id).rating);
}
const orders = [];
for (const quarter of ['Quarter-finals', 'Quarter-final', 'Quarterfinals', 'Quarterfinal'])
	for (const semi of ['Semi-finals', 'Semi-final', 'Semifinals', 'Semifinal']) {
		const path = [
			{ a: 'a', b: 'b', aWon: true, round: quarter },
			{ a: 'a', b: 'c', aWon: true, round: semi },
			{ a: 'a', b: 'd', aWon: false, round: 'Final' }
		];
		for (const sequence of ['012', '021', '102', '120', '201', '210']) {
			const sorted = [...sequence]
				.map((i) => path[Number(i)])
				.toSorted((a, b) => boutRoundOrder(a.round) - boutRoundOrder(b.round));
			orders.push({
				quarter,
				semi,
				sequence,
				actual: sorted.map((b) => b.round),
				out: [rate(sorted), rate(path)]
			});
		}
	}
model(
	'eloOrder',
	orders,
	([actual, expected]) => actual.every((v, i) => v === expected[i]),
	'equivalentTablesSortTogether'
);

// Both dense and sparse field comparisons must conserve each entrant's weight.
// Insert a worse duplicate result on either end of every placing sheet.
const fields = [];
for (let n = 2; n <= 130; n++)
	for (const reverse of [false, true]) {
		const rows = Array.from({ length: n }, (_, i) => ({
			fencer: String(i),
			place: 1 + Math.floor(i / 2)
		}));
		const input = [...rows, { fencer: '0', place: n + 1 }];
		const { pairs, fencers, eventWeight } = placingPairs(reverse ? input.toReversed() : input);
		const sums = new Map(fencers.map((id) => [id, 0]));
		const distinct = new Set();
		let valid = true;
		for (const { a, b, aWins, weight } of pairs) {
			const x = rows[Number(a)].place,
				y = rows[Number(b)].place;
			const expected =
				x === y
					? weight / 2
					: x < y
						? PLACING_WIN_SHARE * weight
						: (1 - PLACING_WIN_SHARE) * weight;
			if (a === b || Math.abs(aWins - expected) > 1e-12) valid = false;
			distinct.add([a, b].toSorted().join('/'));
			for (const id of [a, b]) sums.set(id, sums.get(id) + weight);
		}
		fields.push({
			n,
			reverse,
			out: [
				valid,
				distinct.size === pairs.length,
				sums.size === Math.min(n, 128),
				sums.has('0'),
				[...sums.values()].every((total) => Math.abs(total - eventWeight) < 1e-9)
			]
		});
	}
model('fieldWeights', fields, (out) => out.every(Boolean), 'balancedPlacingWeights');

// FIE t.149.2 / t.150.2. Joint bronze and a removed winner.
// Only the actual basis on which the award was made may consume that decision.
const decisions = [];
for (const change of ['same', 'replacement', 'order', 'note', 'removed'])
	for (const tied of [false, true])
		for (const bronze of [undefined, 'c', 'd'])
			for (const reverse of [false, true]) {
				const rows = ['a', 'b', ...(reverse ? ['d', 'c'] : ['c', 'd'])].map((id, i) => ({
					fencer: { id },
					place: Math.min(i + 1, 3),
					note: ''
				}));
				const order = new Map([
					['c', 1],
					['d', tied ? 1 : 2]
				]);
				const removed = new Set(['a']);
				const basis = classification(rows, removed, order, true).review.basis;
				if (change === 'replacement') rows[1].fencer.id = 'e';
				if (change === 'order') order.set('d', 4);
				if (change === 'note') rows[1].note = 'revised';
				if (change === 'removed') removed.add('d');
				const result = classification(rows, removed, order, true, {
					basis,
					excluded: [],
					points: ['b', 'c', 'd'],
					bronze
				});
				const pending = change !== 'same' || (tied && !bronze);
				const expected = pending
					? rows.filter((r) => !removed.has(r.fencer.id)).map((r) => [r.fencer.id, r.place])
					: [
							['b', 1],
							[tied ? bronze : 'c', 2],
							[tied && bronze === 'd' ? 'c' : 'd', 3]
						];
				decisions.push({
					change,
					tied,
					bronze,
					reverse,
					out: [
						result.review.pending === pending,
						JSON.stringify(result.places.map((r) => [r.fencer.id, r.place])) ===
							JSON.stringify(expected)
					]
				});
			}
model('awards', decisions, (out) => out.every(Boolean), 'reviewChangedAwards');

// FIE o.73: exact V/M comparison with neutral indicators and zero hits.
const fights = (id, count, wins) =>
	Array.from({ length: count }, (_, i) => ({
		left: id,
		right: id + i,
		score: [0, 0],
		winner: i < wins ? 'left' : 'right'
	}));
const ratios = [];
for (let m = 2; m <= 15; m++)
	for (let n = 2; n <= 15; n++)
		for (let x = 0; x <= m; x++)
			for (let y = 0; y <= n; y++) {
				const rows = rank(['a', 'b'], [...fights('a', m, x), ...fights('b', n, y)]);
				ratios.push({
					m,
					n,
					x,
					y,
					out: [rows[1].place === 1 ? 0 : rows[0].id === 'a' ? 1 : -1, Math.sign(x * n - y * m)]
				});
			}
model('poolRatios', ratios, ([actual, expected]) => actual === expected, 'exactVictoriesPerBout');
