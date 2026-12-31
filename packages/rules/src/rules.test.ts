import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	bracket,
	compose,
	fieSizes,
	orders,
	places,
	play,
	playPlacements,
	playRepechage,
	promoted,
	rank,
	serpentine,
	sheet,
	splits,
	wheelchairTwoPisteOrders
} from './index.ts';
import {
	checkBox,
	checkScore,
	parseBox,
	resolveBoxes,
	type Bout,
	type Fencer,
	type Half
} from './index.ts';

// A small seeded generator, so a failure can be run again.
const random = (seed: number) => () => {
	seed = (seed * 1664525 + 1013904223) % 2 ** 32;
	return seed / 2 ** 32;
};

const field = (clubs: string, unranked = 0): Fencer[] =>
	clubs.split(' ').map((club, index, all) => ({
		id: String(index + 1),
		rank: index < all.length - unranked ? index + 1 : null,
		groups: { club: club === '-' ? [] : [club] }
	}));

const regional = (id: string, club: string, region: string): Fencer => ({
	id,
	rank: Number(id),
	groups: { club: [club], region: [region] }
});

// --- Pools -------------------------------------------------------------------------------------

test('the FIE splits a field into sevens, or sevens and sixes (o.67.1)', () => {
	assert.deepEqual(fieSizes(21), [7, 7, 7]);
	assert.deepEqual(fieSizes(20), [7, 7, 6]);
	assert.deepEqual(fieSizes(12), [6, 6]);
	assert.equal(fieSizes(11), null);
	assert.deepEqual(splits(11), [[11], [6, 5], [4, 4, 3]]);
});

test('the serpentine goes across and back (o.68.1)', () => {
	assert.deepEqual(serpentine([7, 7, 7]).slice(0, 9), [0, 1, 2, 2, 1, 0, 0, 1, 2]);
	// Twenty in three pools: the last row has places in the first two only.
	assert.deepEqual(serpentine([7, 7, 6]).slice(-2), [0, 1]);
});

test('nobody moves when nobody clashes', () => {
	const { pools, moves, clashes } = compose(field('A B C D E F G H I J K L'), [4, 4, 4]);
	assert.deepEqual(pools, [
		['1', '6', '7', '12'],
		['2', '5', '8', '11'],
		['3', '4', '9', '10']
	]);
	assert.deepEqual([moves, clashes], [[], []]);
});

test('clubmates move down the ranking to a pool without one (pool-separation.md, 5)', () => {
	const { pools, moves, clashes } = compose(
		field('SAL BAT CAM CAM SAL HAV EDN BAT LEI HAV EDN CAM'),
		[4, 4, 4]
	);
	assert.deepEqual(pools, [
		['1', '6', '7', '12'],
		['2', '4', '9', '11'],
		['3', '5', '8', '10']
	]);
	assert.deepEqual(
		moves.map((move) => move.id),
		['4', '5', '8', '9']
	);
	assert.deepEqual(clashes, []);
});

test('a clash at the end of the list is swapped away within its row, or between fencers drawn by lot', () => {
	// Taking each place in turn leaves the last fencer, 9, only the pool their clubmate 3 is in.
	// 8 and 9 are in one row of the serpentine: they change places, one place down the ranking.
	const clubs = 'SAL BAT CAM HAV EDN LEI BAT SAL CAM';
	const parted = [
		['1', '6', '7'],
		['2', '5', '9'],
		['3', '4', '8']
	];
	for (const made of [compose(field(clubs), [3, 3, 3]), compose(field(clubs, 2), [3, 3, 3])]) {
		assert.deepEqual(made.pools, parted);
		assert.deepEqual(made.clashes, []);
	}
});

test('a clubmate drawn by lot into a full row finds room in the short pool', () => {
	// Twenty-three of six clubs, the last four unranked, in pools of 6, 6, 6 and 5. Club T's
	// unranked fencer lands beside a clubmate, and the only pool without one has no place in
	// the last row: they change with the row above.
	const clubs = 'S C T B L Z S T B L Z S C T B L Z S C T B L Z';
	const made = compose(field(clubs, 4), [6, 6, 6, 5]);
	assert.deepEqual(made.clashes, []);
	assert.deepEqual(
		made.pools.map((pool) => pool[0]),
		['1', '2', '3', '4']
	);
});

