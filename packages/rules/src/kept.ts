// What a tournament's log keeps: each kind of key, where it sits, and the shape of its value.
// A value is `unknown` in the log (log.ts), since it came from another laptop or from years ago,
// so every one is read through its kind's reader here, which takes nothing on trust: what isn't
// the shape it should be reads as nothing kept. Writing goes through `put`, which takes only a
// value of the kind's shape. Shapes the log kept before (a fencer's one `name`, the `format` and
// `targets` a competition had before its rounds were a list) are read here and nowhere else.
// Storage invariant: per-competition keys use the stable `event/<uuid>/<kind>/...` prefix across
// Postgres (`events.log`), Desktop (`log.ndjson`), `.fency` backups, and LAN sync; never rename it.
import { federationSnapshot } from './events.ts';
import { readRatingReport, type RatingReport } from './classification.ts';
import type { Entry } from './log.ts';
import type { Clash, Move } from './pools.ts';
import { at } from './sure.ts';

export type State = Map<string, Entry[]>;

/** Reads a value of unknown shape: undefined if it isn't one. */
type Reader<T> = (value: unknown) => T | undefined;
type Read<R> = R extends Reader<infer T> ? T : never;

const text: Reader<string> = (value) => (typeof value === 'string' ? value : undefined);
const flag: Reader<boolean> = (value) => (typeof value === 'boolean' ? value : undefined);
const number: Reader<number> = (value) =>
	typeof value === 'number' && Number.isFinite(value) ? value : undefined;
/** A count: a whole number, none below nought. */
const count: Reader<number> = (value) =>
	typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
const interval: Reader<number> = (value) => {
	const minutes = count(value);
	return minutes !== undefined && minutes <= 1440 ? minutes : undefined;
};
const side: Reader<0 | 1> = (value) => (value === 0 || value === 1 ? value : undefined);

const either =
	<const T extends string>(...words: T[]): Reader<T> =>
	(value) =>
		words.find((word) => word === value);

const list =
	<T>(each: Reader<T>): Reader<T[]> =>
	(value) => {
		if (!Array.isArray(value)) return undefined;
		const read = value.flatMap((one) => {
			const kept = each(one);
			return kept === undefined ? [] : [kept];
		});
		return read.length === value.length ? read : undefined;
	};

const pair =
	<T>(each: Reader<T>): Reader<[T, T]> =>
	(value) => {
		const read = list(each)(value);
		return read?.length === 2 ? [at(read, 0), at(read, 1)] : undefined;
	};

/** Null as well as what `each` reads. */
const orNull =
	<T>(each: Reader<T>): Reader<T | null> =>
	(value) =>
		value === null ? null : each(value);

/** The fields of an object, or undefined if it isn't one. */
const fields = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === 'object' && value !== null && !Array.isArray(value)
		? Object.fromEntries(Object.entries(value))
		: undefined;

/**
 * An object with these fields, each read by its own reader: every one of `needed`, and those of
 * `maybe` that are there and read. Anything else it holds is left behind.
 */
const shape =
	<N extends Record<string, Reader<unknown>>, M extends Record<string, Reader<unknown>>>(
		needed: N,
		maybe: M
	): Reader<{ [K in keyof N]: Read<N[K]> } & { [K in keyof M]?: Read<M[K]> }> =>
	(value) => {
		const given = fields(value);
		if (!given) return undefined;
		const read: Record<string, unknown> = {};
		for (const [name, reader] of Object.entries(needed)) {
			read[name] = reader(given[name]);
			if (read[name] === undefined) return undefined;
		}
		for (const [name, reader] of Object.entries(maybe)) {
			const kept = reader(given[name]);
			if (kept !== undefined) read[name] = kept;
		}
		// Built a field at a time by each field's own reader, which is what the type says: the
		// compiler can't follow that through a loop over the readers.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return read as { [K in keyof N]: Read<N[K]> } & { [K in keyof M]?: Read<M[K]> };
	};

/** A fencer's places in an event's rankings, the first ranking's first. Five at most. */
export const PLACES = ['rank', 'second', 'third', 'fourth', 'fifth'] as const;
export type Place = (typeof PLACES)[number];
const LATER = PLACES.slice(1);

export type EntryGender = 'men' | 'women';
const entryGender = either('men', 'women');

