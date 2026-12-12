// A fencer's record at a glance, from their results: the numbers above their table on
// fency.events, and where each place put them in its field, over time, for its chart.

import { slug } from './events.ts';

type Result = {
	starts: string;
	place: number | null;
	of: number;
	competition: string;
	event: string;
	slug: string | null;
};

const ordinalRules = new Intl.PluralRules('en-GB', { type: 'ordinal' });
const SUFFIX: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
/** 1st, 2nd, 3rd, 11th. */
export const nth = (place: number) => `${place}${SUFFIX[ordinalRules.select(place)]}`;

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/**
 * The headline numbers, and each placed result as a point: `x` its day across the span of their
 * results, `y` how far down its field they finished (0 first, 1 last), both 0 to 1. The years
 * are where each begins along `x`, every other one when there are many.
 */
export function recordOf(
	results: Result[],
	ordinal = nth,
	describe = (result: Result, place: string) =>
		`${place} of ${result.of}, ${result.event}, ${result.competition}, ${result.starts}`
) {
	const placed = results.filter(
		(r): r is Result & { place: number } => r.place !== null && r.of > 1
	);
	// Best finish means the lowest placing; a larger field breaks equal placings.
	const best = placed.reduce<(typeof placed)[number] | null>(
		(b, r) => (!b || r.place < b.place || (r.place === b.place && r.of > b.of) ? r : b),
		null
	);
	const first = Math.min(...results.map((r) => day(r.starts)));
	const last = Math.max(...results.map((r) => day(r.starts)));
	const span = last - first || 1;
	const x = (iso: string) => (last === first ? 0.5 : (day(iso) - first) / span);
	const from = new Date(first).getUTCFullYear() + 1;
	const to = new Date(last).getUTCFullYear();
	const every = to - from > 7 ? 2 : 1;
	return {
		results: results.length,
		competitions: new Set(results.map((r) => `${r.starts}/${r.competition}`)).size,
		podiums: placed.filter((r) => r.place <= 3).length,
		wins: placed.filter((r) => r.place === 1).length,
		best: best && { place: ordinal(best.place), at: best.competition, of: best.of },
		points: placed.map((r) => ({
			x: x(r.starts),
			y: (r.place - 1) / (r.of - 1),
			podium: r.place <= 3,
			label: describe(r, ordinal(r.place)),
			href: r.slug ? `/live/${r.slug}/${slug(r.event)}` : undefined
		})),
		years: Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
			.filter((year) => (year - from) % every === 0)
			.map((year) => ({ year, x: x(`${year}-01-01`) }))
	};
}

type Bout = {
	won: boolean | null;
	/** Touches scored, and received. */
	mine: number | null;
	theirs: number | null;
	round: string;
	weapon: string;
};

/**
 * Two fencers' bouts, from one's side, as their head to head: won and lost, touches scored and
 * received, in pools and in tables, by weapon, and how many went to the last touch.
 */
export function headToHead(bouts: Bout[]) {
	const count = (some: Bout[]) => ({
		won: some.filter((b) => b.won === true).length,
		lost: some.filter((b) => b.won === false).length
	});
	const pools = bouts.filter((b) => b.round.startsWith('Pool'));
	return {
		...count(bouts),
		scored: bouts.reduce((n, b) => n + (b.mine ?? 0), 0),
		received: bouts.reduce((n, b) => n + (b.theirs ?? 0), 0),
		pools: count(pools),
		tables: count(bouts.filter((b) => !pools.includes(b))),
		weapons: [...Map.groupBy(bouts, (b) => b.weapon)].map(([weapon, some]) => ({
			weapon,
			...count(some)
		})),
		close: bouts.filter(
			(b) => b.mine !== null && b.theirs !== null && Math.abs(b.mine - b.theirs) === 1
		).length
	};
}

/** A season, as the FIE counts them: 2027 runs from August 2026. */
const seasonOf = (on: string) => Number(on.slice(0, 4)) + (on.slice(5, 7) >= '08' ? 1 : 0);

/**
 * How a fencer fences, from all their bouts: in pools and in tables, each its record and the
 * touches for and against in an average bout, and bouts settled by one touch, won and lost. In
 * all, and each season, the newest first.
 */
export function styleOf(bouts: (Bout & { starts: string })[]) {
	const of = (some: Bout[]) => {
		const scored = some.filter((b) => b.mine !== null && b.theirs !== null);
		const close = scored.filter((b) => Math.abs((b.mine ?? 0) - (b.theirs ?? 0)) === 1);
		const per = (n: number) => (scored.length ? Math.round((n / scored.length) * 10) / 10 : 0);
		return {
			won: some.filter((b) => b.won === true).length,
			lost: some.filter((b) => b.won === false).length,
			scored: per(scored.reduce((n, b) => n + (b.mine ?? 0), 0)),
			received: per(scored.reduce((n, b) => n + (b.theirs ?? 0), 0)),
			closeWon: close.filter((b) => b.won === true).length,
			closeLost: close.filter((b) => b.won === false).length
		};
	};
	const split = (some: Bout[]) => ({
		pools: of(some.filter((b) => b.round.startsWith('Pool'))),
		tables: of(some.filter((b) => !b.round.startsWith('Pool')))
	});
	return {
		...split(bouts),
		seasons: [...Map.groupBy(bouts, (b) => seasonOf(b.starts))]
			.toSorted(([a], [b]) => b - a)
			.map(([season, some]) => ({ season, bouts: some.length, ...split(some) }))
	};
}
