// What a competition's log says about one event: who's entered, who's here, and the pools. The
// log (./log.ts) holds settings by key; this is which keys, and what they add up to.
//
//   event/<event>/fencer/<fencer>    { given, family, club, nation, licence, rank, second… }, or null once
//                                    removed. Fencers entered before those fields have { name }.
//   event/<event>/present/<fencer>   true once checked in
//   event/<event>/rounds             the event's rounds in order (see Round): pools, cuts and a
//                                    direct elimination. Events from before it have `format`
//                                    { pools, de } and `targets` { pool, de, rounds } instead
//   event/<event>/rankings           which rankings seed it, in order: `rank` is the first's
//   event/<event>/pools              { id, sizes, order }: the seeding the pools were drawn from
//   event/<event>/pools/<round>      the same for a later round, with { after }: the
//                                    draw of the round before, whose ranking seeded it
//   event/<event>/bout/<draw>/<a>:<b>  { hits, winner } between two fencers of that draw's pools
//   event/<event>/out/<draw>/<fencer>  'withdrew' or 'excluded', once out of their pool
//   event/<event>/move/<draw>/<fencer> { pool, reason }: put in another pool by hand, and why
//   event/<event>/late/<draw>/<fencer> { pool }: added to a pool after the draw, having arrived late
//   event/<event>/tableau              { id, pools, seeds }: who went through, in seeded order
//   event/<event>/de/<tableau>/<bout>  { fencers, hits, winner, out } for a bout of that tableau
//   event/<event>/where/<bouts>        { piste, referee } for a pool or an elimination bout
//   event/<event>/card/<card>          { fencer, colour, at, by }: a yellow, red or black card,
//                                      where it was given and who gave it; null once taken back.
//                                      `offPiste` for t.168, with `person` if they aren't entered
//
// Each kind's shape, and the reader every value goes through, is in ./kept.ts: nothing here trusts
// what the log holds, and `put` there is how a value is written.
//
// One key per fencer and per bout, so two laptops entering different fencers, or scoring
// different bouts, never clash. A bout's score belongs to its draw: draw again and it starts clean.
import { advanceCorrections, initialCorrections, drawStatus } from './corrections.ts';
import { canonicalJson } from './backup.ts';
import { international, internationalIndividual } from './entry-defaults.ts';
import { federationSnapshot, licenceOf, membershipMatch } from './events.ts';
import {
	barrageNeeded,
	compose,
	isPlacementRound,
	isRepechageFrom,
	places,
	play,
	playPlacements,
	playRepechage,
	promoted,
	qualifiers,
	rank,
	sheet,
	type Bout,
	type PlacementRound,
	type RepechageFrom
} from './index.ts';
import {
	get,
	keyOf,
	kindOf,
	names,
	PLACES,
	put,
	readAs,
	type Regulations,
	type DrawBasis,
	type Details,
	type EntryGender,
	type Place,
	type Kept,
	type Out,
	type Round,
	type SeedingConfig,
	type SourceSlice,
	type State
} from './kept.ts';
import { at, sure } from './sure.ts';
import { advanceStage, type StagePhase } from './progression.ts';
import { classification } from './reclassify.ts';
export { classification, type Decision } from './reclassify.ts';
import { compareClassification, normalizeClassification, parseClassification } from './usfa.ts';

export {
	barrageNeeded,
	isPlacementRound,
	isRepechageFrom,
	PLACEMENT_ROUNDS,
	REPECHAGE_FROM,
	type PlacementRound,
	type RepechageFrom
} from './index.ts';
export {
	COLOURS,
	get,
	names,
	PLACES,
	put,
	readAs,
	type AssistantReferee,
	type AssistantRole,
	type Regulations,
	type DrawBasis,
	type Details,
	type EntryGender,
	type CompetitionSource,
	type Out,
	type Place,
	type Round,
	type SeedingConfig,
	type SeedingOrder,
	type SourceSlice,
	type TableauSwap
} from './kept.ts';

/** `name` is the two names together, as the screens and the paper show a fencer. */
export type Fencer = Details & { id: string; name: string; present: boolean };

type Side = 'right' | 'left';

/**
 * A score is its hits and its winner for two fencers in a stated order, the winner 0 for the
 * first of them. Three orders are in use: the log keeps a pool bout by its fencers' ids (kept.ts);
 * the sheet names them first and second, the first on the referee's right, and the tableau top
 * and bottom; and a referee's phone shows whoever is on their left first. A score goes from one
 * order to another here and nowhere else.
 */
const turned = (hits: [number, number]): [number, number] => [hits[1], hits[0]];
/** The same score for the same two fencers, named the other way round. */
export function mirrored(of: { hits: [number, number]; winner: 0 | 1 }): {
	hits: [number, number];
	winner: 0 | 1;
};
export function mirrored(of: { hits: [number, number] | null; winner: 0 | 1 }): {
	hits: [number, number] | null;
	winner: 0 | 1;
};
export function mirrored(of: { hits: [number, number] | null; winner: 0 | 1 }) {
	const winner: 0 | 1 = of.winner === 0 ? 1 : 0;
	return { hits: of.hits && turned(of.hits), winner };
}

/** Where each kind of key sits (kept.ts), for finding one. To write one, `put`. */
export const keys = {
	fencer: (event: string, fencer: string) => keyOf('fencer', event, fencer),
	present: (event: string, fencer: string) => keyOf('present', event, fencer),
	format: (event: string) => keyOf('format', event),
	rounds: (event: string) => keyOf('rounds', event),
	seeding: (event: string) => keyOf('seeding', event),
	pools: (event: string, round = 1) => keyOf('pools', event, round),
	bout: (event: string, draw: string, a: string, b: string) => keyOf('bout', event, draw, a, b),
	move: (event: string, draw: string, fencer: string) => keyOf('move', event, draw, fencer),
	late: (event: string, draw: string, fencer: string) => keyOf('late', event, draw, fencer),
	out: (event: string, draw: string, fencer: string) => keyOf('out', event, draw, fencer),
	tableau: (event: string, round = 1) => keyOf('tableau', event, round),
	swap: (event: string, seeding: string) => keyOf('swap', event, seeding),
	de: (event: string, seeding: string, bout: string) => keyOf('de', event, seeding, bout),
	targets: (event: string) => keyOf('targets', event),
	card: (event: string, card: string) => keyOf('card', event, card),
	/** `bouts` names a pool (`pool/<draw>/<number>`) or an elimination bout (`de/<tableau>/<bout>`). */
	where: (event: string, bouts: string) => keyOf('where', event, bouts),
	source: (event: string) => keyOf('source', event)
};

