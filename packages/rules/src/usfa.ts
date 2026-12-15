// USA Fencing letter classifications ("ratings"): A26–E20 and U (unrated), seeding order,
// and the official 2026–2027 USA Fencing Athlete Handbook Ratings Chart (Groups E1 through A4).
// Pure zero-dependency rules module shared across organizer, exports, and tests.

export type UsfaLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'U';
export type RatedLetter = Exclude<UsfaLetter, 'U'>;

export type ParsedClassification = {
	letter: RatedLetter;
	/** Full four-digit year (e.g. 2026), or 0 when no year suffix was provided ("A"). */
	year: number;
	/** Canonical display form, e.g. "A26" or "C24" (or "A" when yearless). */
	label: string;
};

const LETTER_ORDER: Record<RatedLetter, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
const isRatedLetter = (value: string | undefined): value is RatedLetter =>
	value !== undefined && Object.hasOwn(LETTER_ORDER, value);

const expandYear = (raw: string): number => {
	const value = Number(raw);
	if (raw.length === 4) return value;
	return value >= 70 ? 1900 + value : 2000 + value;
};

/**
 * Normalizes a raw classification string ("a26", "B 2025", "u", "unrated") into canonical form
 * ("A26", "B25", "U"), or returns '' if blank/unrecognised.
 */
export function normalizeClassification(raw: string | null | undefined): string {
	if (!raw) return '';
	const trimmed = raw.trim().toUpperCase().replaceAll(/\s+/g, '');
	if (!trimmed) return '';
	if (trimmed === 'U' || trimmed === 'UNRATED' || trimmed === 'UNCLASSIFIED' || trimmed === 'NR') {
		return 'U';
	}
	const match = /^([A-E])(\d{2}|\d{4})?$/.exec(trimmed);
	const letter = match?.[1];
	if (!isRatedLetter(letter)) return '';
	const yearRaw = match?.[2];
	if (!yearRaw) return letter;
	const year = expandYear(yearRaw);
	return `${letter}${String(year % 100).padStart(2, '0')}`;
}

/**
 * Parses a rated USA Fencing classification (`A26`–`E20`, or bare `A`–`E`).
 * Returns `null` for `U`, blank, or invalid strings.
 */
export function parseClassification(raw: string | null | undefined): ParsedClassification | null {
	const normalized = normalizeClassification(raw);
	if (!normalized || normalized === 'U') return null;
	const letter = normalized[0];
	if (!isRatedLetter(letter)) return null;
	const suffix = normalized.slice(1);
	const year = suffix ? expandYear(suffix) : 0;
	return { letter, year, label: normalized };
}

/**
 * Compares two USA Fencing classifications in seeding order (negative = `a` seeds ahead of `b`):
 * A before B before C before D before E before U/unrated; within the same letter, newer year first
 * (`A26` before `A25`, and dated before undated).
 */
export function compareClassification(
	a: string | null | undefined,
	b: string | null | undefined
): number {
	const pa = parseClassification(a);
	const pb = parseClassification(b);
	if (!pa && !pb) return 0;
	if (!pa) return 1;
	if (!pb) return -1;
	const byLetter = LETTER_ORDER[pa.letter] - LETTER_ORDER[pb.letter];
	if (byLetter !== 0) return byLetter;
	return pb.year - pa.year;
}

export type UsfaEventGroup =
	| 'A4'
	| 'A3'
	| 'A2'
	| 'A1'
	| 'B3'
	| 'B2'
	| 'B1'
	| 'C3'
	| 'C2'
	| 'C1'
	| 'D1'
	| 'E1'
	| 'NR';

type Threshold = { minLetter: RatedLetter; count: number };
type FinishRequirement = { minLetter: RatedLetter; count: number; topPlace: number };
type AwardBand = { maxPlace: number; letter: RatedLetter };

type GroupRule = {
	group: Exclude<UsfaEventGroup, 'NR'>;
	minCompetitors: number;
	/** Cumulative "or higher" field requirements (e.g. 2 A's & 2 B's => >=2 A, >=4 >=B). */
	field: Threshold[];
	/** Cumulative "or higher" finish requirements among placed finishers. */
	mustFinish: FinishRequirement[];
	/** Awarded classification by finishing place (first matching band wins). */
	awards: AwardBand[];
};