test('four clubmates who by seeding would share one of two pools are two in each', () => {
	// Ranked 1, 4, 5 and 8 of eight, all four fall in the first pool. The heads stay.
	const made = compose(field('SAL A B SAL SAL C D SAL'), [4, 4]);
	assert.deepEqual(made.clashes, []);
	assert.deepEqual(
		made.pools.map((pool) => pool.filter((id) => ['1', '4', '5', '8'].includes(id)).length),
		[2, 2]
	);
	assert.deepEqual(
		made.pools.map((pool) => pool[0]),
		['1', '2']
	);
});

test('a region clash is better than a club clash, and no clash better than either', () => {
	const top = [
		regional('1', 'YRK', 'North'),
		regional('2', 'CDF', 'Wales'),
		regional('3', 'SAL', 'London')
	];
	const criteria = ['club', 'region'];
	// The fourth place is in pool C, beside 3.
	const free = compose(
		[
			...top,
			regional('4', 'SAL', 'London'),
			regional('5', 'FOX', 'London'),
			regional('6', 'EDN', 'Scotland')
		],
		[2, 2, 2],
		criteria
	);
	assert.deepEqual(free.pools[2], ['3', '6']);
	const forced = compose(
		[
			...top,
			regional('4', 'SAL', 'London'),
			regional('5', 'FOX', 'London'),
			regional('6', 'GLA', 'London')
		],
		[2, 2, 2],
		criteria
	);
	assert.deepEqual(forced.pools[2], ['3', '5']);
});

test('a club with more fencers than pools is spread evenly, and unattached fencers never clash', () => {
	const big = compose(field('SAL SAL SAL SAL SAL A B C D E'), [5, 5]);
	assert.deepEqual(
		big.pools.map((pool) => pool.filter((id) => Number(id) <= 5).length).toSorted((a, b) => a - b),
		[2, 3]
	);
	assert.deepEqual(big.clashes, []);
	assert.deepEqual(compose(field('- - - - - -'), [3, 3]).moves, []);
});

test('over random fields: sizes hold, the top seeds stay, and separation never makes things worse', () => {
	for (let seed = 1; seed <= 200; seed++) {
		const next = random(seed);
		const count = 6 + Math.floor(next() * 60);
		const clubs = Array.from({ length: count }, () =>
			next() < 0.15 ? '-' : `C${Math.floor(next() * 12)}`
		);
		const fencers = field(clubs.join(' '), Math.floor(next() * count * 0.3));
		const options = splits(count);
		const sizes = options[Math.floor(next() * options.length)]!;

		const { pools, moves, clashes } = compose(fencers, sizes);
		assert.deepEqual(
			pools.map((pool) => pool.length),
			sizes,
			`seed ${seed}`
		);
		assert.equal(new Set(pools.flat()).size, count, `seed ${seed}`);
		// The first row is filled into empty pools, so the pool heads are the top seeds in order.
		assert.deepEqual(
			pools.map((pool) => pool[0]),
			fencers.slice(0, sizes.length).map((f) => f.id),
			`seed ${seed}`
		);
		assert.deepEqual(compose(fencers, sizes).pools, pools, `seed ${seed}`);

		const plain = compose(fencers, sizes, []);
		assert.deepEqual(plain.moves, [], `seed ${seed}`);
		const over = (in_: string[][]) => {
			let total = 0;
			for (const club of new Set(clubs.filter((name) => name !== '-'))) {
				const share = Math.ceil(clubs.filter((c) => c === club).length / sizes.length);
				for (const pool of in_)
					total += Math.max(0, pool.filter((id) => clubs[Number(id) - 1] === club).length - share);
			}
			return total;
		};
		assert.ok(over(pools) <= over(plain.pools), `seed ${seed}`);
		const together = plain.pools.some((pool) => {
			const attached = pool.map((id) => clubs[Number(id) - 1]).filter((name) => name !== '-');
			return new Set(attached).size < attached.length;
		});
		if (!together) assert.deepEqual(moves, [], `seed ${seed}`);
		if (over(pools) === 0) assert.deepEqual(clashes, [], `seed ${seed}`);
	}
});

// --- Bout orders -------------------------------------------------------------------------------

const everyPairOnce = (bouts: [number, number][], size: number) => {
	const pairs = new Set(bouts.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));
	assert.equal(bouts.length, (size * (size - 1)) / 2);
	assert.equal(pairs.size, bouts.length);
	assert.ok(bouts.flat().every((number) => number >= 1 && number <= size));
};
const backToBack = (bouts: [number, number][]) =>
	bouts.filter((bout, index) => index && bout.some((number) => bouts[index - 1]!.includes(number)))
		.length;

test('every table has each pair once, and no back-to-back bouts from five up', () => {
	for (const [size, bouts] of Object.entries(orders)) {
		everyPairOnce(bouts, Number(size));
		assert.equal(backToBack(bouts), Number(size) < 5 ? 2 : 0, `pool of ${size}`);
	}
});

