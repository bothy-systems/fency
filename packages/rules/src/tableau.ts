// Direct elimination: the table, its byes, who meets whom as results come in, and final places
// FIE Organisation Rules, August 2026, o.76–82 (see ../docs/fie/README.md).

import { at, sure } from './sure.ts';

/**
 * The seeds of a table, top to bottom: 1 meets the last, and 1 and 2 can only meet in the final
 * (o.76, Annex A Fig. 7a, p. 43). Do not separate compatriots. Keep top-to-bottom order
 * in each quarter or eighth for parallel calls (o.80.1–2). The team T16 in Annex B
 * (Fig. 7b, p. 44) follows the same pattern.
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
	/** A settled bye can have no winner if both seed slots were vacant. */
	bye?: boolean;
	/** A null side is vacant or waiting on a feeder. */
	fencers: [string | null, string | null];
	winner: string | null;
};

/**
 * The tables, from the first down to `stopAt` remaining fencers (1 = final/champion, or a power of
 * two such as 16 or 64 for an incomplete DE), as far as the results decide them. `seeds` are the
 * qualifiers in seeded order; byes go to the top seeds. A result is the winner's id, by bout key.
 * Record the winner separately because a decision by priority leaves the actual tied
 * score intact (Technical t.40.3–4). Callers must verify both opponents after corrections. A winner ID alone cannot detect a
 * changed opponent.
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
	for (; size > stopAt; size /= 2) {
		const prior = tables.at(-1);
		const table: TableBout[] = [];
		for (let index = 0; index < size / 2; index++) {
			const key = `${size}/${index + 1}`;
			const [a, b] = [at(fencers, index * 2), at(fencers, index * 2 + 1)];
			// FIE o.87.3: an absent exempt seed keeps its slot. If the opposing
			// slot is also vacant, carry that absence forward, never a pending result.
			const ready = (side: number) => !prior || prior[side]?.bye || prior[side]?.winner;
			const bye = (!a || !b) && !!ready(index * 2) && !!ready(index * 2 + 1);
			const result = results[key];
			const winner = bye ? (a ?? b) : a && b && (result === a || result === b) ? result : null;
			table.push({ key, fencers: [a, b], winner, ...(bye ? { bye } : {}) });
		}
		tables.push(table);
		fencers = table.map((bout) => bout.winner);
	}
	return tables;
}

/**
 * Places decided so far (o.82): the winner, the loser of the final, the two losers of the
 * semi-finals third equal without a play-off (o.82.2–3). Other losers use the ranking that
 * formed the table after pools (o.82.4.a). Without pools, pass the initial ranking
 * before lots as rankOf (o.82.4.b). A table's losers are placed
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
		// A pending result elsewhere in the tableau can still
		// change the order of this entire block. Shared bronze is already certain.
		if ((size > 4 || stopAt > 1) && table.some((bout) => !bout.winner && !bout.bye)) continue;
		const seeded = losers.toSorted((a, b) => {
			const ra = rankOf?.get(a);
			const rb = rankOf?.get(b);
			if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
			return seeds.indexOf(a) - seeds.indexOf(b);
		});
		const blockTop = table.filter((bout) => !bout.bye || bout.winner).length + 1;
		let groupPlace = blockTop;
		seeded.forEach((id, index) => {
			if (size === 4 && stopAt === 1) {
				// A fully vacant half leaves no opposing finalist.
				placed.set(id, blockTop);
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
 * Who advances out of a DE bracket stopping at `stopAt`, ordered by incoming seed.
 * Formula A stops the preliminary DE at 32 (o.86.3). Those qualifiers enter the
 * main table in pool-index order (o.87.5). Formula B runs to the final (o.93.1).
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
	return {
		winners,
		finished: last.length > 0 && last.every((bout) => bout.bye || bout.winner !== null)
	};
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
 * Individual formulas A and B omit the bronze play-off (o.88, o.94). Senior and junior
 * World Championship teams fence through 16th place (o.98.3, Annex B).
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

	// Keep logged bout keys tied to the original bracket. Vacant branches do
	// not occupy a place in the classification.
	const build = (
		from: number,
		to: number,
		entrants: (string | null)[],
		settled: boolean[],
		firstPlace: number
	) => {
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
				name: placementRoundName(firstPlace, firstPlace + size - 1, size),
				bouts: bouts.filter((bout) => !bout.bye || bout.fencers.some(Boolean))
			});
		}

		if (size === 2) {
			if (done[0]) {
				if (winners[0]) placed.set(winners[0], firstPlace);
				if (losers[0]) placed.set(losers[0], firstPlace + 1);
			}
			return;
		}
		const mid = from + size / 2 - 1;
		build(from, mid, winners, done, firstPlace);
		build(
			mid + 1,
			to,
			losers,
			done,
			firstPlace + winners.filter((winner, i) => winner || !done[i]).length
		);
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
				settled.push(!!bout.bye);
			}
		}
		build(
			size / 2 + 1,
			size,
			losers,
			settled,
			round.filter((bout) => !bout.bye || bout.winner).length + 1
		);
	}

	return { tables, placed, replaced };
}

/**
 * FIE Technical Rules (August 2026), t.124.1.b and t.124.2.b. At equal scores the
 * original draw decides, even when pool results reversed the tableau order.
 * https://static.fie.org/uploads/40/204126-Technical%20rules%20August%202026%20ang.pdf
 */