// A given name all in small letters or all in capitals (as some federations send them) has a
// capital to each part, Jean-Pierre and D'Arcy too; one in mixed case (McDonald) is left as it is.
const capital = (word: string) =>
	word === word.toLowerCase() || (word === word.toUpperCase() && /\p{L}{2}/u.test(word))
		? word
				.toLowerCase()
				.replaceAll(
					/(^|[-'’])(\p{L})/gu,
					(_, before: string, letter: string) => before + letter.toUpperCase()
				)
		: word;
/** A name's words, leaving out any that's only punctuation (a source's stray colon). */
const words = (name: string) => name.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
/**
 * A name as a results sheet prints it, however it was typed: "miles angelo" and "AHMED ELKADY"
 * are Miles ANGELO and Ahmed ELKADY. One word is left as one name. Every screen writes it so.
 */
export const written = (fencer: { given: string; family: string }) => {
	const given = words(fencer.given);
	const family = words(fencer.family).join(' ');
	return given.length
		? `${given.map(capital).join(' ')} ${family.toUpperCase()}`.trim()
		: family === family.toLowerCase()
			? capital(family)
			: family;
};

/** The event's entrants (fencers, or teams when the event holds team entries), sorted by name. */
export function fencers(state: State, event: string): Fencer[] {
	const prefix = keys.fencer(event, '');
	const list: Fencer[] = [];
	for (const key of state.keys()) {
		if (!key.startsWith(prefix)) continue;
		const id = key.slice(prefix.length);
		const fencer = get(state, 'fencer', event, id);
		if (!fencer) continue;
		list.push({
			id,
			...fencer,
			name: written(fencer),
			present: get(state, 'present', event, id) === true
		});
	}
	if (!list.length) {
		const teamPrefix = keyOf('team', event, '');
		for (const key of state.keys()) {
			if (!key.startsWith(teamPrefix)) continue;
			const id = key.slice(teamPrefix.length);
			const team = get(state, 'team', event, id);
			if (!team) continue;
			list.push({
				id,
				given: '',
				family: team.name,
				name: team.name,
				club: team.club,
				nation: team.nation,
				licence: '',
				rank: team.rank,
				...(team.second && { second: team.second }),
				...(team.third && { third: team.third }),
				...(team.fourth && { fourth: team.fourth }),
				...(team.fifth && { fifth: team.fifth }),
				...(team.hidden && { hidden: true }),
				present: get(state, 'present', event, id) === true
			});
		}
	}
	// By family name, as a check-in desk looks people up, whatever capitals it was typed in.
	const by = (fencer: Fencer) => `${fencer.family} ${fencer.given}`;
	return list.toSorted(
		(a, b) =>
			by(a).localeCompare(by(b), undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)
	);
}

const plainly = (set: unknown) =>
	set === null ? 'none' : typeof set === 'object' ? JSON.stringify(set) : String(set);

/**
 * A key of the event in words, for the question asked when two laptops set it apart: what it is
 * (`what`), and what one of the values set for it says (`says`). Fencers are named as they stand
 * now; a bout in the pools is kept by its two fencers' ids in order, a tableau bout top then
 * bottom.
 */
export function explain(state: State, event: string, key: string) {
	const named = new Map(fencers(state, event).map((fencer) => [fencer.id, fencer.name]));
	const who = (id: string) => named.get(id) ?? 'a fencer since removed';
	const { kind = '', rest = [] } = kindOf(key) ?? {};
	const last = rest.at(-1) ?? '';
	const scored = (
		pair: [string, string],
		result: { hits: [number, number] | null; winner: 0 | 1 }
	) =>
		result.hits
			? `${who(pair[0])} ${result.hits[0]}–${result.hits[1]} ${who(pair[1])}, won by ${who(pair[result.winner])}`
			: `no bout: ${who(pair[result.winner])} goes through`;
	/** What one of the values set for the key says, read as its kind: `none` for nothing kept. */
	const says =
		<K extends Parameters<typeof keyOf>[0]>(_: K, said: (set: Kept<K>) => string, none: string) =>
		(set: unknown) => {
			// The key is of kind K (the switch below hands each `says` its own), which the compiler
			// can't follow from a string: readAs has checked the value against that kind's shape.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			const read = readAs(key, set) as Kept<K> | null | undefined;
			return read === null || read === undefined ? none : said(read);
		};
	switch (kind) {
		case 'fencer':
			return {
				what: `the details of ${who(last)}`,
				says: says(
					kind,
					(set) =>
						[
							[set.given, set.family].filter(Boolean).join(' '),
							set.club,
							set.nation,
							set.licence,
							set.dob,
							set.rank && `ranked ${set.rank}`
						]
							.filter(Boolean)
							.join(', '),
					'removed'
				)
			};
		case 'present':
			return {
				what: `whether ${who(last)} is here`,
				says: says(kind, (set) => (set ? 'here' : 'not here'), 'not here')
			};
		case 'entryReview': {
			const entry = rest[0] ?? '';
			const person = get(state, 'member', event, entry, last);
			return {
				what: 'entry review for ' + (person ? written(person) + ' · ' : '') + who(entry),
				says: says(kind, (r) => r.by + ' · ' + new Date(r.at).toLocaleString(), 'review pending')
			};
		}
		case 'incident':
			for (const memberKey of state.keys()) {
				if (!memberKey.startsWith(`event/${event}/member/`)) continue;
				const [, , , team, member] = memberKey.split('/');
				if (!team || !member) continue;
				const details = get(state, 'member', event, team, member);
				if (details)
					named.set(JSON.stringify([team, member]), written(details) + ' · ' + who(team));
			}
			return {
				what: 'an official decision',
				says: says(
					kind,
					(r) =>
						[
							who(r.fencer),
							r.by,
							r.at,
							r.kind,
							new Date(r.started).toLocaleString(),
							r.end && r.end.outcome,
							r.end && new Date(r.end.at).toLocaleString(),
							r.end && (r.end.at - r.started) / 1000 + ' s',
							r.voided !== undefined && 'void · ' + new Date(r.voided).toLocaleString()
						]
							.filter(Boolean)
							.join(' · '),
					'no decision'
				)
			};
		case 'out':
			return {
				what: `whether ${who(last)} is out of their pool`,
				says: says(kind, (set) => set, 'fencing')
			};
		case 'bout': {
			const [a = '', b = ''] = last.split(':');
			return {
				what: `the pool bout between ${who(a)} and ${who(b)}`,
				says: says(kind, (set) => scored([a, b], set), 'no score')
			};
		}
		case 'de':
			return {
				what: 'a bout of the tableau',
				says: says(kind, (set) => scored(set.fencers, set), 'no score')
			};
		case 'where':
			return {
				what: `the piste and referee of a ${
					rest[0] === 'pool'
						? rest.length >= 4
							? `pool (pool ${rest[2]}, piste ${last})`
							: `pool (pool ${last})`
						: 'tableau bout'
				}`,
				says: says(
					kind,
					({ piste, referee, time, date }) =>
						[
							piste && `piste ${piste}`,
							referee && `referee ${referee}`,
							time && `at ${time}`,
							date && `on ${date}`
						]
							.filter(Boolean)
							.join(', ') || 'neither',
					'neither'
				)
			};
		case 'pools':
			return {
				what: 'the draw of the pools',
				says: says(kind, (set) => `made for ${set.order.length} fencers`, 'thrown away')
			};
		case 'tableau':
			return {
				what: 'the tableau',
				says: says(kind, (set) => `made for ${set.seeds.length} fencers`, 'thrown away')
			};
		case 'team':
			return {
				what: `the details of team ${last}`,
				says: says(
					kind,
					(set) =>
						[set.name, set.club, set.nation, set.rank && `ranked ${set.rank}`]
							.filter(Boolean)
							.join(', '),
					'removed'
				)
			};
		case 'member':
			return {
				what: `a team roster member (${rest.join('/')})`,
				says: says(
					kind,
					(set) =>
						[[set.given, set.family].filter(Boolean).join(' '), set.club, set.nation]
							.filter(Boolean)
							.join(', '),
					'removed'
				)
			};
		case 'lineup':
			return {
				what: `the team lineup for side ${Number(last) + 1}`,
				says: says(
					kind,
					(set) =>
						`${set.starters.join(', ')}${set.reserve ? ` (R: ${set.reserve})` : ''}${set.locked ? ' [locked]' : ''}`,
					'cleared'
				)
			};
		case 'leg':
			return {
				what: `relay leg ${last}`,
				says: says(
					kind,
					(set) => `${set.cumulative[0]}–${set.cumulative[1]} (${set.endedBy})`,
					'no score'
				)
			};
		case 'boutLeg':
			return {
				what: `team bout ${last}`,
				says: says(
					kind,
					(set) => `${set.hits[0]}–${set.hits[1]} (side ${set.winner + 1})`,
					'no score'
				)
			};
		case 'matchMeta':
			return {
				what: `match settings for ${last}`,
				says: says(
					kind,
					(set) =>
						`1-2-3: side ${set.slots123 + 1}, P-black advantage: ${set.pBlackAdvantage === null ? 'unassigned' : 'side ' + (set.pBlackAdvantage + 1)}`,
					'cleared'
				)
			};
		case 'fixture':
			return {
				what: `fixture ${last}`,
				says: says(kind, (set) => `${set.home} vs ${set.away} (${set.kind})`, 'removed')
			};
		case 'approval':
			return {
				what: `captain sheet approval for side ${Number(last) + 1}`,
				says: says(
					kind,
					(set) =>
						`approved by ${set.approvedByName}${set.disputeNote ? ` (dispute: ${set.disputeNote})` : ''}`,
					'cleared'
				)
			};
		default:
			return { what: `a setting (${kind})`, says: plainly };
	}
}

/** Keys of this event that laptops set apart, with each value, for someone to pick from. */
export const conflicts = (state: State, event: string) =>
	[...state].filter(([key, entries]) => key.startsWith(`event/${event}/`) && entries.length > 1);

type Seedable = Partial<Pick<Fencer, Place | 'rating' | 'dob'>>;

const comparePlaces = (a: Seedable, b: Seedable): number => {
	for (const place of PLACES) {
		const diff = (a[place] || Infinity) - (b[place] || Infinity);
		if (diff) return diff;
	}
	return 0;
};

const dobKey = (dob?: string): number => {
	const raw = dob?.trim() ?? '';
	if (!raw) return Infinity;
	const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(raw);
	if (iso) return Number(iso[1]) * 10_000 + Number(iso[2]) * 100 + Number(iso[3]);
	const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(raw);
	if (dmy) return Number(dmy[3]) * 10_000 + Number(dmy[2]) * 100 + Number(dmy[1]);
	const year = /\b((?:19|20)\d{2})\b/.exec(raw);
	return year ? Number(year[1]) * 10_000 : Infinity;
};

const compareAge = (a: Seedable, b: Seedable) => dobKey(a.dob) - dobKey(b.dob);

/** o.118.2: the youngest first. A missing date of birth goes last. */
const compareYouth = (a: Seedable, b: Seedable) => {
	const [x, y] = [dobKey(a.dob), dobKey(b.dob)];
	return x === y ? 0 : x === Infinity ? 1 : y === Infinity ? -1 : y - x;
};

const hasPlace = (fencer: Seedable) => PLACES.some((place) => Boolean(fencer[place]));

/**
 * Compares two fencers according to the event's seeding strategy (default: national rankings
 * first, then national classification/rating, unranked last). Returns 0 when tied (separated by
 * lot at draw time).
 */
export function compareRank(a: Seedable, b: Seedable, config?: SeedingConfig): number {
	const order = config?.order ?? 'rank-first';
	switch (order) {
		case 'rating-first':
			return compareClassification(a.rating, b.rating) || comparePlaces(a, b);
		case 'rating-only':
			return compareClassification(a.rating, b.rating);
		case 'rank-age':
			return comparePlaces(a, b) || compareClassification(a.rating, b.rating) || compareAge(a, b);
		case 'rating-age':
			return compareClassification(a.rating, b.rating) || compareAge(a, b) || comparePlaces(a, b);
		case 'rank-youngest':
			return comparePlaces(a, b) || compareYouth(a, b);
		case 'rank-first':
		default:
			return comparePlaces(a, b) || compareClassification(a.rating, b.rating);
	}
}

/** Whether a fencer has a deterministic seeding criterion under the given seeding config. */
export const isRanked = (fencer: Seedable, config?: SeedingConfig) => {
	const order = config?.order ?? 'rank-first';
	if (order === 'rating-only') {
		return (
			parseClassification(fencer.rating) !== null || (Boolean(config?.protect) && hasPlace(fencer))
		);
	}
	if (order === 'rank-youngest') return hasPlace(fencer) || dobKey(fencer.dob) !== Infinity;
	if (order === 'rank-age' || order === 'rating-age') {
		return (
			hasPlace(fencer) ||
			parseClassification(fencer.rating) !== null ||
			dobKey(fencer.dob) !== Infinity
		);
	}
	return hasPlace(fencer) || parseClassification(fencer.rating) !== null;
};

/**
 * Splits a list into its USA-style protected ranked band (top `protect` ranked fencers plus any
 * tied on rank with the cutoff) and the remaining unprotected fencers.
 */
function splitProtected<T extends Pick<Fencer, 'id'> & Seedable>(
	list: T[],
	protect?: number
): { protectedBand: T[]; rest: T[] } {
	if (!protect || protect <= 0) return { protectedBand: [], rest: list };
	const ranked = list.filter(hasPlace).toSorted(comparePlaces);
	if (!ranked.length) return { protectedBand: [], rest: list };
	const cutoff = ranked[Math.min(protect, ranked.length) - 1];
	const protectedBand = cutoff
		? ranked.filter((fencer, index) => index < protect || comparePlaces(fencer, cutoff) === 0)
		: [];
	const protectedIds = new Set(protectedBand.map((fencer) => fencer.id));
	return {
		protectedBand,
		rest: list.filter((fencer) => !protectedIds.has(fencer.id))
	};
}

/**
 * Expected pre-pool seeds from source order (for derived events), optional protected top-N
 * rankings, and the configured seeding order: fencers from a source event stage take seeds 1..k,
 * followed by protected ranked fencers, then remaining ranked/rated fencers (ties share a seed).
 */
export function preSeeds(
	list: (Pick<Fencer, 'id'> & Seedable)[],
	sourceOrder: string[] = [],
	config?: SeedingConfig
): Map<string, number> {
	const out = new Map<string, number>();
	const presentIds = new Set(list.map((fencer) => fencer.id));
	let nextSeed = 1;
	for (const id of sourceOrder) {
		if (presentIds.has(id) && !out.has(id)) out.set(id, nextSeed++);
	}
	const unplaced = list.filter((fencer) => !out.has(fencer.id));
	const { protectedBand, rest } = splitProtected(unplaced, config?.protect);

	const assignGroup = (
		group: (Pick<Fencer, 'id'> & Seedable)[],
		cmp: (a: Seedable, b: Seedable) => number
	) => {
		const offset = nextSeed - 1;
		let seedNumber = offset;
		group.forEach((fencer, index) => {
			const above = group[index - 1];
			if (!above || cmp(above, fencer) !== 0) seedNumber = offset + index + 1;
			out.set(fencer.id, seedNumber);
		});
		nextSeed = offset + group.length + 1;
	};

	if (protectedBand.length) assignGroup(protectedBand, comparePlaces);
	const remaining = rest
		.filter((fencer) => isRanked(fencer, config))
		.toSorted((a, b) => compareRank(a, b, config));
	if (remaining.length) assignGroup(remaining, (a, b) => compareRank(a, b, config));
	return out;
}

/**
 * The seeding of those present: if seeded from a source event stage (`sourceOrder`), those
 * fencers come first in that exact order, followed by any protected ranked band, then all others
 * sorted by the event's seeding strategy and lot (FIE o.68.1).
 */
export function seed(
	present: (Pick<Fencer, 'id'> & Seedable)[],
	random: () => number = Math.random,
	sourceOrder: string[] = [],
	config?: SeedingConfig
): string[] {
	const byId = new Map(present.map((fencer) => [fencer.id, fencer]));
	const ordered: string[] = [];
	const seen = new Set<string>();
	for (const id of sourceOrder) {
		if (byId.has(id) && !seen.has(id)) {
			ordered.push(id);
			seen.add(id);
		}
	}
	const unplaced = present.filter((fencer) => !seen.has(fencer.id));
	const lots = new Map(unplaced.map((fencer) => [fencer.id, random()]));
	const { protectedBand, rest } = splitProtected(unplaced, config?.protect);
	return [
		...ordered,
		...protectedBand
			.toSorted((a, b) => comparePlaces(a, b) || sure(lots.get(a.id)) - sure(lots.get(b.id)))
			.map((fencer) => fencer.id),
		...rest
			.toSorted((a, b) => compareRank(a, b, config) || sure(lots.get(a.id)) - sure(lots.get(b.id)))
			.map((fencer) => fencer.id)
	];
}

/**
 * A referee's name as it may leave the organiser's pages, on paper, in a file or published. One
 * who hasn't signed in is known only by their email address, which never does.
 */
export const printed = (referee: string) => (referee.includes('@') ? '' : referee);

/** `official` is the account of a referee of the competition, where `referee` names one. */
export type Where = Required<Pick<Kept<'where'>, 'piste' | 'referee'>> &
	Pick<
		Kept<'where'>,
		'official' | 'time' | 'date' | 'assistants' | 'reported' | 'durationMinutes' | 'restMinutes'
	>;
const whereOf = (state: State, event: string, bouts: string): Where => ({
	piste: '',
	referee: '',
	...get(state, 'where', event, bouts)
});

/** The most rounds of pools an event can have: more than any format asks for. */
export const POOL_ROUNDS = 6;
/** The most playable stages (pools + direct elimination rounds) an event can have. */
export const MAX_STAGES = 8;
/** Valid qualifier targets for an incomplete DE round (powers of two). */
export const DE_TARGETS = [2, 4, 8, 16, 32, 64, 128] as const;
const isDeTarget = (value: number | undefined): value is (typeof DE_TARGETS)[number] =>
	value !== undefined && (DE_TARGETS as readonly number[]).includes(value);

/**
 * A list of rounds as an event can be run: up to eight playable stages (up to six pool rounds),
 * a cut only straight after pools and before something, a complete DE only last, and at most one
 * stage after the first with exempt fencers joining. Anything else is dropped, and nothing at all
 * is pools then a direct elimination.
 */
export function runnable(list: Round[]): Round[] {
	const kept: Round[] = [];
	let stageCount = 0;
	let poolCount = 0;
	let hasExempt = false;
	for (const round of list) {
		const last = kept.at(-1);
		if (round.kind === 'cut') {
			// Older editors kept a hidden exact-cut barrage after selecting All.
			if (last?.kind === 'pools')
				kept.push(round.keep === null && round.barrage ? { ...round, barrage: undefined } : round);
			continue;
		}
		if (stageCount >= MAX_STAGES) continue;
		const exempt =
			stageCount > 0 && !hasExempt && round.exempt && round.exempt > 0 ? round.exempt : undefined;
		if (round.kind === 'pools') {
			if (poolCount >= POOL_ROUNDS) continue;
			kept.push({
				kind: 'pools',
				hits: round.hits,
				...(round.alone && { alone: true }),
				...(exempt && { exempt }),
				...(round.wheelchair && { wheelchair: true }),
				...(round.banded && { banded: true })
			});
			stageCount++;
			poolCount++;
			if (exempt) hasExempt = true;
			continue;
		}
		const to = isDeTarget(round.to) ? round.to : undefined;
		const bypass = to && round.bypass && round.bypass > 0 ? round.bypass : undefined;
		const fieBands = round.fieBands ? true : undefined;
		const repechage =
			isRepechageFrom(round.repechage) && (!to || to === 8 || (round.repechage === 64 && to === 32))
				? round.repechage
				: undefined;
		const rawPlacement = !to && isPlacementRound(round.placement) ? round.placement : undefined;
		const placement =
			rawPlacement && repechage && rawPlacement > 8 ? (8 as PlacementRound) : rawPlacement;
		const third = to ? false : placement ? placement >= 4 : round.third;
		kept.push({
			kind: 'de',
			hits: round.hits,
			third,
			...(placement && { placement }),
			...(repechage && { repechage }),
			...(exempt && { exempt }),
			...(to && { to }),
			...(bypass && { bypass }),
			...(fieBands && { fieBands }),
			...(round.judgesFrom !== undefined && { judgesFrom: round.judgesFrom }),
			...(round.quarterNeutral && { quarterNeutral: true }),
			...(round.minimumRest && { minimumRest: round.minimumRest }),
			...(round.videoFrom && { videoFrom: round.videoFrom }),
			...(round.callRoomFrom && { callRoomFrom: round.callRoomFrom }),
			...(round.callRoomFrom && round.callRoomMinutes && { callRoomMinutes: round.callRoomMinutes })
		});
		stageCount++;
		if (exempt) hasExempt = true;
		if (!to) break;
	}
	if (kept.at(-1)?.kind === 'cut') kept.pop();
	return kept.length
		? kept
		: [
				{ kind: 'pools', hits: 5 },
				{ kind: 'de', hits: 15, third: false }
			];
}

/** Default rounds for Youth (Y8/Y10/Y12, U10/U12) and Veteran events: 5-hit pools → 10-hit DE. */
export const DEFAULT_TEN_TOUCH_ROUNDS: Round[] = [
	{ kind: 'pools', hits: 5 },
	{ kind: 'de', hits: 10, third: false }
];

export type FormatPresetId =
	| 'standard'
	| 'youth_10'
	| 'fie_cut'
	| 'fie_world_cup'
	| 'fie_grand_prix'
	| 'fie_junior_world_cup'
	| 'fie_junior_worlds'
	| 'fie_zonal'
	| 'fie_junior_zonal'
	| 'fie_veteran_worlds'
	| 'two_pools'
	| 'repechage_32'
	| 'bf_format_5'
	| 'all_places_8'
	| 'miller_hallett'
	| 'pools_only'
	| 'de_only';

/** t.119, t.165–169. A fresh guide for each independent format. */
const standardGuide = (): NonNullable<Regulations['cardGuide']> => [
	{ offence: '1', first: 'yellow', repeat: 'red', afterRed: ['2', '3'] },
	{ offence: '2', first: 'red' },
	{ offence: '3', first: 'red', repeat: 'black' },
	{ offence: '4', first: 'black' },
	{ offence: '119a', first: 'yellow' },
	{ offence: '119b', first: 'red' }
];
/** A club may use international rankings without adopting the international format. */
export const LOCAL_RULES: Readonly<Regulations> = Object.freeze({
	version: '1',
	authority: 'local',
	edition: '1',
	competitionClass: 'open',
	poolSeparation: 'ranking',
	bypassTie: 'lot',
	eliminationOrder: 'draw',
	poolPCards: true,
	cardGuide: standardGuide(),
	exclusionPolicy: 'vacancy'
});

// Organisation & Technical Rules, December 2026, o.68.2, o.86.2 and t.124.1
// (effective 1 January 2027). The format supplies the number of byes; this
// policy sets tie resolution and enables P-red/P-black non-combativity in pools.
const seniorRules = (competitionClass: string): Regulations => ({
	version: '1',
	authority: 'FIE',
	edition: '2026-12',
	competitionClass,
	poolSeparation: 'nation',
	bypassTie: 'barrage',
	eliminationOrder: 'preLot',
	poolPCards: true,
	cardGuide: standardGuide(),
	reportDays: 10,
	medicalMinutes: 5,
	// o.29, o.61.6 and o.62. Hosts and pool completion are reviewed exceptions.
	entryChecks: { ...internationalIndividual },
	exclusionPolicy: 'points'
});

// Formula B, o.89–94 (December 2026): everyone fences the pools, a quarter go out on their
// indices (o.92), then one direct elimination to the end with equal thirds (o.94). There are no
// exempt seeds. t.48.2 asks for judges from the semi-finals and t.50.3 for neutral referees.
const formulaB = (videoFrom?: number): Round[] => [
	{ kind: 'pools', hits: 5 },
	{ kind: 'cut', keep: 75, percent: true },
	{
		kind: 'de',
		hits: 15,
		third: false,
		minimumRest: 10,
		quarterNeutral: true,
		judgesFrom: 4,
		...(videoFrom && { videoFrom })
	}
];
// The entry quota follows the category at championships (o.59–60), so entryDefaults supplies it.
const championship = (competitionClass: string): Regulations => ({
	...seniorRules(competitionClass),
	bypassTie: 'lot',
	entryChecks: { ...international }
});

/** Persist format and policy atomically. A caller can supply its own combination. */
export function formatWrite(
	event: string,
	rounds: Round[],
	regulations: Regulations = LOCAL_RULES
) {
	return put(
		'rounds',
		event,
		runnable(rounds).map((round, index) =>
			index === 0 ? { ...round, regulations: { ...regulations } } : round
		)
	);
}

/** Missing metadata identifies old files, never a preset inferred from a display label. */
export function competitionRegulations(
	state: State,
	event: string,
	poolOrdinal?: number
): Regulations {
	const saved = get(state, 'rounds', event)?.[0]?.regulations;
	if (saved) return saved;
	// Legacy 0.1.492 and earlier inferred this rule from the Formula A geometry.
	const list = plan(state, event);
	let ordinal = 0;
	const legacy = list.some((round, i) => {
		if (round.kind !== 'pools') return false;
		ordinal++;
		if ((poolOrdinal !== undefined && ordinal !== poolOrdinal) || round.hits !== 5) return false;
		const next = i + (list[i + 1]?.kind === 'cut' ? 2 : 1);
		const prelim = list[next],
			main = list[next + 1];
		return (
			prelim?.kind === 'de' &&
			prelim.to === 32 &&
			prelim.bypass === 16 &&
			main?.kind === 'de' &&
			main.exempt === 16 &&
			main.fieBands
		);
	});
	return legacy
		? { ...LOCAL_RULES, competitionClass: 'legacy', bypassTie: 'barrage' }
		: { ...LOCAL_RULES };
}

export function separatesNations(rules: Regulations, sources: readonly string[]) {
	return (
		rules.poolSeparation === 'nation' ||
		(rules.poolSeparation === 'ranking' && sources[0] === 'fie')
	);
}

/** Capture only decision inputs. No names, birth dates or membership numbers. */
export function drawBasis(
	state: State,
	event: string,
	category: string,
	field: Fencer[],
	rankingSources: string[],
	sourceOrder: string[],
	before: StageHandoff | null = null,
	poolOrdinal?: number
): DrawBasis {
	const regulations = competitionRegulations(state, event, poolOrdinal);
	const byNation = separatesNations(regulations, rankingSources);
	const poolDraw =
		poolOrdinal !== undefined || (!before && plan(state, event)[0]?.kind === 'pools');
	const config = get(state, 'seeding', event);
	const preLot = before
		? new Map([...before.ranking, ...before.bypassed].map((line) => [line.id, line.place]))
		: preSeeds(
				field.filter((f) => f.present),
				sourceOrder,
				config
			);
	return {
		regulations,
		category,
		rankingSources: [...rankingSources],
		sourceOrder: [...sourceOrder],
		byNation,
		...config,
		field: field.map((f) => ({
			id: f.id,
			present: f.present,
			place: preLot.get(f.id) ?? null,
			...(poolDraw && { sheetGroup: sheetGroup(f, byNation) }),
			ranks: PLACES.map((key) => f[key] ?? null)
		}))
	};
}

export type FormatPreset = {
	id: FormatPresetId;
	regulations?: Regulations;
	rounds: Round[];
	/** Optional IOC country code when a preset is national-specific (e.g. GBR). */
	country?: string;
	/** Its category fills in ages and quotas (entry-defaults.ts, `presetChecks`). */
	byCategory?: true;
	/** The seeding order the format needs, when it isn't the usual one. */
	seeding?: SeedingConfig;
};

/** Ready-made fencing competition formats an organiser can apply in one click and then customise. */
export const FORMAT_PRESETS: readonly FormatPreset[] = [
	{
		id: 'standard',
		rounds: [
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false }
		]
	},
	{
		id: 'youth_10',
		rounds: DEFAULT_TEN_TOUCH_ROUNDS
	},
	{
		id: 'fie_cut',
		rounds: [
			{ kind: 'pools', hits: 5 },
			// Preset target only. Ordinary ties at the cut advance together (o.73.3).
			{ kind: 'cut', keep: 75, percent: true },
			{ kind: 'de', hits: 15, third: false }
		]
	},
	{
		id: 'fie_world_cup',
		regulations: seniorRules('world_cup'),
		rounds: [
			// FIE o.86.1 allows a 20–30% World Cup cut. Default to 25%.
			{ kind: 'pools', hits: 5 },
			{ kind: 'cut', keep: 75, percent: true },
			{
				kind: 'de',
				hits: 15,
				third: false,
				to: 32,
				bypass: 16,
				minimumRest: 10,
				quarterNeutral: true
			},
			{
				kind: 'de',
				hits: 15,
				third: false,
				exempt: 16,
				fieBands: true,
				minimumRest: 10,
				quarterNeutral: true,
				judgesFrom: 4,
				videoFrom: 64
			}
		]
	},
	{
		id: 'fie_grand_prix',
		regulations: seniorRules('grand_prix'),
		rounds: [
			// FIE o.86.1 requires a 30% Grand Prix cut. The o.86.2–3 bypass and
			// preliminary table and o.87.2 exempt seeds follow the World Cup format.
			{ kind: 'pools', hits: 5 },
			{ kind: 'cut', keep: 70, percent: true },
			{
				kind: 'de',
				hits: 15,
				third: false,
				to: 32,
				bypass: 16,
				minimumRest: 10,
				quarterNeutral: true
			},
			{
				kind: 'de',
				hits: 15,
				third: false,
				exempt: 16,
				fieBands: true,
				minimumRest: 10,
				quarterNeutral: true,
				judgesFrom: 4,
				videoFrom: 64
			}
		]
	},
	{
		id: 'fie_junior_world_cup',
		byCategory: true,
		regulations: { ...seniorRules('junior_world_cup'), bypassTie: 'lot' },
		// o.105.4's table: video isn't mandatory at cadet and junior World Cups.
		rounds: formulaB()
	},
	{
		id: 'fie_junior_worlds',
		byCategory: true,
		regulations: championship('junior_worlds'),
		rounds: formulaB(32)
	},
	{
		id: 'fie_zonal',
		byCategory: true,
		regulations: championship('zonal'),
		rounds: formulaB(64)
	},
	{
		id: 'fie_junior_zonal',
		byCategory: true,
		regulations: championship('junior_zonal'),
		rounds: formulaB()
	},
	{
		// o.114 and o.118: nobody goes out after the pools, and t.42 sets ten hits. Video isn't
		// mandatory (o.105). Age limits follow the category, from entryDefaults.
		id: 'fie_veteran_worlds',
		byCategory: true,
		regulations: {
			...championship('veteran_worlds'),
			entryChecks: { issuer: 'FIE', authorization: true, ageInYear: true },
			onePoolBelow: 10,
			ageGroups: [40, 50, 60, 70]
		},
		seeding: { order: 'rank-youngest' },
		rounds: [
			{ kind: 'pools', hits: 5 },
			{
				kind: 'de',
				hits: 10,
				third: false,
				minimumRest: 10,
				quarterNeutral: true,
				judgesFrom: 4
			}
		]
	},
	{
		id: 'two_pools',
		rounds: [
			{ kind: 'pools', hits: 5 },
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false }
		]
	},
	{
		id: 'repechage_32',
		rounds: [
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false, repechage: 32 }
		]
	},
	{
		id: 'bf_format_5',
		country: 'GBR',
		rounds: [
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false, to: 32, repechage: 64 },
			{ kind: 'de', hits: 15, third: true, placement: 32 }
		]
	},
	{
		id: 'all_places_8',
		rounds: [
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: true, placement: 8 }
		]
	},
	{
		id: 'miller_hallett',
		country: 'GBR',
		rounds: [
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false, to: 64 },
			{ kind: 'pools', hits: 5, exempt: 20 },
			{ kind: 'cut', keep: 76, percent: true },
			{ kind: 'de', hits: 15, third: false }
		]
	},
	{
		id: 'pools_only',
		rounds: [{ kind: 'pools', hits: 5 }]
	},
	{
		id: 'de_only',
		rounds: [{ kind: 'de', hits: 15, third: false }]
	}
];