test('the FIE orders for six and seven start as o.69 prints them', () => {
	assert.equal(orders[6]!.slice(0, 5).join(' '), '1,2 4,3 6,5 3,1 2,6');
	assert.equal(orders[7]!.slice(0, 5).join(' '), '1,4 2,5 3,6 7,1 5,4');
	assert.equal(orders[7]!.at(-1)!.join('-'), '4-7');
});

const pool = (teams: string) =>
	teams
		.split(' ')
		.map((team, index) => ({ id: String(index + 1), team: team === '-' ? null : team }));
const firstMeeting = (made: ReturnType<typeof sheet>, a: string, b: string) => {
	const numbers = [made.order.indexOf(a) + 1, made.order.indexOf(b) + 1];
	return made.bouts.findIndex((bout) => numbers.every((number) => bout.includes(number)));
};

test('with no team-mates the sheet is as drawn', () => {
	const made = sheet(pool('- A B C - D'));
	assert.deepEqual(made.order, ['1', '2', '3', '4', '5', '6']);
	assert.equal(made.rule, 'standard');
});

test('pairs of team-mates meet in their first bout, in the usual order (o.70.3.a, o.70.4.a)', () => {
	for (const teams of [
		'A B A C B -',
		'A B C A B C',
		'A - B - A B -',
		'- A - A',
		'A B - A - B - -',
		'A A B B C C D D E E F F'
	]) {
		const fencers = pool(teams);
		const made = sheet(fencers);
		assert.equal(made.rule, 'standard', teams);
		assert.deepEqual(made.bouts, orders[fencers.length], teams);
		assert.deepEqual(made.order.toSorted(), fencers.map((f) => f.id).toSorted(), teams);
		for (const a of fencers) {
			for (const b of fencers) {
				if (a.id >= b.id || !a.team || a.team !== b.team) continue;
				const bout = made.bouts[firstMeeting(made, a.id, b.id)]!;
				const earlier = new Set(made.bouts.slice(0, firstMeeting(made, a.id, b.id)).flat());
				assert.ok(!bout.some((number) => earlier.has(number)), `${teams}: ${a.id} and ${b.id}`);
			}
		}
	}
});

test('three or four of a team in a pool of six or seven take the FIE’s own orders (o.70.3, o.70.4)', () => {
	const three = sheet(pool('- A B A B A'));
	assert.deepEqual(three.order, ['2', '4', '6', '3', '5', '1']);
	assert.equal(three.bouts.slice(0, 5).join(' '), '1,2 4,5 2,3 5,6 3,1');
	const four = sheet(pool('A - A A - A'));
	assert.deepEqual(four.order.slice(0, 4), ['1', '3', '4', '6']);
	assert.equal(four.bouts.slice(0, 5).join(' '), '3,1 4,2 1,4 2,3 5,6');
	const seven = sheet(pool('B A C A B A C'));
	assert.deepEqual(seven.order, ['2', '4', '6', '1', '5', '3', '7']);
	assert.equal(seven.bouts.slice(0, 4).join(' '), '1,2 4,5 6,7 3,1');
	for (const made of [three, four, seven]) {
		assert.equal(made.rule, 'team');
		everyPairOnce(made.bouts, made.order.length);
	}
});

test('where no rulebook has an order, team-mates fence each other first with zero back-to-back bouts when feasible', () => {
	for (const teams of ['A A A - - - - -', 'A A A B B B -', 'A A A A - - -', 'A A A B B - - - -']) {
		const fencers = pool(teams);
		const made = sheet(fencers);
		assert.equal(made.rule, 'fallback', teams);
		everyPairOnce(made.bouts, fencers.length);
		assert.equal(backToBack(made.bouts), 0, `${teams}: back-to-back bout`);
		const team = (number: number) => fencers[number - 1]!.team;
		const owed = new Map<number, number>();
		for (const [a, b] of made.bouts)
			if (team(a) && team(a) === team(b))
				for (const n of [a, b]) owed.set(n, (owed.get(n) ?? 0) + 1);
		for (const [a, b] of made.bouts) {
			if (team(a) && team(a) === team(b)) for (const n of [a, b]) owed.set(n, owed.get(n)! - 1);
			else assert.ok(!owed.get(a) && !owed.get(b), `${teams}: ${a}-${b} before team-mates had met`);
		}
	}
});