// Official 2026–2027 USA Fencing Athlete Handbook Ratings Chart (p. 81), ordered highest to lowest.
// Note the August 2024 update lowering the large-event threshold from 64 to 63 competitors.
const CHART: readonly GroupRule[] = [
	{
		group: 'A4',
		minCompetitors: 63,
		field: [
			{ minLetter: 'A', count: 12 },
			{ minLetter: 'B', count: 24 },
			{ minLetter: 'C', count: 36 }
		],
		mustFinish: [
			{ minLetter: 'A', count: 4, topPlace: 8 },
			{ minLetter: 'B', count: 8, topPlace: 12 }
		],
		awards: [
			{ maxPlace: 8, letter: 'A' },
			{ maxPlace: 16, letter: 'B' },
			{ maxPlace: 24, letter: 'C' },
			{ maxPlace: 32, letter: 'D' },
			{ maxPlace: 48, letter: 'E' }
		]
	},
	{
		group: 'A3',
		minCompetitors: 63,
		field: [
			{ minLetter: 'B', count: 24 },
			{ minLetter: 'C', count: 36 }
		],
		mustFinish: [
			{ minLetter: 'B', count: 4, topPlace: 8 },
			{ minLetter: 'C', count: 8, topPlace: 12 }
		],
		awards: [
			{ maxPlace: 4, letter: 'A' },
			{ maxPlace: 8, letter: 'B' },
			{ maxPlace: 16, letter: 'C' },
			{ maxPlace: 24, letter: 'D' },
			{ maxPlace: 32, letter: 'E' }
		]
	},
	{
		group: 'A2',
		minCompetitors: 25,
		field: [
			{ minLetter: 'A', count: 2 },
			{ minLetter: 'B', count: 4 },
			{ minLetter: 'C', count: 6 }
		],
		mustFinish: [
			{ minLetter: 'A', count: 2, topPlace: 8 },
			{ minLetter: 'B', count: 4, topPlace: 8 }
		],
		awards: [
			{ maxPlace: 1, letter: 'A' },
			{ maxPlace: 4, letter: 'B' },
			{ maxPlace: 8, letter: 'C' },
			{ maxPlace: 10, letter: 'D' },
			{ maxPlace: 12, letter: 'E' }
		]
	},
	{
		group: 'A1',
		minCompetitors: 15,
		field: [
			{ minLetter: 'A', count: 2 },
			{ minLetter: 'B', count: 4 },
			{ minLetter: 'C', count: 6 }
		],
		mustFinish: [
			{ minLetter: 'A', count: 2, topPlace: 8 },
			{ minLetter: 'B', count: 4, topPlace: 8 }
		],
		awards: [
			{ maxPlace: 1, letter: 'A' },
			{ maxPlace: 2, letter: 'B' },
			{ maxPlace: 4, letter: 'C' },
			{ maxPlace: 6, letter: 'D' },
			{ maxPlace: 8, letter: 'E' }
		]
	},
	{
		group: 'B3',
		minCompetitors: 63,
		field: [
			{ minLetter: 'C', count: 24 },
			{ minLetter: 'D', count: 36 }
		],
		mustFinish: [
			{ minLetter: 'C', count: 4, topPlace: 8 },
			{ minLetter: 'D', count: 8, topPlace: 12 }
		],
		awards: [
			{ maxPlace: 4, letter: 'B' },
			{ maxPlace: 8, letter: 'C' },
			{ maxPlace: 16, letter: 'D' },
			{ maxPlace: 32, letter: 'E' }
		]
	},
	{
		group: 'B2',
		minCompetitors: 25,
		field: [
			{ minLetter: 'B', count: 2 },
			{ minLetter: 'C', count: 4 },
			{ minLetter: 'D', count: 6 }
		],
		mustFinish: [
			{ minLetter: 'B', count: 2, topPlace: 8 },
			{ minLetter: 'C', count: 4, topPlace: 8 }
		],
		awards: [
			{ maxPlace: 1, letter: 'B' },
			{ maxPlace: 4, letter: 'C' },
			{ maxPlace: 8, letter: 'D' },
			{ maxPlace: 12, letter: 'E' }
		]
	},
	{
		group: 'B1',
		minCompetitors: 15,
		field: [
			{ minLetter: 'B', count: 2 },
			{ minLetter: 'C', count: 4 },
			{ minLetter: 'D', count: 6 }
		],
		mustFinish: [
			{ minLetter: 'B', count: 2, topPlace: 8 },
			{ minLetter: 'C', count: 4, topPlace: 8 }
		],
		awards: [
			{ maxPlace: 1, letter: 'B' },
			{ maxPlace: 4, letter: 'C' },
			{ maxPlace: 6, letter: 'D' },
			{ maxPlace: 8, letter: 'E' }
		]
	},
	{
		group: 'C3',
		minCompetitors: 63,
		field: [
			{ minLetter: 'D', count: 24 },
			{ minLetter: 'E', count: 36 }
		],
		mustFinish: [
			{ minLetter: 'D', count: 4, topPlace: 8 },
			{ minLetter: 'E', count: 8, topPlace: 12 }
		],
		awards: [
			{ maxPlace: 4, letter: 'C' },
			{ maxPlace: 8, letter: 'D' },
			{ maxPlace: 16, letter: 'E' }
		]
	},
	{
		group: 'C2',
		minCompetitors: 25,
		field: [
			{ minLetter: 'D', count: 4 },
			{ minLetter: 'E', count: 8 }
		],
		mustFinish: [{ minLetter: 'D', count: 4, topPlace: 8 }],
		awards: [
			{ maxPlace: 1, letter: 'C' },
			{ maxPlace: 4, letter: 'D' },
			{ maxPlace: 8, letter: 'E' }
		]
	},
	{
		group: 'C1',
		minCompetitors: 15,
		field: [
			{ minLetter: 'C', count: 2 },
			{ minLetter: 'D', count: 4 },
			{ minLetter: 'E', count: 6 }
		],
		mustFinish: [
			{ minLetter: 'C', count: 2, topPlace: 8 },
			{ minLetter: 'D', count: 4, topPlace: 8 }
		],
		awards: [
			{ maxPlace: 1, letter: 'C' },
			{ maxPlace: 4, letter: 'D' },
			{ maxPlace: 8, letter: 'E' }
		]
	},
	{
		group: 'D1',
		minCompetitors: 15,
		field: [{ minLetter: 'E', count: 4 }],
		mustFinish: [{ minLetter: 'E', count: 2, topPlace: 8 }],
		awards: [
			{ maxPlace: 1, letter: 'D' },
			{ maxPlace: 4, letter: 'E' }
		]
	},
	{
		group: 'E1',
		minCompetitors: 6,
		field: [],
		mustFinish: [],
		awards: [{ maxPlace: 1, letter: 'E' }]
	}
];

