// The order a pool's bouts are fenced in, for pools of 3 to 16, and where clubmates sit on the
// sheet so they meet first (FIE o.69, o.70). Pools of 6 and 7 follow FIE o.69 (August 2026),
// 4, 5, 8, 9 and 10 follow the pre-1999 FIE / USA Fencing tables, and 3, 11 and 12 follow
// BellePoule's tables. Sizes 13 to 16 use a generated order.

import { at, sure } from './sure.ts';

type Bout = [number, number];
const table = (text: string): Bout[] =>
	text
		.trim()
		.split(/\s+/)
		.map((bout): Bout => {
			const [right = 0, left = 0] = bout.split('-').map(Number);
			return [right, left];
		});

/**
 * Generates a conflict-free Berger circle-method bout order for large pools (13..16), rotating
 * round boundaries so no fencer ever fences back-to-back bouts.
 */
function bergerOrder(n: number): Bout[] {
	const even = n % 2 === 0 ? n : n + 1;
	const ring = Array.from({ length: even - 1 }, (_, i) => i + 1);
	const bouts: Bout[] = [];
	for (let round = 0; round < even - 1; round++) {
		const roundBouts: Bout[] = [];
		const first = at(ring, 0);
		if (n % 2 === 0) {
			roundBouts.push(round % 2 === 0 ? [first, n] : [n, first]);
		}
		for (let i = 1; i < even / 2; i++) {
			const a = at(ring, i);
			const b = at(ring, even - 1 - i);
			roundBouts.push((round + i) % 2 === 0 ? [a, b] : [b, a]);
		}
		const prev = bouts.at(-1);
		if (prev) {
			const safeIdx = roundBouts.findIndex(([a, b]) => !prev.includes(a) && !prev.includes(b));
			if (safeIdx > 0) {
				roundBouts.push(...roundBouts.splice(0, safeIdx));
			}
		}
		bouts.push(...roundBouts);
		ring.unshift(sure(ring.pop()));
	}
	return bouts;
}

/** By pool size (3 to 16). The first-named fencer stands on the referee's right. */
export const orders: Record<number, Bout[]> = {
	3: table('2-3 1-3 1-2'),
	4: table('1-4 2-3 1-3 2-4 3-4 1-2'),
	5: table('1-2 3-4 5-1 2-3 5-4 1-3 2-5 4-1 3-5 4-2'),
	6: table('1-2 4-3 6-5 3-1 2-6 5-4 1-6 3-5 4-2 5-1 6-4 2-3 1-4 5-2 3-6'),
	7: table(`1-4 2-5 3-6 7-1 5-4 2-3 6-7 5-1 4-3 6-2 5-7 3-1 4-6 7-2 3-5 1-6 2-4 7-3 6-5 1-2 4-7`),
	8: table(`2-3 1-5 7-4 6-8 1-2 3-4 5-6 8-7 4-1 5-2 8-3 6-7 4-2 8-1 7-5 3-6 2-8 5-4 6-1 3-7
		4-8 2-6 3-5 1-7 4-6 8-5 7-2 1-3`),
	9: table(`1-9 2-8 3-7 4-6 1-5 2-9 8-3 7-4 6-5 1-2 9-3 8-4 7-5 6-1 3-2 9-4 5-8 7-6 3-1 2-4
		5-9 8-6 7-1 4-3 5-2 6-9 8-7 4-1 5-3 6-2 9-7 1-8 4-5 3-6 2-7 9-8`),
	10: table(`1-4 6-9 2-5 7-10 3-1 8-6 4-5 9-10 2-3 7-8 5-1 10-6 4-2 9-7 5-3 10-8 1-2 6-7 3-4 8-9
		5-10 1-6 2-7 3-8 4-9 6-5 10-2 8-1 7-4 9-3 2-6 5-8 4-10 1-9 3-7 8-2 6-4 9-5 10-3 7-1
		4-8 2-9 3-6 5-7 1-10`),
	11: table(`1-2 7-8 4-5 10-11 2-3 8-9 5-6 3-1 9-7 6-4 2-5 8-11 1-4 7-10 5-3 11-9 1-6 4-2 10-8 3-6
		5-1 11-7 3-4 9-10 6-2 1-7 3-9 10-4 8-2 5-11 1-8 9-2 3-10 4-11 6-7 9-1 2-10 11-3 7-5 6-8
		10-1 11-2 4-7 8-5 6-9 11-1 7-3 4-8 9-5 6-10 2-7 8-3 4-9 10-5 6-11`),
	12: table(`1-2 3-4 5-6 7-8 9-10 11-12 3-1 2-4 7-5 6-8 11-9 10-12 4-1 2-3 8-5 6-7 12-9 10-11 1-5 4-8
		6-2 7-3 9-1 12-5 4-10 8-11 2-7 3-6 5-9 1-12 8-10 11-4 5-2 9-7 12-3 1-6 10-2 5-11 8-9 4-7
		3-10 12-6 11-1 2-8 9-4 7-10 5-3 6-11 2-12 1-8 4-5 9-3 7-11 10-6 8-12 9-2 7-1 6-4 3-11 10-5
		12-7 6-9 8-3 1-10 4-12 11-2`),
	13: bergerOrder(13),
	14: bergerOrder(14),
	15: bergerOrder(15),
	16: bergerOrder(16)
};