export type Details = {
	given: string;
	family: string;
	club: string;
	/** The three letters the IOC and the FIE know a country by: GBR. */
	nation: string;
	licence: string;
	federationKeys?: string[];
	/** A place in the event's first ranking (`rankings`), which seeds them. */
	rank: number | null;
	/**
	 * Places in its later rankings: each seeds those the ones before leave level or unranked.
	 * Irish fencers at a British event, say, after everyone BF ranks and before those drawn by lot.
	 */
	second?: number;
	third?: number;
	fourth?: number;
	fifth?: number;
	/** Optional regional / national division (e.g. USA Fencing division or England region), used for pool separation. */
	division?: string;
	/** Optional sub-national Home Nation eligibility (e.g. ENG, SCO, WAL, NIR), independent of club location. */
	homeNation?: string;
	/** Optional national classification / rating (e.g. USA Fencing "A26", "C24", "U"). */
	rating?: string;
	/** A public result is a hint for the organiser, independent of the rating used for seeding. */
	ratingReport?: RatingReport;
	/** Optional date of birth, kept for federation result exports (e.g. Sport:80 CSV) and never published. */
	dob?: string;
	/** Optional gender on an entry, for splitting mixed pools into separate DE events. */
	gender?: EntryGender;
	/** Kept off the pages anyone can see: a child whose family asks, say. */
	hidden?: boolean;
};

/**
 * One name as two: the words in capitals are the family name ("OKAFOR Ada"), or else the last
 * word is ("Ada Okafor"), including surname particles. A surname-first source can request
 * that fallback instead. For a list pasted with one name column, and for referees.
 */
export function names(name: string, familyFirst = false) {
	const words = name.trim().split(/\s+/);
	const prefix = /^dr\.?$/i.test(words[0] ?? '') ? words.shift() : '';
	const particle =
		/^(da|das|de|del|della|delle|degli|di|do|dos|du|la|le|van|von|der|den|ten|ter|te|al|bin)$/i;
	const capitals = words.filter(
		(word) => (word.length > 1 || word === 'Ó') && word === word.toUpperCase()
	);
	let given: string[];
	let family: string[];
	if (capitals.length && capitals.length < words.length) {
		family = capitals;
		given = words.filter((word) => !family.includes(word));
	} else if (familyFirst) {
		let end = 1;
		while (end < words.length - 1 && particle.test(words[end - 1] ?? '')) end++;
		family = words.slice(0, end);
		given = words.slice(end);
	} else {
		let start = words.length - 1;
		while (start > 1 && particle.test(words[start - 1] ?? '')) start--;
		family = words.slice(start);
		given = words.slice(0, start);
	}
	return { given: [prefix, ...given].filter(Boolean).join(' '), family: family.join(' ') };
}

/**
 * A fencer's details. Each is its own: one missing or misshapen is empty, not the fencer lost.
 * Fencers entered before a name was kept as two have one `name`, split here.
 */
const details: Reader<Details> = (value) => {
	const given = fields(value);
	if (!given) return undefined;
	const old = text(given.name);
	const parsedDivision = text(given.division)?.trim();
	const parsedHomeNation = text(given.homeNation)?.trim().toUpperCase();
	const report = readRatingReport(given.ratingReport);
	const parsedRating = text(given.rating)?.trim();
	const parsedDob = text(given.dob)?.trim();
	const parsedGender = entryGender(given.gender);
	return {
		given: '',
		family: '',
		...(old ? names(old) : {}),
		...(text(given.given) !== undefined && { given: text(given.given) }),
		...(text(given.family) !== undefined && { family: text(given.family) }),
		club: text(given.club) ?? '',
		nation: text(given.nation) ?? '',
		licence: text(given.licence) ?? '',
		...federationSnapshot(
			{ licence: text(given.licence), nation: text(given.nation) },
			given.federationKeys
		),
		rank: number(given.rank) ?? null,
		...Object.fromEntries(
			LATER.flatMap((place) => (number(given[place]) ? [[place, number(given[place])]] : []))
		),
		...(parsedDivision && { division: parsedDivision }),
		...(parsedHomeNation && { homeNation: parsedHomeNation }),
		...(report && { ratingReport: report }),
		...(parsedRating && { rating: parsedRating }),
		...(parsedDob && { dob: parsedDob }),
		...(parsedGender && { gender: parsedGender }),
		...(given.hidden === true && { hidden: true })
	};
};

/** Why a fencer is out of their pool. Either way their bouts count for nobody (FIE o.74). */
export type Out = 'withdrew' | 'excluded';
const out = either('withdrew', 'excluded');

/**
 * One round of an event. Each takes the fencers the round before hands on, in order, and hands
 * on its own: pools rank them, a cut keeps the top of that ranking, and a direct elimination
 * either narrows them to `to` qualifiers (a power of two >= 2) or places them down to a champion.
 */