test('majority clubs in pools of five or more avoid back-to-back bouts (o.70.2) while keeping minority pairs first', () => {
	for (const teams of [
		'A A A - -',
		'A - A - A',
		'A A A B B',
		'A A A A -',
		'A A A A A',
		'A A A A A -',
		'A A A A A A -'
	]) {
		const fencers = pool(teams);
		const made = sheet(fencers);
		everyPairOnce(made.bouts, fencers.length);
		assert.equal(backToBack(made.bouts), 0, `${teams}: back-to-back bout`);
		const team = (number: number) => fencers[number - 1]!.team;
		const counts = new Map<string, number>();
		for (const f of fencers) if (f.team) counts.set(f.team, (counts.get(f.team) ?? 0) + 1);
		const owed = new Map<number, number>();
		for (const [a, b] of made.bouts) {
			const tA = team(a);
			if (tA && tA === team(b) && (counts.get(tA) ?? 0) <= fencers.length / 2)
				for (const n of [a, b]) owed.set(n, (owed.get(n) ?? 0) + 1);
		}
		for (const [a, b] of made.bouts) {
			const tA = team(a);
			if (tA && tA === team(b) && (counts.get(tA) ?? 0) <= fencers.length / 2)
				for (const n of [a, b]) owed.set(n, owed.get(n)! - 1);
			else assert.ok(!owed.get(a) && !owed.get(b), `${teams}: minority team-mates fenced late`);
		}
	}
	// Pool of 4 with 3 clubmates cannot beat 2 back-to-back bouts, and never forces 3 in a row.
	const fourThree = sheet(pool('A A A -'));
	everyPairOnce(fourThree.bouts, 4);
	assert.equal(backToBack(fourThree.bouts), 2);
});

test('wheelchair two-piste orders have every pair once, no parallel conflicts, and no side-swaps', () => {
	for (const [sizeText, [p1, p2]] of Object.entries(wheelchairTwoPisteOrders)) {
		const size = Number(sizeText);
		const all = [...p1, ...p2];
		everyPairOnce(all, size);
		// No fencer is scheduled on both pistes in the same slot.
		for (let slot = 0; slot < Math.min(p1.length, p2.length); slot++) {
			const a = p1[slot]!;
			const b = p2[slot]!;
			assert.ok(
				!a.some((fencer) => b.includes(fencer)),
				`size ${size} slot ${slot + 1}: ${a.join('-')} clashes with ${b.join('-')}`
			);
		}
		// Any fencer staying in the frame between consecutive bouts on a piste stays on the same side.
		let breaks = 0;
		for (const list of [p1, p2]) {
			for (let i = 1; i < list.length; i++) {
				const prev = list[i - 1]!;
				const next = list[i]!;
				const staying = next.filter((fencer) => prev.includes(fencer));
				if (staying.length === 0) breaks++;
				for (const fencer of staying) {
					assert.equal(
						prev[0] === fencer,
						next[0] === fencer,
						`size ${size}: fencer ${fencer} swapped sides between ${prev.join('-')} and ${next.join('-')}`
					);
				}
			}
		}
		// Optimal frame continuity: 0 breaks for odd sizes & 4, graph-theoretic minimum n/2 - 2 for even >= 6.
		assert.equal(breaks, size % 2 === 1 || size === 4 ? 0 : size / 2 - 2, `size ${size} breaks`);
	}
});

test('wheelchair two-piste sheet interleaves pistes, seats clubmates first, and falls back to one piste for three', () => {
	const three = sheet(pool('- - -'), { pistes: 2 });
	assert.equal(three.pistes, undefined);
	assert.deepEqual(three.bouts, orders[3]);

	// Pool of 6 with two pairs of clubmates: they open Piste 1 and Piste 2.
	const pairs6 = sheet(pool('A B - A - B'), { pistes: 2 });
	assert.equal(pairs6.rule, 'standard');
	assert.equal(pairs6.bouts.length, 15);
	assert.equal(pairs6.pistes?.length, 15);
	assert.deepEqual(pairs6.pistes?.slice(0, 4), [1, 2, 1, 2]);
	assert.equal(firstMeeting(pairs6, '1', '4'), 0);
	assert.equal(firstMeeting(pairs6, '2', '6'), 1);

	// Pool of 6 with three of club A and three of club B: all intra-club bouts finish in the first 3 slots.
	const threes6 = sheet(pool('A B A B A B'), { pistes: 2 });
	assert.equal(threes6.rule, 'standard');
	const p1Bouts = threes6.bouts.filter((_, i) => threes6.pistes?.[i] === 1);
	const p2Bouts = threes6.bouts.filter((_, i) => threes6.pistes?.[i] === 2);
	assert.equal(p1Bouts.length, 8);
	assert.equal(p2Bouts.length, 7);
	const clubOf = (seat: number) => (Number(threes6.order[seat - 1]) % 2 === 1 ? 'A' : 'B');
	for (const bout of p1Bouts.slice(0, 3)) {
		assert.equal(clubOf(bout[0]), 'A');
		assert.equal(clubOf(bout[1]), 'A');
	}
	for (const bout of p2Bouts.slice(0, 3)) {
		assert.equal(clubOf(bout[0]), 'B');
		assert.equal(clubOf(bout[1]), 'B');
	}
});