const atLeast = (rating: string | null | undefined, minLetter: RatedLetter): boolean => {
	const parsed = parseClassification(rating);
	return parsed !== null && LETTER_ORDER[parsed.letter] <= LETTER_ORDER[minLetter];
};

const meetsField = (ratings: (string | null | undefined)[], rule: GroupRule): boolean =>
	ratings.length >= rule.minCompetitors &&
	rule.field.every(
		({ minLetter, count }) => ratings.filter((rating) => atLeast(rating, minLetter)).length >= count
	);

const meetsFinishes = (
	placed: { place: number; rating?: string | null }[],
	rule: GroupRule
): boolean =>
	rule.mustFinish.every(
		({ minLetter, count, topPlace }) =>
			placed.filter((row) => row.place <= topPlace && atLeast(row.rating, minLetter)).length >=
			count
	);

/** Whether a category is Youth/Cadet (where USA Fencing requires at least C1 to award ratings). */
export const isYouthOrCadetCategory = (category: string): boolean =>
	/\b(y\s?(8|10|12|14)|u(?:nder)?\s?(8|10|12|14|15|17)|cadet)\b/i.test(category);

export type UsfaEvaluation = {
	/** Potential event rating from the entered/competing field alone. */
	potential: UsfaEventGroup;
	/** Actual unofficial event rating given the finishing placements (or `potential` if no placements). */
	actual: UsfaEventGroup;
	/** Unofficial earned rating per fencer id (only when higher letter or newer year than pre-event). */
	earned: Map<string, string>;
};