export type Round =
	/**
	 * `alone`: ranked on this round's bouts only, not added to the rounds of pools before it.
	 * `exempt`, in a later round: so many of the best ranked skip the rounds before and are seeded
	 * first here, as at the bigger opens (#890).
	 * `wheelchair`: split pools of 4 or more across two pistes using the wheelchair bout order.
	 * `banded`: group contiguous seed bands into pools (Pool 1 = top seeds, Pool 2 = next band, ...)
	 * and rank bands in order (2 pools = Shark/Minnow, N pools = Progressive Poules).
	 */
	| {
			kind: 'pools';
			hits: number;
			alone?: boolean;
			exempt?: number;
			wheelchair?: boolean;
			banded?: boolean;
	  }
	/**
	 * `keep` is how many go through, or with `percent` what share of the field (rounded up);
	 * null is everyone. Those level at the line all go unless `barrage` is set, in which case
	 * those tied across the cut line fence off a mini barrage pool for the remaining spots.
	 */
	| { kind: 'cut'; keep: number | null; percent?: boolean; barrage?: boolean }
	/**
	 * `exempt`: so many of the best ranked skip earlier rounds and are seeded first here.
	 * `to`: stop the tableau when this many fencers remain (power of two >= 2), handing them on to
	 * a later round; omitted (or 1) runs down to the final.
	 * `bypass`: on an incomplete DE (`to`), the top so many from the preceding pool ranking skip
	 * this preliminary DE and join the next stage ahead of the prelim qualifiers (FIE o.85-o.86).
	 * `fieBands`: draw exempt fencers by lot in adjacent pairs (o.87.2) and keep an empty
	 * walkover slot for any absent exempt fencer (o.87.3), or on team DE without exemptions
	 * randomise pairs from seed 5 onward (o.102.1).
	 * `placement`: fence off every place starting from this round (4 = 3rd place, 8, 16, or 32).
	 * `repechage`: start double-elimination repêchage from this table size (16, 32, or 64).
	 * `videoFrom`: table size at or below which video refereeing applies (e.g. 64, 32, 16, 8).
	 * `callRoomFrom`: table size at or below which call-room check-in applies (e.g. 64, 32, 16, 8).
	 * `callRoomMinutes`: minutes before bout clock time fencers report to Call Room (default 20).
	 */
	| {
			kind: 'de';
			hits: number;
			third: boolean;
			placement?: number;
			repechage?: number;
			exempt?: number;
			to?: number;
			bypass?: number;
			fieBands?: boolean;
			videoFrom?: number;
			/** Absent inherits the legacy video threshold. Zero explicitly disables judges. */
			judgesFrom?: number;
			quarterNeutral?: boolean;
			minimumRest?: number;
			callRoomFrom?: number;
			callRoomMinutes?: number;
	  };

const oneRound: Reader<Round> = (value) => {
	const kind = fields(value)?.kind;
	if (kind === 'pools')
		return shape(
			{ kind: either('pools'), hits: count },
			{ alone: flag, exempt: count, wheelchair: flag, banded: flag }
		)(value);
	if (kind === 'cut')
		return shape(
			{ kind: either('cut'), keep: orNull(count) },
			{ percent: flag, barrage: flag }
		)(value);
	if (kind === 'de')
		return shape(
			{ kind: either('de'), hits: count, third: flag },
			{
				placement: count,
				repechage: count,
				exempt: count,
				to: count,
				bypass: count,
				fieBands: flag,
				videoFrom: count,
				judgesFrom: count,
				quarterNeutral: flag,
				minimumRest: count,
				callRoomFrom: count,
				callRoomMinutes: count
			}
		)(value);
	return undefined;
};

/**
 * Non-combativity (FIE December 2026 t.124.1, pools and DE): a P-red to both after a minute with
 * no hit (a hit against each), and after a second minute a P-black, which loses that bout only
 * (in pools the fencer continues the competition without o.74 annulment).
 * The P-yellow that came first until 2026 is kept only so that an old card still has its name.
 */
export const COLOURS = {
	yellow: 'Yellow',
	red: 'Red',
	black: 'Black',
	'p-yellow': 'P-yellow',
	'p-red': 'P-red',
	'p-black': 'P-black'
} as const;

const isColour = (colour: string): colour is keyof typeof COLOURS => colour in COLOURS;

const triple =
	<T>(each: Reader<T>): Reader<[T, T, T]> =>
	(value) => {
		const read = list(each)(value);
		return read?.length === 3 ? [at(read, 0), at(read, 1), at(read, 2)] : undefined;
	};

