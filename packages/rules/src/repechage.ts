// Historical FIE arts. 552–555C (USFA Rules 1995, printed pp. 50–56, Fig. V-5).
// British Fencing Formats 2/3/5 use variants. These are not current FIE Organisation rules.
// One unified engine: "DE with repêchage from N to M" (N in 16, 32, 64; M = 8 for a final of 8,
// or M = 32 when N = 64 stops at 32 for British Fencing Format 2 / Format 5).
import { at, sure } from './sure.ts';
import { bracket, places, play, qualifiers, type TableBout } from './tableau.ts';

/** Table sizes from which repêchage may start. */
export const REPECHAGE_FROM = [16, 32, 64] as const;
export type RepechageFrom = (typeof REPECHAGE_FROM)[number];
export const isRepechageFrom = (value: number | undefined): value is RepechageFrom =>
	value !== undefined && (REPECHAGE_FROM as readonly number[]).includes(value);

export type RepechageRound = {
	id: string;
	/** 1-based repêchage round ordinal. */
	round: number;
	size: number;
	name: string;
	/** True when waiting for both feeding rounds to finish before reseeding this merge round. */
	waiting: boolean;
	bouts: (TableBout & { bye: boolean })[];
};

export type RepeatSwap = {
	round: string;
	moved: string;
	swappedWith: string;
};

export type RepechageResult = {
	/** Preliminary single-elimination rounds above `fromSize` (if any), plus main path rounds. */
	mainTables: TableBout[][];
	/** Repêchage rounds (R1, merge/internal alternating) until `targetSize / 2` survive. */
	repechageTables: RepechageRound[];
	/** Final of `targetSize` tables (8 → 4 → 2) when running to a champion; empty when `stopAt > 1`. */
	finalTables: TableBout[][];
	/** Whether the final-of-M is waiting on main and repêchage paths to finish. */
	finalWaiting: boolean;
	/** Repeat-bout avoidance swaps made in merge rounds (FIE 554b). */
	swaps: RepeatSwap[];
	/** Places decided so far across preliminary, repêchage, and final rounds. */
	placed: Map<string, number>;
	/** Advancing qualifiers when `stopAt > 1` (unbeaten 1..M/2, then repêchage M/2+1..M). */
	advancing: string[];
	/** True when all required bouts (down to champion or down to `stopAt`) are decided. */
	finished: boolean;
};

const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

/**
 * Place `freshLosers` (seeds 1..half) and `survivors` (seeds half+1..size) into a standard
 * bracket of `size`, avoiding repeat bouts against `fencedPairs` by swapping a repêchage survivor
 * with the nearest seed in the same group. Fig. V-5 shows opposite halves, though the
 * text of 554b describes quarters. Follow the example for Tables E and G (554b, 554d).
 */