// --- Ranking -----------------------------------------------------------------------------------

const bout = (text: string): Bout => {
	const [left, score, right] = text.split(' ') as [string, string, string];
	const [a, b] = score.slice(1).split('-').map(Number) as [number, number];
	return { left, right, score: [a, b], winner: score[0] === '<' ? 'left' : 'right' };
};

test('a pool score is checked as it is typed (t.38)', () => {
	assert.equal(checkScore([5, 3], 'left'), null);
	assert.equal(checkScore([4, 4], 'right'), null);
	assert.equal(checkScore([0, 0], 'left'), null);
	assert.match(checkScore([6, 3], 'left')!, /to 5/);
	assert.match(checkScore([3, 5], 'left')!, /fewer/);
	assert.match(checkScore([5, 5], 'left')!, /can’t end 5–5/);
	assert.equal(checkScore([5, 5], 'left', 15), null);
	assert.equal(checkScore([10, 8], 'left', 10), null);
});

test('the ranking is victories over bouts, then the indicator, then hits scored (o.73)', () => {
	// The pool on the landing page.
	const bouts = ['O <5-2 L', 'O <5-4 H', 'O >3-5 M', 'L <5-1 H', 'L <5-3 M', 'H >2-5 M'].map(bout);
	const ranking = rank(['O', 'L', 'H', 'M'], bouts);
	// Lindqvist and Moreau are level on victories and indicator: Moreau scored more.
	assert.deepEqual(
		ranking.map((line) => [line.id, line.victories, line.indicator, line.scored, line.place]),
		[
			['M', 2, 3, 13, 1],
			['L', 2, 3, 12, 2],
			['O', 2, 2, 13, 3],
			['H', 0, -8, 7, 4]
		]
	);
});

test('two of three and four of six are level, and fencers level on everything share a place in the order drawn', () => {
	// A fenced three bouts in a pool where someone withdrew; B fenced six.
	const lines = rank(
		['B', 'A', 'x', 'y'],
		[
			...['A <5-0 x', 'A <5-0 x', 'A >0-5 x'].map(bout),
			...['B <5-0 y', 'B <5-0 y', 'B <5-0 y', 'B <5-0 y', 'B >0-5 y', 'B >0-5 y'].map(bout)
		]
	);
	const [a, b] = [lines.find((line) => line.id === 'A')!, lines.find((line) => line.id === 'B')!];
	assert.equal(a.victories * b.bouts, b.victories * a.bouts);
	assert.ok(b.place < a.place, 'level on victories, B has the better indicator');

	const level = rank(['Q', 'P'], [bout('P <5-5 Q'), bout('Q <5-5 P')]);
	assert.deepEqual(
		level.map((line) => [line.id, line.place]),
		[
			['Q', 1],
			['P', 1]
		]
	);
});

test('while a pool is still being fenced, those yet to fence rank below anyone with a win', () => {
	const ranking = rank(
		['waiting', 'lost', 'won', 'mixed'],
		['won <5-0 lost', 'mixed <5-4 lost', 'mixed >1-5 won', 'mixed >2-5 lost'].map(bout)
	);
	assert.deepEqual(
		ranking.map((line) => [line.id, `${line.victories}/${line.bouts}`]),
		[
			['won', '2/2'],
			['lost', '1/3'],
			['mixed', '1/3'],
			['waiting', '0/0']
		]
	);
});

test('a fencer who is out has no line, and their bouts count for nobody (o.74)', () => {
	const bouts = ['A <5-0 B', 'A >1-5 C', 'B <5-2 C'].map(bout);
	const ranking = rank(['A', 'B', 'C'], bouts, ['C']);
	assert.deepEqual(
		ranking.map((line) => [line.id, line.bouts, line.indicator]),
		[
			['A', 1, 5],
			['B', 1, -5]
		]
	);
});