const recordOf =
	<T>(each: Reader<T>): Reader<Record<string, T>> =>
	(value) => {
		const given = fields(value);
		if (!given) return undefined;
		const result: Record<string, T> = {};
		for (const [k, v] of Object.entries(given)) {
			const read = each(v);
			if (read === undefined) return undefined;
			result[k] = read;
		}
		return result;
	};

const weapon = either('foil', 'epee', 'sabre');
const legIndex: Reader<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9> = (value) =>
	value === 1 ||
	value === 2 ||
	value === 3 ||
	value === 4 ||
	value === 5 ||
	value === 6 ||
	value === 7 ||
	value === 8 ||
	value === 9
		? value
		: undefined;
const starterIndex: Reader<0 | 1 | 2> = (value) =>
	value === 0 || value === 1 || value === 2 ? value : undefined;

export type TeamDetails = {
	name: string;
	club: string;
	nation: string;
	division?: string;
	rank: number | null;
	second?: number;
	third?: number;
	fourth?: number;
	fifth?: number;
	captainCode?: string;
	captainMemberId?: string;
	captainAccountId?: string;
	hidden?: boolean;
};

const teamDetails: Reader<TeamDetails> = (value) => {
	const given = fields(value);
	if (!given) return undefined;
	const name = text(given.name);
	if (name === undefined) return undefined;
	const parsedDivision = text(given.division)?.trim();
	const captainCode = text(given.captainCode)?.trim().toUpperCase();
	const captainMemberId = text(given.captainMemberId);
	const captainAccountId = text(given.captainAccountId);
	return {
		name,
		club: text(given.club) ?? '',
		nation: text(given.nation) ?? '',
		...(parsedDivision && { division: parsedDivision }),
		rank: number(given.rank) ?? null,
		...Object.fromEntries(
			LATER.flatMap((place) => (number(given[place]) ? [[place, number(given[place])]] : []))
		),
		...(captainCode && { captainCode }),
		...(captainMemberId && { captainMemberId }),
		...(captainAccountId && { captainAccountId }),
		...(given.hidden === true && { hidden: true })
	};
};

export type MemberDetails = Details & {
	weapons?: ('foil' | 'epee' | 'sabre')[];
	verified?: boolean;
};

const memberDetails: Reader<MemberDetails> = (value) => {
	const base = details(value);
	if (!base) return undefined;
	const given = fields(value);
	if (!given) return undefined;
	const weapons = list(weapon)(given.weapons);
	return {
		...base,
		...(weapons && { weapons }),
		...(given.verified === true && { verified: true })
	};
};

const substitutionReader = shape(
	{
		side,
		replacedIndex: starterIndex,
		fromLeg: legIndex,
		reason: either('tactical', 'medical', 'unspecified')
	},
	// `second` brings on the lineup's `reserve2`.
	{ returnLeg: legIndex, second: flag }
);

const terminationReader = shape(
	{
		loser: side,
		reason: either('withdrew', 'excluded', 'incomplete', 'walkover')
	},
	{ atLeg: legIndex }
);

const matchMetaReader = shape(
	{ slots123: side, pBlackAdvantage: orNull(side) },
	{
		sub0: substitutionReader,
		sub1: substitutionReader,
		// A side's second substitution, where the regulations allow two reserves (o.119.2.c).
		again0: substitutionReader,
		again1: substitutionReader,
		terminated: terminationReader
	}
);

const lineupReader = shape(
	{
		starters: triple(text),
		reserve: orNull(text),
		locked: flag
	},
	// The second of the two reserves a veteran team may name (o.119.2).
	{ reserve2: text }
);

const relayLegReader = shape(
	{
		cumulative: pair(count),
		endedBy: either('target', 'time', 'overtime_hit', 'overtime_priority', 'p_black', 'forfeit')
	},
	{
		priority: side,
		// Last sanction, plus the score immediately before any regulation P-red in this leg.
		pCard: either('p-red', 'p-black'),
		pRedAt: pair(count),
		penaltyOverTarget: flag
	}
);

const bestOfNineLegReader = shape({ hits: pair(count), winner: side }, {});

const fixtureOutcomeReader = shape(
	{
		kind: either('walkover_home', 'walkover_away', 'void', 'incomplete_claim')
	},
	{
		awardedHits: pair(count),
		note: text
	}
);

const fixtureReader = shape(
	{
		home: text,
		away: text,
		kind: either('bucs_135', 'winton_6w'),
		weaponMatches: recordOf(text)
	},
	{
		weaponOrder: list(text),
		outcomeOverride: fixtureOutcomeReader,
		round: count,
		scheduledAt: text
	}
);

const approvalReader = shape(
	{
		approvedByName: text,
		approvedAt: text
	},
	{
		approvedByAccountId: text,
		disputeNote: text
	}
);