const sameRound = (a: Round, b: Round): boolean => {
	if (a.kind !== b.kind) return false;
	if (a.kind === 'cut' && b.kind === 'cut')
		return (
			a.keep === b.keep &&
			Boolean(a.percent) === Boolean(b.percent) &&
			Boolean(a.barrage) === Boolean(b.barrage)
		);
	if (a.kind === 'pools' && b.kind === 'pools')
		return (
			a.hits === b.hits &&
			Boolean(a.wheelchair) === Boolean(b.wheelchair) &&
			Boolean(a.alone) === Boolean(b.alone) &&
			Boolean(a.banded) === Boolean(b.banded) &&
			(a.exempt ?? 0) === (b.exempt ?? 0)
		);
	if (a.kind === 'de' && b.kind === 'de')
		return (
			a.hits === b.hits &&
			a.third === b.third &&
			a.videoFrom === b.videoFrom &&
			a.judgesFrom === b.judgesFrom &&
			!!a.quarterNeutral === !!b.quarterNeutral &&
			(a.minimumRest ?? 0) === (b.minimumRest ?? 0) &&
			a.callRoomFrom === b.callRoomFrom &&
			a.callRoomMinutes === b.callRoomMinutes &&
			a.to === b.to &&
			a.repechage === b.repechage &&
			a.placement === b.placement &&
			(a.exempt ?? 0) === (b.exempt ?? 0) &&
			(a.bypass ?? 0) === (b.bypass ?? 0) &&
			Boolean(a.fieBands) === Boolean(b.fieBands)
		);
	return false;
};

/** Entry checks as a preset set them, less those its category fills in. */
const sameChecks = (
	current: Regulations['entryChecks'],
	{ regulations, byCategory }: FormatPreset
) => {
	const preset = regulations?.entryChecks;
	if (!current || !preset) return current === preset;
	const rest = { ...current };
	for (const key of ['minAge', 'under', 'cutoff', 'perNation'] as const)
		if (byCategory && preset[key] === undefined) delete rest[key];
	return canonicalJson(rest) === canonicalJson(preset);
};

/** Which built-in preset matches `list` exactly, or `null` if it's a custom format. */
export function matchingPreset(list: Round[], regulations?: Regulations): FormatPresetId | null {
	const current = runnable(list);
	for (const preset of FORMAT_PRESETS) {
		const policy = preset.regulations ?? LOCAL_RULES;
		if (
			regulations &&
			(regulations.authority !== policy.authority ||
				regulations.edition !== policy.edition ||
				regulations.competitionClass !== policy.competitionClass ||
				regulations.poolSeparation !== policy.poolSeparation ||
				regulations.bypassTie !== policy.bypassTie ||
				regulations.teamDraw !== undefined ||
				regulations.tacticalReturn === true ||
				(regulations.poolPCards ?? true) !== (policy.poolPCards ?? true) ||
				JSON.stringify(regulations.cardGuide ?? standardGuide()) !==
					JSON.stringify(policy.cardGuide ?? standardGuide()) ||
				!sameChecks(regulations.entryChecks, preset) ||
				regulations.onePoolBelow !== policy.onePoolBelow ||
				JSON.stringify(regulations.ageGroups) !== JSON.stringify(policy.ageGroups) ||
				(regulations.medicalMinutes ?? 5) !== (policy.medicalMinutes ?? 5) ||
				(regulations.reportDays ?? 0) !== (policy.reportDays ?? 0) ||
				(regulations.eliminationOrder ?? 'draw') !== (policy.eliminationOrder ?? 'draw') ||
				(regulations.exclusionPolicy ?? 'vacancy') !== (policy.exclusionPolicy ?? 'vacancy'))
		)
			continue;
		const target = runnable(preset.rounds);
		if (
			current.length === target.length &&
			current.every((round, index) => sameRound(round, sure(target[index])))
		)
			return preset.id;
	}
	return null;
}

/**
 * Inserts a new round at an exact index in `list`. Inserting a direct elimination before another
 * stage defaults to a qualifying DE (`to: 16`) so the stages after it remain reachable.
 */
export function insertRoundAt(list: Round[], position: number, kind: Round['kind']): Round[] {
	const index = Math.max(0, Math.min(list.length, position));
	const added: Round =
		kind === 'pools'
			? { kind: 'pools', hits: 5 }
			: kind === 'cut'
				? { kind: 'cut', keep: null }
				: index < list.length
					? { kind: 'de', hits: 15, third: false, to: 16 }
					: { kind: 'de', hits: 15, third: false };
	return runnable([...list.slice(0, index), added, ...list.slice(index)]);
}

/** Groups each playable stage together with its immediately following cut (if any). */
function stageBlocks(list: Round[]) {
	const blocks: { start: number; end: number; rounds: Round[] }[] = [];
	for (let i = 0; i < list.length;) {
		const head = sure(list[i]);
		if (head.kind === 'cut') {
			i++;
			continue;
		}
		const hasCut = head.kind === 'pools' && list[i + 1]?.kind === 'cut';
		const end = hasCut ? i + 1 : i;
		blocks.push({ start: i, end, rounds: list.slice(i, end + 1) });
		i = end + 1;
	}
	return blocks;
}

const isCompleteDeBlock = (rounds: Round[]) => rounds[0]?.kind === 'de' && !rounds[0].to;

/** Whether the playable stage at `position` can move up (`-1`) or down (`+1`) by one stage. */
export function canMoveRound(
	list: Round[],
	position: number,
	direction: -1 | 1,
	locked: (index: number) => boolean = () => false
): boolean {
	const blocks = stageBlocks(list);
	const from = blocks.findIndex((block) => block.start === position);
	if (from < 0) return false;
	const to = from + direction;
	if (to < 0 || to >= blocks.length) return false;
	const source = sure(blocks[from]);
	const target = sure(blocks[to]);
	if (isCompleteDeBlock(source.rounds) || isCompleteDeBlock(target.rounds)) return false;
	for (let i = source.start; i <= source.end; i++) if (locked(i)) return false;
	for (let i = target.start; i <= target.end; i++) if (locked(i)) return false;
	return true;
}

/** Moves the playable stage at `position` (with any attached cut) up (`-1`) or down (`+1`) by one stage. */
export function moveRound(list: Round[], position: number, direction: -1 | 1): Round[] {
	if (!canMoveRound(list, position, direction)) return runnable(list);
	const blocks = stageBlocks(list);
	const from = blocks.findIndex((block) => block.start === position);
	const to = from + direction;
	const reordered = [...blocks];
	const moved = sure(reordered[from]);
	reordered[from] = sure(reordered[to]);
	reordered[to] = moved;
	return runnable(reordered.flatMap((block) => block.rounds));
}

/**
 * An event's rounds, in order. Before events kept them as a list they kept how many rounds of
 * pools, whether a direct elimination followed, and the hits of each: those read as they did.
 */
export function plan(state: State, event: string): Round[] {
	const list = get(state, 'rounds', event);
	if (list) return runnable(list);
	const old = {
		pools: 1,
		de: true,
		...get(state, 'format', event)
	};
	const to = {
		pool: 5,
		de: 15,
		...get(state, 'targets', event)
	};
	return runnable([
		...Array.from({ length: old.pools }, (_, index) => ({
			kind: 'pools' as const,
			hits: to.rounds?.[index] ?? to.pool
		})),
		...(old.de ? [{ kind: 'de' as const, hits: to.de, third: false }] : [])
	]);
}

/** How many of a field a cut rule lets through: all of it where there's none. */
export function cutKeep(cut: Extract<Round, { kind: 'cut' }> | null | undefined, field: number) {
	if (!cut || cut.keep === null) return field;
	return Math.min(field, cut.percent ? Math.ceil((field * cut.keep) / 100) : cut.keep);
}

/** How many of a field the cut after a round of pools lets through: all of it where there's none. */
export function cutAfter(list: Round[], round: number, field: number) {
	const place = list.flatMap((one, index) => (one.kind === 'pools' ? [index] : []))[round - 1];
	const next = place === undefined ? undefined : list[place + 1];
	return cutKeep(next?.kind === 'cut' ? next : null, field);
}

/**
 * How many of `ranking` go through after a round of pools where a cut eliminates someone:
 * null if there's no cut or everyone goes through. Fencers level at the line all go (o.73.3).
 */
export function cutLine(list: Round[], round: number, ranking: { place: number }[]): number | null {
	const keep = cutAfter(list, round, ranking.length);
	if (keep >= ranking.length) return null;
	const through = promoted(ranking, keep).length;
	return through < ranking.length ? through : null;
}

/**
 * How many of the best ranked skip the first stage: those the first later stage says are exempt
 * (#890). None where there's no earlier stage to skip.
 */
export const exemptCount = (list: Round[]) =>
	list
		.filter((one) => one.kind !== 'cut')
		.slice(1)
		.map((one) => one.exempt ?? 0)
		.find((count) => count > 0) ?? 0;

/**
 * Who a round of pools is drawn from, best first: the first round, those `seeded` from the
 * entries but the exempt; a later one, those the cut lets through, behind the exempt where this
 * is the round they join (#890).
 */
export function drawOrder(
	list: Round[],
	round: number,
	seeded: string[],
	exempt: string[],
	before: { exempt: string[] } | null
) {
	if (!before) return seeded.filter((id) => !exempt.includes(id));
	const joins = list.filter((one) => one.kind === 'pools')[round - 1]?.exempt;
	return joins ? [...before.exempt, ...seeded] : seeded;
}

type Targets = { pool: number; de: number; rounds?: number[] };
/** The hits a bout is fenced to: in each round of pools (`rounds`), and in the direct elimination. */
export function targets(state: State, event: string): Targets {
	const list = plan(state, event);
	const rounds = list.flatMap((round) => (round.kind === 'pools' ? [round.hits] : []));
	return {
		pool: rounds[0] ?? 5,
		de: list.flatMap((round) => (round.kind === 'de' ? [round.hits] : []))[0] ?? 15,
		rounds
	};
}
/** The hits a round of pools is fenced to. */
export const hitsIn = (to: Targets, round: number) => to.rounds?.[round - 1] ?? to.pool;

/** A club's name as two spellings of it compare: "salle  paul" is "Salle Paul". */
export const clubKey = (name: string) => name.trim().toLowerCase().replaceAll(/\s+/g, ' ');

/** A nation code as two spellings of it compare: "gbr " is "GBR". */
export const nationKey = (nation: string) => nation.trim().toUpperCase();

/** o.70 sheet grouping at admission. An empty group is a recorded decision too. */
export const sheetGroup = (fencer: Pick<Fencer, 'nation' | 'club'>, byNation: boolean) =>
	(byNation && nationKey(fencer.nation)) || clubKey(fencer.club);

/** Whether an event separates pools by nation ahead of club (FIE o.68.2): FIE-seeded events. */
export const separateByNation = (state: State, event: string) =>
	separatesNations(competitionRegulations(state, event), get(state, 'rankings', event) ?? []);

export type Card = Kept<'card'>;

/** Technical t.119 and t.162–170 (December 2026). Suggest a colour only for an explicitly
 * identified offence. A red alone is not evidence of a prior Group 3 offence, but whatever it
 * was for, the next Group 1 offence is another red (t.162.2, t.170). In a team match the fencer
 * is the team and `member` the one at fault: nobody named is the whole team, whose Group 1
 * warning counts against each of its members for the match (t.132.2).
 * Call numbers are supplied by the official, never inferred from a timer.
 */
export function suggestedCard(
	history: readonly Card[],
	fencer: string,
	boutId: string,
	offence: Card['offence'],
	guide: Regulations['cardGuide'] = standardGuide(),
	member?: string
): 'yellow' | 'red' | 'black' | undefined {
	if (!offence || !fencer || !boutId) return;
	const prior = history.filter(
		(c) =>
			c.fencer === fencer &&
			c.boutId === boutId &&
			((c.member || undefined) === (member || undefined) || (!c.member && c.offence === '1')) &&
			!c.offPiste &&
			!c.colour.startsWith('p-') &&
			c.appeal !== 'overturned'
	);
	const rule = guide.find((item) => item.offence === offence);
	if (!rule) return;
	const repeat = prior.some(
		(c) => c.offence === offence || (c.colour === 'red' && !!rule.afterRed?.length)
	);
	return repeat && rule.repeat ? rule.repeat : rule.first;
}

/** The `fencer` of a card to someone who isn't entered: a coach, a spectator (t.168). */
export const OFF_PISTE = 'off-piste';
const personKey = (name = '') => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');

/** Technical t.168 (December 2026): anyone not on the piste who disturbs good order has a yellow,
 * valid for the whole competition, then a black. The bout doesn't matter, and nor do cards given
 * on the piste. Someone who isn't entered is known by the name written down. */
export function offPisteCard(
	history: readonly Card[],
	who: Pick<Card, 'fencer' | 'member' | 'person'>
): 'yellow' | 'black' {
	const warned = history.some(
		(c) =>
			c.offPiste === true &&
			c.appeal !== 'overturned' &&
			c.fencer === who.fencer &&
			(c.member || undefined) === (who.member || undefined) &&
			personKey(c.person) === personKey(who.person)
	);
	return warned ? 'black' : 'yellow';
}

/** t.169.2. Calendar dates are local to the event. Don't substitute a sync
 * timestamp or assume a deadline for an old card without an issue date.
 */
export function reportDue(card: Card, days: number | undefined) {
	if (card.colour !== 'black' || !days || !card.issued || !/^\d{4}-\d{2}-\d{2}$/.test(card.issued))
		return;
	const date = new Date(card.issued + 'T00:00:00Z');
	if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== card.issued) return;
	date.setUTCDate(date.getUTCDate() + days);
	if (Number.isFinite(date.getTime())) return date.toISOString().slice(0, 10);
}

/** Technical t.45.1–2. The clock starts at medical intervention. Its expiry
 * is a prompt for an official decision and never determines the result.
 * Store the limit and local day at the start, even if the format changes. */
type Incident = Kept<'incident'>;
export function incidents(state: State, event: string) {
	const prefix = keyOf('incident', event, '');
	const rows = [];
	for (const [key, entries] of state) {
		if (!key.startsWith(prefix)) continue;
		const id = key.slice(prefix.length);
		const item = get(state, 'incident', event, id);
		if (!item || !entries[0]) continue;
		rows.push({ id, version: entries[0].id, conflict: entries.length > 1, overlap: false, item });
	}
	// Different offline desks allocate independent ids, so key conflicts alone
	// cannot catch two records covering the same intervention.
	const latestEnd = new Map<string, (typeof rows)[number]>();
	for (const row of rows.toSorted((a, b) => a.item.started - b.item.started)) {
		const { item } = row;
		if (item.kind !== 'medical' || item.voided !== undefined || row.conflict) continue;
		const previous = latestEnd.get(item.fencer);
		const end = previous?.item.end?.at ?? Infinity;
		if (previous && end > item.started) {
			row.overlap = true;
			previous.overlap = true;
		}
		if (!previous || (item.end?.at ?? Infinity) > end) latestEnd.set(item.fencer, row);
	}
	return rows.toSorted((a, b) => b.item.started - a.item.started || a.id.localeCompare(b.id));
}
export function medicalStatus(rows: ReturnType<typeof incidents>, fencer: string, day: string) {
	const prior = rows.filter(
		({ item, conflict }) =>
			item.fencer === fencer && item.kind === 'medical' && (conflict || item.voided === undefined)
	);
	return {
		active: prior.some(({ item, conflict, overlap }) => conflict || overlap || !item.end),
		repeat: prior.some(({ item }) => item.day === day)
	};
}
export function recordIncident(
	state: State,
	event: string,
	id: string,
	details: Pick<Incident, 'kind' | 'fencer' | 'day' | 'at' | 'boutId' | 'by'>,
	now: number,
	differentReason = false
) {
	if (
		!details.by.trim() ||
		!details.fencer ||
		!id ||
		state.has(keyOf('incident', event, id)) ||
		(!details.boutId && details.kind !== 'absent')
	)
		return;
	const item: Incident = { ...details, by: details.by.trim(), started: now };
	if (item.kind === 'medical') {
		const rows = incidents(state, event);
		if (
			rows.some(
				({ item: prior }) =>
					prior.kind === 'medical' &&
					prior.fencer === item.fencer &&
					prior.voided === undefined &&
					prior.end &&
					prior.end.at > now
			)
		)
			return;
		const { active, repeat } = medicalStatus(rows, item.fencer, item.day);
		if (active || (repeat && !differentReason)) return;
		if (repeat) item.differentReason = true;
		item.limit = (competitionRegulations(state, event).medicalMinutes ?? 5) * 60;
	}
	return put('incident', event, id, item);
}
export function resolveIncident(
	state: State,
	event: string,
	id: string,
	version: string,
	outcome: 'resumed' | 'unable' | 'void',
	now: number
) {
	const current = state.get(keyOf('incident', event, id));
	const item = get(state, 'incident', event, id);
	if (!item || item.voided || current?.length !== 1 || current[0]?.id !== version) return;
	if (now < (item.end?.at ?? item.started)) return;
	if (outcome === 'void') return put('incident', event, id, { ...item, voided: now });
	if (
		item.kind !== 'medical' ||
		item.end ||
		incidents(state, event).some((row) => row.id === id && row.overlap)
	)
		return;
	return put('incident', event, id, { ...item, end: { outcome, at: now } });
}

/** The cards given in an event, in the order they were, each with its fencer's name. */
export function cards(state: State, event: string) {
	const prefix = keys.card(event, '');
	const named = new Map(fencers(state, event).map((fencer) => [fencer.id, fencer.name]));
	return [...state.keys()]
		.filter((key) => key.startsWith(prefix))
		.toSorted()
		.flatMap((key) => {
			const id = key.slice(prefix.length);
			const card = get(state, 'card', event, id);
			if (!card) return [];
			const member = card.member && get(state, 'member', event, card.fencer, card.member);
			const name =
				card.person ||
				[member && written(member), named.get(card.fencer)].filter(Boolean).join(' · ');
			return [{ id, name, ...card }];
		});
}