/**
 * Evaluates a USA Fencing event's rating group (A4–E1 or NR) and unofficial earned ratings.
 * Pass `year` (e.g. 2026) from the competition start date so earned labels carry the right suffix.
 */
export function evaluateUsfaEvent(
	placed: { id: string; place: number; rating?: string | null }[],
	options: { year?: number; category?: string; totalCompetitors?: number } = {}
): UsfaEvaluation {
	const year = options.year ?? new Date().getUTCFullYear();
	const suffix = String(year % 100).padStart(2, '0');
	const youthMinC1 = Boolean(options.category && isYouthOrCadetCategory(options.category));
	const allowed = youthMinC1
		? CHART.filter((rule) => rule.group !== 'E1' && rule.group !== 'D1')
		: CHART;

	const ratings = placed.map((row) => row.rating ?? null);
	// Pad competitor count when totalCompetitors > placed.length (e.g. unplaced withdrawals who started).
	const fieldSize = Math.max(ratings.length, options.totalCompetitors ?? ratings.length);
	const fieldRatings =
		fieldSize > ratings.length
			? [...ratings, ...Array<null>(fieldSize - ratings.length).fill(null)]
			: ratings;

	const potentialRule = allowed.find((rule) => meetsField(fieldRatings, rule)) ?? null;
	const actualRule =
		allowed.find((rule) => meetsField(fieldRatings, rule) && meetsFinishes(placed, rule)) ?? null;

	const earned = new Map<string, string>();
	if (actualRule) {
		for (const row of placed) {
			const band = actualRule.awards.find((one) => row.place <= one.maxPlace);
			if (!band) continue;
			const candidate = `${band.letter}${suffix}`;
			if (compareClassification(candidate, row.rating) < 0) {
				earned.set(row.id, candidate);
			}
		}
	}

	return {
		potential: potentialRule?.group ?? 'NR',
		actual: actualRule?.group ?? 'NR',
		earned
	};
}

/**
 * Extracts a valid 9-digit USA Fencing member number (stripping whitespace, hyphens, or a leading
 * `USA`/`USFA` prefix), or returns `null` if missing or malformed.
 */
export function normalizeUsfaMemberNum(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const cleaned = raw
		.trim()
		.replace(/^(?:USFA|USA)[\s-]*/i, '')
		.replaceAll(/[\s-]+/g, '');
	return /^\d{9}$/.test(cleaned) ? cleaned : null;
}

const USFA_GENDERS = { men: 'M', women: 'W', mixed: 'X' } as const;
const USFA_WEAPONS = { foil: 'F', epee: 'E', sabre: 'S' } as const;

function individualEventPrefix(category: string, mode?: 'standing' | 'seated'): string {
	const raw = category.trim();
	if (
		mode === 'seated' ||
		/\b(wheelchair|seated|para|parafencing|cat(?:egory)?\s*[abc])\b/i.test(raw)
	) {
		return 'CHR';
	}
	// Check Div I-A before Div I, and Div III before Div II / Div I.
	if (/\b(div(?:ision)?\s*(?:i|1)\s*-?\s*a|d1a)\b/i.test(raw)) return 'D1A';
	if (/\b(div(?:ision)?\s*(?:iii|3)|dv3)\b/i.test(raw)) return 'DV3';
	if (/\b(div(?:ision)?\s*(?:ii|2)|dv2)\b/i.test(raw)) return 'DV2';
	if (/\b(div(?:ision)?\s*(?:i|1)|dv1)\b/i.test(raw)) return 'DV1';
	const youth = /\b(?:y|youth|u(?:nder)?)\s*-?\s*(8|10|12|14)\b/i.exec(raw);
	if (youth?.[1]) return `Y${youth[1]}`;
	if (/\b(cadet|cdt|u(?:nder)?\s*-?\s*17)\b/i.test(raw)) return 'U17';
	if (/\b(junior|jr|u(?:nder)?\s*-?\s*20)\b/i.test(raw)) return 'U20';
	const vetAge = /\b(?:vet(?:eran)?|v)\s*-?\s*(40|50|60|70|80)\b/i.exec(raw);
	if (vetAge?.[1]) return `V${vetAge[1]}`;
	if (/\b(vet(?:eran)?s?)\b/i.test(raw)) return 'VET';
	if (/\bopen\b/i.test(raw)) return 'D1A';
	if (/\b(senior|sr)\b/i.test(raw)) return 'SNR';
	return 'D1A';
}