const leaguePointsReader = shape(
	{
		win: number,
		draw: number,
		loss: number,
		walkoverWin: number,
		walkoverLoss: number,
		voidMatch: number
	},
	{}
);

const leagueTieBreaker = either(
	'points',
	'wins',
	'weapons_won',
	'indicator',
	'scored',
	'head_to_head'
);

const leagueConfigReader = shape(
	{
		meetings: (value): 1 | 2 | undefined => (value === 1 || value === 2 ? value : undefined),
		points: leaguePointsReader,
		tieBreakers: list(leagueTieBreaker)
	},
	{}
);

const offence = either('1', '2', '3', '4', '119a', '119b');
const disciplinaryColour = either('yellow', 'red', 'black');
const cardGuide = list(
	shape(
		{ offence, first: disciplinaryColour },
		{ repeat: disciplinaryColour, afterRed: list(offence) }
	)
);

// Profiles describe provenance. Only the properties below determine behaviour.
// Persist the resolved values, so a later edition cannot change a saved event.
const regulationReader = shape(
	{
		version: either('1'),
		authority: text,
		edition: text,
		competitionClass: text,
		poolSeparation: either('club', 'nation', 'ranking'),
		bypassTie: either('lot', 'barrage')
	},
	{
		teamDraw: shape(
			{ fixed: count, band: count },
			{ source: text, fallback: list(shape({ id: text, place: count }, {})) }
		),
		tacticalReturn: flag,
		/** The reserves a team may name, each good for one substitution a match. One if absent. */
		reserves: count,
		/** At least one of a team's three reaches this age in the year of the competition (o.119.2). */
		teamOlder: count,
		/** How many individual places make a team's seeding: three if absent (o.42.4), two in o.119.2.b. */
		teamSeedPlaces: count,
		/** With fewer entrants than this the first round is one pool (o.118.4). */
		onePoolBelow: count,
		/** The youngest age of each group ranked separately when groups fence together (o.118.5). */
		ageGroups: list(count),
		poolPCards: flag,
		cardGuide,
		reportDays: count,
		medicalMinutes: count,
		entryChecks: shape(
			{},
			{
				minAge: count,
				under: count,
				cutoff: text,
				/** Ages are those reached in the year of the competition (o.114), whatever the birthday. */
				ageInYear: flag,
				guardianUnder: count,
				issuer: text,
				authorization: flag,
				perNation: count,
				host: text,
				hostLimit: count
			}
		),
		eliminationOrder: either('draw', 'preLot'),
		exclusionPolicy: either('vacancy', 'points')
	}
);
export type Regulations = Read<typeof regulationReader>;

// Keep the rounds array compatible with older clients. Carry the event policy
// once on the first item on the wire, in the same undo/sync unit as the format.
// plan() projects only rounds. No stage owns or inherits this metadata.
const storedRound: Reader<Round & { regulations?: Regulations }> = (value) => {
	const round = oneRound(value);
	if (!round) return undefined;
	const regulations = regulationReader(fields(value)?.regulations);
	return regulations ? { ...round, regulations } : round;
};

// o.82.4.b needs the ranking before lots. Keep equal places equal and store
// admission to the draw separately from points or licence eligibility.
const drawBasis = shape(
	{
		regulations: regulationReader,
		category: text,
		byNation: flag,
		rankingSources: list(text),
		field: list(
			shape(
				{ id: text, present: flag, place: orNull(count), ranks: list(orNull(count)) },
				{ sheetGroup: text }
			)
		),
		sourceOrder: list(text)
	},
	{ order: text, protect: count }
);
export type DrawBasis = Read<typeof drawBasis>;

/**
 * The log's keys by kind: `key` is where one sits (after `event/<event>/`), and `read` the shape
 * of what it keeps. Setting a key to null takes back what it kept.
 */
