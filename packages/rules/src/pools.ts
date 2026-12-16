// Pools: how many, how big, and who goes in which (FIE o.67, o.68).

import { at, sure } from './sure.ts';

export type Fencer = {
	id: string;
	/** The ranking the seeding came from. Fencers with the same rank (or none) were ordered by lot. */
	rank: number | null;
	/** What a fencer is kept apart by: `{ club: ['Salle Paul'] }`. None, or two clubs, are fine. */
	groups: Record<string, string[]>;
};

/** A move away from the plain serpentine, for the bout committee to see. */
export type Move = { id: string; from: number; to: number };

/** Too many of one group in a pool, which nothing allowed could fix. */
export type Clash = { pool: number; criterion: string; value: string; ids: string[] };

/** Every way to split a field into pools of 3 to 16 whose sizes differ by one at most. */
export function splits(fencers: number): number[][] {
	const options: number[][] = [];
	for (let pools = 1; pools <= fencers / 3; pools++) {
		const small = Math.floor(fencers / pools);
		const extra = fencers % pools;
		if (small + (extra ? 1 : 0) > 16) continue;
		// The bigger pools first, so the top seeds are in them. A default of ours: no rule says.
		options.push(Array.from({ length: pools }, (_, pool) => small + (pool < extra ? 1 : 0)));
	}
	return options;
}

/**
 * FIE Organisation Rules (August 2026), o.67.1, p.23. For a fixed entry count we
 * use the fewest pools that fit. The DT handles roll-call absences and the host
 * federation's optional World Cup or Grand Prix additions (o.67.2) separately.
 */
export function fieSizes(fencers: number): number[] | null {
	if (!Number.isSafeInteger(fencers) || fencers < 6) return null;
	const pools = Math.ceil(fencers / 7);
	// FIE o.67.1: start with six per pool, then give each remaining entrant a seventh slot.
	const sevens = fencers - 6 * pools;
	if (sevens < 0) return null;
	return Array.from({ length: pools }, (_, i) => (i < sevens ? 7 : 6));
}

/** The pool each seed goes to with nobody kept apart: across, then back (o.68.1). */
export function serpentine(sizes: number[]): number[] {
	const slots: number[] = [];
	for (let row = 0; row < Math.max(...sizes); row++) {
		const across = sizes.flatMap((size, pool) => (size > row ? [pool] : []));
		slots.push(...(row % 2 ? across.toReversed() : across));
	}
	return slots;
}

/**
 * Contiguous seed-band slot assignment for Progressive Poules (N pools) and Shark/Minnow (2 pools):
 * Pool 1 receives the top `sizes[0]` seeds, Pool 2 the next `sizes[1]` seeds, and so on.
 */
export function bandedSlots(sizes: number[]): number[] {
	return sizes.flatMap((size, pool) => Array.from({ length: size }, () => pool));
}

/**
 * Puts fencers, given in seeded order, into pools of the given sizes, keeping apart those who
 * share a group, the first criterion mattering most. With `options.banded`, fencers are placed in
 * contiguous strength bands without cross-band swaps (Progressive Poules / Shark-Minnow).
 */