/** How many rounds of pools an event has, and whether a direct elimination follows. */
export function format(state: State, event: string) {
	const list = plan(state, event);
	return {
		pools: list.filter((round) => round.kind === 'pools').length,
		de: list.some((round) => round.kind === 'de')
	};
}

/** Why a fencer out of their pool has no place, as the results say it. */
const outNote = ({ status, started }: { status: Out; started: boolean }) =>
	status === 'excluded' ? 'Excluded' : started ? 'Did not finish' : 'Did not start';

type Placed = { id: string; place: number };
type PoolOut = { fencer: Fencer; status: Out; started: boolean };

/** What any drawn stage hands the next stage in the event pipeline. */
export type StageHandoff = {
	/** Causal token of the upstream draw or tableau. */
	draw: string;
	/** Kind of the stage that produced this handoff. */
	from: 'pools' | 'de';
	/** Whether every required bout in the upstream stage is finished. */
	complete: boolean;
	/** How many unfenced bouts remain in the upstream stage. */
	remaining: number;
	/** Ranked fencers eligible to advance (pools: full ranking before cut; DE: qualifiers by seed). */
	ranking: (Placed & { fencer: Fencer })[];
	/** Cut rule immediately following an upstream pool stage, or null. */
	cut: Extract<Round, { kind: 'cut' }> | null;
	/** Accumulated pool bouts for combined multi-pool ranking; empty after any DE stage. */
	counted: Bout[];
	/** Exempt fencers still waiting to join a later stage. */
	exempt: string[];
	/** Fencers added late to the upstream pool draw. */
	lateIds?: string[];
	/** Top pool qualifiers who bypassed an incomplete preliminary DE to join the next stage (o.86). */
	bypassed: (Placed & { fencer: Fencer })[];
	/** Earlier elimination slots, best-first. Retain tied ranks and vacant DE slots for t.149.2. */
	eliminated: { fencer: Fencer; note: string; tied?: boolean; vacant?: boolean }[];
	/** Fencers with no final place (excluded / DNS / DNF) from earlier stages. */
	unplaced: { fencer: Fencer; note: string }[];
	/** Pool-level withdrawal details from earlier pool stages (for FIE XML & pool tables). */
	poolOut: PoolOut[];
	/** Earlier pool identifiers per fencer (`draw:poolIndex`), most recent first, to avoid rematches in subsequent pool rounds. */
	priorPools?: Record<string, string[]>;
};

function eliminationPlaces(slots: StageHandoff['eliminated'], ahead: number) {
	let place = ahead + 1;
	return slots.map(({ fencer, note, tied }, index) => {
		if (!tied) place = ahead + index + 1;
		return { place, fencer, note };
	});
}

/**
 * Mixed formula A (o.87.2–3): draw adjacent pairs in ranking order.
 * An absent entrant occupies a slot in their pair. Never promote the next seed.
 * Only applies to new draws. Stored tableaux retain their recorded order.
 */
export function drawFieBands(slots: string[], random: () => number = Math.random): string[] {
	const drawn = [...slots];
	for (let i = 0; i + 1 < slots.length; i += 2) {
		if (random() > random()) {
			drawn[i] = at(slots, i + 1);
			drawn[i + 1] = at(slots, i);
		}
	}
	return drawn;
}

/**
 * Draws team DE seeds by lot in pairs from seed 5 onward (o.102.1, ranked teams): seeds 1-4 stay fixed,
 * then 5-6, 7-8, 9-10, ... are each ordered by lot.
 */
export function drawFieTeamPairs(slots: string[], random: () => number = Math.random): string[] {
	return drawTeamBands(slots, 4, 2, random);
}

/** o.98.2 / o.102.1. Draw only inside ranked bands, never across the
 * ranked/unranked boundary. A band of one keeps the ordered ranking. */
export function drawTeamBands(
	slots: string[],
	fixed: number,
	band: number,
	random: () => number
): string[] {
	const out = slots.slice();
	const width = Math.max(1, band);
	for (let start = fixed; start < slots.length; start += width) {
		for (let i = Math.min(start + width, out.length) - 1; i > start; i--) {
			const j = i - Math.floor(random() * (i - start + 1));
			const temp = at(out, i);
			out[i] = at(out, j);
			out[j] = temp;
		}
	}
	return out;
}

function staleDraw(before: StageHandoff, seeds: string[]) {
	const cut = before.cut?.keep != null ? cutKeep(before.cut, before.ranking.length) : null;
	return drawStatus(before, seeds, cut) !== 'current';
}

/**
 * Seeded fencers put into pools of these sizes, keeping nations (for FIE-seeded events, FIE
 * o.68.2), clubmates, and prior-round poolmates apart, or grouping contiguous seed bands when
 * `banded` is set.
 */
export const arrange = (
	seeded: (Pick<Fencer, 'id' | 'rank' | 'club'> & {
		nation?: string;
		division?: string;
		seed: number;
	})[],
	sizes: number[],
	later: boolean,
	byNation = false,
	banded = false,
	priorPools?: Readonly<Record<string, string[]>>
) => {
	const hasDivisions = seeded.some((fencer) => Boolean(fencer.division?.trim()));
	const priorDepth =
		later && priorPools
			? Math.max(0, ...seeded.map((fencer) => priorPools[fencer.id]?.length ?? 0))
			: 0;
	const priorCriteria = Array.from({ length: priorDepth }, (_, i) => `priorPool${i}`);
	const criteria = byNation
		? ['nation', 'club', ...priorCriteria, ...(hasDivisions ? ['division'] : [])]
		: ['club', ...priorCriteria, ...(hasDivisions ? ['division', 'nation'] : [])];
	const composed = compose(
		seeded.map((fencer) => {
			const nation = fencer.nation ? nationKey(fencer.nation) : '';
			const club = fencer.club ? clubKey(fencer.club) : '';
			const division = fencer.division ? clubKey(fencer.division) : '';
			const groups: Record<string, string[]> = { club: club ? [club] : [] };
			for (let i = 0; i < priorDepth; i++) {
				const token = priorPools?.[fencer.id]?.[i];
				groups[`priorPool${i}`] = token ? [token] : [];
			}
			if (hasDivisions) groups.division = division ? [division] : [];
			if (byNation || hasDivisions) groups.nation = nation ? [nation] : [];
			return {
				id: fencer.id,
				rank: later ? fencer.seed : fencer.rank,
				// A club is one club however its capitals and spaces were typed.
				groups
			};
		}),
		sizes,
		criteria,
		banded ? { banded: true } : undefined
	);
	return {
		...composed,
		clashes: composed.clashes.filter((clash) => !clash.criterion.startsWith('priorPool'))
	};
};

function drawnRound(
	state: State,
	event: string,
	draw: Kept<'pools'> | undefined,
	spec: Extract<Round, { kind: 'pools' }>,
	before: StageHandoff | null
) {
	if (!draw) return null;
	// A later stage belongs to the draw or tableau it was seeded from: redo that and this is gone.
	if (before && draw.after !== before.draw) return null;
	const entered = new Map(fencers(state, event).map((fencer) => [fencer.id, fencer]));
	const seeded = draw.order.flatMap((id, index) => {
		const fencer = entered.get(id);
		return fencer ? [{ ...fencer, seed: index + 1 }] : [];
	});
	// A fencer removed since the draw leaves the sizes wrong: the draw is stale, and is made again.
	if (seeded.length !== draw.sizes.reduce((sum, size) => sum + size, 0)) return null;
	const byId = new Map(seeded.map((fencer) => [fencer.id, fencer]));
	const byNation = draw.basis?.byNation ?? separateByNation(state, event);
	const groups = new Map(draw.basis?.field.map((row) => [row.id, row.sheetGroup]));
	// The pools as they were made. A change to how pools are composed mustn't move anyone in an
	// event already drawn, so they're kept with the draw, and only an older draw is composed here.
	const composed = draw.made ?? arrange(seeded, draw.sizes, !!before, byNation, !!spec.banded);
	const draws = draw.id ?? '';
	const out = (id: string) => get(state, 'out', event, draws, id) ?? null;
	// Those who arrived after the draw and were added to a pool: seeded last, in the order added
	// to the entries, and left out if their pool is already sixteen.
	const base = composed.pools.map((ids) => ids.slice());
	const late = [...entered.values()].flatMap((fencer) => {
		const added = get(state, 'late', event, draws, fencer.id);
		const pool = added && !byId.has(fencer.id) && base[added.pool];
		if (!pool || pool.length >= 16) return [];
		const arrived = Object.assign({}, fencer, { seed: seeded.length + 1 });
		groups.set(fencer.id, added.sheetGroup);
		pool.push(fencer.id);
		seeded.push(arrived);
		byId.set(fencer.id, arrived);
		return [{ fencer: arrived, pool: added.pool }];
	});
	const gone = seeded.filter((fencer) => out(fencer.id)).map((fencer) => fencer.id);
	// Then the bout committee's own moves, each a fencer put in another pool with a reason.
	const asked = seeded.flatMap((fencer) => {
		const move = get(state, 'move', event, draws, fencer.id);
		return move && base[move.pool] ? [{ fencer, pool: move.pool, reason: move.reason ?? '' }] : [];
	});
	/** Makes the moves, in seeded order; `each` leaves out one that a pool can't take or spare. */
	const move = (each: boolean) => {
		const placed = base.map((ids) => ids.slice());
		const made = asked.flatMap(({ fencer, pool, reason }) => {
			const from = placed.findIndex((ids) => ids.includes(fencer.id));
			if (pool === from) return [];
			if (each && (at(placed, from).length <= 3 || at(placed, pool).length >= 16)) return [];
			placed[from] = at(placed, from).filter((id) => id !== fencer.id);
			at(placed, pool).push(fencer.id);
			return [{ fencer, from, to: pool, reason }];
		});
		return { placed, made };
	};
	// Together they must leave every pool one that can be fenced: a swap does, where neither of its
	// moves would alone. If they don't (two laptops moving apart), they're taken one at a time.
	const together = move(false);
	const { placed, made: byHand } = together.placed.some((ids) => ids.length < 3 || ids.length > 16)
		? move(true)
		: together;
	const touched = new Set(byHand.flatMap((moved) => [moved.from, moved.to]));
	// A pool changed by hand is checked afresh: more of a nation or club than its share.
	const clubs = Map.groupBy(
		seeded.filter((fencer) => fencer.club),
		(fencer) => clubKey(fencer.club)
	);
	const nations = byNation
		? Map.groupBy(
				seeded.filter((fencer) => nationKey(fencer.nation)),
				(fencer) => nationKey(fencer.nation)
			)
		: new Map<string, typeof seeded>();
	// A club as someone typed it, to say: the first spelling among the seeded.
	const typed = (club: string) => clubs.get(club)?.[0]?.club ?? club;
	const crowded = [...touched].flatMap((pool) => [
		...[...nations].flatMap(([nation, members]) => {
			const ids = members.map((fencer) => fencer.id).filter((id) => at(placed, pool).includes(id));
			const share = Math.ceil(members.length / placed.length);
			return ids.length > Math.max(share, 1) ? [{ pool, value: nation, ids, byHand: true }] : [];
		}),
		...[...clubs].flatMap(([club, members]) => {
			const ids = members.map((fencer) => fencer.id).filter((id) => at(placed, pool).includes(id));
			const share = Math.ceil(members.length / placed.length);
			return ids.length > Math.max(share, 1)
				? [{ pool, value: typed(club), ids, byHand: true }]
				: [];
		})
	]);

	const wheelchair = !!(draw.wheelchair ?? spec.wheelchair);
	const made = placed.map((ids, index) => {
		const splitPistes = wheelchair && ids.length >= 4;
		// FIE o.69–70 cover the standard bout order and same-nation adjustments.
		// Club grouping and the two-piste option are separate event settings.
		const { order, bouts, pistes, rule } = sheet(
			ids.map((id) => {
				const group = groups.get(id) ?? sheetGroup(sure(byId.get(id)), byNation);
				return { id, team: group || null };
			}),
			splitPistes ? { pistes: 2 } : undefined
		);
		const on = order.map((id) => Object.assign(sure(byId.get(id)), { out: out(id) }));
		const place = `pool/${draws}/${index + 1}`;
		const secondPlace = `${place}/2`;
		const fenced = bouts.map(([right, left], boutIndex) => {
			const [a, b] = [at(on, right - 1), at(on, left - 1)];
			const key = keys.bout(event, draws, a.id, b.id);
			const found = get(state, 'bout', event, draws, a.id, b.id);
			// Kept by id order; shown as the sheet has them, the first-named on the referee's right.
			const named = found && (a.id > b.id ? mirrored(found) : found);
			const winner: Side = named?.winner === 0 ? 'right' : 'left';
			const result = named && { hits: named.hits, winner };
			const [p1, p2] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
			const boutPlace = `${place}/${p1}:${p2}`;
			const boutWhere = get(state, 'where', event, boutPlace);
			return {
				key,
				place: boutPlace,
				// t.124.1 (December 2026) covers individual pools and DE; federations
				// disabling pool P-cards freeze that choice on the draw. Preserve older draws.
				poolPCards: draw.basis?.regulations?.poolPCards ?? true,
				where: boutWhere ? { piste: '', referee: '', ...boutWhere } : null,
				numbers: [right, left] as [number, number],
				piste: (pistes ? at(pistes, boutIndex) : 1) as 1 | 2,
				right: a,
				left: b,
				result: result ?? null,
				// Exclusion annuls results (o.74.3). We also annul withdrawals (o.74.2). Keep scores in case
				// they're put back.
				annulled: !!(a.out || b.out)
			};
		});
		const done = fenced.flatMap((bout) =>
			bout.result && !bout.annulled ? [{ bout, result: bout.result }] : []
		);
		const scored: Bout[] = done.map(({ bout, result }) => ({
			right: bout.right.id,
			left: bout.left.id,
			score: turned(result.hits),
			winner: result.winner
		}));
		return {
			rule,
			fencers: on,
			bouts: fenced,
			scored,
			lines: rank(order, scored, gone),
			place,
			where: whereOf(state, event, place),
			second: splitPistes ? { place: secondPlace, where: whereOf(state, event, secondPlace) } : null
		};
	});
	const scored = made.flatMap((pool) => pool.scored);
	// Ranked on contiguous earlier pool rounds, unless set to stand alone or following a DE stage.
	// FIE o.73 supplies the ranking criteria. The format determines which rounds contribute.
	const counted = spec.alone || before?.from !== 'pools' ? scored : [...before.counted, ...scored];
	// Banded pools (Progressive Poules / Shark-Minnow) rank Band 1 strictly above Band 2, etc.
	const ranking = spec.banded
		? made.flatMap((pool, poolIdx) => {
				const offset = made.slice(0, poolIdx).reduce((sum, prev) => sum + prev.lines.length, 0);
				return pool.lines.map((line) =>
					Object.assign({}, line, {
						place: offset + line.place,
						fencer: sure(byId.get(line.id))
					})
				);
			})
		: rank(
				seeded.map((fencer) => fencer.id),
				counted,
				gone
			).map((line) => Object.assign(line, { fencer: sure(byId.get(line.id)) }));
	const own = {
		moves: composed.moves.map(({ id, from, to }) => ({ from, to, fencer: sure(byId.get(id)) })),
		// Clubmates the draw couldn't part; and for a pool since changed by hand, those it now has.
		clashes: [
			...composed.clashes
				.filter((clash) => !clash.criterion.startsWith('priorPool') && !touched.has(clash.pool))
				.map((clash) => Object.assign(clash, { value: typed(clash.value), byHand: false })),
			...crowded
		],
		byHand,
		late,
		draw: draws,
		pools: made,
		// Keep disputed bouts visible on the sheet. Their provisional ranking
		// must not settle standings or validate a later draw.
		disputed: made.some((pool) =>
			pool.bouts.some((bout) => !bout.annulled && (state.get(bout.key)?.length ?? 0) > 1)
		),
		fenced: scored.length,
		bouts: made.flatMap((pool) => pool.bouts).filter((bout) => !bout.annulled).length,
		ranking,
		// Those out of their pools, listed after the ranking with no place (o.74): excluded, or
		// withdrawn before fencing a bout (did not start) or after (did not finish).
		out: made.flatMap((pool) =>
			pool.fencers
				.filter((fencer) => fencer.out)
				.map((fencer) => ({
					fencer,
					status: sure(fencer.out),
					started: pool.bouts.some(
						(bout) => bout.result && (bout.right.id === fencer.id || bout.left.id === fencer.id)
					)
				}))
		)
	};
	const eliminatedBefore: StageHandoff['eliminated'] = before
		? [
				...before.ranking
					.filter((line) => !byId.has(line.id))
					.map((line) => ({ fencer: line.fencer, note: '' })),
				...before.eliminated
			]
		: [];
	const unplacedAll = [
		...own.out.map((left) => ({ fencer: left.fencer as Fencer, note: outNote(left) })),
		...(before?.unplaced ?? [])
	];
	return {
		...own,
		byNation,
		// Every bout so far that counts, this round's and any contiguous earlier pool rounds'.
		counted,
		out: [...own.out, ...(before?.poolOut ?? [])],
		// Those left out of earlier stages until a later stage takes them (#890). Once the stage that
		// takes them is drawn, no exempt fencers remain waiting (any unchecked exempt fencer did not
		// start that stage).
		exempt: spec.exempt
			? []
			: (before ? before.exempt : (draw.exempt ?? [])).filter(
					(id) => entered.has(id) && !byId.has(id)
				),
		// Those earlier stages cut or eliminated, best first: they keep the places below everyone here.
		cut: eliminatedBefore.filter((row) => !row.vacant).map((row) => row.fencer),
		eliminated: eliminatedBefore,
		unplaced: unplacedAll,
		// The stage before changed after this one was drawn from it.
		stale:
			!!before &&
			staleDraw(
				before,
				seeded.map((fencer) => fencer.id).filter((id) => !before.exempt.includes(id))
			)
	};
}

/** The key and value that record a bout's score, for the fencers as the sheet names them. */
export function score(
	event: string,
	draw: string,
	right: string,
	left: string,
	hits: [number, number],
	winner: Side
) {
	const named = { hits, winner: winner === 'right' ? (0 as const) : (1 as const) };
	return put('bout', event, draw, right, left, right > left ? mirrored(named) : named);
}

/** The field a column of a pasted or uploaded table maps to, or empty when ignored. */
export type EntryColumn =
	| 'name'
	| 'family'
	| 'given'
	| 'club'
	| 'division'
	| 'homeNation'
	| 'nation'
	| 'licence'
	| 'rating'
	| 'dob'
	| 'gender'
	| Place
	| '';

