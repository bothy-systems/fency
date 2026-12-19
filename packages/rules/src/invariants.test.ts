// Property-based invariant proof suite for @fency/rules.
// Runs deterministic seeded randomized tests across pool splitting, serpentine & club/nation
// separation, bout order tables, exact-fraction V/M ranking & cuts, DE tableaux, placement
// brackets, FIE repêchage, and CRDT log merge convergence.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	fileResults,
	put,
	stages,
	standings,
	tableauBouts,
	type CompetitionStage
} from './competition.ts';
import { fieXml } from './export.ts';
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
	type Bout,
	type Fencer as PoolFencer,
	type PlacementRound,
	type RepechageFrom
} from './index.ts';
import { Log } from './log.ts';

/** Deterministic Mulberry32 PRNG so every property test run is 100% reproducible in CI. */
function makeRng(seed: number) {
	let s = seed >>> 0;
	const next = () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return {
		next,
		int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
		pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)]!,
		shuffle: <T>(arr: readonly T[]): T[] => {
			const copy = arr.slice();
			for (let i = copy.length - 1; i > 0; i--) {
				const j = Math.floor(next() * (i + 1));
				[copy[i], copy[j]] = [copy[j]!, copy[i]!];
			}
			return copy;
		}
	};
}

function countGroupClashes(
	pools: string[][],
	fencersById: Map<string, PoolFencer>,
	criteria: string[]
): number {
	let total = 0;
	for (const criterion of criteria) {
		const counts = new Map<string, number>();
		for (const f of fencersById.values()) {
			for (const val of f.groups[criterion] ?? []) {
				counts.set(val, (counts.get(val) ?? 0) + 1);
			}
		}
		for (const [val, n] of counts) {
			const share = Math.ceil(n / pools.length);
			for (const pool of pools) {
				const here = pool.filter((id) =>
					fencersById.get(id)?.groups[criterion]?.includes(val)
				).length;
				if (here > share) total += 1;
			}
		}
	}
	return total;
}

