// A ranking from elsewhere (fency.events' official rankings, the FIE's, fency's ratings): an
// Irish ranking for the Irish fencers at a British event. Matched by name, as the rankings share
// no numbers, and by club where two share a name.
import type { Fencer } from './competition.ts';
import type { Details, Place } from './kept.ts';

/** One line of a ranking. */
export type Standing = { name: string; club: string; rank: number };

/** A name's words, whatever their order, case or accents: "Ó Súilleabháin Áine" is "aine o suilleabhain". */
export const normaliseWords = (text: string) =>
	text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^\p{L}\d]+/u)
		.filter(Boolean)
		.toSorted()
		.join(' ');

/**
 * Indexes a ranking's rows by normalised name words for matching an entry list against it: unique
 * by name, or disambiguated by club where two ranked fencers share a name.
 */
export function indexStandings<T extends Standing>(standings: T[]) {
	const byName = Map.groupBy(standings, (line) => normaliseWords(line.name));
	return (name: string, club: string): { match: T | null; ambiguous: boolean; named: number } => {
		const key = normaliseWords(name);
		const named = key ? (byName.get(key) ?? []) : [];
		if (!named.length) return { match: null, ambiguous: false, named: 0 };
		const clubKey = normaliseWords(club);
		const lines =
			named.length > 1
				? named.filter((line) => clubKey && normaliseWords(line.club) === clubKey)
				: named;
		if (lines.length === 1 && lines[0]) {
			return { match: lines[0], ambiguous: false, named: named.length };
		}
		return {
			match: null,
			ambiguous: lines.length > 1 || (named.length > 1 && !lines.length),
			named: named.length
		};
	};
}

/**
 * Each entered fencer's place in a ranking, as the event's `place` ranking: `changed` are those
 * whose place it sets or changes, as they'd be kept; `unsure` those it has more than once, by
 * name and club alike, for someone to type; `missing` those it hasn't at all, who keep what they
 * have unless `clear`: the place was another ranking's, and isn't theirs any more. `replaced` is
 * how many had a place it took away or changed.
 */
export function fillRanking(entered: Fencer[], standings: Standing[], place: Place, clear = false) {
	const find = indexStandings(standings);
	const changed: [id: string, fencer: Details][] = [];
	const unsure: string[] = [];
	const missing: string[] = [];
	let found = 0;
	let replaced = 0;
	// Check both directions. Even a unique ranking line can match several entrants.
	const matches = entered.map((fencer) => ({
		fencer,
		...find(`${fencer.given} ${fencer.family}`, fencer.club)
	}));
	const claims = Map.groupBy(matches, (row) => row.match);
	for (const { fencer, match, ambiguous, named } of matches) {
		if (ambiguous || (match && (claims.get(match)?.length ?? 0) > 1)) {
			unsure.push(fencer.name);
			continue;
		}
		if (!named) missing.push(fencer.name);
		const rank = match ? match.rank : named || !clear ? undefined : null;
		if (match) found++;
		if (rank === undefined || rank === (fencer[place] ?? null)) continue;
		if (fencer[place] != null) replaced++;
		const { id, name, present, ...details } = fencer;
		changed.push([id, { ...details, [place]: rank ?? (place === 'rank' ? null : undefined) }]);
	}
	return { found, changed, unsure, missing, replaced };
}