const KINDS = {
	ruling: {
		key: (draw: string) => 'ruling/' + draw,
		read: shape({ basis: text, selected: list(text), reason: text }, {})
	},
	classification: {
		key: (draw: string) => 'classification/' + draw,
		read: shape({ basis: text, excluded: list(text), points: list(text) }, { bronze: text })
	},
	fencer: { key: (fencer: string) => `fencer/${fencer}`, read: details },
	present: { key: (fencer: string) => `present/${fencer}`, read: flag },
	/** Before `rounds`: how many rounds of pools, and whether a direct elimination followed. */
	format: { key: () => 'format', read: shape({}, { pools: count, de: flag }) },
	/** Before `rounds`: the hits of each. */
	targets: {
		key: () => 'targets',
		read: shape({}, { pool: count, de: count, rounds: list(count) })
	},
	rounds: { key: () => 'rounds', read: list(storedRound) },
	/**
	 * Which rankings seed the event, in order (rankings.ts's sources): a fencer's `rank` is their
	 * place in the first, `second` in the next, and so on.
	 */
	rankings: { key: () => 'rankings', read: list(text) },
	/**
	 * Seeding strategy for initial pre-pool ordering: `order` selects how national rankings,
	 * classifications/ratings, and age (DOB) combine; `protect` protects the top N ranked fencers
	 * ahead of higher-rated unranked fencers (USA Fencing protected seeding).
	 */
	seeding: {
		key: () => 'seeding',
		read: shape(
			{},
			{
				order: either(
					'rank-first',
					'rating-first',
					'rating-only',
					'rank-age',
					'rating-age',
					'rank-youngest'
				),
				protect: count
			}
		)
	},
	/**
	 * A draw of pools: the seeded order it was made from, and `made`, who that put in which pool.
	 * Draws from before `made` was kept are worked out again each time they're read. `exempt`, in
	 * a first round: those exempt from it, best first, who join a later round of pools or the tableau.
	 */
	pools: {
		key: (round: number) => `pools${round > 1 ? `/${round}` : ''}`,
		read: shape(
			{ sizes: list(count), order: list(text) },
			{
				basis: drawBasis,
				id: text,
				after: text,
				made: shape(
					{
						pools: list(list(text)),
						moves: list<Move>(shape({ id: text, from: count, to: count }, {})),
						clashes: list<Clash>(
							shape({ pool: count, criterion: text, value: text, ids: list(text) }, {})
						)
					},
					{}
				),
				exempt: list(text),
				wheelchair: flag
			}
		)
	},
	/** A bout's hits and winner, for its two fencers in the order of their ids. */
	bout: {
		key: (draw: string, a: string, b: string) => `bout/${draw}/${[a, b].toSorted().join(':')}`,
		read: shape({ hits: pair(count), winner: side }, {})
	},
	/** Put in another pool by hand, and why. */
	move: {
		key: (draw: string, fencer: string) => `move/${draw}/${fencer}`,
		read: shape({ pool: count }, { reason: text })
	},
	/** Arrived after the draw, and added to a pool. */
	late: {
		key: (draw: string, fencer: string) => `late/${draw}/${fencer}`,
		read: shape({ pool: count }, { sheetGroup: text })
	},
	out: { key: (draw: string, fencer: string) => `out/${draw}/${fencer}`, read: out },
	/**
	 * A direct elimination draw. `exempt` are those of the seeds who skipped earlier rounds: they
	 * come first, in ranking order (or recorded lot order when `fieBands` is set). `to` stops the
	 * bracket at that many qualifiers (power of 2 >= 2). `bypass` are the top pool qualifiers who
	 * skip this incomplete preliminary DE to join the next stage ahead of the prelim winners.
	 * `held` delays publishing the tableau on public live pages until the bout committee releases it.
	 */
	tableau: {
		key: (round: number) => `tableau${round > 1 ? `/${round}` : ''}`,
		read: shape(
			{ id: text, pools: text, seeds: list(text) },
			{
				basis: drawBasis,
				third: flag,
				placement: count,
				repechage: count,
				exempt: list(text),
				to: count,
				bypass: list(text),
				fieBands: flag,
				held: flag
			}
		)
	},
	/**
	 * Manual bout-committee swaps between two fencers in a drawn tableau, applied in order before
	 * `play()` / `playRepechage()` while neither fencer has a recorded DE bout score.
	 */
	swap: {
		key: (tableau: string) => `swap/${tableau}`,
		read: list(shape({ pair: pair(text) }, { reason: text }))
	},
	/**
	 * A direct elimination bout's score, for the two fencers it was fenced by, top then bottom.
	 * `hits` is null when there was no bout: the loser withdrew or was excluded, and the other
	 * goes on.
	 */
	de: {
		key: (seeding: string, bout: string) => `de/${seeding}/${bout}`,
		read: shape({ fencers: pair(text), hits: orNull(pair(count)), winner: side }, { out })
	},
	entryReview: {
		key: (entry: string, member: string) => `entryReview/${entry}/${member}`,
		read: shape({ basis: text, by: text, at: count }, {})
	},
	// Operational decisions only. No clinical notes or diagnosis in the shared log.
	incident: {
		key: (id: string) => `incident/${id}`,
		read: shape(
			{
				kind: either('medical', 'confirmed', 'changed', 'absent'),
				fencer: text,
				by: text,
				day: text,
				started: count,
				at: text,
				boutId: text
			},
			{
				limit: count,
				differentReason: flag,
				voided: count,
				end: shape({ outcome: either('resumed', 'unable'), at: count }, {})
			}
		)
	},
	card: {
		key: (card: string) => `card/${card}`,
		read: shape(
			{
				fencer: text,
				colour: either(...Object.keys(COLOURS).filter(isColour)),
				at: text,
				by: text
			},
			{
				boutId: text,
				/** In a team match, whose `fencer` is the team: the member at fault, or the whole team. */
				member: text,
				offence,
				/** t.168: disturbance off the piste. The warning lasts the whole competition. */
				offPiste: flag,
				/** Who it was, when they aren't entered: `fencer` is then `OFF_PISTE`. Organisers only. */
				person: text,
				issued: text,
				reported: text,
				appeal: either('pending', 'upheld', 'overturned')
			}
		)
	},
	/**
	 * The piste, referee, optional assistant/video referees (FIE 4-referee crew), scheduled start
	 * time/date, and Call Room check-in ticks (`reported`) of a pool (`pool/<draw>/<number>`) or
	 * elimination bout (`de/<tableau>/<bout>`).
	 */
	where: {
		key: (bouts: string) => `where/${bouts}`,
		read: shape(
			{},
			{
				piste: text,
				referee: text,
				official: text,
				time: text,
				durationMinutes: interval,
				restMinutes: interval,
				date: text,
				assistants: list(shape({ role: either('V', 'A'), referee: text }, { official: text })),
				reported: pair(flag)
			}
		)
	},
	/**
	 * A drawing of lots for referees, kept however the appointments later change (FIE t.50.6): who
	 * was submitted for it, and who it picked for each place (`where`'s keys). Named as they were
	 * then, since a referee can leave the roster.
	 */
	refereeDraw: {
		key: (draw: string) => `refereeDraw/${draw}`,
		read: shape(
			{
				at: text,
				role: either('P', 'V', 'A'),
				submitted: list(shape({ id: text, name: text }, { nation: text })),
				picks: list(shape({ place: text, referee: text }, {}))
			},
			{}
		)
	},
	/**
	 * How a derived event (e.g. split women's DE from mixed pools, or a plate event) was seeded
	 * from a stage of another event in the same competition.
	 */
	source: {
		key: () => 'source',
		read: shape(
			{
				event: text,
				stage: count,
				draw: text,
				slice: either('all', 'advanced', 'eliminated', 'men', 'women', 'selected'),
				order: list(text)
			},
			{}
		)
	},
	/**
	 * DE auto-assign configuration for a tableau: which pistes to dispatch onto, stop round, FIE
	 * rest guard minutes, whether to auto-assign & conflict-swap referees, whether to keep the same
	 * referee on each piste, and an optional subset of referee ids working this event.
	 */
	dispatch: {
		key: (tableau: string) => `dispatch/${tableau}`,
		read: shape(
			{
				active: flag,
				pistes: list(text)
			},
			{
				through: count,
				restMinutes: count,
				autoRef: flag,
				stickyRef: flag,
				referees: list(text)
			}
		)
	},
	/** Team entrant details (name, club, nation, rank, optional captain). */
	team: {
		key: (team: string) => `team/${team}`,
		read: teamDetails
	},
	/** One member of a team's roster. */
	member: {
		key: (team: string, member: string) => `member/${team}/${member}`,
		read: memberDetails
	},
	/** Individual check-in status for a member of a team. */
	memberPresent: {
		key: (team: string, member: string) => `memberPresent/${team}/${member}`,
		read: flag
	},
	/** Pre-draw / default 1-2-3 + reserve order saved by a team captain before matches are drawn. */
	defaultLineup: {
		key: (team: string) => `defaultLineup/${team}`,
		read: lineupReader
	},
	/** Team match setup: 1-2-3 side draw, P-black advantage, substitutions, early termination. */
	matchMeta: {
		key: (match: string) => `matchMeta/${match}`,
		read: matchMetaReader
	},
	/** One side's lineup for a team match (`0` = top/home, `1` = bottom/away): zero captain conflicts. */
	lineup: {
		key: (match: string, teamSide: 0 | 1) => `lineup/${match}/${teamSide}`,
		read: lineupReader
	},
	/** One relay leg's cumulative score and ending state (`1..9`), stored independently per leg. */
	leg: {
		key: (match: string, leg: number) => `leg/${match}/${leg}`,
		read: relayLegReader
	},
	/** One independent 5-hit bout of a Best-of-9 / Winton match (`1..9`). */
	boutLeg: {
		key: (match: string, leg: number) => `boutLeg/${match}/${leg}`,
		read: bestOfNineLegReader
	},
	/** Multi-weapon fixture (BUCS 3-weapon 135-touch or Winton 6-weapon) composing child weapon matches. */
	fixture: {
		key: (fixture: string) => `fixture/${fixture}`,
		read: fixtureReader
	},
	/** Captain digital team-sheet sign-off / eligibility dispute (BUCS REG 11 / FEN 17). */
	approval: {
		key: (fixture: string, teamSide: 0 | 1) => `approval/${fixture}/${teamSide}`,
		read: approvalReader
	},
	/** League configuration for round-robin / home-and-away seasons (BUCS, Winton). */
	league: {
		key: () => 'league',
		read: leagueConfigReader
	},
	/** One open-sparring bout, keyed by unique bout id so rematches never overwrite each other. */
	sparring: {
		key: (bout: string) => `sparring/${bout}`,
		read: shape(
			{
				a: text,
				b: text,
				hits: pair(count),
				winner: side,
				at: text
			},
			{
				target: count,
				round: text,
				piste: text,
				referee: text
			}
		)
	}
};