export function initialPair(
	seeds: ReadonlyMap<string, number>,
	first: string,
	second: string
): [number, number] | null {
	const a = seeds.get(first);
	const b = seeds.get(second);
	return a !== undefined && b !== undefined && a !== b ? [a, b] : null;
}

/** Returns 0 if the first side holds P-black tie-break advantage, 1 if the second does, or null. */
export function pBlackSide(pair: [number, number] | null): 0 | 1 | null {
	return pair === null ? null : pair[0] < pair[1] ? 0 : 1;
}

/**
 * FIE t.124.1.b (August/December 2026) pool bout P-black tie-break advantage.
 * Uses distinct entry rankings ahead of initial event seeds (falling back to the round's drawn
 * seeds when `entrySeeds` is omitted), matching the referee scorer and DE bracket.
 */
export function poolPBlackSide(
	first: { id?: string; rank: number | null; seed: number },
	second: { id?: string; rank: number | null; seed: number },
	poolPCards = true,
	entrySeeds?: ReadonlyMap<string, number>
): 0 | 1 | null {
	if (!poolPCards) return null;
	if (first.rank !== null && second.rank !== null && first.rank !== second.rank) {
		return pBlackSide([first.rank, second.rank]);
	}
	const seedPair =
		entrySeeds && first.id && second.id ? initialPair(entrySeeds, first.id, second.id) : null;
	const pair: [number, number] = seedPair ?? [first.seed, second.seed];
	return pair[0] === pair[1] ? null : pBlackSide(pair);
}

export type BracketRoundDescriptor = {
	section?: 'main' | 'repechage' | 'final' | 'placement';
	placement?: { from: number; to: number };
	boutCount: number;
};

export type BracketRoundAnnotation = {
	group: string;
	chain: number;
	connectsFromPrev: boolean;
	connectsToNext: boolean;
	dividerBefore: boolean;
};

export type RoundSelection =
	| { kind: 'default' }
	| { kind: 'all' }
	| { kind: 'single'; from: number; to: number }
	| { kind: 'range'; from: number; to: number };

/** Groups rounds into top-level tableau parts (main, repêchage, final, 3rd–4th, 5th–8th, 9th–16th, ...). */
export function tableauSectionGroup(round: BracketRoundDescriptor): string {
	const section = round.section ?? 'main';
	if (section !== 'placement' || !round.placement) return section;
	const blockSize = 2 ** Math.ceil(Math.log2(Math.max(2, round.placement.to)));
	const blockFrom = blockSize / 2 + 1;
	return `placement-${blockFrom}-${blockSize}`;
}

/** True when `prev` feeds 2-into-1 directly into `next` within the same connected bracket progression. */
export function roundsConnect(
	prev: BracketRoundDescriptor | undefined,
	next: BracketRoundDescriptor | undefined
): boolean {
	if (!prev || !next) return false;
	const prevSection = prev.section ?? 'main';
	const nextSection = next.section ?? 'main';
	if (prevSection !== nextSection) return false;
	if (tableauSectionGroup(prev) !== tableauSectionGroup(next)) return false;
	if (next.boutCount < 1 || prev.boutCount !== next.boutCount * 2) return false;
	if (prevSection === 'placement') {
		if (!prev.placement || !next.placement) return false;
		return next.placement.from === prev.placement.from;
	}
	return true;
}

