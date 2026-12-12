// Direct elimination: the table, its byes, who meets whom as results come in, and final places
// (FIE o.76 to o.82).

import { at, sure } from './sure.ts';

/**
 * The seeds of a table, top to bottom: 1 meets the last, and 1 and 2 can only meet in the final
 * (o.76). Bouts are called in this order (o.80), so the order matters as well as the pairings.
 */
export function bracket(size: number): number[] {
	let seeds = [1, 2];
	while (seeds.length < size) {
		const sum = seeds.length * 2 + 1;
		seeds = seeds.flatMap((seed, index) => (index % 2 ? [sum - seed, seed] : [seed, sum - seed]));
	}
	return seeds;
}

export type TableBout = {
	/** The table and the bout's number in it, from the top: `16/3`. */
	key: string;
	/** Null is a bye in the first table, and afterwards a fencer not yet known. */
	fencers: [string | null, string | null];
	winner: string | null;
};

/**
 * The tables, from the first down to `stopAt` remaining fencers (1 = final/champion, or a power of
 * two such as 16 or 64 for an incomplete DE), as far as the results decide them. `seeds` are the
 * qualifiers in seeded order; byes go to the top seeds. A result is the winner's id, by bout key.
 * One for a bout whose fencers have since changed (an earlier score was corrected) no longer counts.
 */
export function play(
	seeds: string[],
	results: Record<string, string> = {},
	stopAt = 1
): TableBout[][] {
	if (seeds.length <= stopAt) return [];
	let size = 2;
	while (size < seeds.length) size *= 2;

	let fencers: (string | null)[] = bracket(size).map((seed) => seeds[seed - 1] || null);
	const tables: TableBout[][] = [];
	for (let first = true; size > stopAt; size /= 2, first = false) {
		const table: TableBout[] = [];
		for (let index = 0; index < size / 2; index++) {
			const key = `${size}/${index + 1}`;
			const [a, b] = [at(fencers, index * 2), at(fencers, index * 2 + 1)];
			const bye = first && (!a || !b);
			const result = results[key];
			const winner = bye ? (a ?? b) : a && b && (result === a || result === b) ? result : null;
			table.push({ key, fencers: [a, b], winner });
		}
		tables.push(table);
		fencers = table.map((bout) => bout.winner);
	}
	return tables;
}

/**
 * Places decided so far (o.82): the winner, the loser of the final, the two losers of the
 * semi-finals third equal, then each table's losers in seeded order. A table's losers are placed
 * once the whole table has been fenced. In an incomplete DE (`stopAt > 1`), only eliminated
 * fencers receive places from this bracket; survivors advance to the next stage.
 */
export function places(
	seeds: string[],
	results: Record<string, string> = {},
	stopAt = 1,
	rankOf?: ReadonlyMap<string, number>
): Map<string, number> {
	const placed = new Map<string, number>();
	const active = seeds.filter(Boolean);
	if (stopAt === 1 && active.length === 1) {
		placed.set(at(active, 0), 1);
		return placed;
	}
	for (const table of play(seeds, results, stopAt)) {
		const size = table.length * 2;
		const fenced = table.filter((bout) => bout.fencers.every(Boolean));
		const losers = fenced.flatMap((bout) =>
			bout.winner ? [sure(bout.fencers.find((id) => id !== bout.winner))] : []
		);
		if ((size > 4 || stopAt > 1) && losers.length < fenced.length) continue;
		const seeded = losers.toSorted((a, b) => {
			const ra = rankOf?.get(a);
			const rb = rankOf?.get(b);
			if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
			return seeds.indexOf(a) - seeds.indexOf(b);
		});
		const blockTop = size / 2 + 1;
		let groupPlace = blockTop;
		seeded.forEach((id, index) => {
			if (size === 4 && stopAt === 1) {
				placed.set(id, 3);
				return;
			}
			if (index > 0) {
				const prev = at(seeded, index - 1);
				const rCur = rankOf?.get(id);
				const rPrev = rankOf?.get(prev);
				if (rCur === undefined || rCur !== rPrev) groupPlace = blockTop + index;
			}
			placed.set(id, groupPlace);
		});
		const champion = stopAt === 1 && size === 2 ? table[0]?.winner : null;
		if (champion) placed.set(champion, 1);
	}
	return placed;
}

/**
 * Who advances out of a DE bracket stopping at `stopAt`, ordered by incoming seed (FIE o.87).
 */
export function qualifiers(
	seeds: string[],
	results: Record<string, string> = {},
	stopAt = 1
): { winners: string[]; finished: boolean } {
	const active = seeds.filter(Boolean);
	if (seeds.length <= stopAt) return { winners: active, finished: true };
	const last = play(seeds, results, stopAt).at(-1) ?? [];
	const winners = last
		.flatMap((bout) => (bout.winner ? [bout.winner] : []))
		.toSorted((a, b) => seeds.indexOf(a) - seeds.indexOf(b));
	return { winners, finished: last.length > 0 && last.every((bout) => bout.winner !== null) };
}