export type AssistantReferee = NonNullable<Kept<'where'>['assistants']>[number];
export type AssistantRole = AssistantReferee['role'];
export type SeedingConfig = Kept<'seeding'>;
export type SeedingOrder = NonNullable<SeedingConfig['order']>;
export type TableauSwap = Kept<'swap'>[number];
export type SourceSlice = Kept<'source'>['slice'];
export type CompetitionSource = Kept<'source'>;
export type DispatchConfig = Kept<'dispatch'>;
export type TeamLineup = Kept<'lineup'>;
export type MatchMeta = Kept<'matchMeta'>;
export type RelayLegRecord = Kept<'leg'>;
export type BestOfNineLegRecord = Kept<'boutLeg'>;
export type FixtureRecord = Kept<'fixture'>;
export type FixtureApproval = Kept<'approval'>;
export type LeagueConfig = Kept<'league'>;
export type LeagueTieBreaker = LeagueConfig['tieBreakers'][number];
export type SparringBoutRecord = Kept<'sparring'>;

export type Kind = keyof typeof KINDS;
const isKind = (kind: string): kind is Kind => kind in KINDS;
/** What a key of this kind keeps. */
export type Kept<K extends Kind> = Read<(typeof KINDS)[K]['read']>;
type Named<K extends Kind> = Parameters<(typeof KINDS)[K]['key']>;