/** What kind of entry list or file was recognised. */
export type EntryFormat = 'xml' | 'fff' | 'csv' | 'tsv';

/** A parsed preview of an entry list or file, before committing it to an event. */
export type InspectedEntries =
	| { format: 'empty' }
	| { format: 'xml'; entries: Details[]; event: ReturnType<typeof fileCompetition> }
	| {
			format: 'fff' | 'csv' | 'tsv';
			delimiter: ',' | ';' | '\t';
			rows: string[][];
			lineNumbers?: number[];
			headed: boolean;
			columns: EntryColumn[];
			unsplit: boolean;
	  };

// What a pasted list's first line may call its columns: the word anywhere in the name, so
// "BF Rank" is a ranking and "Club Name" a club. The first that fits wins, so a bare "name"
// comes last. Of several ranking columns, each after the first is the next ranking.
const COLUMNS: [RegExp, EntryColumn][] = [
	[
		/^(?:bf|british fencing|fie|usfa|fencer|athlete|membership|licen[cs]e) (?:ref(?:erence)?|id|no\.?|number|#)$/,
		'licence'
	],
	[/^(?:bf|british fencing|fie|national) (?:rank(?:ing)?|seed)$/, 'rank'],
	[/^(?:membership status|membership type|last updated|first event)$/, ''],
	[
		/^(?:forename|firstname|givenname|prenom|vorname|nome|nombre)$|\b(?:given|first|fore|forename|prenom|vorname)\b/,
		'given'
	],
	[
		/^(?:lastname|familyname|nachname|cognome|apellido)$|\b(?:family|surname|last|nachname|cognome|apellido)\b/,
		'family'
	],
	[/club|verein|societ/, 'club'],
	[/\bdiv(?:ision)?\b|\bregion\b|\bsection\b|\bligue\b/, 'division'],
	[/home[\s_-]?nation/, 'homeNation'],
	[/nation|country|^nat$|^ioc$/, 'nation'],
	[/\bbfa\b|licen[cs]e|member|usfa/, 'licence'],
	[/\bclass(?:ification)?\b|\brating\b/, 'rating'],
	[/\bdob\b|birth|naissance|geburt|nascita|nacimiento/, 'dob'],
	[/gender|sex/, 'gender'],
	[/second/, 'second'],
	[/third/, 'third'],
	[/fourth/, 'fourth'],
	[/fifth/, 'fifth'],
	[/rank|classement|seed/, 'rank'],
	[/name|fencer|nom|competitor|athlete/, 'name']
];

const readGender = (text = ''): EntryGender | undefined => {
	const cleaned = text.trim().toLowerCase();
	if (/^(f|w|female|women|woman|girl|girls|d|dame|dames)$/.test(cleaned)) return 'women';
	if (/^(m|male|men|man|boy|boys|h|homme|hommes)$/.test(cleaned)) return 'men';
	return undefined;
};

/** Counts unquoted occurrences of a delimiter character in one line. */
function countSeparator(line: string, sep: string) {
	let quoted = false;
	let count = 0;
	for (let index = 0; index < line.length; index++) {
		const ch = line[index];
		if (ch === '"') quoted = !quoted;
		else if (!quoted && ch === sep) count++;
	}
	return count;
}

/** Picks the likely column separator across the sample of non-empty lines. */
function detectDelimiter(rawLines: string[]): ',' | ';' | '\t' {
	const sample = rawLines.slice(0, 20);
	const tabbed = sample.filter((line) => line.includes('\t')).length;
	if (tabbed > sample.length / 2) return '\t';
	let semis = 0;
	let commas = 0;
	let semiLines = 0;
	for (const line of sample) {
		const s = countSeparator(line, ';');
		const c = countSeparator(line, ',');
		semis += s;
		commas += c;
		if (s > 0) semiLines++;
	}
	if (semis > commas && semiLines >= Math.ceil(sample.length / 2)) return ';';
	return ',';
}

/** A line of a delimited file as its cells: a cell in quotes may hold the delimiter, and "" for a quote. */
function cells(line: string, sep: ',' | ';' = ',') {
	const pattern = sep === ';' ? /;(?:"((?:[^"]|"")*)"|([^;]*))/g : /,(?:"((?:[^"]|"")*)"|([^,]*))/g;
	return [...(sep + line).matchAll(pattern)].map(([, quoted, plain]) =>
		(quoted?.replaceAll('""', '"') ?? plain ?? '').trim()
	);
}

const LIST_MARKER =
	/^(?:[-\u2013\u2014*+](?:\s+(?:\[[ xX]\](?:\s+|$))?|$)|[•◦▪▫‣·]\s*|\d{1,4}[.)](?:\s+|$))/;

const stripListMarker = (cell: string) => cell.replace(LIST_MARKER, '').trim();

const FFF_YEAR_OR_DATE = /^(?:\d{4}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})$/;
const FFF_NATION = /^[A-Za-z]{3}$/;
const FFF_LICENCE = /^(?=.*\d)[A-Za-z0-9-]{4,}$/;

function looksLikeFff(rows: string[][]) {
	if (!rows.length) return false;
	const wide = rows.filter((row) => row.length >= 5);
	if (wide.length < Math.ceil(rows.length / 2)) return false;
	const sample = wide.slice(0, 20);
	const nations = sample.filter((row) => FFF_NATION.test(row[3] ?? '')).length;
	const dates = sample.filter((row) => FFF_YEAR_OR_DATE.test(row[2] ?? '')).length;
	const licences = sample.filter((row) => FFF_LICENCE.test(row[6] ?? '')).length;
	return (
		nations >= Math.ceil(sample.length / 2) ||
		dates >= Math.ceil(sample.length / 2) ||
		licences >= Math.ceil(sample.length / 2)
	);
}

function fffColumns(rows: string[][], width: number): EntryColumn[] {
	const base: EntryColumn[] = [
		'family',
		'given',
		'dob',
		'nation',
		'club',
		'',
		'licence',
		'',
		'rank'
	];
	const columns: EntryColumn[] = Array.from({ length: width }, (_, index) => base[index] ?? '');
	// Some .fff exports put sex (M/F/H/D) in column 7 or after rank.
	for (const index of [7, 9, 10]) {
		if (index >= width || columns[index]) continue;
		const values = rows.map((row) => row[index] ?? '').filter(Boolean);
		if (values.length && values.every((value) => readGender(value))) {
			columns[index] = 'gender';
			break;
		}
	}
	return columns;
}

/** Suggests column roles from a table's header row (or positional defaults when unheaded). */
export function detectColumns(rows: string[][], headed: boolean): EntryColumn[] {
	const width = Math.max(0, ...rows.map((row) => row.length));
	if (!headed) {
		// A common four-column export has split names and the rank last. Require
		// consistent evidence rather than reinterpreting ordinary three-column lists.
		const sample = rows.slice(0, 20);
		if (
			width === 4 &&
			sample.some((row) => /^[1-9]\d*$/.test(row[3] ?? '')) &&
			sample.every(
				(row) =>
					!!row[0] &&
					!!row[1] &&
					!/^\d+$/.test(row[2] ?? '') &&
					(!row[3] || /^[1-9]\d*$/.test(row[3]))
			)
		)
			return ['family', 'given', 'club', 'rank'];
		const defaults: EntryColumn[] = ['name', 'club', 'rank'];
		return Array.from({ length: width }, (_, index) => defaults[index] ?? '');
	}
	const named: EntryColumn[] = Array.from({ length: width }, (_, index) => {
		const header = (rows[0]?.[index] ?? '')
			.trim()
			.normalize('NFKD')
			.replace(/\p{M}/gu, '')
			.replace(/[_\s-]+/g, ' ')
			.toLowerCase();
		return COLUMNS.find(([pattern]) => pattern.test(header))?.[1] ?? '';
	});
	// A column titled "Rating" holding positive integers (not letter ratings like A26/U) is a numeric rank.
	const sampleRows = rows.slice(1, 15);
	named.forEach((column, index) => {
		if (column !== 'rating') return;
		const values = sampleRows.map((row) => (row[index] ?? '').trim()).filter(Boolean);
		if (values.length && values.every((value) => /^\d+$/.test(value))) {
			named[index] = 'rank';
		}
	});
	// In French exports Nom and Prénom are separate fields.
	if (named.includes('given') && !named.includes('family')) {
		const family = rows[0]?.findIndex((value) => /^nom$/i.test(value.trim())) ?? -1;
		if (family >= 0) named[family] = 'family';
	}
	const ranks = named.flatMap((column, index) => (column === 'rank' ? [index] : []));
	const free = PLACES.filter((place) => !named.includes(place));
	ranks.slice(1).forEach((index, nth) => {
		if (free[nth]) named[index] = free[nth];
	});
	return named;
}

/**
 * Inspects a pasted list or uploaded file (FIE XML, Engarde .fff, CSV, or TSV)
 * without mutating anything, so the organiser can preview rows and adjust column mappings first.
 */
export function inspectEntries(raw: string): InspectedEntries {
	const text = raw.replace(/^\uFEFF/, '');
	if (!text.trim()) return { format: 'empty' };
	if (text.trimStart().startsWith('<'))
		return { format: 'xml', entries: fromXml(text), event: fileCompetition(text) };

	const lines = text.split(/\r?\n/);
	const delimiter = detectDelimiter(lines.filter((line) => line.trim()));
	let lineNumbers: number[] = [];
	let rows: string[][] = [];
	lines.forEach((line, index) => {
		if (!line.trim()) return;
		const row =
			delimiter === '\t' || (delimiter === ',' && line.includes('\t'))
				? line.split('\t').map((cell) => cell.trim())
				: cells(line, delimiter);
		if (!row.some(Boolean)) return;
		rows.push(row);
		lineNumbers.push(index + 1);
	});
	if (!rows.length) return { format: 'empty' };

	// Strip optional leading Engarde / FFF metadata header line (e.g. "FFF;FIE;...").
	let explicitFff = false;
	if (delimiter === ';' && (rows[0]?.[0] ?? '').toUpperCase() === 'FFF') {
		explicitFff = true;
		lineNumbers.shift();
		rows = rows.slice(1);
		if (!rows.length) return { format: 'empty' };
	}

	// Trim trailing all-empty columns (e.g. trailing semicolons in .fff lines).
	let width = Math.max(...rows.map((row) => row.length));
	while (width > 1 && rows.every((row) => !(row[width - 1] ?? '').trim())) width--;
	rows = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ''));

	const headerGuess = detectColumns(rows, true);
	const headed =
		!explicitFff &&
		headerGuess.some(
			(column, i) =>
				(column === 'name' || column === 'family' || column === 'given') &&
				!/\d/.test(rows[0]?.[i] ?? '') &&
				(headerGuess.filter(Boolean).length > 1 ||
					/^(?:(?:full|fencer|competitor|athlete|first|last|given|family)\s+)?(?:name|surname|fencer|competitor|athlete|nom|prénom|vorname|nachname|apellido|cognome)$/i.test(
						rows[0]?.[i] ?? ''
					))
		);

	const isFff = delimiter === ';' && !headed && (explicitFff || looksLikeFff(rows));
	const kind: 'fff' | 'csv' | 'tsv' = isFff ? 'fff' : delimiter === '\t' ? 'tsv' : 'csv';
	const columns = isFff
		? fffColumns(rows, width)
		: headed
			? headerGuess
			: detectColumns(rows, false);

	// Strip leading bullet, checkbox, or list-number markers from pasted chat/doc lists
	// (e.g. "* Ada Okafor", "- [x] Bo", "• Cy", "1. Dan"), without touching non-name columns
	// like German club names ("1. FC ...").
	if (!isFff && (columns[0] === 'name' || columns[0] === 'given' || columns[0] === 'family')) {
		rows = rows.map((row, index) =>
			headed && index === 0 ? row : [stripListMarker(row[0] ?? ''), ...row.slice(1)]
		);
		lineNumbers = lineNumbers.filter((_, index) => rows[index]?.some(Boolean));
		rows = rows.filter((row) => row.some(Boolean));
		if (!rows.length) return { format: 'empty' };
	}

	const dataRows = headed ? rows.slice(1) : rows;
	const suspect = dataRows.filter(
		(row) =>
			row.length === 1 &&
			(/[;|]/.test(row[0] ?? '') || ((row[0] ?? '').length > 35 && /\d/.test(row[0] ?? '')))
	).length;
	const unsplit = width === 1 && dataRows.length > 0 && suspect >= Math.ceil(dataRows.length / 2);

	return { format: kind, delimiter, rows, headed, columns, unsplit, lineNumbers };
}

/** Builds fencer entries from tabular rows using an explicit (possibly user-adjusted) column mapping. */
export function entriesFromTable(
	rows: string[][],
	columns: readonly EntryColumn[],
	headed: boolean
): Details[] {
	// The country represented need not be the issuer of the licence column.
	const heading = headed
		? (rows[0]?.[columns.indexOf('licence')]?.trim().replace(/[_-]+/g, ' ') ?? '')
		: '';
	const issuer = /^fie\b/i.test(heading)
		? 'FIE'
		: /^(usfa|usa fencing)\b/i.test(heading)
			? 'USA'
			: /^(bf|british fencing)\b/i.test(heading)
				? 'GBR'
				: '';
	return rows.slice(headed ? 1 : 0).flatMap((row) => {
		const typed: Record<string, string> = {};
		columns.forEach((column, index) => {
			if (column) typed[column] = row[index] ?? '';
		});
		const { given, family, rank: typedRank = '' } = { ...names(typed.name ?? ''), ...typed };
		if (!given && !family) return [];
		const division = typed.division?.trim();
		const homeNation = typed.homeNation?.trim().toUpperCase();
		const rawRating = typed.rating?.trim() ?? '';
		const rating = rawRating ? normalizeClassification(rawRating) || rawRating.toUpperCase() : '';
		const dob = typed.dob?.trim();
		const gender = readGender(typed.gender);
		const nation = (typed.nation ?? '').toUpperCase();
		const number = typed.licence?.trim() ?? '';
		return {
			given,
			family,
			club: typed.club ?? '',
			nation,
			licence: issuer && /^\d+$/.test(number) ? licenceOf(issuer + number, nation) : number,
			rank: rankOf(typedRank),
			...(division && { division }),
			...(homeNation && { homeNation }),
			...(rating && { rating }),
			...(dob && { dob }),
			...(gender && { gender }),
			...later(Object.fromEntries(PLACES.slice(1).map((place) => [place, rankOf(typed[place])])))
		};
	});
}

/** The columns a pasted list names that nothing here is kept in, so that it can be said. */
export function unread(text: string) {
	const inspected = inspectEntries(text);
	if (inspected.format === 'empty' || inspected.format === 'xml' || !inspected.headed) return [];
	return at(inspected.rows, 0).filter((cell, index) => cell && !inspected.columns[index]);
}

const rankOf = (text = '') => (/^\d+$/.test(text) && Number(text) > 0 ? Number(text) : null);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/**
 * The fencers in one of the FIE's XML files: each Tireur of its Tireurs, by its attributes
 * (Nom, Prenom, Club, Nation, Licence, and Classement for the ranking they come with). Read
 * as Engarde's and BellePoule's files write them, which put spaces and tabs around the `=`.
 */
/** A tag's attributes, by name: its `Nom="…" Prenom="…"`, with what XML escapes put back. */
function attributesOf(attributes: string) {
	const set: Record<string, string> = {};
	for (const [, name, raw] of attributes.matchAll(/(\w+)\s*=\s*"([^"]*)"/g)) {
		set[sure(name)] = sure(raw)
			.replaceAll(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) =>
				String.fromCodePoint(parseInt(code, hex ? 16 : 10))
			)
			.replaceAll(/&(\w+);/g, (whole, entity) => ENTITIES[entity] ?? whole)
			// BellePoule writes a club's spaces as ones that don't break: "PARIS USM" is one club.
			.replaceAll('\u00a0', ' ')
			.trim();
	}
	return set;
}
function tireurs(text: string) {
	const list = /<Tireurs[\s>][\s\S]*?<\/Tireurs>/.exec(text)?.[0] ?? '';
	return [...list.matchAll(/<Tireur\s([^>]*)>/g)].flatMap(([, attributes]) => {
		const set = attributesOf(sure(attributes));
		return set.Nom || set.Prenom ? [set] : [];
	});
}
const person = (set: Record<string, string>) => {
	const division = set.Ligue?.trim() || set.Division?.trim();
	const dob = set.DateNaissance?.trim();
	const gender = readGender(set.Sexe);
	return {
		given: set.Prenom ?? '',
		family: set.Nom ?? '',
		club: set.Club ?? '',
		nation: (set.Nation ?? '').toUpperCase(),
		licence: set.Licence || set.License || set.LicenceNat || '',
		...(division && { division }),
		...(dob && { dob }),
		...(gender && { gender })
	};
};
const fromXml = (text: string): Details[] =>
	tireurs(text).map((set) =>
		// The ranking they come with: Classement to the FIE, Ranking in BellePoule's own files.
		Object.assign(person(set), { rank: rankOf(set.Classement ?? set.Ranking) })
	);

/**
 * The final results in one of the FIE's XML files, as other software writes it once an event is
 * over: each fencer's place, or why they have none. Null for a file that isn't one: an entry
 * list (Base…), or one whose fencers have no places yet.
 *
 * The place is RangFinal, or Classement in older files that have no RangFinal. Statut E is
 * excluded, with no place; A or F left part-way, and keeps the place it has.
 */
export function fileResults(text: string) {
	if (/<Base\w+/.test(text)) return null;
	const all = tireurs(text);
	const final = all.some((set) => set.RangFinal);
	const rows = all.map((set) => {
		const place = rankOf(final ? set.RangFinal : set.Classement);
		const status = (set.Statut ?? '').toUpperCase();
		const fencer = person(set);
		return Object.assign(
			fencer,
			// `ref` is the file's own number for them, which its bouts name them by.
			{ name: written(fencer), ref: set.ID ?? '' },
			status === 'E'
				? { place: null, note: 'Excluded' }
				: {
						place,
						note: status === 'A' || status === 'F' ? 'Did not finish' : place ? '' : 'No place'
					}
		);
	});
	return rows.some((row) => row.place) ? rows : null;
}

const TABLES_OF: Record<number, string> = { 2: 'Final', 4: 'Semi-finals', 8: 'Quarter-finals' };

const hitsOf = (side: Record<string, string>) =>
	/^\d+$/.test(side.Score ?? '') ? Number(side.Score) : null;
const wonBy = (side: Record<string, string>) => (side.Statut ?? '').toUpperCase() === 'V';