export function compose(
	fencers: Fencer[],
	sizes: number[],
	criteria: string[] = ['club'],
	options?: { banded?: boolean }
) {
	// A stale layout must neither drop entrants in banded pools nor leave the seed-row
	// loop looking for a slot that cannot exist.
	if (
		sizes.some((size) => !Number.isSafeInteger(size) || size <= 0) ||
		sizes.reduce((sum, size) => sum + size, 0) !== fencers.length
	) {
		throw new RangeError('Pool sizes must provide one place per entrant.');
	}
	if (options?.banded) {
		const pools: string[][] = [];
		let cursor = 0;
		for (const size of sizes) {
			pools.push(fencers.slice(cursor, cursor + size).map((fencer) => fencer.id));
			cursor += size;
		}
		return { pools, moves: [] as Move[], clashes: [] as Clash[] };
	}

	const pools: Fencer[][] = sizes.map(() => []);
	const count = (pool: Fencer[], criterion: string, value: string) =>
		pool.filter((fencer) => fencer.groups[criterion]?.includes(value)).length;

	const slots = serpentine(sizes);
	const queue = [...fencers];
	for (const slot of slots) {
		const open = pools.filter((pool, index) => pool.length < at(sizes, index));
		// FIE o.68.2 addresses nationality. Club and division separation, the bounded
		// look-ahead and the repair swaps below are Fency policies.
		// Which criteria this fencer would break here: one of theirs already in this pool, when
		// another pool with room has fewer.
		const breaks = (fencer: Fencer) =>
			criteria.map((criterion) =>
				(fencer.groups[criterion] ?? []).some(
					(value) =>
						count(at(pools, slot), criterion, value) >
						Math.min(...open.map((pool) => count(pool, criterion, value)))
				)
			);
		const waiting = queue
			.slice(0, sizes.length)
			.map((fencer) => ({ fencer, breaks: breaks(fencer) }));
		// The fewest breaks, counting the first criterion first; among equals, the best seed.
		const picked = waiting.reduce((best, next) =>
			String(next.breaks.map(Number)) < String(best.breaks.map(Number)) ? next : best
		).fencer;
		queue.splice(queue.indexOf(picked), 1);
		at(pools, slot).push(picked);
	}

	// What's still over a fair share (a group's fencers divided among the pools, rounded up).
	const clashes = (): Clash[] =>
		criteria.flatMap((criterion) => {
			const values = new Set(fencers.flatMap((fencer) => fencer.groups[criterion] ?? []));
			return [...values].flatMap((value) => {
				const share = Math.ceil(
					fencers.filter((f) => f.groups[criterion]?.includes(value)).length / pools.length
				);
				return pools.flatMap((pool, index) => {
					const ids = pool.filter((f) => f.groups[criterion]?.includes(value)).map((f) => f.id);
					return ids.length > share ? [{ pool: index, criterion, value, ids }] : [];
				});
			});
		});
	const excess = () => {
		const found = clashes();
		return criteria.map(
			(criterion) => found.filter((clash) => clash.criterion === criterion).length
		);
	};

	const swap = (a: Fencer, b: Fencer) => {
		const [poolA, poolB] = [a, b].map((fencer) =>
			sure(pools.find((pool) => pool.includes(fencer)))
		);
		sure(poolA)[sure(poolA).indexOf(a)] = b;
		sure(poolB)[sure(poolB).indexOf(b)] = a;
	};
	// The row of the serpentine each seed falls in: one fencer to each pool that has the room.
	const rows = new Map<Fencer, number>();
	for (let row = 0, seed = 0; seed < fencers.length; row++)
		for (const size of sizes) if (size > row) rows.set(at(fencers, seed++), row);
	for (let improved = true; improved;) {
		improved = false;
		const before = excess();
		const clashing = new Set(clashes().flatMap((clash) => clash.ids));
		search: for (const a of fencers.filter((fencer) => clashing.has(fencer.id))) {
			// The nearest seed first, so nobody moves further than they need.
			const near = (b: Fencer) => Math.abs(fencers.indexOf(b) - fencers.indexOf(a));
			for (const b of fencers.toSorted((x, y) => near(x) - near(y))) {
				// Those drawn by lot change places freely. Otherwise the two are in the same row
				// or the next (a short pool's nearest place to the last row is the row above),
				// and never the first: the pool heads are the top seeds, in order.
				const apart = Math.abs((rows.get(b) ?? 0) - (rows.get(a) ?? 0));
				const heads = rows.get(a) === 0 || rows.get(b) === 0;
				if (
					(b.rank !== a.rank && (apart > 1 || heads)) ||
					pools.some((pool) => pool.includes(a) && pool.includes(b))
				)
					continue;
				swap(a, b);
				const after = excess();
				if (after.every((n, i) => n <= at(before, i)) && after.some((n, i) => n < at(before, i))) {
					improved = true;
					break search;
				}
				swap(b, a);
			}
		}
	}

	const moves: Move[] = fencers.flatMap((fencer, seed) => {
		const to = pools.findIndex((pool) => pool.includes(fencer));
		return to === slots[seed] ? [] : [{ id: fencer.id, from: at(slots, seed), to }];
	});
	// Each pool in seeded order, whatever was swapped.
	const seeded = pools.map((pool) =>
		fencers.filter((fencer) => pool.includes(fencer)).map((f) => f.id)
	);
	return { pools: seeded, moves, clashes: clashes() };
}