test('fencers level at the cut all go through (o.73.3)', () => {
	const bouts = ['A <5-0 D', 'B <5-1 E', 'C <5-1 F'].map(bout);
	const ranking = rank(['A', 'B', 'C', 'D', 'E', 'F'], bouts);
	assert.deepEqual(
		promoted(ranking, 1).map((line) => line.id),
		['A']
	);
	assert.deepEqual(
		promoted(ranking, 2).map((line) => line.id),
		['A', 'B', 'C']
	);
	assert.equal(promoted(ranking, 9).length, 6);
});

// --- Direct elimination ------------------------------------------------------------------------

test('the table is the FIE’s (o.76, figure 7a)', () => {
	assert.deepEqual(bracket(4), [1, 4, 3, 2]);
	assert.deepEqual(bracket(8), [1, 8, 5, 4, 3, 6, 7, 2]);
	assert.deepEqual(bracket(16), [1, 16, 9, 8, 5, 12, 13, 4, 3, 14, 11, 6, 7, 10, 15, 2]);
	for (const size of [32, 64, 128, 256]) {
		const seeds = bracket(size);
		assert.deepEqual(
			seeds.toSorted((a, b) => a - b),
			Array.from({ length: size }, (_, i) => i + 1)
		);
		for (let i = 0; i < size; i += 2) assert.equal(seeds[i]! + seeds[i + 1]!, size + 1);
		assert.ok(seeds.indexOf(1) < size / 2 && seeds.indexOf(2) >= size / 2);
	}
});

test('byes go to the top seeds, and winners meet as the table says', () => {
	const seeds = ['a', 'b', 'c', 'd', 'e', 'f'];
	const start = play(seeds);
	assert.deepEqual(
		start[0]!.map((b) => [b.fencers.join('-'), b.winner]),
		[
			['a-', 'a'],
			['e-d', null],
			['c-f', null],
			['-b', 'b']
		]
	);
	assert.deepEqual(
		start[1]!.map((b) => b.fencers),
		[
			['a', null],
			[null, 'b']
		]
	);

	const results = { '8/2': 'e', '8/3': 'c', '4/1': 'a', '4/2': 'c', '2/1': 'c' };
	assert.equal(play(seeds, results)[2]![0]!.winner, 'c');
	assert.deepEqual(
		[...places(seeds, results)].toSorted((x, y) => x[1] - y[1] || x[0].localeCompare(y[0])),
		[
			['c', 1],
			['a', 2],
			['b', 3],
			['e', 3],
			['d', 5],
			['f', 6]
		]
	);
});

test('correcting an earlier bout drops the results that depended on it', () => {
	const seeds = ['a', 'b', 'c', 'd'];
	const results = { '4/1': 'a', '4/2': 'b', '2/1': 'a' };
	assert.equal(play(seeds, results)[1]![0]!.winner, 'a');
	const corrected = play(seeds, { ...results, '4/1': 'd' });
	assert.deepEqual(corrected[1]![0], { key: '2/1', fencers: ['d', 'b'], winner: null });
});

test('over random tables: every bout is fenced once, and places run from first to last', () => {
	for (let seed = 1; seed <= 100; seed++) {
		const next = random(seed);
		const seeds = Array.from({ length: 2 + Math.floor(next() * 120) }, (_, i) => `f${i + 1}`);
		const results: Record<string, string> = {};
		for (let open = true; open;) {
			open = false;
			for (const b of play(seeds, results).flat()) {
				if (b.winner || !b.fencers[0] || !b.fencers[1]) continue;
				results[b.key] = b.fencers[next() < 0.5 ? 0 : 1]!;
				open = true;
			}
		}
		assert.equal(Object.keys(results).length, seeds.length - 1, `seed ${seed}`);
		const placed = [...places(seeds, results).values()].toSorted((a, b) => a - b);
		const expected = seeds.map((_, i) => (i === 3 ? 3 : i + 1));
		assert.deepEqual(placed, expected, `seed ${seed}`);
	}
});