/** The bouts in a pool's or a table's part of the file, each as being in `round`. */
const matchesIn = (block: string, round: string) =>
	[...block.matchAll(/<Match[\s>][^>]*>([\s\S]*?)<\/Match>/g)].flatMap(([, match = '']) => {
		const [a, b, more] = [...match.matchAll(/<Tireur\s([^>]*)>/g)].map(([, attributes = '']) =>
			attributesOf(attributes)
		);
		if (!a?.REF || !b?.REF || more) return [];
		const [aHits, bHits] = [hitsOf(a), hitsOf(b)];
		// The winner is who the file says (V), or else whoever scored more.
		const aWon =
			wonBy(a) !== wonBy(b)
				? wonBy(a)
				: aHits !== null && bHits !== null && aHits !== bHits
					? aHits > bHits
					: null;
		if (aWon === null && aHits === null) return [];
		return { round, a: a.REF, b: b.REF, aHits, bHits, aWon };
	});

/**
 * The bouts in one of the FIE's XML files, where it has them: each Match of each pool (Poule)
 * and of each table (Tableau), between two fencers by the file's own numbers for them (`ref` in
 * fileResults). A match with one fencer is a bye; one with no score and no winner wasn't fenced.
 */
export function fileBouts(text: string) {
	const rounds = [...text.matchAll(/<TourDePoules[\s>][\s\S]*?<\/TourDePoules>/g)];
	return [
		...rounds.flatMap(([round], index) =>
			[...round.matchAll(/<Poule\s([^>]*)>([\s\S]*?)<\/Poule>/g)].flatMap(
				([, attributes = '', pool = '']) =>
					matchesIn(
						pool,
						`${rounds.length > 1 ? `Round ${index + 1}, pool` : 'Pool'} ${attributesOf(attributes).ID ?? ''}`
					)
			)
		),
		...[...text.matchAll(/<Tableau\s([^>]*)>([\s\S]*?)<\/Tableau>/g)].flatMap(
			([, attributes = '', table = '']) => {
				const size = Number(attributesOf(attributes).Taille);
				return matchesIn(table, TABLES_OF[size] ?? (size ? `Table of ${size}` : 'Elimination'));
			}
		)
	];
}

/** The weapon and gender one of the FIE's XML files says it's for, where it says. */
export function fileCompetition(text: string) {
	const root = /<(?:Base)?Competition\w*\s[^>]*>/.exec(text)?.[0] ?? '';
	const said = (name: string) => new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(root)?.[1];
	return {
		weapon: ({ F: 'foil', E: 'epee', S: 'sabre' } as const)[said('Arme') ?? ''],
		// Men are M to the FIE and H to the French federation; women F, or D.
		gender: ({ M: 'men', H: 'men', F: 'women', D: 'women' } as const)[said('Sexe') ?? '']
	};
}

/**
 * Fencers from a pasted list or a file. Reads FIE XML, Engarde `.fff`, and
 * tab-, comma-, or semicolon-delimited spreadsheets: a first line naming the columns says what
 * they are (given name, family name, club, nation, licence, ranking, gender, or one name);
 * without one they are a name, then a club and a ranking if there are any.
 */
export function parseEntries(text: string): Details[] {
	const inspected = inspectEntries(text);
	if (inspected.format === 'empty') return [];
	if (inspected.format === 'xml') return inspected.entries;
	return entriesFromTable(inspected.rows, inspected.columns, inspected.headed);
}

/**
 * Who goes through to the direct elimination, in seeded order: the ranking after the pools, down
 * to the cut (those level at it all go through, FIE o.73.3), with fencers level on everything
 * separated by lot. `random` is the lot, drawn once: the log keeps the order.
 */
export function seedTableau(
	ranking: { id: string; place: number }[],
	count: number,
	random: () => number = Math.random
): string[] {
	const lots = new Map(ranking.map((line) => [line.id, random()]));
	return promoted(ranking, count)
		.toSorted((a, b) => a.place - b.place || sure(lots.get(a.id)) - sure(lots.get(b.id)))
		.map((line) => line.id);
}

const TABLES: Record<number, string> = { 2: 'Final', 4: 'Semi-finals' };
const FINAL_TABLES: Record<number, string> = {
	2: 'Final',
	4: 'Semi-finals',
	8: 'Quarter-finals'
};

function drawnDeStage(
	state: State,
	event: string,
	ordinal: number,
	spec: Extract<Round, { kind: 'de' }>,
	before: StageHandoff | null
) {
	const seeding = get(state, 'tableau', event, ordinal);
	if (!seeding) return null;
	// A tableau belongs to the upstream draw or tableau it was seeded from (empty when stage 1).
	if (seeding.pools !== (before?.draw ?? '')) return null;
	const entered = new Map(fencers(state, event).map((fencer) => [fencer.id, fencer]));
	const byId = new Map<string, Fencer>(
		before
			? [
					...before.ranking.map((line) => [line.id, line.fencer] as const),
					...before.bypassed.map((line) => [line.id, line.fencer] as const)
				]
			: seeding.seeds.flatMap((id) => {
					const found = entered.get(id);
					return found ? [[id, found] as const] : [];
				})
	);
	// Exempt fencers joining this DE have no line in the upstream ranking: add them from entries.
	const exemptIds = [
		...new Set(
			[...(before?.exempt ?? []), ...(seeding.exempt ?? [])].filter((id) => entered.has(id))
		)
	];
	for (const id of exemptIds) {
		if (seeding.seeds.includes(id)) byId.set(id, sure(entered.get(id)));
	}
	// Empty strings (`""`) represent absent exempt slots (FIE o.87.3) kept to preserve seed numbers.
	const baseSeeds = seeding.seeds.filter((id) => id === '' || byId.has(id));
	const seeds = baseSeeds.slice();
	// Apply logged bout-committee tableau swaps in order before play() / playRepechage().
	const rawSwaps = get(state, 'swap', event, seeding.id) ?? [];
	const appliedSwaps: { index: number; a: string; b: string; reason: string }[] = [];
	rawSwaps.forEach((swap, index) => {
		const [a, b] = swap.pair;
		if (!a || !b || a === b) return;
		const posA = seeds.indexOf(a);
		const posB = seeds.indexOf(b);
		if (posA === -1 || posB === -1) return;
		seeds[posA] = b;
		seeds[posB] = a;
		appliedSwaps.push({ index, a, b, reason: swap.reason ?? '' });
	});
	const activeSeeds = seeds.filter(Boolean);
	const seedOf = new Map<string, number>();
	seeds.forEach((id, index) => {
		if (id) seedOf.set(id, index + 1);
	});
	const joiningExempt = new Set(exemptIds.filter((id) => seedOf.has(id)));
	const remainingExempt = spec.exempt ? [] : exemptIds.filter((id) => !seedOf.has(id));
	const bypassIds = (seeding.bypass ?? []).filter((id) => entered.has(id) && !seedOf.has(id));
	const bypassedSet = new Set(bypassIds);
	const upstreamBypassed = new Set((before?.bypassed ?? []).map((line) => line.id));

	const rawTo = seeding.to ?? spec.to;
	const stopAt = isDeTarget(rawTo) ? rawTo : 1;
	const rawRepechage = seeding.repechage ?? spec.repechage;
	const repechageFrom: RepechageFrom | null =
		isRepechageFrom(rawRepechage) &&
		(stopAt === 1 || stopAt === 8 || (rawRepechage === 64 && stopAt === 32))
			? rawRepechage
			: null;
	const rawPlacement =
		stopAt === 1
			? (seeding.placement ?? spec.placement ?? (seeding.third ? 4 : undefined))
			: undefined;
	const placementStart: PlacementRound | null = isPlacementRound(rawPlacement)
		? repechageFrom && rawPlacement > 8
			? 8
			: rawPlacement
		: null;

	let bracketSize = 2;
	while (bracketSize < seeds.length) bracketSize *= 2;
	const targetSize = stopAt > 1 ? stopAt : 8;
	const useRepechage = !!repechageFrom && bracketSize > targetSize && repechageFrom > targetSize;

	const readScore = (key: string) =>
		state.get(keys.de(event, seeding.id, key))?.length === 1
			? get(state, 'de', event, seeding.id, key)
			: undefined;

	// FIE o.82.4.a: preserve pool rankings within each elimination group. In formula A
	// the exempt, bypass and preliminary qualifiers form distinct bands (o.87.2–5).
	// Without pools, o.82.4.b calls for the ranking before lots. Legacy draws store
	// only the drawn order. Do not infer a historical ranking from editable entries.
	const initialPlace = new Map<string, number>();
	if (before) {
		const exemptOffset = exemptIds.length + 1;
		exemptIds.forEach((id, idx) => {
			if (joiningExempt.has(id)) initialPlace.set(id, idx + 1);
		});
		const bypassOffset = exemptOffset + 100_000;
		for (const line of before.bypassed) {
			if (seedOf.has(line.id) && !initialPlace.has(line.id))
				initialPlace.set(line.id, exemptOffset + line.place);
		}
		for (const line of before.ranking) {
			if (seedOf.has(line.id) && !initialPlace.has(line.id))
				initialPlace.set(line.id, bypassOffset + line.place);
		}
	}
	// o.82.4.b. Never substitute today's roster for a missing snapshot.
	const policy = seeding.basis?.regulations;
	if (!before && policy?.eliminationOrder === 'preLot') {
		for (const row of seeding.basis?.field ?? [])
			if (seedOf.has(row.id)) initialPlace.set(row.id, row.place ?? Number.MAX_SAFE_INTEGER);
	}
	const initialRank = initialPlace.size ? initialPlace : undefined;

	// Resolve scores to a fixed point across main, repêchage, final-of-8, and placement rounds.
	const evaluate = (results: Record<string, string>) => {
		const rep = useRepechage
			? playRepechage(seeds, results, repechageFrom, stopAt, initialRank)
			: null;
		const mainTables = rep ? rep.mainTables : play(seeds, results, stopAt);
		const placementSource = rep ? rep.finalTables : mainTables;
		const placements =
			placementStart && stopAt === 1
				? playPlacements(placementSource, results, placementStart)
				: null;
		return { rep, mainTables, placements };
	};
	// Rebuild from the live log on each projection, including after a merge or undo.
	// Each pass resolves another layer of the acyclic feeder graph.
	let correction = initialCorrections();
	let current = evaluate(correction.winners);
	while (correction.kind === 'propagating') {
		correction = advanceCorrections(
			correction,
			[
				...current.mainTables.flat(),
				...(current.rep?.repechageTables.flatMap((round) => (round.waiting ? [] : round.bouts)) ??
					[]),
				...(current.rep?.finalTables.flat() ?? []),
				...(current.placements?.tables.flatMap((round) => round.bouts) ?? [])
			],
			readScore
		);
		if (correction.kind === 'propagating') current = evaluate(correction.winners);
	}
	const results = correction.winners;

	const side = (id: string | null) =>
		id ? { seed: sure(seedOf.get(id)), fencer: sure(byId.get(id)) } : null;
	const shape = (
		key: string,
		name: string,
		number: number,
		pair: [string | null, string | null],
		bye: boolean
	) => {
		const decision = correction.decisions.get(key);
		const kept = decision?.kind === 'scored' ? decision.result : null;
		const bouts = `de/${seeding.id}/${key}`;
		return {
			key,
			name,
			number,
			top: side(pair[0]),
			bottom: side(pair[1]),
			bye,
			// A result belongs to this pairing only. A walkover has no fencing time.
			...(kept?.hits && { scoredAt: state.get(keys.de(event, seeding.id, key))?.[0]?.at }),
			hits: kept?.hits ?? null,
			winner: kept ? (kept.winner === 0 ? ('top' as const) : ('bottom' as const)) : null,
			// The loser left without fencing it: they withdrew, or were excluded.
			out: kept?.out ?? null,
			place: bouts,
			where: whereOf(state, event, bouts)
		};
	};

	const shaped = current.mainTables.map((bouts) => {
		const size = bouts.length * 2;
		const name = TABLES[size] ?? `Table of ${size}`;
		return {
			size,
			name,
			bouts: bouts.map((bout, index) => {
				const bye = !!bout.bye;
				const made = shape(bout.key, name, index + 1, bout.fencers, bye);
				// A bye's winner is known with no score.
				if (bye && bout.winner) made.winner = bout.winner === bout.fencers[0] ? 'top' : 'bottom';
				return made;
			})
		};
	});

	const shapedRepechage = (current.rep?.repechageTables ?? []).map((round) => ({
		id: round.id,
		round: round.round,
		size: round.size,
		name: round.name,
		waiting: round.waiting,
		bouts: round.bouts.map((bout, index) => {
			const made = shape(bout.key, round.name, index + 1, bout.fencers, bout.bye);
			if (bout.bye && bout.winner) made.winner = bout.winner === bout.fencers[0] ? 'top' : 'bottom';
			return made;
		})
	}));

	const shapedFinal = (current.rep?.finalTables ?? []).map((bouts) => {
		const size = bouts.length * 2;
		const name = FINAL_TABLES[size] ?? `Table of ${size}`;
		return {
			size,
			name,
			bouts: bouts.map((bout, index) => {
				const bye =
					!current.rep?.finalWaiting && bout.fencers.includes(null) && bout.winner !== null;
				const made = shape(bout.key, name, index + 1, bout.fencers, bye);
				if (bye && bout.winner) made.winner = bout.winner === bout.fencers[0] ? 'top' : 'bottom';
				return made;
			})
		};
	});

	const shapedPlacements = (current.placements?.tables ?? []).map((round) => ({
		id: round.id,
		from: round.from,
		to: round.to,
		size: round.size,
		name: round.name,
		bouts: round.bouts.map((bout, index) => {
			const made = shape(bout.key, round.name, index + 1, bout.fencers, bout.bye);
			if (bout.bye && bout.winner) made.winner = bout.winner === bout.fencers[0] ? 'top' : 'bottom';
			return made;
		})
	}));

	const third =
		shapedPlacements.flatMap((table) => table.bouts).find((bout) => bout.key === '3/1') ?? null;

	const all = [
		...shaped.flatMap((table) => table.bouts),
		...shapedRepechage.flatMap((table) => table.bouts),
		...shapedFinal.flatMap((table) => table.bouts),
		...shapedPlacements.flatMap((table) => table.bouts)
	];
	// o.79.1–2: withdrawal keeps a place, exclusion removes it. Moving others up
	// under t.149.2 is a separate, recorded decision about actual points.
	const gone = new Map<string, Out>();
	for (const bout of all) {
		if (bout.out && bout.winner) {
			gone.set(sure(bout.winner === 'top' ? bout.bottom : bout.top).fencer.id, bout.out);
		}
	}

	const placed = current.rep
		? new Map(current.rep.placed)
		: places(seeds, results, stopAt, initialRank);
	if (current.placements) {
		for (const id of current.placements.replaced) placed.delete(id);
		for (const [id, place] of current.placements.placed) placed.set(id, place);
	}

	const q = current.rep
		? { winners: current.rep.advancing, finished: current.rep.finished }
		: qualifiers(seeds, results, stopAt);
	const decided =
		stopAt === 1 ? placed.size === activeSeeds.length && !current.rep?.finalWaiting : q.finished;
	const rankedRows = activeSeeds
		.filter((id) => placed.has(id))
		.map((id) => ({
			place: sure(placed.get(id)),
			fencer: sure(byId.get(id)),
			// o.79.1: a withdrawal keeps its place and is recorded as "Did Not Finish".
			note: gone.get(id) === 'withdrew' ? 'Did not finish' : ''
		}))
		.toSorted(
			(a, b) => a.place - b.place || sure(seedOf.get(a.fencer.id)) - sure(seedOf.get(b.fencer.id))
		);
	const placedRows = rankedRows.filter((row) => gone.get(row.fencer.id) !== 'excluded');
	const advancingIds = stopAt > 1 ? q.winners.filter((id) => gone.get(id) !== 'excluded') : [];
	const advancingRows =
		stopAt > 1 && decided
			? advancingIds.map((id, index) => ({
					place: index + 1,
					fencer: sure(byId.get(id)),
					note: ''
				}))
			: [];
	// Those cut after the upstream stage (excluding fencers bypassing this prelim DE), then those
	// eliminated in even earlier stages (o.82.5).
	const cutFromBefore = before
		? before.ranking.filter((line) => !seedOf.has(line.id) && !bypassedSet.has(line.id))
		: [];
	const upstreamEliminated: StageHandoff['eliminated'] = [
		...cutFromBefore.map((line, index) => ({
			fencer: line.fencer,
			note: '',
			tied: line.place === cutFromBefore[index - 1]?.place
		})),
		...(before?.eliminated ?? [])
	];
	// Exempt entrants and bypasses can change the size of the field above these slots.
	const cutPlaced = eliminationPlaces(upstreamEliminated, activeSeeds.length);
	const priorVacancies = new Set(
		upstreamEliminated.filter((row) => row.vacant).map((row) => row.fencer.id)
	);
	// And last, with no place: those excluded here, and those unplaced in earlier stages.
	const excludedHere = activeSeeds
		.filter((id) => gone.get(id) === 'excluded')
		.map((id) => ({ fencer: sure(byId.get(id)), note: 'Excluded' }));
	const corrected =
		decided && stopAt === 1
			? classification(
					[...rankedRows, ...cutPlaced],
					new Set([...priorVacancies, ...excludedHere.map((row) => row.fencer.id)]),
					initialRank ?? seedOf,
					policy?.exclusionPolicy === 'points',
					get(state, 'classification', event, seeding.id)
				)
			: null;
	const unplaced = [
		...(corrected?.vacancies.map(({ fencer }) => ({ fencer, note: 'Excluded' })) ?? excludedHere),
		...(before?.unplaced ?? []).filter((row) => !corrected || !priorVacancies.has(row.fencer.id))
	];
	const beforePlace = new Map(before?.ranking.map((line) => [line.id, line.place]));

	const fencedIds = new Set<string>();
	for (const bout of all) {
		if (bout.bye || !bout.winner) continue;
		if (bout.top) fencedIds.add(bout.top.fencer.id);
		if (bout.bottom) fencedIds.add(bout.bottom.fencer.id);
	}
	const manualSwaps = appliedSwaps.map(({ index, a, b, reason }) => ({
		index,
		pair: [sure(byId.get(a)), sure(byId.get(b))] as [Fencer, Fencer],
		seedA: sure(seedOf.get(a)),
		seedB: sure(seedOf.get(b)),
		reason,
		fenced: fencedIds.has(a) || fencedIds.has(b)
	}));

	return {
		id: seeding.id,
		...(spec.quarterNeutral && { quarterNeutral: true }),
		...(spec.minimumRest && { minimumRest: spec.minimumRest }),
		...(spec.judgesFrom !== undefined && { judgesFrom: spec.judgesFrom }),
		held: Boolean(seeding.held),
		to: stopAt,
		repechageFrom: useRepechage ? repechageFrom : null,
		placement: placementStart,
		seeds: activeSeeds.map((id) => ({ seed: sure(seedOf.get(id)), fencer: sure(byId.get(id)) })),
		advancing: advancingIds.map((id, index) => ({
			seed: sure(seedOf.get(id)),
			place: beforePlace.get(id) ?? index + 1,
			fencer: sure(byId.get(id))
		})),
		bypassed: bypassIds.map((id, index) => ({
			id,
			place: beforePlace.get(id) ?? index + 1,
			fencer: sure(entered.get(id))
		})),
		exempt: remainingExempt,
		// The upstream stage changed after this tableau was made, and a different field would go
		// through, or in a different order (leaving aside those only lots separate).
		stale:
			!!before &&
			staleDraw(before, [
				...bypassIds,
				// Compare qualification with the original draw. A recorded swap changes
				// positions deliberately, while a removed qualifier must invalidate the draw.
				...seeding.seeds.filter((id) => id && !joiningExempt.has(id) && !upstreamBypassed.has(id))
			]),
		tables: shaped,
		repechage: shapedRepechage,
		final: shapedFinal,
		finalWaiting: current.rep?.finalWaiting ?? false,
		swaps: (current.rep?.swaps ?? []).map((swap) => ({
			round: swap.round,
			moved: sure(byId.get(swap.moved)),
			swappedWith: sure(byId.get(swap.swappedWith))
		})),
		manualSwaps,
		fencedIds,
		placements: shapedPlacements,
		third,
		// Bouts with both fencers known and no result: what's ready to be fenced, and so to print.
		ready: all.filter((bout) => bout.top && bout.bottom && !bout.winner),
		remaining: all.filter((bout) => !bout.bye && !bout.winner).length,
		finished: decided,
		review: corrected?.review,
		places: corrected?.places ?? [
			...advancingRows,
			...placedRows,
			...(decided ? cutPlaced.filter((row) => !priorVacancies.has(row.fencer.id)) : [])
		],
		unplaced: decided ? unplaced : unplaced.filter((row) => seedOf.has(row.fencer.id)),
		eliminatedAll: [
			...rankedRows.map(({ fencer, note, place }, index) => ({
				fencer,
				note,
				tied: place === rankedRows[index - 1]?.place,
				vacant: gone.get(fencer.id) === 'excluded'
			})),
			// Keep the recorded order of the pool cut beyond its immediate tableau.
			...cutFromBefore.map(({ fencer }) => ({ fencer, note: '' })),
			...(before?.eliminated ?? [])
		],
		unplacedAll: unplaced
	};
}