function teamEventPrefix(category: string): string {
	const raw = category.trim();
	if (/\b(cadet|cdt|u(?:nder)?\s*-?\s*1[67])\b/i.test(raw)) return 'CTM';
	if (/\b(junior|jr|u(?:nder)?\s*-?\s*(?:19|20))\b/i.test(raw)) return 'JTM';
	if (/\b(vet(?:eran)?s?|v\s*-?\s*(?:40|50|60|70|80))\b/i.test(raw)) return 'VTM';
	if (/\b(?:y|youth|u(?:nder)?)\s*-?\s*14\b/i.test(raw)) return '14TM';
	if (/\b(?:y|youth|u(?:nder)?)\s*-?\s*10\b/i.test(raw)) return '10TM';
	return 'STM';
}

/**
 * Builds the USA Fencing `EventCode` attribute used in `.results` XML files (e.g. `D1AMF`,
 * `DV2WE`, `U17XS`, `Y14MF`, `VETWE`, `STMMF`).
 */
export function usfaEventCode(event: {
	weapon: 'foil' | 'epee' | 'sabre';
	gender: 'men' | 'women' | 'mixed';
	category: string;
	mode?: 'standing' | 'seated';
	isTeam?: boolean;
}): string {
	const prefix = event.isTeam
		? teamEventPrefix(event.category)
		: individualEventPrefix(event.category, event.mode);
	return `${prefix}${USFA_GENDERS[event.gender]}${USFA_WEAPONS[event.weapon]}`.toUpperCase();
}

const USFA_MONTHS = [
	'',
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];

/**
 * Formats a USA Fencing `.results` filename (`USFAResults_<YYYY><Mon><DD>_<Name>.results`).
 */
export function usfaResultsFilename(name: string, starts?: string): string {
	const clean = name
		.trim()
		.split(/\s+/)
		.map((part) => {
			const alnum = part.replaceAll(/[^A-Za-z0-9]/g, '');
			return alnum ? alnum.slice(0, 1).toUpperCase() + alnum.slice(1) : '';
		})
		.join('');
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(starts?.trim() ?? '');
	const month = match?.[2] ? USFA_MONTHS[Number(match[2])] : '';
	const datePrefix = match && month ? `${match[1]}${month}${match[3]}_` : '';
	return `USFAResults_${datePrefix}${clean || 'Tournament'}.results`;
}

export const startedUnplaced = ({ note }: { note: string }) =>
	note === 'Excluded' || note === 'Did not finish';

/** Use one field size and award calculation for live results, the desk and all exports.
 * A withdrawal after starting counts towards field size. A no-show does not. */
export function evaluateUsfaStandings(
	results: {
		places: readonly {
			place: number;
			fencer: { id: string; rating?: string; ratingReport?: unknown };
		}[];
		unplaced: readonly { note: string }[];
	},
	options: { year?: number; category?: string }
) {
	const evaluation = evaluateUsfaEvent(
		results.places.map(({ place, fencer }) => ({ place, id: fencer.id, rating: fencer.rating })),
		{
			...options,
			totalCompetitors: results.places.length + results.unplaced.filter(startedUnplaced).length
		}
	);
	// An unresolved report is not evidence of U. Don't suggest a lesser award as a promotion.
	for (const { fencer } of results.places)
		if (fencer.ratingReport && !fencer.rating) evaluation.earned.delete(fencer.id);
	return evaluation;
}