/**
 * Wheelchair fencing bout orders for a pool split across two pistes, by pool size (4 to 12).
 * Each entry is `[piste1, piste2]`. Sizes 4 to 9 are the IWFC / Belgian Handisport tables,
 * oriented so a fencer staying in the wheelchair frame stays on the same side (right/left) in
 * consecutive bouts; 10 to 12 follow the same rules with no rulebook table. Each slot is
 * conflict-free across the two pistes.
 */
export const wheelchairTwoPisteOrders: Record<number, [Bout[], Bout[]]> = {
	4: [table('1-2 4-2 4-1'), table('3-4 3-1 3-2')],
	5: [table('1-2 3-2 3-4 2-4 2-5'), table('4-5 4-1 5-1 5-3 1-3')],
	6: [table('1-2 5-2 5-1 3-1 3-5 4-5 4-1 2-3'), table('3-4 3-6 4-6 4-2 6-2 6-1 6-5')],
	7: [
		table('1-2 3-2 3-7 2-7 2-4 3-4 3-1 4-1 4-7 1-7'),
		table('4-5 4-6 1-6 1-5 6-5 6-7 5-7 5-2 6-2 6-3 5-3')
	],
	8: [
		table('1-2 3-2 3-4 1-4 1-3 6-3 6-1 5-1 5-2 6-2 6-4 5-4 5-3 2-4'),
		table('5-6 7-6 7-8 5-8 5-7 2-7 2-8 4-8 4-7 3-7 3-8 1-8 1-7 6-8')
	],
	9: [
		table('5-1 6-1 6-2 7-2 7-1 2-1 2-5 7-5 7-9 2-9 2-4 7-4 7-8 2-8 2-3 6-3 6-7 3-7'),
		table('3-9 4-9 4-8 3-8 3-4 6-4 6-8 1-8 1-3 5-3 5-6 9-6 9-1 4-1 4-5 8-5 8-9 5-9')
	],
	10: [
		table(`1-2 1-5 6-5 6-7 8-7 8-9 10-9 10-3 1-3 1-8 5-8 5-2 6-2 6-3 7-3 7-4 10-4 10-5 7-5 7-9
			3-9 6-10 5-9`),
		table(`3-4 3-8 4-8 4-5 3-5 3-2 8-2 8-6 4-6 4-2 7-2 7-10 8-10 1-4 9-4 9-6 1-6 1-9 2-9 2-10
			1-10 1-7`)
	],
	11: [
		table(`1-2 1-5 2-5 2-6 7-6 7-2 3-2 3-6 8-6 8-3 5-3 5-7 9-7 9-8 10-8 10-11 7-11 7-4 2-4 2-8
			1-8 1-9 11-9 11-5 8-5 8-11 6-11 6-4`),
		table(`3-4 3-7 10-7 10-5 4-5 4-8 7-8 7-1 11-1 11-2 9-2 9-3 1-3 1-4 9-4 9-6 5-6 5-9 10-9 10-4
			11-4 11-3 10-3 10-1 6-1 6-10 2-10`)
	],
	12: [
		table(`1-2 1-5 6-5 6-7 3-7 3-8 6-8 6-9 3-9 3-1 8-1 8-5 3-5 3-10 4-10 4-5 9-5 9-1 6-1 6-4 11-4
			11-3 12-3 12-4 2-4 2-12 7-12 7-5 2-11 2-8 7-8 7-10 8-10`),
		table(`3-4 8-4 8-9 10-9 10-11 1-11 1-12 5-12 5-10 6-10 6-2 7-2 7-11 6-11 6-12 8-12 8-11 5-11
			5-2 3-2 3-6 1-7 9-7 9-11 12-11 9-4 9-2 10-2 10-12 9-12 1-10 1-4 7-4`)
	]
};