function seedMergeRound(
	size: number,
	freshLosers: string[],
	survivors: string[],
	fencedPairs: Set<string>,
	roundName: string
): { pairs: [string | null, string | null][]; swaps: RepeatSwap[] } {
	const half = size / 2;
	const slots: (string | null)[] = [
		...Array.from({ length: half }, (_, i) => freshLosers[i] ?? null),
		...Array.from({ length: half }, (_, i) => survivors[i] ?? null)
	];
	const order = bracket(size);
	// Build pairings: in standard bracket(size), every bout pairs one seed from 1..half with one
	// from half+1..size. Keep track of each bout's index into `slots`.
	const boutSlots: [number, number][] = [];
	for (let i = 0; i < size; i += 2) {
		boutSlots.push([at(order, i) - 1, at(order, i + 1) - 1]);
	}
	const isRepeat = (a: string | null, b: string | null) =>
		!!(a && b && fencedPairs.has(pairKey(a, b)));

	const swaps: RepeatSwap[] = [];
	const halfBouts = boutSlots.length / 2;

	for (let boutIndex = 0; boutIndex < boutSlots.length; boutIndex++) {
		const [sA, sB] = at(boutSlots, boutIndex);
		const a = slots[sA] ?? null;
		const b = slots[sB] ?? null;
		if (!isRepeat(a, b)) continue;

		// Identify the repêchage survivor's slot (seed index >= half) and their opponent.
		const repSlot = sA >= half ? sA : sB;
		const opp = slots[sA >= half ? sB : sA] ?? null;
		const repId = slots[repSlot];
		if (!repId || !opp) continue;

		const myHalf = boutIndex < halfBouts ? 0 : 1;
		// Candidate repêchage slots: same group (>= half), sorted by (same half last, nearest seed).
		const candidates = boutSlots
			.map(([cA, cB], cIndex) => ({
				cIndex,
				cSlot: cA >= half ? cA : cB,
				cOpp: slots[cA >= half ? cB : cA] ?? null
			}))
			.filter(({ cSlot }) => cSlot !== repSlot && slots[cSlot] !== null)
			.toSorted((x, y) => {
				const xOppHalf = (x.cIndex < halfBouts ? 0 : 1) !== myHalf ? 0 : 1;
				const yOppHalf = (y.cIndex < halfBouts ? 0 : 1) !== myHalf ? 0 : 1;
				return xOppHalf - yOppHalf || Math.abs(x.cSlot - repSlot) - Math.abs(y.cSlot - repSlot);
			});

		for (const { cSlot, cOpp } of candidates) {
			const candId = slots[cSlot] ?? null;
			if (!isRepeat(opp, candId) && !isRepeat(cOpp, repId)) {
				slots[repSlot] = candId;
				slots[cSlot] = repId;
				swaps.push({ round: roundName, moved: repId, swappedWith: sure(candId) });
				break;
			}
		}
	}

	return {
		pairs: boutSlots.map(([sA, sB]) => [slots[sA] ?? null, slots[sB] ?? null]),
		swaps
	};
}

/**
 * Play a DE bracket with repêchage from `fromSize` down to `targetSize` (8 for a Final of 8, or
 * 32 for BF Format 2/5 stopping at 32).
 */