/** Where a key of this kind sits, for an event: `event/<event>/bout/<draw>/<a>:<b>`. */
export const keyOf = <K extends Kind>(kind: K, event: string, ...named: Named<K>) =>
	// Each kind's key takes its own ids, which `named` is by the signature above: the compiler
	// loses which kind it is once the table is indexed by a type parameter.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	`event/${event}/${(KINDS[kind].key as (...named: Named<K>) => string)(...named)}`;

/** A key's kind and what follows it, or undefined if it's none of an event's. */
export function kindOf(key: string) {
	const [, event, kind = '', ...rest] = key.split('/');
	return key.startsWith('event/') && event && isKind(kind) ? { event, kind, rest } : undefined;
}

/**
 * A value as its key's kind keeps one. Undefined if it's not that shape, or the key is of no
 * kind; null if what the key kept was taken back.
 */
export function readAs(key: string, value: unknown): Kept<Kind> | null | undefined {
	const kind = kindOf(key)?.kind;
	return kind && (value === null ? null : KINDS[kind].read(value));
}

/**
 * What an event keeps under a key of this kind, if anything. Where laptops set a key apart, the
 * first is read until someone picks (competition.ts's conflicts).
 */
export function get<K extends Kind>(
	state: State,
	kind: K,
	event: string,
	...named: Named<K>
): Kept<K> | undefined {
	const value = state.get(keyOf(kind, event, ...named))?.[0]?.value;
	// Read by this kind's own reader, so of this kind's shape: lost, as above, on indexing the
	// table by a type parameter.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return (value === null || value === undefined ? undefined : KINDS[kind].read(value)) as
		| Kept<K>
		| undefined;
}

/**
 * A key and what to keep under it, for the log to write: the one way a value gets its shape.
 * Null takes back what was kept.
 */
export function put<K extends Kind>(
	kind: K,
	event: string,
	...rest: [...named: Named<K>, value: Kept<K> | null]
): [string, unknown] {
	// All of `rest` but its last, which is the value: the ids, by the signature above.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const named = rest.slice(0, -1) as Named<K>;
	return [keyOf(kind, event, ...named), rest.at(-1)];
}