// The FIE's orders for three or four of one team in a pool (o.70.3.b, o.70.3.c, o.70.4.b).
const three6 = table('1-2 4-5 2-3 5-6 3-1 6-4 2-5 1-4 5-3 1-6 4-2 3-6 5-1 3-4 6-2');
const four6 = table('3-1 4-2 1-4 2-3 5-6 1-2 3-4 1-6 2-5 3-6 4-5 6-2 5-1 6-4 5-3');
const three7 = table(
	`1-2 4-5 6-7 3-1 4-7 2-3 5-1 6-2 3-4 7-5 1-6 4-2 7-3 5-6 1-4 2-7 5-3 6-4 7-1 2-5 3-6`
);

export type Sheet = {
	/** The fencers in the order of the sheet: the first is number 1. */
	order: string[];
	/** The bouts in the order fenced, by number on the sheet. */
	bouts: Bout[];
	/**
	 * Which piste (1 or 2) each bout is fenced on when the pool runs across two pistes
	 * (wheelchair fencing). Omitted for a single-piste pool.
	 */
	pistes?: (1 | 2)[];
	/**
	 * `standard`: the usual table. `team`: the FIE's own order for these team-mates. `fallback`:
	 * no rulebook covers this pool, so the order is ours, and the bout committee should be told.
	 */
	rule: 'standard' | 'team' | 'fallback';
};

/** Interleave two piste sequences by round slot, keeping each piste's own order intact. */
function interleave([first, second]: [Bout[], Bout[]]): { bouts: Bout[]; pistes: (1 | 2)[] } {
	const bouts: Bout[] = [];
	const pistes: (1 | 2)[] = [];
	const slots = Math.max(first.length, second.length);
	for (let slot = 0; slot < slots; slot++) {
		const a = first[slot];
		if (a) {
			bouts.push(a);
			pistes.push(1);
		}
		const b = second[slot];
		if (b) {
			bouts.push(b);
			pistes.push(2);
		}
	}
	return { bouts, pistes };
}

/**
 * Bounded backtracking o.70 constraint solver for arbitrary teammate patterns:
 * 1. First searches for a strict o.70 schedule with zero back-to-back bouts.
 * 2. When mathematically infeasible (strict-majority team > n/2 under FIE o.70.2), keeps strict
 *    o.70 for non-majority teams while prioritizing early intra-team bouts with zero back-to-back.
 * 3. Only allows back-to-back bouts when unavoidable (pools of 3 or 4), minimizing consecutive bouts.
 */