test('pool sheet boxes parse V, D, hits, blank, and invalid input', () => {
	assert.deepEqual(parseBox('v', 5), { hits: 5, won: true });
	assert.deepEqual(parseBox('V4', 5), { hits: 4, won: true });
	assert.deepEqual(parseBox('d3', 5), { hits: 3, won: false });
	assert.deepEqual(parseBox('S', 5), { hits: 5, won: true });
	assert.deepEqual(parseBox('S4', 5), { hits: 4, won: true });
	assert.deepEqual(parseBox('n2', 5), { hits: 2, won: false });
	assert.deepEqual(parseBox('3', 5), { hits: 3 });
	assert.equal(parseBox('   ', 5), null);
	assert.equal(parseBox('d', 5), undefined);
	assert.equal(parseBox('n', 5), undefined);
	assert.equal(parseBox('x', 5), undefined);

	// Single-box validation refuses impossible hits immediately (defeat at target or over target).
	assert.equal(checkBox({ hits: 5, won: true }, 5), null);
	assert.equal(checkBox({ hits: 4, won: false }, 5), null);
	assert.equal(checkBox({ hits: 4, won: true }, 5), null);
	assert.equal(checkBox({ hits: 0, won: true }, 5), null);
	assert.match(checkBox({ hits: 5, won: false }, 5)!, /can’t end 5–5/);
	assert.match(checkBox({ hits: 6, won: true }, 5)!, /to 5/);
	assert.match(checkBox({ hits: 6 }, 5)!, /to 5/);
});

test('resolving pool boxes recalculates the winner when scores flip and rejects contradictions', () => {
	// Fresh entry: V and 3 -> right wins 5–3.
	assert.deepEqual(resolveBoxes(parseBox('v', 5) as Half, parseBox('3', 5) as Half, 5), {
		hits: [5, 3],
		winner: 'right'
	});
	// German epee timeout victory under 5 hits: S3 vs N2 -> right wins 3–2.
	assert.deepEqual(resolveBoxes(parseBox('S3', 5) as Half, parseBox('N2', 5) as Half, 5), {
		hits: [3, 2],
		winner: 'right'
	});
	// Editing a 5–3 bout: right changed to 3 (level -> ask priority), then left changed to 5 -> left wins!
	assert.deepEqual(resolveBoxes({ hits: 3 }, { hits: 3 }, 5), { hits: [3, 3] });
	assert.deepEqual(resolveBoxes({ hits: 3 }, { hits: 5 }, 5), { hits: [3, 5], winner: 'left' });
	// Single-box flip: 5–4 with right edited to 2 immediately flips victory to left.
	assert.deepEqual(resolveBoxes({ hits: 2 }, { hits: 4 }, 5), { hits: [2, 4], winner: 'left' });
	// Priority flip: 4–4 with left edited to V4 flips victory to left.
	assert.deepEqual(resolveBoxes({ hits: 4 }, { hits: 4, won: true }, 5), {
		hits: [4, 4],
		winner: 'left'
	});
	// Contradictions, draws at target, and double victories (V5–V5) are refused.
	assert.ok(resolveBoxes({ hits: 3, won: true }, { hits: 5 }, 5).problem);
	assert.ok(resolveBoxes({ hits: 5, won: true }, { hits: 5, won: true }, 5).problem);
	assert.ok(resolveBoxes({ hits: 5, won: true }, { hits: 5, won: false }, 5).problem);
	assert.ok(resolveBoxes({ hits: 5 }, { hits: 5 }, 5).problem);
	assert.ok(resolveBoxes({ hits: 4, won: true }, { hits: 4, won: true }, 5).problem);
	assert.ok(resolveBoxes({ hits: 4, won: false }, { hits: 4, won: false }, 5).problem);
	assert.ok(resolveBoxes({ hits: 5 }, { hits: 5, won: true }, 5).problem);
});

// --- Placement matches & Repêchage -------------------------------------------------------------

test('placement matches decide every unique place from L4, L8, L16, and L32 including fields with byes', () => {
	for (const [fieldSize, startSize] of [
		[4, 4],
		[6, 8],
		[8, 8],
		[12, 16],
		[16, 16],
		[24, 32],
		[32, 32]
	] as const) {
		const seeds = Array.from({ length: fieldSize }, (_, i) => `f${i + 1}`);
		const results: Record<string, string> = {};
		const next = random(fieldSize * 100 + startSize);
		for (let open = true; open;) {
			open = false;
			const main = play(seeds, results);
			const pl = playPlacements(main, results, startSize);
			for (const b of [...main.flat(), ...pl.tables.flatMap((t) => t.bouts)]) {
				if (b.winner || !b.fencers[0] || !b.fencers[1]) continue;
				results[b.key] = b.fencers[next() < 0.5 ? 0 : 1]!;
				open = true;
			}
		}
		const main = play(seeds, results);
		const pl = playPlacements(main, results, startSize);
		const finalPlaces = places(seeds, results);
		for (const id of pl.replaced) finalPlaces.delete(id);
		for (const [id, p] of pl.placed) finalPlaces.set(id, p);

		assert.equal(finalPlaces.size, fieldSize, `size=${fieldSize} start=${startSize}`);
		const sorted = [...finalPlaces.values()].toSorted((a, b) => a - b);
		assert.deepEqual(
			sorted,
			Array.from({ length: fieldSize }, (_, i) => i + 1),
			`unique places 1..${fieldSize} from L${startSize}`
		);
		// Third place always uses the backwards-compatible '3/1' key.
		assert.ok(pl.tables.some((t) => t.bouts.some((b) => b.key === '3/1')));
	}
});