export type DrawnPools = NonNullable<ReturnType<typeof drawnRound>>;
export type DrawnTableau = NonNullable<ReturnType<typeof drawnDeStage>>;

/** Checks whether two fencers in a drawn tableau may be swapped by the bout committee. */
export function canSwapInTableau(
	table: DrawnTableau,
	a: string,
	b: string
): { ok: true } | { ok: false; reason: 'same' | 'missing' | 'fenced' } {
	if (!a || !b || a === b) return { ok: false, reason: 'same' };
	const inTable = new Set(table.seeds.map((s) => s.fencer.id));
	if (!inTable.has(a) || !inTable.has(b)) return { ok: false, reason: 'missing' };
	if (table.fencedIds.has(a) || table.fencedIds.has(b)) return { ok: false, reason: 'fenced' };
	return { ok: true };
}

/**
 * Whether changing an already-scored DE bout affects any scored downstream bout in the same
 * tableau (later main round, 3rd-place, repêchage, final-of-8, or placement match).
 */
export function hasDownstreamScores(table: DrawnTableau, boutKey: string): boolean {
	const rounds = tableauRounds(table);
	const sourceRoundIndex = rounds.findIndex((round) =>
		round.bouts.some((bout) => bout.key === boutKey)
	);
	if (sourceRoundIndex === -1) return false;
	const sourceBout = at(rounds, sourceRoundIndex).bouts.find((bout) => bout.key === boutKey);
	if (!sourceBout?.winner) return false;
	const participants = new Set(
		[sourceBout.top?.fencer.id, sourceBout.bottom?.fencer.id].filter((id): id is string =>
			Boolean(id)
		)
	);
	if (!participants.size) return false;
	for (const round of rounds.slice(sourceRoundIndex + 1)) {
		for (const bout of round.bouts) {
			if (bout.bye || !bout.winner) continue;
			if (
				(bout.top && participants.has(bout.top.fencer.id)) ||
				(bout.bottom && participants.has(bout.bottom.fencer.id))
			) {
				return true;
			}
		}
	}
	return false;
}

export type TableauSection = 'main' | 'repechage' | 'final' | 'placement';
export type TableauRound = {
	id: string;
	section: TableauSection;
	size: number;
	/** Table threshold for officials, call room and scheduling. */
	policySize: number;
	placement?: { from: number; to: number };
	name: string;
	waiting?: boolean;
	bouts: DrawnTableau['tables'][number]['bouts'];
};

/** Every round of a drawn tableau in display order: main, repêchage, final of 8, and placements. */
export function tableauRounds(table: DrawnTableau): TableauRound[] {
	return [
		...table.tables.map((round) => ({
			id: `main-${round.size}`,
			section: 'main' as const,
			policySize: round.size,
			size: round.size,
			name: round.name,
			bouts: round.bouts
		})),
		...table.repechage.map((round) => ({
			id: round.id,
			section: 'repechage' as const,
			policySize: round.size,
			size: round.size,
			name: round.name,
			waiting: round.waiting,
			bouts: round.bouts
		})),
		...table.final.map((round) => ({
			id: `final-${round.size}`,
			section: 'final' as const,
			policySize: round.size,
			size: round.size,
			name: round.name,
			waiting: table.finalWaiting,
			bouts: round.bouts
		})),
		...table.placements.map((round) => ({
			id: round.id,
			section: 'placement' as const,
			policySize: 2 ** Math.ceil(Math.log2(round.to)),
			placement: { from: round.from, to: round.to },
			size: round.size,
			name: round.name,
			bouts: round.bouts
		}))
	];
}

/** Every bout across a drawn tableau (main, repêchage, final of 8, and placement matches). */
export const tableauBouts = (table: DrawnTableau) =>
	tableauRounds(table).flatMap((round) => round.bouts);

export type BarrageBout = {
	key: string;
	right: Fencer;
	left: Fencer;
	result: { hits: [number, number]; winner: Side } | null;
};

export type KeptRuling = Kept<'ruling'>;
export type BarrageState = {
	ruling?: { basis: string; spots: number; tied: Fencer[]; selected: string[]; reason: string };
	exemption?: boolean;
	draw: string;
	place: number;
	spots: number;
	fencers: Fencer[];
	bouts: BarrageBout[];
	ranking: (ReturnType<typeof rank>[number] & { fencer: Fencer })[];
	complete: boolean;
	stillTied: boolean;
	remaining: number;
	resolvedRanking: DrawnPools['ranking'];
};

function poolBarrage(
	state: State,
	event: string,
	drawn: DrawnPools,
	cut: Extract<Round, { kind: 'cut' }> | null,
	bypassPlaces = 0,
	legacyTableau = false
): BarrageState | null {
	const exemption = bypassPlaces > 0;
	if (
		(!exemption && (!cut?.barrage || cut.keep === null)) ||
		drawn.bouts === 0 ||
		drawn.fenced !== drawn.bouts
	)
		return null;
	// o.86.2 separates the final exemption, not the ordinary o.73.3 cut.
	// Unlike the o.85.4 lot this uses the ranking after pools.
	const keep = exemption ? bypassPlaces : cutKeep(cut, drawn.ranking.length);
	const need = barrageNeeded(drawn.ranking, keep);
	if (!need) return null;
	const barrageDraw = exemption ? `exemption-${drawn.draw}` : `barrage-${drawn.draw}`;
	// Older draws did not record an exemption fence-off. Never reopen those events.
	if (exemption && legacyTableau) {
		const prefix = `event/${event}/bout/${barrageDraw}/`;
		let recorded = false;
		for (const key of state.keys()) {
			if (key.startsWith(prefix)) {
				recorded = true;
				break;
			}
		}
		if (!recorded) return null;
	}
	const tiedFencers = need.tied.map((line) => line.fencer);
	const byId = new Map(tiedFencers.map((f) => [f.id, f]));
	const bouts: BarrageBout[] = [];
	const scoredBouts: Bout[] = [];

	for (let i = 0; i < tiedFencers.length; i++) {
		for (let j = i + 1; j < tiedFencers.length; j++) {
			const right = at(tiedFencers, i);
			const left = at(tiedFencers, j);
			const key = keys.bout(event, barrageDraw, right.id, left.id);
			const found =
				state.get(key)?.length === 1
					? get(state, 'bout', event, barrageDraw, right.id, left.id)
					: undefined;
			const oriented = found && (right.id > left.id ? mirrored(found) : found);
			const winner: Side = oriented?.winner === 0 ? 'right' : 'left';
			const result = oriented ? { hits: oriented.hits, winner } : null;
			bouts.push({ key, right, left, result });
			if (result) {
				scoredBouts.push({
					left: left.id,
					right: right.id,
					score: [result.hits[1], result.hits[0]],
					winner: result.winner
				});
			}
		}
	}

	let miniRank = rank(
		tiedFencers.map((f) => f.id),
		scoredBouts
	).map((line) => ({ ...line, fencer: sure(byId.get(line.id)) }));
	const unfenced = bouts.filter((b) => !b.result).length;
	// Only a committee decision can split a persistent tie. Scope it to the
	// exact boundary, participants and scores. Replaying a bout invalidates it.
	const residual = unfenced === 0 ? barrageNeeded(miniRank, need.spots) : null;
	let ruling: BarrageState['ruling'];
	if (residual) {
		const basis = JSON.stringify([need.place, need.spots, bouts.map((b) => [b.key, b.result])]);
		const decision =
			state.get(keyOf('ruling', event, barrageDraw))?.length === 1
				? get(state, 'ruling', event, barrageDraw)
				: undefined;
		const selected = new Set(decision?.selected);
		const tied = residual.tied.map((line) => sure(byId.get(line.id)));
		const valid =
			decision?.basis === basis &&
			!!decision.reason.trim() &&
			selected.size === residual.spots &&
			decision.selected.length === selected.size &&
			tied.filter((f) => selected.has(f.id)).length === selected.size;
		ruling = {
			basis,
			tied,
			spots: residual.spots,
			selected: valid ? [...selected] : [],
			reason: valid ? decision.reason : ''
		};
		if (valid)
			miniRank = miniRank
				.map((row) =>
					row.place === residual.place && !selected.has(row.id)
						? { ...row, place: row.place + residual.spots }
						: row
				)
				.toSorted((a, b) => a.place - b.place);
	}
	const stillTied = !!residual && !ruling?.selected.length;
	const complete = unfenced === 0 && !stillTied;

	// Once resolved, splice the barrage-ordered band back into the overall ranking with distinct
	// places across the cut so seedTableau() promotes the exact `keep` qualifiers cleanly.
	let resolvedRanking = drawn.ranking;
	if (complete) {
		const originalById = new Map(need.tied.map((line) => [line.id, line]));
		const below = drawn.ranking.filter((line) => line.place > need.place);
		const spliced = miniRank.map((entry, idx) => ({
			...sure(originalById.get(entry.id)),
			place: exemption
				? need.place + entry.place - 1
				: idx < need.spots
					? need.place
					: need.place + need.spots
		}));
		resolvedRanking = [...need.above, ...spliced, ...below];
	}

	return {
		draw: barrageDraw,
		...(ruling && { ruling }),
		...(exemption ? { exemption: true } : {}),
		place: need.place,
		spots: need.spots,
		fencers: tiedFencers,
		bouts,
		ranking: miniRank,
		complete,
		stillTied,
		remaining: complete ? 0 : Math.max(1, unfenced),
		resolvedRanking
	};
}

export type PoolStage = {
	phase: StagePhase;
	kind: 'pools';
	/** 1-based position among playable stages in this event. */
	stage: number;
	/** 1-based pool-round ordinal (for `keys.pools(event, ordinal)`). */
	ordinal: number;
	spec: Extract<Round, { kind: 'pools' }>;
	cut: Extract<Round, { kind: 'cut' }> | null;
	drawn: DrawnPools | null;
	barrage: BarrageState | null;
	before: StageHandoff | null;
};

export type DeStage = {
	phase: StagePhase;
	kind: 'de';
	/** 1-based position among playable stages in this event. */
	stage: number;
	/** 1-based DE-round ordinal (for `keys.tableau(event, ordinal)`). */
	ordinal: number;
	spec: Extract<Round, { kind: 'de' }>;
	teamDraw?: Regulations['teamDraw'];
	table: DrawnTableau | null;
	before: StageHandoff | null;
};

export type CompetitionStage = PoolStage | DeStage;

function poolHandoff(
	drawn: DrawnPools,
	cut: Extract<Round, { kind: 'cut' }> | null,
	barrage: BarrageState | null,
	phase: StagePhase,
	earlierPools?: Readonly<Record<string, string[]>>
): StageHandoff {
	// o.73.3 is decided on the original pool indices. A tie can span both the
	// o.86.2 exemption and the ordinary cut. Reordering that group for the
	// exemption must not shrink the field when seeding or checking a saved draw.
	const effectiveCut =
		barrage?.exemption && cut?.keep != null
			? {
					kind: 'cut' as const,
					keep: promoted(drawn.ranking, cutKeep(cut, drawn.ranking.length)).length
				}
			: cut;
	const priorPools: Record<string, string[]> = {};
	drawn.pools.forEach((pool, poolIdx) => {
		const token = `${drawn.draw}:${poolIdx}`;
		for (const fencer of pool.fencers) {
			priorPools[fencer.id] = [token, ...(earlierPools?.[fencer.id] ?? [])];
		}
	});
	return {
		draw: drawn.draw,
		from: 'pools',
		complete: phase === 'complete',
		remaining: drawn.bouts - drawn.fenced + (barrage ? barrage.remaining : 0),
		ranking: barrage?.complete ? barrage.resolvedRanking : drawn.ranking,
		cut: effectiveCut,
		counted: drawn.counted,
		exempt: drawn.exempt,
		lateIds: drawn.late.map((added) => added.fencer.id),
		bypassed: [],
		eliminated: drawn.eliminated,
		unplaced: drawn.unplaced,
		poolOut: drawn.out,
		priorPools
	};
}

function deHandoff(table: DrawnTableau, poolOut: PoolOut[], phase: StagePhase): StageHandoff {
	return {
		draw: table.id,
		from: 'de',
		complete: phase === 'complete',
		remaining: table.remaining,
		ranking: table.advancing.map((one) => ({
			id: one.fencer.id,
			place: one.place,
			fencer: one.fencer
		})),
		cut: null,
		counted: [],
		exempt: table.exempt,
		bypassed: table.bypassed,
		eliminated: table.eliminatedAll,
		unplaced: table.unplacedAll,
		poolOut
	};
}

/**
 * Every playable stage of an event in order (pools and direct elimination rounds), chaining each
 * stage's output into the next via a uniform `StageHandoff`.
 */
export function stages(state: State, event: string): CompetitionStage[] {
	const list = plan(state, event);
	const out: CompetitionStage[] = [];
	const carry: { before: StageHandoff | null } = { before: null };
	let poolOrdinal = 0;
	let deOrdinal = 0;
	const contested = (key: string) => (state.get(key)?.length ?? 0) > 1;
	const planConflict =
		contested(keys.rounds(event)) ||
		(!get(state, 'rounds', event) &&
			(contested(keys.format(event)) || contested(keys.targets(event))));
	let stageNumber = 0;

	for (let index = 0; index < list.length; index++) {
		const round = at(list, index);
		if (round.kind === 'cut') continue;
		stageNumber++;
		const upstream = carry.before;
		const previous = out.at(-1)?.phase ?? 'start';
		if (round.kind === 'pools') {
			poolOrdinal++;
			const next = list[index + 1];
			const cut = next?.kind === 'cut' ? next : null;
			const savedPools = get(state, 'pools', event, poolOrdinal);
			const drawn =
				stageNumber === 1 || upstream
					? drawnRound(state, event, savedPools, round, upstream)
					: null;
			const prelim = list[index + (cut ? 2 : 1)];
			const rules =
				savedPools?.basis?.regulations ?? competitionRegulations(state, event, poolOrdinal);
			const bypass = prelim?.kind === 'de' ? (prelim.bypass ?? 0) : 0;
			const exemption =
				drawn &&
				bypass &&
				!cut?.barrage &&
				rules.bypassTie === 'barrage' &&
				promoted(drawn.ranking, cutKeep(cut, drawn.ranking.length)).length > bypass
					? bypass
					: 0;
			// A corrected score may create a new tie after a modern tableau was drawn.
			const legacyTableau =
				exemption && !savedPools?.basis ? get(state, 'tableau', event, deOrdinal + 1) : undefined;
			const barrage = drawn
				? poolBarrage(
						state,
						event,
						drawn,
						cut,
						exemption,
						legacyTableau?.pools === drawn.draw && !legacyTableau.basis
					)
				: null;
			const phase = advanceStage(
				previous,
				planConflict || contested(keys.pools(event, poolOrdinal))
					? { kind: 'conflict' }
					: drawn
						? {
								kind: 'pools',
								stale: drawn.stale,
								disputed: drawn.disputed,
								bouts: drawn.bouts,
								fenced: drawn.fenced,
								barragePending: !!barrage && !barrage.complete
							}
						: { kind: 'planned' }
			);
			out.push({
				kind: 'pools',
				stage: stageNumber,
				phase,
				ordinal: poolOrdinal,
				spec: round,
				cut,
				drawn,
				barrage,
				before: upstream
			});
			carry.before = drawn ? poolHandoff(drawn, cut, barrage, phase, upstream?.priorPools) : null;
		} else {
			deOrdinal++;
			const table =
				stageNumber === 1 || upstream
					? drawnDeStage(state, event, deOrdinal, round, upstream)
					: null;
			const phase = advanceStage(
				previous,
				planConflict ||
					contested(keys.tableau(event, deOrdinal)) ||
					(table && contested(keyOf('classification', event, table.id)))
					? { kind: 'conflict' }
					: table
						? {
								kind: 'de',
								stale: table.stale,
								started: table.fencedIds.size > 0,
								finished: table.finished,
								reviewPending: !!table.review?.pending
							}
						: { kind: 'planned' }
			);
			out.push({
				kind: 'de',
				stage: stageNumber,
				phase,
				ordinal: deOrdinal,
				...(stageNumber === 1 && competitionRegulations(state, event).teamDraw
					? { teamDraw: competitionRegulations(state, event).teamDraw }
					: {}),
				spec: round,
				table,
				before: upstream
			});
			carry.before = table ? deHandoff(table, upstream?.poolOut ?? [], phase) : null;
		}
	}
	return out;
}

/**
 * Who enters a stage before it is drawn, in seeded order, along with which exempt fencers join
 * here vs continue waiting for a later stage, and any top pool qualifiers bypassing a prelim DE.
 */