/** Rounds from which placement matches (fencing off every place) can start. */
export const PLACEMENT_ROUNDS = [4, 8, 16, 32] as const;
export type PlacementRound = (typeof PLACEMENT_ROUNDS)[number];
export const isPlacementRound = (value: number | undefined): value is PlacementRound =>
	value !== undefined && (PLACEMENT_ROUNDS as readonly number[]).includes(value);

export type PlacementTable = {
	/** Stable anchor/id, e.g. `3-4` or `5-8-4`. */
	id: string;
	from: number;
	to: number;
	size: number;
	name: string;
	bouts: (TableBout & { bye: boolean })[];
};

const ordinal = (n: number) => {
	const mod100 = n % 100;
	if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
	const mod10 = n % 10;
	return `${n}${mod10 === 1 ? 'st' : mod10 === 2 ? 'nd' : mod10 === 3 ? 'rd' : 'th'}`;
};

/** Human name for a placement round deciding places `from` through `to`. */
export function placementRoundName(from: number, to: number, size: number) {
	if (from === 3 && to === 4) return 'Third place';
	const range = `${ordinal(from)}–${ordinal(to)}`;
	if (size === 2) return `${range} place`;
	if (size === 4) return `${range} semi-finals`;
	if (size === 8) return `${range} quarter-finals`;
	return `${range} round`;
}

/**
 * Recursive all-places-fenced placement brackets for a completed-to-final DE (`startSize` in
 * 4, 8, 16, 32). Each main round of size `S <= startSize` (S >= 4) sends its losers into a
 * placement tree for places `S/2 + 1 .. S`, where winners play for the upper half and losers
 * play for the lower half down to every exact place.
 *
 * The 3rd-place bout uses key `'3/1'` for backwards compatibility; all deeper placement bouts
 * use `'p/<from>-<to>/<size>/<number>'`.
 */
export function playPlacements(
	mainTables: TableBout[][],
	results: Record<string, string> = {},
	startSize: PlacementRound = 4
): { tables: PlacementTable[]; placed: Map<string, number>; replaced: Set<string> } {
	const tables: PlacementTable[] = [];
	const placed = new Map<string, number>();
	const replaced = new Set<string>();

	const build = (from: number, to: number, entrants: (string | null)[], settled: boolean[]) => {
		const size = to - from + 1;
		const bouts: (TableBout & { bye: boolean })[] = [];
		const winners: (string | null)[] = [];
		const losers: (string | null)[] = [];
		const done: boolean[] = [];

		for (let index = 0; index < size / 2; index++) {
			const a = entrants[index * 2] ?? null;
			const b = entrants[index * 2 + 1] ?? null;
			const aDone = settled[index * 2] ?? false;
			const bDone = settled[index * 2 + 1] ?? false;
			const key = from === 3 && to === 4 ? '3/1' : `p/${from}-${to}/${size}/${index + 1}`;
			const bye = aDone && bDone && (!a || !b);
			const result = results[key];
			const winner = bye ? (a ?? b) : a && b && (result === a || result === b) ? result : null;
			const loser = !bye && winner ? (winner === a ? b : a) : null;
			const boutDone = bye || winner !== null;
			bouts.push({ key, fencers: [a, b], winner, bye });
			winners.push(winner);
			losers.push(loser);
			done.push(boutDone);
		}

		// Omit rounds where every bout is an empty bye (e.g. 7th-8th in a 6-fencer bracket).
		const hasAnyReal = bouts.some((bout) => !bout.bye || bout.fencers.some(Boolean));
		const hasFenceable = bouts.some((bout) => !bout.bye);
		if (hasFenceable || (from === 3 && to === 4 && hasAnyReal)) {
			tables.push({
				id: from === 3 && to === 4 ? '3' : `p-${from}-${to}-${size}`,
				from,
				to,
				size,
				name: placementRoundName(from, to, size),
				bouts: bouts.filter((bout) => !bout.bye || bout.fencers.some(Boolean))
			});
		}

		if (size === 2) {
			if (done[0]) {
				if (winners[0]) placed.set(winners[0], from);
				if (losers[0]) placed.set(losers[0], to);
			}
			return;
		}
		const mid = from + size / 2 - 1;
		build(from, mid, winners, done);
		build(mid + 1, to, losers, done);
	};

	// Process from highest places (3rd-4th) down to lowest (17th-32nd) so display order is intuitive.
	const eligible = mainTables
		.filter((round) => {
			const size = round.length * 2;
			return size >= 4 && size <= startSize;
		})
		.toReversed();

	for (const round of eligible) {
		const size = round.length * 2;
		const losers: (string | null)[] = [];
		const settled: boolean[] = [];
		for (const bout of round) {
			const [a, b] = bout.fencers;
			const bye = !a || !b;
			if (bout.winner) {
				if (bye) {
					losers.push(null);
					settled.push(true);
				} else {
					const loser = bout.winner === a ? b : a;
					losers.push(loser);
					settled.push(true);
					if (loser) replaced.add(loser);
				}
			} else {
				losers.push(null);
				settled.push(false);
			}
		}
		build(size / 2 + 1, size, losers, settled);
	}

	return { tables, placed, replaced };
}