/** Annotates every display round with its top-level section group, connected chain ID, connectors, and dividers. */
export function annotateBracketRounds(
	rounds: readonly BracketRoundDescriptor[]
): BracketRoundAnnotation[] {
	const out: BracketRoundAnnotation[] = [];
	let chain = 0;
	for (let i = 0; i < rounds.length; i++) {
		const cur = at(rounds, i);
		const prev = i > 0 ? at(rounds, i - 1) : undefined;
		const next = i + 1 < rounds.length ? at(rounds, i + 1) : undefined;
		const group = tableauSectionGroup(cur);
		const connectsFromPrev = roundsConnect(prev, cur);
		const connectsToNext = roundsConnect(cur, next);
		if (i > 0 && !connectsFromPrev) chain++;
		out.push({
			group,
			chain,
			connectsFromPrev,
			connectsToNext,
			dividerBefore: i > 0 && tableauSectionGroup(sure(prev)) !== group
		});
	}
	return out;
}

/** Parses `?round=` values: single index (`"2"`) or two-round range (`"1..3"` / `"3..1"`) within one chain. */
export function parseRoundSelection(
	raw: string | null | undefined,
	count: number,
	annotations: readonly BracketRoundAnnotation[]
): { kind: 'single' | 'range'; from: number; to: number } | null {
	if (!raw || count <= 0) return null;
	const trimmed = raw.trim();
	if (/^\d+$/.test(trimmed)) {
		const index = Number(trimmed);
		return index >= 0 && index < count ? { kind: 'single', from: index, to: index } : null;
	}
	const rangeMatch = /^(\d+)\.\.(\d+)$/.exec(trimmed);
	if (!rangeMatch) return null;
	const a = Number(rangeMatch[1]);
	const b = Number(rangeMatch[2]);
	if (a < 0 || b < 0 || a >= count || b >= count) return null;
	if (a === b) return { kind: 'single', from: a, to: a };
	const from = Math.min(a, b);
	const to = Math.max(a, b);
	const chainA = annotations[from]?.chain;
	const chainB = annotations[to]?.chain;
	if (chainA !== undefined && chainA === chainB) {
		return { kind: 'range', from, to };
	}
	return { kind: 'single', from: b, to: b };
}

/** Default "Final rounds" indices: last 3 rounds of the primary tree (final or main) plus 3rd place if present. */
export function defaultFinalRoundIndices(
	rounds: readonly BracketRoundDescriptor[],
	annotations: readonly BracketRoundAnnotation[]
): number[] {
	if (!rounds.length) return [];
	const hasFinal = annotations.some((a) => a.group === 'final');
	const primaryGroup = hasFinal ? 'final' : 'main';
	const primary = annotations
		.map((a, index) => (a.group === primaryGroup ? index : -1))
		.filter((index) => index >= 0);
	const bronze = annotations
		.map((a, index) => (a.group === 'placement-3-4' ? index : -1))
		.filter((index) => index >= 0);
	if (primary.length) return [...primary.slice(-3), ...bronze];
	return rounds.map((_, index) => index).slice(-3);
}

/** Groups visible round indices into contiguous connected bracket trees with section divider markers. */
export function bracketTrees(
	shownIndices: readonly number[],
	annotations: readonly BracketRoundAnnotation[]
): { indices: number[]; dividerBefore: boolean }[] {
	const trees: { indices: number[]; dividerBefore: boolean }[] = [];
	for (let k = 0; k < shownIndices.length; k++) {
		const index = at(shownIndices, k);
		const prevIndex = k > 0 ? at(shownIndices, k - 1) : -1;
		const cur = annotations[index];
		const prev = prevIndex >= 0 ? annotations[prevIndex] : undefined;
		const connected =
			k > 0 &&
			index === prevIndex + 1 &&
			Boolean(cur?.connectsFromPrev) &&
			prev?.chain === cur?.chain;
		if (connected && trees.length) {
			sure(trees.at(-1)).indices.push(index);
		} else {
			trees.push({
				indices: [index],
				dividerBefore: k > 0 && Boolean(prev && cur && prev.group !== cur.group)
			});
		}
	}
	return trees;
}