export function stageSeeds(
	stage: CompetitionStage,
	present: Fencer[],
	exemptNow: string[],
	random: () => number = Math.random,
	sourceOrder: string[] = [],
	config?: SeedingConfig
) {
	if (stage.stage === 1) {
		const field = present.filter((fencer) => !exemptNow.includes(fencer.id));
		const policy = stage.kind === 'de' && !stage.spec.exempt ? stage.teamDraw : undefined;
		// FIE team draws depend only on official ranks. Give every unranked team
		// its own lot, independent of secondary rankings and derived-event order.
		const teamRanks = policy
			? new Map(
					field.map(({ id, rank: position }) => [
						id,
						position && Number.isInteger(position) && position > 0 ? position : null
					])
				)
			: null;
		const baseOrder = teamRanks
			? seed(
					Array.from(teamRanks, ([id, position]) => ({ id, rank: position })),
					random
				)
			: seed(field, random, sourceOrder, config);
		let order = baseOrder;
		if (stage.kind === 'de' && !stage.spec.exempt) {
			if (policy && teamRanks) {
				const fallback = new Map(policy.fallback?.map((row) => [row.id, row.place]));
				const ranked = baseOrder.filter((id) => teamRanks.get(id) !== null);
				const tail = baseOrder.filter((id) => teamRanks.get(id) === null);
				// The base draw has already drawn equal unranked entries by lot.
				// Stable sorting preserves that lot for an unresolved fallback tie.
				const place = (id: string) => fallback.get(id) ?? Number.MAX_SAFE_INTEGER;
				order = [
					...drawTeamBands(ranked, policy.fixed, policy.band, random),
					...tail.toSorted((a, b) => place(a) - place(b))
				];
			} else if (stage.spec.fieBands) order = drawFieTeamPairs(baseOrder, random);
		}
		return {
			order,
			throughCount: order.length,
			joining: [] as string[],
			absentExempt: [] as string[],
			exempt: exemptNow,
			bypassed: [] as string[]
		};
	}
	const before = stage.before;
	if (!before)
		return {
			order: [] as string[],
			throughCount: 0,
			joining: [] as string[],
			absentExempt: [] as string[],
			exempt: [] as string[],
			bypassed: [] as string[]
		};
	const rawThrough =
		before.from === 'pools'
			? seedTableau(before.ranking, cutKeep(before.cut, before.ranking.length), random)
			: before.ranking.map((line) => line.id);
	const bypassCount =
		stage.kind === 'de' && stage.spec.to && stage.spec.bypass && before.from === 'pools'
			? Math.min(stage.spec.bypass, rawThrough.length)
			: 0;
	// A completed o.86.2 barrage has already separated the exemption boundary in poolHandoff.
	const bypassed = bypassCount ? rawThrough.slice(0, bypassCount) : [];
	const through = bypassCount ? rawThrough.slice(bypassCount) : rawThrough;
	const upstreamBypassed = before.bypassed.map((line) => line.id);
	const here = new Set(present.map((fencer) => fencer.id));
	const joining = stage.spec.exempt ? before.exempt.filter((id) => here.has(id)) : [];
	const absentExempt = stage.spec.exempt ? before.exempt.filter((id) => !here.has(id)) : [];
	const exemptOrder =
		stage.kind === 'de' && stage.spec.exempt && stage.spec.fieBands
			? drawFieBands(
					before.exempt.map((id) => (here.has(id) ? id : '')),
					random
				)
			: joining;
	const combined = [...exemptOrder, ...upstreamBypassed, ...through];
	const order =
		stage.kind === 'de' && stage.spec.fieBands && !stage.spec.exempt
			? drawFieTeamPairs(combined, random)
			: combined;
	return {
		order,
		throughCount: upstreamBypassed.length + through.length,
		joining,
		absentExempt,
		exempt: stage.spec.exempt ? [] : before.exempt,
		bypassed
	};
}

/**
 * A round of pools as drawn, each pool with its sheet and bout order, or null before the draw.
 * A second or third round is seeded from the stage before, and ranks its fencers on contiguous
 * pool rounds unless set to stand alone.
 */
export function pools(state: State, event: string, round = 1): DrawnPools | null {
	const found = stages(state, event).find(
		(one): one is PoolStage => one.kind === 'pools' && one.ordinal === round
	);
	return found?.drawn ?? null;
}

/** A direct elimination stage as it stands, and the event's places as far as they're decided. */
export function tableau(state: State, event: string, round = 1): DrawnTableau | null {
	const found = stages(state, event).find(
		(one): one is DeStage => one.kind === 'de' && one.ordinal === round
	);
	return found?.table ?? null;
}

/** The key and value that record a direct elimination bout's score. */
export function tableScore(
	event: string,
	seeding: string,
	bout: string,
	pair: [string, string],
	hits: [number, number] | null,
	winner: 'top' | 'bottom',
	out?: Out
) {
	return put('de', event, seeding, bout, {
		fencers: pair,
		hits,
		winner: winner === 'top' ? 0 : 1,
		...(out && { out })
	});
}

/** Only the opening draw admits late arrivals. Exempt entrants join at a later stage. */
export function unassignedArrivals(
	first: CompetitionStage | undefined,
	present: readonly Fencer[]
): Fencer[] {
	if (!first) return [];
	const draw = first.kind === 'pools' ? first.drawn : first.table;
	if (!draw) return [];
	const assigned = new Set(draw.exempt);
	if ('pools' in draw) {
		for (const pool of draw.pools) for (const fencer of pool.fencers) assigned.add(fencer.id);
	} else {
		for (const entry of draw.seeds) assigned.add(entry.fencer.id);
	}
	return present.filter((fencer) => !assigned.has(fencer.id));
}

/** A completed later round cannot validate a draw based on superseded seeding. */
export function firstStaleStage(list: readonly CompetitionStage[]) {
	return list.find((s) => s.phase === 'stale');
}

/** Use the earliest unresolved stage, including after an upstream correction. */
function currentStage(list: readonly CompetitionStage[]) {
	return list.find((stage) => stage.phase !== 'complete') ?? list.at(-1);
}

export function competitionProgress(list: readonly CompetitionStage[], present: Fencer[]) {
	const unassigned = unassignedArrivals(list[0], present);
	const stale = firstStaleStage(list);
	const current = unassigned.length ? list[0] : currentStage(list);
	return {
		current,
		unassigned,
		stale,
		final: !unassigned.length && list.at(-1)?.phase === 'complete',
		blocked: (stage: CompetitionStage) =>
			(stage.stage > 1 && unassigned.length > 0) || (!!stale && stale.stage < stage.stage)
	};
}

/**
 * Where everyone finished, or stands so far: from the event's last stage (tableau or pools).
 * Null until the last stage has something to say.
 */
export function standings(state: State, event: string) {
	const list = stages(state, event);
	const last = list.at(-1);
	if (!last) return null;
	const { final } = competitionProgress(
		list,
		fencers(state, event).filter((f) => f.present)
	);
	if (last.kind === 'de') {
		const table = last.table;
		return (
			table && {
				final,
				places: table.places,
				unplaced: table.unplaced
			}
		);
	}
	const drawn = last.drawn;
	if (!drawn || !drawn.fenced) return null;

	const ranked = drawn.ranking.map(({ place, fencer }) => ({
		place,
		fencer: fencer as Fencer,
		note: ''
	}));
	// Those cut or eliminated in earlier stages place below everyone in the last, once it's fenced.
	const cut = eliminationPlaces(drawn.eliminated, ranked.length).filter(
		(_, index) => !drawn.eliminated[index]?.vacant
	);
	return {
		final,
		places: [...ranked, ...(final ? cut : [])],
		unplaced: drawn.unplaced
	};
}

/**
 * Each fencer's initial seeding for the event (for pre-pool expectations and P-black):
 * once the first stage is drawn, its exact drawn order (exempt first, then stage seeds, then late
 * arrivals); before then, source-stage order (for derived events) and rankings.
 */
export function initialSeeds(
	state: State,
	event: string,
	drawn = stages(state, event)
): Map<string, number> {
	const first = drawn[0];
	if (first?.kind === 'pools' && first.drawn) {
		const draw = get(state, 'pools', event, 1);
		const order = [
			...new Set([
				...(draw?.exempt ?? []),
				...(draw?.order ?? []),
				...first.drawn.late.map((added) => added.fencer.id)
			])
		];
		return new Map(order.map((id, index) => [id, index + 1]));
	}
	if (first?.kind === 'de' && first.table) {
		const seeding = get(state, 'tableau', event, 1);
		const order = [
			...new Set([...(seeding?.exempt ?? []), ...first.table.seeds.map(({ fencer }) => fencer.id)])
		];
		return new Map(order.map((id, index) => [id, index + 1]));
	}
	return preSeeds(
		fencers(state, event),
		get(state, 'source', event)?.order ?? [],
		get(state, 'seeding', event)
	);
}

const sameName = (a: Details, b: Details) => called(a) === called(b);

/** A name alone is a review candidate, never sufficient to overwrite an entry. */
export function sameEntry(a: Details, b: Details) {
	const match = membershipMatch(a, b);
	if (match !== 'unknown') return match === 'same';
	return (
		sameName(a, b) &&
		((Boolean(a.club.trim()) && a.club.trim().toLowerCase() === b.club.trim().toLowerCase()) ||
			(Boolean(a.licence) && a.licence === b.licence))
	);
}

export function needsIdentityReview(a: Details, b: Details) {
	return sameName(a, b) && membershipMatch(a, b) === 'unknown';
}

const FIELDS = [
	'given',
	'family',
	'club',
	'division',
	'homeNation',
	'nation',
	'licence',
	'rating',
	'dob',
	'gender',
	...PLACES
] as const;
/** The later places that are kept: none is no key, as a list or the log gives it. */
const later = (given: Partial<Record<Place, number | null>>) =>
	Object.fromEntries(
		PLACES.slice(1).flatMap((place) => (given[place] ? [[place, given[place]]] : []))
	);
/** A fencer's details with these places, and no others. */
const withPlaces = (fencer: Details, given: Partial<Record<Place, number | null>>): Details => ({
	given: fencer.given,
	family: fencer.family,
	club: fencer.club,
	nation: fencer.nation,
	licence: fencer.licence,
	...federationSnapshot(fencer, fencer.federationKeys),
	rank: given.rank ?? null,
	...later(given),
	...(fencer.division && { division: fencer.division }),
	...(fencer.homeNation && { homeNation: fencer.homeNation }),
	...(fencer.rating && { rating: fencer.rating }),
	...(fencer.ratingReport && { ratingReport: fencer.ratingReport }),
	...(fencer.dob && { dob: fencer.dob }),
	...(fencer.gender && { gender: fencer.gender }),
	...(fencer.hidden && { hidden: true })
});

/** Extracts clean log-storable `Details` from a `Fencer`. */
export const detailsOf = (fencer: Fencer): Details => withPlaces(fencer, fencer);

export type StageCandidate = {
	fencer: Fencer;
	place: number | null;
	group: 'advanced' | 'eliminated';
};

/**
 * Ordered candidates available to seed a derived event from a drawn stage (pools or DE),
 * best-first, tagged with whether each fencer advanced or was eliminated in this stage.
 */
export function stageCandidates(stage: CompetitionStage): {
	draw: string;
	complete: boolean;
	candidates: StageCandidate[];
} | null {
	if (stage.kind === 'pools') {
		const drawn = stage.drawn;
		if (!drawn || (!drawn.fenced && !drawn.out.length)) return null;
		const { cut, ranking, complete } = poolHandoff(drawn, stage.cut, stage.barrage, stage.phase);
		const through = promoted(ranking, cutKeep(cut, ranking.length)).length;
		return {
			draw: drawn.draw,
			complete,
			candidates: ranking.map((line, index) => ({
				fencer: line.fencer,
				place: line.place,
				group: index < through ? 'advanced' : 'eliminated'
			}))
		};
	}
	const table = stage.table;
	if (!table) return null;
	if (table.review?.pending) return null;
	const inStage = new Set(table.seeds.map((seeded) => seeded.fencer.id));
	const placedInStage = table.places.filter((row) => inStage.has(row.fencer.id));
	if (table.to > 1) {
		const advancingIds = new Set(table.advancing.map((one) => one.fencer.id));
		const advancing: StageCandidate[] = table.finished
			? table.advancing.map((one, index) => ({
					fencer: one.fencer,
					place: index + 1,
					group: 'advanced'
				}))
			: [];
		const eliminated: StageCandidate[] = placedInStage
			.filter((row) => !advancingIds.has(row.fencer.id))
			.map((row) => ({
				fencer: row.fencer,
				place: row.place,
				group: 'eliminated'
			}));
		return {
			draw: table.id,
			complete: stage.phase === 'complete',
			candidates: [...advancing, ...eliminated]
		};
	}
	const placedIds = new Set([...placedInStage, ...table.unplaced].map((row) => row.fencer.id));
	const alive: StageCandidate[] = table.finished
		? []
		: table.seeds
				.filter((seeded) => !placedIds.has(seeded.fencer.id))
				.map((seeded) => ({
					fencer: seeded.fencer,
					place: null,
					group: 'advanced'
				}));
	const placedCandidates: StageCandidate[] = placedInStage.map((row) => ({
		fencer: row.fencer,
		place: row.place,
		group: table.finished && row.place === 1 ? 'advanced' : 'eliminated'
	}));
	return {
		draw: table.id,
		complete: stage.phase === 'complete',
		candidates: [...alive, ...placedCandidates]
	};
}

/** Filters and orders candidates from a stage into entries for a derived event. */
export function deriveFromStage(
	stage: CompetitionStage,
	slice: SourceSlice,
	selected?: string[]
): {
	draw: string;
	order: string[];
	fencers: { id: string; details: Details }[];
} | null {
	const info = stageCandidates(stage);
	if (!info) return null;
	const pickedSet = selected ? new Set(selected) : null;
	const chosen = info.candidates.filter((candidate) => {
		if (slice === 'selected') return pickedSet ? pickedSet.has(candidate.fencer.id) : false;
		if (slice === 'all') return true;
		if (slice === 'advanced') return candidate.group === 'advanced';
		if (slice === 'eliminated') return candidate.group === 'eliminated';
		return candidate.fencer.gender === slice;
	});
	return {
		draw: info.draw,
		order: chosen.map((candidate) => candidate.fencer.id),
		fencers: chosen.map((candidate) => ({
			id: candidate.fencer.id,
			details: detailsOf(candidate.fencer)
		}))
	};
}

/**
 * Checks whether an event is derived from another event's stage in the same competition,
 * whether that upstream stage has changed since derivation (`stale`), and what a refresh
 * would produce. Guarded against cyclic links.
 */
export function sourceStatus(state: State, event: string) {
	const source = get(state, 'source', event);
	if (!source || source.event === event || source.stage < 1) return null;
	// Guard against cycles in malformed logs.
	const seen = new Set([event]);
	let cursor: string | undefined = source.event;
	while (cursor) {
		if (seen.has(cursor)) return null;
		seen.add(cursor);
		cursor = get(state, 'source', cursor)?.event;
	}
	const parentStage = stages(state, source.event)[source.stage - 1] ?? null;
	if (!parentStage) {
		return {
			source,
			parentStage: null,
			stale: true,
			currentDraw: '',
			currentOrder: [] as string[],
			currentFencers: [] as { id: string; details: Details }[]
		};
	}
	const derived = deriveFromStage(parentStage, source.slice, source.order);
	const sameOrder =
		!!derived &&
		derived.draw === source.draw &&
		derived.order.length === source.order.length &&
		derived.order.every((id, index) => id === source.order[index]);
	return {
		source,
		parentStage,
		stale: !sameOrder,
		currentDraw: derived?.draw ?? '',
		currentOrder: derived?.order ?? [],
		currentFencers: derived?.fencers ?? []
	};
}

const named = (fencer: Details) => [fencer.given, fencer.family].filter(Boolean).join(' ');
const called = (fencer: Details) => `${fencer.given}\n${fencer.family}`.toLowerCase();

/** Prefer an explicit licence even if a namesake without one is earlier in the roster. */
export function matchingEntry(entered: Fencer[], fencer: Details) {
	return (
		(fencer.licence ? entered.find((one) => membershipMatch(one, fencer) === 'same') : undefined) ??
		entered.find((one) => sameEntry(one, fencer))
	);
}

/** Preserve omitted fields and protect the draw when applying a partial import. */
export const updatedEntry = (was: Fencer, now: Details, fixed: boolean): Details =>
	withPlaces(
		{
			given: now.given || was.given,
			family: now.family || was.family,
			club: fixed ? was.club : now.club || was.club,
			nation: now.nation || was.nation,
			licence: now.licence || was.licence,
			federationKeys: now.federationKeys ?? was.federationKeys,
			rank: null,
			division: fixed ? was.division : now.division || was.division,
			homeNation: fixed ? was.homeNation : now.homeNation || was.homeNation,
			rating: fixed ? was.rating : now.rating || was.rating,
			ratingReport: fixed ? was.ratingReport : (now.ratingReport ?? was.ratingReport),
			dob: now.dob || was.dob,
			gender: now.gender || was.gender,
			hidden: was.hidden || now.hidden
		},
		fixed ? was : Object.fromEntries(PLACES.map((place) => [place, now[place] ?? was[place]]))
	);

/**
 * What a list brings to those already entered: the fencers it adds, each once, and those it
 * changes, as a newer file corrects an older one. With the pools drawn (`fixed`) a fencer's club
 * and ranking stay as they are, since those decided the pools.
 *
 * One with the names of a fencer already entered, but not known to be them (another club, and
 * not the same licence), is `doubtful`: someone says whether it's the same person. Taken as the
 * same, what the list leaves empty stays as it was.
 */
export function mergeEntries(entered: Fencer[], list: Details[], fixed: boolean) {
	const added: Details[] = [];
	const changed: [id: string, fencer: Details][] = [];
	const doubtful: { id: string; was: Fencer; adds: Details; merged: Details }[] = [];
	// Those the list has that change nothing, by name: entered already, or twice in the list.
	const already: string[] = [];
	list.forEach((fencer, index) => {
		if (list.slice(0, index).some((found) => sameEntry(found, fencer)))
			return already.push(named(fencer));
		const found = matchingEntry(entered, fencer);
		if (found && !sameName(found, fencer)) {
			doubtful.push({
				id: found.id,
				was: found,
				adds: fencer,
				merged: updatedEntry(found, fencer, fixed)
			});
			return;
		}
		if (found) {
			const now = updatedEntry(found, fencer, fixed);
			if (!!now.hidden !== !!found.hidden || FIELDS.some((field) => now[field] !== found[field]))
				changed.push([found.id, now]);
			else already.push(named(fencer));
			return;
		}
		const namesake = entered.find((one) => needsIdentityReview(one, fencer));
		if (!namesake) return added.push(fencer);
		const proposed = updatedEntry(namesake, fencer, fixed);
		if (
			!!proposed.hidden === !!namesake.hidden &&
			FIELDS.every((field) => proposed[field] === namesake[field])
		)
			return already.push(named(fencer));
		doubtful.push({
			id: namesake.id,
			was: namesake,
			adds: fencer,
			merged: proposed
		});
	});
	return {
		added,
		changed,
		doubtful,
		same: already
	};
}