function solveTeammateOrder(
	standard: Bout[],
	isMate: (a: number, b: number) => boolean,
	isStrictMate: (a: number, b: number) => boolean
): Bout[] {
	const total = standard.length;

	const runDfs = (strictCheck: (a: number, b: number) => boolean, allowBackToBack: boolean) => {
		const mateCount = new Map<number, number>();
		const remDeg = new Map<number, number>();
		for (const [a, b] of standard) {
			remDeg.set(a, (remDeg.get(a) ?? 0) + 1);
			remDeg.set(b, (remDeg.get(b) ?? 0) + 1);
			if (strictCheck(a, b)) {
				mateCount.set(a, (mateCount.get(a) ?? 0) + 1);
				mateCount.set(b, (mateCount.get(b) ?? 0) + 1);
			}
		}

		const used = new Uint8Array(total);
		const lastSeen = new Map<number, number>();
		const chosen: Bout[] = [];
		let nodes = 0;
		const MAX_NODES = 4000;

		const dfs = (depth: number): boolean => {
			if (depth === total) return true;
			if (++nodes > MAX_NODES) return false;
			const prev = depth > 0 ? chosen[depth - 1] : undefined;
			if (!allowBackToBack) {
				const rem = total - depth;
				for (const [v, d] of remDeg) {
					const cap =
						prev && (prev[0] === v || prev[1] === v) ? Math.floor(rem / 2) : Math.ceil(rem / 2);
					if (d > cap) return false;
				}
			}
			const candidates: {
				idx: number;
				rest: number;
				strict: boolean;
				mate: boolean;
				b2b: boolean;
			}[] = [];
			for (let i = 0; i < total; i++) {
				if (used[i]) continue;
				const [a, b] = at(standard, i);
				const strict = strictCheck(a, b);
				if (!strict && ((mateCount.get(a) ?? 0) > 0 || (mateCount.get(b) ?? 0) > 0)) continue;
				const b2b = prev ? prev[0] === a || prev[1] === a || prev[0] === b || prev[1] === b : false;
				if (!allowBackToBack && b2b) continue;
				const rest = Math.min(depth - (lastSeen.get(a) ?? -99), depth - (lastSeen.get(b) ?? -99));
				candidates.push({ idx: i, rest, strict, mate: isMate(a, b), b2b });
			}
			candidates.sort(
				(x, y) =>
					Number(x.b2b) - Number(y.b2b) ||
					Number(y.strict) - Number(x.strict) ||
					Number(y.mate) - Number(x.mate) ||
					y.rest - x.rest
			);
			for (const cand of candidates) {
				const bout = at(standard, cand.idx);
				const [a, b] = bout;
				const prevA = lastSeen.get(a);
				const prevB = lastSeen.get(b);
				used[cand.idx] = 1;
				chosen.push(bout);
				lastSeen.set(a, depth);
				lastSeen.set(b, depth);
				remDeg.set(a, (remDeg.get(a) ?? 1) - 1);
				remDeg.set(b, (remDeg.get(b) ?? 1) - 1);
				if (cand.strict) {
					mateCount.set(a, (mateCount.get(a) ?? 1) - 1);
					mateCount.set(b, (mateCount.get(b) ?? 1) - 1);
				}
				if (dfs(depth + 1)) return true;
				if (cand.strict) {
					mateCount.set(a, (mateCount.get(a) ?? 0) + 1);
					mateCount.set(b, (mateCount.get(b) ?? 0) + 1);
				}
				remDeg.set(a, (remDeg.get(a) ?? 0) + 1);
				remDeg.set(b, (remDeg.get(b) ?? 0) + 1);
				if (prevA === undefined) lastSeen.delete(a);
				else lastSeen.set(a, prevA);
				if (prevB === undefined) lastSeen.delete(b);
				else lastSeen.set(b, prevB);
				chosen.pop();
				used[cand.idx] = 0;
			}
			return false;
		};

		return dfs(0) ? chosen : null;
	};

	return (
		runDfs(isMate, false) ??
		runDfs(isStrictMate, false) ??
		runDfs(isStrictMate, true) ?? [...standard]
	);
}

/**
 * The caller supplies sheet order (lots under FIE o.68.3). The team key represents
 * nationality under o.70.1 or club for local separation. The o.69 and o.70.3–4
 * schedules are in the August 2026 Organisation Rules, pp.24–25. The order alone
 * cannot guarantee the three minutes of rest under o.71.2.
 * With `{ pistes: 2 }`, pools of 4 or more use the wheelchair two-piste bout order so one fencer
 * stays clamped on the same side of each frame between consecutive bouts.
 */