describe('FIE mathematical invariants', () => {
	it('pool splits cover 3..200 with size delta <= 1, sizes in 3..16, and valid FIE 6/7 splits', () => {
		for (let n = 3; n <= 200; n++) {
			const options = splits(n);
			assert.ok(options.length > 0, `expected at least one split for n=${n}`);
			for (const sizes of options) {
				const sum = sizes.reduce((a, b) => a + b, 0);
				assert.equal(sum, n, `split sum mismatch for n=${n}`);
				const max = Math.max(...sizes);
				const min = Math.min(...sizes);
				assert.ok(min >= 3 && max <= 16, `pool sizes out of 3..16 for n=${n}: ${sizes.join(',')}`);
				assert.ok(max - min <= 1, `pool size delta > 1 for n=${n}: ${sizes.join(',')}`);
				// Larger pools come first (monotonically non-increasing).
				for (let i = 1; i < sizes.length; i++) {
					assert.ok(sizes[i - 1]! >= sizes[i]!, `pool sizes not sorted desc for n=${n}`);
				}
			}

			const fie = fieSizes(n);
			if (fie) {
				assert.equal(
					fie.reduce((a, b) => a + b, 0),
					n
				);
				assert.equal(fie.length, Math.ceil(n / 7));
				assert.ok(
					fie.every((s) => s === 6 || s === 7),
					`fieSizes(${n}) produced non-6/7 pool: ${fie.join(',')}`
				);
			}
		}
	});

	it('pool separation preserves counts, never moves conflict-free fields, and never worsens clashes (80 seeds)', () => {
		for (let trial = 1; trial <= 80; trial++) {
			const rng = makeRng(1000 + trial);
			const n = rng.int(12, 84);
			const sizes = fieSizes(n) ?? rng.pick(splits(n));
			const clubCount = rng.int(4, Math.max(5, Math.floor(n / 2)));
			const clubs = Array.from({ length: clubCount }, (_, i) => `Club-${i + 1}`);
			const nations = ['GBR', 'FRA', 'ITA', 'GER', 'USA', 'POL', 'HUN', 'JPN'];

			const fencers: PoolFencer[] = Array.from({ length: n }, (_, i) => ({
				id: `f${i + 1}`,
				rank: i < Math.floor(n * 0.7) ? i + 1 : null,
				groups: {
					club: [rng.pick(clubs)],
					nation: [rng.pick(nations)]
				}
			}));
			const byId = new Map(fencers.map((f) => [f.id, f]));

			// 1. Plain serpentine baseline clashes.
			const slots = serpentine(sizes);
			const plain: string[][] = sizes.map(() => []);
			for (let i = 0; i < n; i++) plain[slots[i]!]!.push(fencers[i]!.id);
			const plainClashes = countGroupClashes(plain, byId, ['club']);

			// 2. Composed pools with club separation.
			const composed = compose(fencers, sizes, ['club']);
			assert.deepEqual(
				composed.pools.map((p) => p.length),
				sizes
			);
			const placedIds = composed.pools.flat();
			assert.equal(placedIds.length, n);
			assert.equal(new Set(placedIds).size, n, 'every fencer appears in exactly one pool');

			const separatedClashes = countGroupClashes(composed.pools, byId, ['club']);
			assert.ok(
				separatedClashes <= plainClashes,
				`trial ${trial}: separation worsened clashes (${separatedClashes} > ${plainClashes})`
			);

			// 3. Conflict-free field: every fencer in a unique club => 0 moves, identical to serpentine.
			const uniqueClubFencers: PoolFencer[] = fencers.map((f, idx) => ({
				id: f.id,
				rank: idx + 1,
				groups: { club: [`Unique-${idx + 1}`] }
			}));
			const noConflict = compose(uniqueClubFencers, sizes, ['club']);
			assert.equal(noConflict.moves.length, 0, 'conflict-free field must produce zero moves');
			assert.deepEqual(noConflict.pools, plain);
		}
	});

	it('bout order tables schedule every unordered pair exactly once for pool sizes 3..12', () => {
		for (let size = 3; size <= 12; size++) {
			const table = orders[size];
			assert.ok(table, `missing bout order table for size ${size}`);
			const expectedCount = (size * (size - 1)) / 2;
			assert.equal(table.length, expectedCount, `size ${size} bout count`);

			const seen = new Set<string>();
			for (const [right, left] of table) {
				assert.ok(right >= 1 && right <= size && left >= 1 && left <= size);
				assert.notEqual(right, left, `self-bout in size ${size}`);
				const key = right < left ? `${right}-${left}` : `${left}-${right}`;
				assert.ok(!seen.has(key), `duplicate pair ${key} in size ${size}`);
				seen.add(key);
			}
			assert.equal(seen.size, expectedCount);

			// Also verify sheet() with clubmates produces every pair exactly once.
			const members = Array.from({ length: size }, (_, i) => ({
				id: `p${i + 1}`,
				team: i < 2 ? 'SameClub' : null
			}));
			const laid = sheet(members);
			assert.equal(laid.bouts.length, expectedCount);
			const sheetPairs = new Set(laid.bouts.map(([a, b]) => (a < b ? `${a}:${b}` : `${b}:${a}`)));
			assert.equal(sheetPairs.size, expectedCount);
		}
	});

	it('V/M ranking uses exact rational arithmetic (never float rounding) and honours o.73.3 cuts & o.74 withdrawals', () => {
		// Exact-fraction edge case: 1/3 === 2/6, 2/3 === 4/6, 1/5 < 1/4 < 1/3 < 2/5.
		const fencers = ['f1of3', 'f2of6', 'f2of3', 'f4of6', 'f1of5', 'f1of4'];
		const bouts: Bout[] = [
			// f1of3: 1 win of 3 bouts (TD 10, TR 10, Ind 0)
			{ left: 'f1of3', right: 'x1', score: [5, 0], winner: 'left' },
			{ left: 'f1of3', right: 'x2', score: [3, 5], winner: 'right' },
			{ left: 'f1of3', right: 'x3', score: [2, 5], winner: 'right' },
			// f2of6: 2 wins of 6 bouts (TD 20, TR 20, Ind 0), same V/M (1/3) & Ind (0), higher TD.
			{ left: 'f2of6', right: 'y1', score: [5, 0], winner: 'left' },
			{ left: 'f2of6', right: 'y2', score: [5, 0], winner: 'left' },
			{ left: 'f2of6', right: 'y3', score: [3, 5], winner: 'right' },
			{ left: 'f2of6', right: 'y4', score: [3, 5], winner: 'right' },
			{ left: 'f2of6', right: 'y5', score: [2, 5], winner: 'right' },
			{ left: 'f2of6', right: 'y6', score: [2, 5], winner: 'right' },
			// f2of3: 2 wins of 3 bouts (TD 10, TR 10, Ind 0)
			{ left: 'f2of3', right: 'z1', score: [5, 2], winner: 'left' },
			{ left: 'f2of3', right: 'z2', score: [5, 3], winner: 'left' },
			{ left: 'f2of3', right: 'z3', score: [0, 5], winner: 'right' },
			// f4of6: 4 wins of 6 bouts (TD 20, TR 20, Ind 0), exact tie on V/M (2/3) & Ind (0), higher TD.
			{ left: 'f4of6', right: 'w1', score: [5, 2], winner: 'left' },
			{ left: 'f4of6', right: 'w2', score: [5, 3], winner: 'left' },
			{ left: 'f4of6', right: 'w3', score: [5, 2], winner: 'left' },
			{ left: 'f4of6', right: 'w4', score: [5, 3], winner: 'left' },
			{ left: 'f4of6', right: 'w5', score: [0, 5], winner: 'right' },
			{ left: 'f4of6', right: 'w6', score: [0, 5], winner: 'right' },
			// f1of5: 1/5
			{ left: 'f1of5', right: 'u1', score: [5, 0], winner: 'left' },
			{ left: 'f1of5', right: 'u2', score: [0, 5], winner: 'right' },
			{ left: 'f1of5', right: 'u3', score: [0, 5], winner: 'right' },
			{ left: 'f1of5', right: 'u4', score: [0, 5], winner: 'right' },
			{ left: 'f1of5', right: 'u5', score: [0, 5], winner: 'right' },
			// f1of4: 1/4
			{ left: 'f1of4', right: 'v1', score: [5, 0], winner: 'left' },
			{ left: 'f1of4', right: 'v2', score: [0, 5], winner: 'right' },
			{ left: 'f1of4', right: 'v3', score: [0, 5], winner: 'right' },
			{ left: 'f1of4', right: 'v4', score: [0, 5], winner: 'right' }
		];
		const ranked = rank(fencers, bouts);
		assert.deepEqual(
			ranked.map((r) => r.id),
			['f4of6', 'f2of3', 'f2of6', 'f1of3', 'f1of4', 'f1of5']
		);

		// 100 random multi-pool tournaments with withdrawals and cuts.
		for (let trial = 1; trial <= 100; trial++) {
			const rng = makeRng(2000 + trial);
			const n = rng.int(12, 49);
			const sizes = fieSizes(n) ?? rng.pick(splits(n));
			const ids = Array.from({ length: n }, (_, i) => `f${i + 1}`);
			const outIds = rng.next() < 0.4 ? [rng.pick(ids)] : [];
			const randomBouts: Bout[] = [];

			let offset = 0;
			for (const size of sizes) {
				const members = ids.slice(offset, offset + size);
				offset += size;
				for (let i = 0; i < members.length; i++) {
					for (let j = i + 1; j < members.length; j++) {
						const winner = rng.next() < 0.5 ? 'left' : 'right';
						const loserHits = rng.int(0, 4);
						const score: [number, number] = winner === 'left' ? [5, loserHits] : [loserHits, 5];
						randomBouts.push({ left: members[i]!, right: members[j]!, score, winner });
					}
				}
			}

			const result = rank(ids, randomBouts, outIds);
			assert.equal(result.length, n - outIds.length);
			for (const outId of outIds) {
				assert.ok(!result.some((r) => r.id === outId), 'withdrawn fencer must not be ranked');
			}

			// Verify monotonic ordering & tie places.
			for (let i = 1; i < result.length; i++) {
				const prev = result[i - 1]!;
				const cur = result[i]!;
				const lhs = prev.victories * (cur.bouts || 1);
				const rhs = cur.victories * (prev.bouts || 1);
				assert.ok(lhs >= rhs, 'V/M must be monotonically non-increasing');
				if (lhs === rhs) {
					assert.ok(prev.indicator >= cur.indicator, 'indicator must break V/M ties');
					if (prev.indicator === cur.indicator) {
						assert.ok(prev.scored >= cur.scored, 'TS must break indicator ties');
					}
				}
				const exactTie =
					lhs === rhs && prev.indicator === cur.indicator && prev.scored === cur.scored;
				if (exactTie) {
					assert.equal(cur.place, prev.place, 'exact ties must share place');
				} else {
					assert.equal(cur.place, i + 1, 'non-tied place must equal 1-based index');
				}
			}

			// Verify cut promotes every fencer tied at the cut boundary (FIE o.73.3).
			const cut = rng.int(4, result.length);
			const through = promoted(result, cut);
			assert.ok(through.length >= cut);
			const boundaryPlace = result[cut - 1]!.place;
			assert.deepEqual(
				through.map((l) => l.id),
				result.filter((l) => l.place <= boundaryPlace).map((l) => l.id)
			);
		}
	});

	it('DE bracket invariants hold across T = 4..256 and 60 random tournaments (including placement rounds)', () => {
		for (const size of [4, 8, 16, 32, 64, 128, 256]) {
			const order = bracket(size);
			assert.equal(order.length, size);
			assert.equal(new Set(order).size, size);
			// Every first-round pair sums to size + 1.
			for (let i = 0; i < size; i += 2) {
				assert.equal(
					order[i]! + order[i + 1]!,
					size + 1,
					`T${size} pair ${i / 2} does not sum to ${size + 1}`
				);
			}
			// Top 2 seeds are in opposite halves (can only meet in the final).
			const pos1 = order.indexOf(1);
			const pos2 = order.indexOf(2);
			assert.notEqual(pos1 < size / 2, pos2 < size / 2, `T${size} seeds 1 & 2 in same half`);

			// Top 4 seeds are in 4 distinct quarters.
			const quarters = [1, 2, 3, 4].map((s) => Math.floor(order.indexOf(s) / (size / 4)));
			assert.equal(new Set(quarters).size, 4, `T${size} top 4 not in distinct quarters`);
		}

		for (let trial = 1; trial <= 60; trial++) {
			const rng = makeRng(3000 + trial);
			const n = rng.int(4, 96);
			const seeds = Array.from({ length: n }, (_, i) => `s${i + 1}`);
			let size = 2;
			while (size < n) size *= 2;
			const expectedByes = size - n;

			const initial = play(seeds, {});
			const firstRound = initial[0]!;
			const byeWinners = firstRound
				.filter((b) => !b.fencers[0] || !b.fencers[1])
				.map((b) => b.winner)
				.filter((id): id is string => id !== null);
			assert.equal(byeWinners.length, expectedByes);
			assert.deepEqual(
				byeWinners.toSorted((a, b) => seeds.indexOf(a) - seeds.indexOf(b)),
				seeds.slice(0, expectedByes),
				'byes must go strictly to top seeds'
			);

			// Play all DE bouts to completion with random winners.
			const results: Record<string, string> = {};
			for (let pass = 0; pass < 10; pass++) {
				const tables = play(seeds, results);
				let changed = false;
				for (const table of tables) {
					for (const bout of table) {
						if (!bout.winner && bout.fencers[0] && bout.fencers[1]) {
							results[bout.key] = rng.next() < 0.5 ? bout.fencers[0] : bout.fencers[1];
							changed = true;
						}
					}
				}
				if (!changed) break;
			}

			const finalPlaces = places(seeds, results);
			assert.equal(finalPlaces.size, n);
			const placeValues = [...finalPlaces.values()].toSorted((a, b) => a - b);
			// Standard DE: 1, 2, 3, 3, 5, 6, ..., n.
			const expectedPlaces = Array.from({ length: n }, (_, i) => (i === 3 ? 3 : i + 1));
			assert.deepEqual(placeValues, expectedPlaces);

			// Also verify all-places-fenced placement brackets produce unique places 1..k.
			const startSize: PlacementRound = n >= 16 ? 16 : n >= 8 ? 8 : 4;
			const pResults: Record<string, string> = { ...results };
			const mainTables = play(seeds, results);
			for (let pass = 0; pass < 8; pass++) {
				const p = playPlacements(mainTables, pResults, startSize);
				let changed = false;
				for (const tab of p.tables) {
					for (const bout of tab.bouts) {
						if (!bout.bye && !bout.winner && bout.fencers[0] && bout.fencers[1]) {
							pResults[bout.key] = rng.next() < 0.5 ? bout.fencers[0] : bout.fencers[1];
							changed = true;
						}
					}
				}
				if (!changed) break;
			}
			const finalPlacement = playPlacements(mainTables, pResults, startSize);
			const merged = new Map(finalPlaces);
			for (const [id, pl] of finalPlacement.placed) merged.set(id, pl);
			assert.equal(merged.size, n);
			const mergedPlaces = [...merged.values()].toSorted((a, b) => a - b);
			assert.deepEqual(
				mergedPlaces,
				Array.from({ length: n }, (_, i) => i + 1),
				`all-places-fenced (${startSize}) must produce exact distinct 1..${n}`
			);
		}
	});

	it('FIE repêchage invariants hold across 16/32/64 → 8 and 64 → 32 (30 random tournaments)', () => {
		const configs: { from: RepechageFrom; minN: number; maxN: number; stopAt: number }[] = [
			{ from: 16, minN: 10, maxN: 24, stopAt: 1 },
			{ from: 32, minN: 20, maxN: 48, stopAt: 1 },
			{ from: 64, minN: 36, maxN: 72, stopAt: 1 },
			{ from: 64, minN: 40, maxN: 72, stopAt: 32 }
		];

		for (let trial = 1; trial <= 30; trial++) {
			const rng = makeRng(4000 + trial);
			const cfg = configs[(trial - 1) % configs.length]!;
			const n = rng.int(cfg.minN, cfg.maxN);
			const seeds = Array.from({ length: n }, (_, i) => `r${i + 1}`);
			const results: Record<string, string> = {};

			let state = playRepechage(seeds, results, cfg.from, cfg.stopAt);
			for (let pass = 0; pass < 24; pass++) {
				let changed = false;
				const allBouts = [
					...state.mainTables.flat(),
					...state.repechageTables.flatMap((r) => r.bouts),
					...state.finalTables.flat()
				];
				for (const bout of allBouts) {
					if (!bout.winner && bout.fencers[0] && bout.fencers[1]) {
						results[bout.key] = rng.next() < 0.5 ? bout.fencers[0] : bout.fencers[1];
						changed = true;
					}
				}
				state = playRepechage(seeds, results, cfg.from, cfg.stopAt);
				if (!changed || state.finished) break;
			}

			assert.equal(state.finished, true, `repêchage trial ${trial} did not finish`);
			if (cfg.stopAt === 1) {
				assert.equal(state.placed.size, n, `trial ${trial}: every fencer must be placed`);
				const vals = [...state.placed.values()].toSorted((a, b) => a - b);
				const expected = Array.from({ length: n }, (_, i) => (i === 3 ? 3 : i + 1));
				assert.deepEqual(vals, expected, `trial ${trial}: invalid final place distribution`);
			} else {
				assert.equal(state.advancing.length, Math.min(n, cfg.stopAt));
				assert.equal(state.advancing.length + state.placed.size, n);
			}
		}
	});

	it('CRDT Log merge is order-independent and produces gap-free final standings + valid FIE XML (40 tournaments)', () => {
		for (let trial = 1; trial <= 40; trial++) {
			const rng = makeRng(5000 + trial);
			const n = rng.int(10, 32);
			const sizes = fieSizes(n) ?? rng.pick(splits(n));
			const hasCut = n >= 16 && rng.next() < 0.5;
			const cutKeep = hasCut ? Math.floor(n * 0.8) : n;
			const useRep = cutKeep > 12 && rng.next() < 0.3;
			const useThird = !useRep && rng.next() < 0.4;

			const eventId = `evt-${trial}`;
			const log = new Log('dt-a');
			const w = (entry: [string, unknown]) => log.write(entry[0], entry[1]);

			const fencerIds = Array.from({ length: n }, (_, i) => `f${i + 1}`);
			for (let i = 0; i < n; i++) {
				w(
					put('fencer', eventId, fencerIds[i]!, {
						given: `Given${i + 1}`,
						family: `Family${i + 1}`,
						club: `Club ${(i % 6) + 1}`,
						nation: 'GBR',
						licence: '',
						rank: i + 1
					})
				);
				w(put('present', eventId, fencerIds[i]!, true));
			}

			w(
				put('rounds', eventId, [
					{ kind: 'pools', hits: 5 },
					...(hasCut ? [{ kind: 'cut' as const, keep: cutKeep }] : []),
					{
						kind: 'de',
						hits: 15,
						third: useThird,
						...(useRep ? { repechage: 16 as const } : {})
					}
				])
			);

			const drawId = 'p1';
			w(put('pools', eventId, 1, { id: drawId, sizes, order: fencerIds }));

			const poolStage = stages(log.read(), eventId).find(
				(s): s is Extract<CompetitionStage, { kind: 'pools' }> => s.kind === 'pools'
			);
			assert.ok(poolStage?.drawn);

			// Score all pool bouts on a second simulated device ('dt-b') for realistic multi-device merge.
			const deviceB = new Log('dt-b', log.entries);
			for (const pool of poolStage.drawn.pools) {
				const members = pool.lines.map((l) => l.id);
				for (let i = 0; i < members.length; i++) {
					for (let j = i + 1; j < members.length; j++) {
						const [a, b] =
							members[i]! < members[j]! ? [members[i]!, members[j]!] : [members[j]!, members[i]!];
						const winner: 0 | 1 = rng.next() < 0.5 ? 0 : 1;
						const loseHits = rng.int(0, 4);
						const hits: [number, number] = winner === 0 ? [5, loseHits] : [loseHits, 5];
						const [k, v] = put('bout', eventId, drawId, a, b, { hits, winner });
						deviceB.write(k, v);
					}
				}
			}
			log.merge(deviceB.entries);

			const scoredPool = stages(log.read(), eventId).find(
				(s): s is Extract<CompetitionStage, { kind: 'pools' }> => s.kind === 'pools'
			)?.drawn;
			assert.ok(scoredPool);
			const deSeeds = promoted(scoredPool.ranking, cutKeep).map((l) => l.id);
			const tabId = 't1';
			w(
				put('tableau', eventId, 1, {
					id: tabId,
					pools: drawId,
					seeds: deSeeds,
					...(useThird ? { third: true } : {}),
					...(useRep ? { repechage: 16 } : {})
				})
			);

			for (let pass = 0; pass < 16; pass++) {
				const deStage = stages(log.read(), eventId).find(
					(s): s is Extract<CompetitionStage, { kind: 'de' }> => s.kind === 'de'
				);
				if (!deStage?.table) break;
				let progressed = false;
				for (const bout of tableauBouts(deStage.table)) {
					if (bout.bye || bout.winner || !bout.top || !bout.bottom) continue;
					const winner: 0 | 1 = rng.next() < 0.5 ? 0 : 1;
					const loseHits = rng.int(0, 14);
					const hits: [number, number] = winner === 0 ? [15, loseHits] : [loseHits, 15];
					w(
						put('de', eventId, tabId, bout.key, {
							fencers: [bout.top.fencer.id, bout.bottom.fencer.id],
							hits,
							winner
						})
					);
					progressed = true;
				}
				if (!progressed) break;
			}

			// Replay the exact same log entries in a completely shuffled order on a fresh replica.
			const shuffledReplica = new Log('replica');
			shuffledReplica.merge(rng.shuffle(log.entries));

			const s1 = standings(log.read(), eventId);
			const s2 = standings(shuffledReplica.read(), eventId);
			assert.ok(s1 && s2);
			assert.deepEqual(
				s1.places.map((p) => [p.fencer.id, p.place]),
				s2.places.map((p) => [p.fencer.id, p.place]),
				`trial ${trial}: shuffled log merge diverged`
			);
			assert.equal(s1.places.length, n, `trial ${trial}: every fencer must be placed`);

			// Verify exported FIE XML is identical across merge orders and parses cleanly.
			const stages1 = stages(log.read(), eventId);
			const stages2 = stages(shuffledReplica.read(), eventId);
			const meta = {
				competition: { name: `Trial ${trial}`, venue: 'London', starts: '2026-05-01' },
				event: { id: eventId, weapon: 'foil' as const, gender: 'men' as const, category: 'Senior' }
			};
			const xml1 = fieXml(
				meta,
				stages1.flatMap((s) => (s.kind === 'pools' && s.drawn ? [s.drawn] : [])),
				stages1.find((s): s is Extract<CompetitionStage, { kind: 'de' }> => s.kind === 'de')
					?.table ?? null,
				s1,
				stages1
			);
			const xml2 = fieXml(
				meta,
				stages2.flatMap((s) => (s.kind === 'pools' && s.drawn ? [s.drawn] : [])),
				stages2.find((s): s is Extract<CompetitionStage, { kind: 'de' }> => s.kind === 'de')
					?.table ?? null,
				s2,
				stages2
			);
			assert.equal(xml1, xml2, `trial ${trial}: exported FIE XML differed after shuffled merge`);
			const parsedRows = fileResults(xml1);
			assert.ok(parsedRows && parsedRows.length === n);
		}
	});

	it('preserves shared final places under FIE o.82 when fencers tied after pools lose in the same DE round', () => {
		const seeds = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];
		// Seeds 5 and 6 were tied on all pool indicators (both pool place 5); 7 and 8 distinct.
		const rankOf = new Map<string, number>([
			['s1', 1],
			['s2', 2],
			['s3', 3],
			['s4', 4],
			['s5', 5],
			['s6', 5],
			['s7', 7],
			['s8', 8]
		]);
		const results: Record<string, string> = {
			'8/1': 's1',
			'8/2': 's4',
			'8/3': 's3',
			'8/4': 's2',
			'4/1': 's1',
			'4/2': 's2',
			'2/1': 's1'
		};
		const placed = places(seeds, results, 1, rankOf);
		assert.equal(placed.get('s5'), 5);
		assert.equal(placed.get('s6'), 5);
		assert.equal(placed.get('s7'), 7);
		assert.equal(placed.get('s8'), 8);
	});
});