export function playRepechage(
	seeds: string[],
	results: Record<string, string> = {},
	fromSize: RepechageFrom = 32,
	stopAt = 1,
	rankOf?: ReadonlyMap<string, number>
): RepechageResult {
	const targetSize = stopAt > 1 ? stopAt : 8;
	const seedIndex = new Map(seeds.map((id, index) => [id, index]));
	const bySeed = (ids: string[]) =>
		ids.toSorted((a, b) => sure(seedIndex.get(a)) - sure(seedIndex.get(b)));

	let bracketSize = 2;
	while (bracketSize < seeds.length) bracketSize *= 2;

	// If the field is too small for repêchage (<= targetSize), run a normal DE.
	if (bracketSize <= targetSize || fromSize <= targetSize) {
		const mainTables = play(seeds, results, stopAt);
		const placed = places(seeds, results, stopAt, rankOf);
		const q = qualifiers(seeds, results, stopAt);
		return {
			mainTables,
			repechageTables: [],
			finalTables: [],
			finalWaiting: false,
			swaps: [],
			placed,
			advancing: stopAt > 1 ? q.winners : [],
			finished: stopAt === 1 ? placed.size === seeds.length : q.finished
		};
	}

	const effectiveFrom = Math.min(fromSize, bracketSize);
	const placed = new Map<string, number>();
	const assignBlock = (losers: string[], blockTop: number) => {
		const ordered = bySeed(losers);
		let groupPlace = blockTop;
		ordered.forEach((id, index) => {
			if (index > 0) {
				const prev = at(ordered, index - 1);
				const rCur = rankOf?.get(id);
				const rPrev = rankOf?.get(prev);
				if (rCur === undefined || rCur !== rPrev) groupPlace = blockTop + index;
			}
			placed.set(id, groupPlace);
		});
	};
	const fencedPairs = new Set<string>();

	const recordPair = (a: string | null, b: string | null, winner: string | null) => {
		if (a && b && winner) fencedPairs.add(pairKey(a, b));
	};

	const mainTables: TableBout[][] = [];

	// 1. Preliminary single-elimination rounds above `effectiveFrom` (if bracketSize > effectiveFrom).
	let currentEntrants: (string | null)[];
	let currentSettled: boolean[];
	if (bracketSize > effectiveFrom) {
		const prelim = play(seeds, results, effectiveFrom);
		// These eliminations precede repêchage. Preserve the incoming ranking
		// and wait for every bout in the block, just as in an ordinary DE.
		for (const [id, place] of places(seeds, results, effectiveFrom, rankOf)) placed.set(id, place);
		for (const round of prelim) {
			mainTables.push(round);
			for (const bout of round) recordPair(bout.fencers[0], bout.fencers[1], bout.winner);
		}
		const lastPrelim = at(prelim, prelim.length - 1);
		currentEntrants = lastPrelim.map((bout) => bout.winner);
		currentSettled = lastPrelim.map((bout) => !!bout.bye || bout.winner !== null);
	} else {
		currentEntrants = bracket(effectiveFrom).map((seed) => seeds[seed - 1] || null);
		currentSettled = currentEntrants.map(() => true);
	}

	// 2. Main path from `effectiveFrom` down to `targetSize / 2` unbeaten fencers.
	const mainRoundLosers: { losers: (string | null)[]; settled: boolean[]; complete: boolean }[] =
		[];
	const mainRoundsCount = Math.round(Math.log2(effectiveFrom / (targetSize / 2)));

	for (let m = 0; m < mainRoundsCount; m++) {
		const size = effectiveFrom / 2 ** m;
		const round: TableBout[] = [];
		const nextEntrants: (string | null)[] = [];
		const nextSettled: boolean[] = [];
		const losers: (string | null)[] = [];
		const loserSettled: boolean[] = [];

		for (let index = 0; index < size / 2; index++) {
			const a = currentEntrants[index * 2] ?? null;
			const b = currentEntrants[index * 2 + 1] ?? null;
			const aReady = currentSettled[index * 2] ?? false;
			const bReady = currentSettled[index * 2 + 1] ?? false;
			const key = `${size}/${index + 1}`;
			const bye = aReady && bReady && (!a || !b);
			const result = results[key];
			const winner = bye ? (a ?? b) : a && b && (result === a || result === b) ? result : null;
			const loser = !bye && winner ? (winner === a ? b : a) : null;
			recordPair(a, b, winner);
			round.push({ key, fencers: [a, b], winner, ...(bye ? { bye } : {}) });
			nextEntrants.push(winner);
			nextSettled.push(bye || winner !== null);
			losers.push(loser);
			loserSettled.push(bye || winner !== null);
		}
		mainTables.push(round);
		mainRoundLosers.push({
			losers,
			settled: loserSettled,
			complete: loserSettled.every(Boolean)
		});
		currentEntrants = nextEntrants;
		currentSettled = nextSettled;
	}

	const unbeatenComplete = currentSettled.every(Boolean);
	const unbeatenWinners = bySeed(currentEntrants.filter((id): id is string => id !== null));

	// 3. Repêchage path: R1 (losers of Main 0 in bracket order), then alternating Merge + Internal.
	const repechageTables: RepechageRound[] = [];
	const swaps: RepeatSwap[] = [];
	let repRoundNum = 0;
	let nextWorstPlace = effectiveFrom;

	const runBracketRound = (
		roundNum: number,
		size: number,
		name: string,
		pairs: [string | null, string | null][],
		pairSettled: [boolean, boolean][],
		waiting: boolean,
		bandTop: number
	) => {
		const bouts: (TableBout & { bye: boolean })[] = [];
		const winners: (string | null)[] = [];
		const done: boolean[] = [];
		const losers: string[] = [];

		for (let index = 0; index < pairs.length; index++) {
			const [a, b] = at(pairs, index);
			const [aReady, bReady] = at(pairSettled, index);
			const key = `r/${roundNum}/${index + 1}`;
			const bye = !waiting && aReady && bReady && (!a || !b);
			const result = results[key];
			const winner = waiting
				? null
				: bye
					? (a ?? b)
					: a && b && (result === a || result === b)
						? result
						: null;
			const loser = !bye && winner ? (winner === a ? b : a) : null;
			recordPair(a, b, winner);
			bouts.push({ key, fencers: [a, b], winner, bye });
			winners.push(winner);
			done.push(!waiting && (bye || winner !== null));
			if (loser) losers.push(loser);
		}

		const complete = !waiting && done.every(Boolean);
		if (complete) {
			assignBlock(losers, bandTop);
		}
		const visible = bouts.filter((bout) => !bout.bye || bout.fencers.some(Boolean));
		if (waiting || visible.some((bout) => !bout.bye)) {
			repechageTables.push({
				id: `r-${roundNum}`,
				round: roundNum,
				size,
				name,
				waiting,
				bouts: visible
			});
		}
		return { winners, done, complete };
	};

	// R1: losers of Main round 0 paired in main-table order (historical art. 554a, Table D).
	repRoundNum++;
	const r1Source = at(mainRoundLosers, 0);
	const r1Size = effectiveFrom / 2;
	const r1Pairs: [string | null, string | null][] = [];
	const r1Settled: [boolean, boolean][] = [];
	for (let i = 0; i < r1Size; i += 2) {
		r1Pairs.push([r1Source.losers[i] ?? null, r1Source.losers[i + 1] ?? null]);
		r1Settled.push([r1Source.settled[i] ?? false, r1Source.settled[i + 1] ?? false]);
	}
	const r1BandTop = r1Size + r1Size / 2 + 1; // e.g. 25 for 32->8, 13 for 16->8, 49 for 64->32
	let repState = runBracketRound(
		repRoundNum,
		r1Size,
		`Repêchage round ${repRoundNum}`,
		r1Pairs,
		r1Settled,
		false,
		r1BandTop
	);
	nextWorstPlace = r1BandTop - 1;

	// Subsequent main rounds m = 1 .. mainRoundsCount - 1: Merge round, then Internal round (if m < last).
	for (let m = 1; m < mainRoundsCount; m++) {
		const mergeSize = effectiveFrom / 2 ** m;
		const mainLoss = at(mainRoundLosers, m);
		repRoundNum++;
		const mergeName = `Repêchage round ${repRoundNum}`;
		const mergeWaiting = !mainLoss.complete || !repState.complete;
		const mergeBandTop = nextWorstPlace - mergeSize / 2 + 1;

		if (mergeWaiting) {
			const emptyPairs: [string | null, string | null][] = Array.from(
				{ length: mergeSize / 2 },
				() => [null, null]
			);
			const emptySettled: [boolean, boolean][] = emptyPairs.map(() => [false, false]);
			repState = runBracketRound(
				repRoundNum,
				mergeSize,
				mergeName,
				emptyPairs,
				emptySettled,
				true,
				mergeBandTop
			);
		} else {
			const fresh = bySeed(mainLoss.losers.filter((id): id is string => id !== null));
			const surv = bySeed(repState.winners.filter((id): id is string => id !== null));
			const seeded = seedMergeRound(mergeSize, fresh, surv, fencedPairs, mergeName);
			swaps.push(...seeded.swaps);
			repState = runBracketRound(
				repRoundNum,
				mergeSize,
				mergeName,
				seeded.pairs,
				seeded.pairs.map(() => [true, true] as [boolean, boolean]),
				false,
				mergeBandTop
			);
		}
		nextWorstPlace = mergeBandTop - 1;

		// Internal round if another main round still follows (e.g. Table F in 32->8, art. 554c).
		if (m < mainRoundsCount - 1) {
			repRoundNum++;
			const intSize = mergeSize / 2;
			const intName = `Repêchage round ${repRoundNum}`;
			const intBandTop = nextWorstPlace - intSize / 2 + 1;
			const intPairs: [string | null, string | null][] = [];
			const intSettled: [boolean, boolean][] = [];
			for (let i = 0; i < intSize; i += 2) {
				intPairs.push([repState.winners[i] ?? null, repState.winners[i + 1] ?? null]);
				intSettled.push([repState.done[i] ?? false, repState.done[i + 1] ?? false]);
			}
			repState = runBracketRound(
				repRoundNum,
				intSize,
				intName,
				intPairs,
				intSettled,
				mergeWaiting,
				intBandTop
			);
			nextWorstPlace = intBandTop - 1;
		}
	}

	const repComplete = repState.complete;
	const repWinners = bySeed(repState.winners.filter((id): id is string => id !== null));
	const finalWaiting = !unbeatenComplete || !repComplete;
	const combinedSeeds = finalWaiting ? [] : [...unbeatenWinners, ...repWinners];

	// 4. Incomplete repêchage stage (e.g. BF Format 2/5: 64 -> 32 with `to: 32`).
	if (stopAt > 1) {
		return {
			mainTables,
			repechageTables,
			finalTables: [],
			finalWaiting,
			swaps,
			placed,
			advancing: combinedSeeds,
			finished: !finalWaiting
		};
	}

	// 5. Final of 8 (FIE 555A: unbeaten 1..4, repêchage 5..8, no swaps).
	const finalTables: TableBout[][] = [];
	const finalSizes = [8, 4, 2];
	if (finalWaiting) {
		for (const size of finalSizes) {
			finalTables.push(
				Array.from({ length: size / 2 }, (_, index) => ({
					key: `f/${size}/${index + 1}`,
					fencers: [null, null] as [string | null, string | null],
					winner: null
				}))
			);
		}
		return {
			mainTables,
			repechageTables,
			finalTables,
			finalWaiting: true,
			swaps,
			placed,
			advancing: [],
			finished: false
		};
	}

	let fEntrants: (string | null)[] = bracket(targetSize).map(
		(seed) => combinedSeeds[seed - 1] ?? null
	);
	let fSettled: boolean[] = fEntrants.map(() => true);
	for (let size = targetSize; size >= 2; size /= 2) {
		const round: TableBout[] = [];
		const nextE: (string | null)[] = [];
		const nextS: boolean[] = [];
		const losers: string[] = [];
		let allFenced = true;

		for (let index = 0; index < size / 2; index++) {
			const a = fEntrants[index * 2] ?? null;
			const b = fEntrants[index * 2 + 1] ?? null;
			const aReady = fSettled[index * 2] ?? false;
			const bReady = fSettled[index * 2 + 1] ?? false;
			const key = `f/${size}/${index + 1}`;
			const bye = aReady && bReady && (!a || !b);
			const result = results[key];
			const winner = bye ? (a ?? b) : a && b && (result === a || result === b) ? result : null;
			const loser = !bye && winner ? (winner === a ? b : a) : null;
			round.push({ key, fencers: [a, b], winner, ...(bye ? { bye } : {}) });
			nextE.push(winner);
			nextS.push(bye || winner !== null);
			if (loser) losers.push(loser);
			if (!bye && winner === null) allFenced = false;
		}
		finalTables.push(round);
		if (size === 2 && round[0]?.winner) {
			placed.set(round[0].winner, 1);
			if (losers[0]) placed.set(losers[0], 2);
		} else if (size === 4) {
			for (const id of losers) placed.set(id, 3);
		} else if (allFenced) {
			// FIE 555B: 5th-8th block is ranked by original DE seed (preserving pool ties).
			assignBlock(losers, size / 2 + 1);
		}
		fEntrants = nextE;
		fSettled = nextS;
	}

	return {
		mainTables,
		repechageTables,
		finalTables,
		finalWaiting: false,
		swaps,
		placed,
		advancing: [],
		finished: placed.size === seeds.length
	};
}