export function sheet(
	fencers: { id: string; team: string | null }[],
	options?: { pistes?: 1 | 2 }
): Sheet {
	const size = fencers.length;
	const standard = orders[size];
	if (!standard) throw new RangeError(`No bout order for a pool of ${size}`);

	const byTeam = Map.groupBy(
		fencers.filter((fencer) => fencer.team),
		(fencer) => fencer.team
	);
	const teams = [...byTeam.values()]
		.filter((team) => team.length > 1)
		.toSorted((a, b) => b.length - a.length);
	const others = fencers.filter((fencer) => !teams.flat().includes(fencer));
	const ids = (from: typeof fencers) => from.map((fencer) => fencer.id);
	const sizes = teams.map((team) => team.length);

	if (options?.pistes === 2 && size >= 4) {
		const pair = wheelchairTwoPisteOrders[size];
		if (!pair) throw new RangeError(`No two-piste bout order for a pool of ${size}`);
		const { bouts, pistes } = interleave(pair);
		const placeOn = (seated: [number[], typeof fencers][]) => {
			const order: string[] = [];
			const placed = new Set<string>();
			for (const [seats, members] of seated) {
				members.forEach((fencer, index) => {
					const seat = seats[index];
					if (seat) {
						order[seat - 1] = fencer.id;
						placed.add(fencer.id);
					}
				});
			}
			const rest = ids(fencers.filter((fencer) => !placed.has(fencer.id)));
			for (let number = 0; number < size; number++) order[number] ??= sure(rest.shift());
			return order;
		};
		const opening: [Bout, Bout] = [at(pair[0], 0), at(pair[1], 0)];
		if (sizes.every((members) => members === 2) && teams.length <= opening.length) {
			const seated: [number[], typeof fencers][] = teams.map((team, index) => [
				at(opening, index),
				team
			]);
			return { order: placeOn(seated), bouts, pistes, rule: 'standard' };
		}
		// With six, the opening three bouts on each piste form a triangle. With four,
		// only the first piste forms the club triangle. The other runs in parallel.
		if (size === 4 && sizes[0] === 3) {
			return { order: placeOn([[[1, 2, 4], at(teams, 0)]]), bouts, pistes, rule: 'standard' };
		}
		if (size === 6 && sizes[0] === 3 && (sizes.length === 1 || (sizes[1] ?? 0) <= 3)) {
			const seated: [number[], typeof fencers][] = [[[1, 2, 5], at(teams, 0)]];
			if (teams[1]) seated.push([[3, 4, 6].slice(0, teams[1].length), teams[1]]);
			return { order: placeOn(seated), bouts, pistes, rule: 'standard' };
		}
		// Keep the conflict-free, frame-staying two-piste schedule intact and put the first pair(s)
		// of clubmates on the two opening bouts.
		const seated: [number[], typeof fencers][] = [];
		const first = teams[0];
		if (first) {
			seated.push([opening[0], first.slice(0, 2)]);
			const second = first.length >= 4 ? first.slice(2, 4) : teams[1]?.slice(0, 2);
			if (second && second.length === 2) seated.push([opening[1], second]);
		}
		return { order: placeOn(seated), bouts, pistes, rule: 'fallback' };
	}

	// The biggest team first, then the next, as the FIE's special orders number them.
	const together = ids([...teams.flat(), ...others]);
	if (size === 6 && sizes[0] === 3) return { order: together, bouts: three6, rule: 'team' };
	// o.70.3.c illustrates four plus two distinct nationalities. We also apply
	// that order when the other two are compatriots, as they meet first too.
	if (size === 6 && sizes[0] === 4) return { order: together, bouts: four6, rule: 'team' };
	if (size === 7 && sizes[0] === 3 && sizes[1] !== 3)
		return { order: together, bouts: three7, rule: 'team' };

	// FIE o.70.3.a (six) and o.70.4.a (seven) keep the o.69 order and seat pairs
	// in disjoint opening bouts. Extend the same strategy to other pool sizes.
	const opening: Bout[] = [];
	for (const bout of standard) {
		if (opening.flat().some((number) => bout.includes(number))) break;
		opening.push(bout);
	}
	if (sizes.every((members) => members === 2) && teams.length <= opening.length) {
		const order: string[] = [];
		teams.forEach((team, index) =>
			team.forEach((fencer, side) => (order[at(at(opening, index), side) - 1] = fencer.id))
		);
		const rest = ids(others);
		for (let number = 0; number < size; number++) order[number] ??= sure(rest.shift());
		return { order, bouts: standard, rule: 'standard' };
	}

	// Anything else (o.70.2 leaves a majority to the bout committee): bounded constraint solver.
	const mates = (a: number, b: number) =>
		teams.some((team) => team.includes(at(fencers, a - 1)) && team.includes(at(fencers, b - 1)));
	const strictMates = (a: number, b: number) =>
		teams.some(
			(team) =>
				team.length <= size / 2 &&
				team.includes(at(fencers, a - 1)) &&
				team.includes(at(fencers, b - 1))
		);
	return {
		order: ids(fencers),
		bouts: solveTeammateOrder(standard, mates, strictMates),
		rule: 'fallback'
	};
}