const runRepechage = (
	fieldSize: number,
	fromSize: 16 | 32 | 64,
	stopAt: number,
	seedNum: number
) => {
	const seeds = Array.from({ length: fieldSize }, (_, i) => `f${i + 1}`);
	const results: Record<string, string> = {};
	const next = random(seedNum);
	for (let open = true; open;) {
		open = false;
		const rep = playRepechage(seeds, results, fromSize, stopAt);
		const allBouts = [
			...rep.mainTables.flat(),
			...rep.repechageTables.flatMap((r) => r.bouts),
			...rep.finalTables.flat()
		];
		for (const b of allBouts) {
			if (b.winner || !b.fencers[0] || !b.fencers[1]) continue;
			results[b.key] = b.fencers[next() < 0.5 ? 0 : 1]!;
			open = true;
		}
	}
	return { seeds, results, rep: playRepechage(seeds, results, fromSize, stopAt) };
};

test('repêchage runs 16->8, 32->8, 64->8, 64->32, and preliminary T64->32->8 with exact FIE placing bands', () => {
	// Full fields and fields with byes: 16->8, 12->8, 32->8, 25->8, 48 (prelim T64 -> rep 32 -> 8), 64->8.
	for (const [fieldSize, fromSize] of [
		[16, 16],
		[12, 16],
		[32, 32],
		[25, 32],
		[48, 32],
		[64, 64]
	] as const) {
		const { rep } = runRepechage(fieldSize, fromSize, 1, fieldSize * 17 + fromSize);
		assert.equal(rep.finished, true, `${fieldSize} from ${fromSize}`);
		assert.equal(rep.finalWaiting, false);
		assert.equal(rep.placed.size, fieldSize);
		const sorted = [...rep.placed.values()].toSorted((a, b) => a - b);
		// Joint 3rd without 3rd-place playoff: 1, 2, 3, 3, 5..N.
		const expected = Array.from({ length: fieldSize }, (_, i) => (i === 3 ? 3 : i + 1));
		assert.deepEqual(sorted, expected, `places for ${fieldSize} from ${fromSize}`);
	}

	// BF Format 2 / Format 5: 64 -> 32 repêchage stops with 32 qualifiers (16 unbeaten + 16 repêchage).
	const bf64 = runRepechage(64, 64, 32, 6432);
	assert.equal(bf64.rep.finished, true);
	assert.equal(bf64.rep.advancing.length, 32);
	assert.equal(bf64.rep.finalTables.length, 0);
	assert.equal(bf64.rep.placed.size, 32);
	assert.deepEqual(
		[...bf64.rep.placed.values()].toSorted((a, b) => a - b),
		Array.from({ length: 32 }, (_, i) => i + 33)
	);
});

test('repêchage merge rounds avoid repeat bouts by swapping survivors (FIE 554b)', () => {
	const seeds = Array.from({ length: 16 }, (_, i) => `f${i + 1}`);
	const results: Record<string, string> = {
		'16/1': 'f1',
		'16/2': 'f8',
		'16/3': 'f5',
		'16/4': 'f4',
		'16/5': 'f3',
		'16/6': 'f6',
		'16/7': 'f7',
		'16/8': 'f2',
		'r/1/1': 'f9',
		'r/1/2': 'f12',
		'r/1/3': 'f11',
		'r/1/4': 'f10',
		// Seeds 5..8 drop into R2 against 9..12, where naive bracket(8) repeats all four T16 bouts.
		'8/1': 'f1',
		'8/2': 'f4',
		'8/3': 'f3',
		'8/4': 'f2'
	};
	const rep = playRepechage(seeds, results, 16, 1);
	const r2 = rep.repechageTables[1]!;
	assert.equal(r2.waiting, false);
	assert.ok(rep.swaps.length > 0, 'expected repeat-bout swaps in R2');
	const t16Pairs = new Set(['f5:f12', 'f8:f9', 'f6:f11', 'f7:f10']);
	for (const match of r2.bouts) {
		const [a, b] = match.fencers;
		assert.ok(a && b);
		const key = a < b ? `${a}:${b}` : `${b}:${a}`;
		assert.ok(!t16Pairs.has(key), `repeat bout ${a} vs ${b} was not avoided`);
	}
});
