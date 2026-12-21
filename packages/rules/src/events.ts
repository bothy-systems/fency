// The words for a competition's events and dates, as organisers and fencers read them.
import { normalizeUsfaMemberNum } from './usfa.ts';
import { flagCode } from './nations.ts';

/**
 * A weapon's name. One for every weapon the database allows, and no other: fency.events reads an
 * event's row as one of these and writes one of these to it, so the two lists can't part.
 */
export const WEAPONS = {
	foil: 'Foil',
	epee: 'Épée',
	sabre: 'Sabre'
} as const;
/** Weapons plus multi-weapon team fixtures (e.g. BUCS 3-weapon 135-touch, Winton 6-weapon). */
export const ALL_WEAPONS = {
	...WEAPONS,
	multi: 'Multi-weapon'
} as const;
/** Who an event is for, likewise. */
export const GENDERS = {
	men: 'Men’s',
	women: 'Women’s',
	mixed: 'Mixed'
} as const;
/** Whether an event is fenced standing or seated (wheelchair / para). */
export const COMPETITION_MODES = {
	standing: 'Standing',
	seated: 'Seated'
} as const;
/** Whether a competition is a public tournament or a club session (excluded from global Elo & public discovery). */
export const TOURNAMENT_SCOPES = {
	tournament: 'Tournament',
	club: 'Club session'
} as const;
/** Whether an event's entrants are individual fencers or teams. */
export const COMPETITION_PARTICIPANTS = {
	individual: 'Individual',
	team: 'Team'
} as const;
/** Supported match-engine formats for individual events. */
export const INDIVIDUAL_FORMATS = {
	standard: 'Standard (pools / DE)',
	sparring: 'Open sparring'
} as const;
/** Supported match-engine formats for team events. */
export const TEAM_FORMATS = {
	relay: 'Team (45-touch relay)',
	best_of_9: 'Team (Best of 9)',
	bucs_3w: 'BUCS 3-Weapon (135-touch)',
	winton_6w: 'Winton Cup (6-Weapon)'
} as const;
/** Supported event match-engine formats (paired with `COMPETITION_PARTICIPANTS`). */
export const COMPETITION_FORMATS = {
	...INDIVIDUAL_FORMATS,
	...TEAM_FORMATS
} as const;

const LEGACY_FORMATS: Record<
	string,
	{ participants: CompetitionParticipants; format: CompetitionFormat }
> = {
	individual: { participants: 'individual', format: 'standard' },
	team_relay: { participants: 'team', format: 'relay' },
	team_best_of_9: { participants: 'team', format: 'best_of_9' },
	team_bucs_3w: { participants: 'team', format: 'bucs_3w' },
	team_winton_6w: { participants: 'team', format: 'winton_6w' }
};

export const isWeapon = (value: unknown): value is keyof typeof WEAPONS =>
	typeof value === 'string' && Object.hasOwn(WEAPONS, value);
export const isCompetitionWeapon = (value: unknown): value is keyof typeof ALL_WEAPONS =>
	typeof value === 'string' && Object.hasOwn(ALL_WEAPONS, value);
export const isGender = (value: unknown): value is keyof typeof GENDERS =>
	typeof value === 'string' && Object.hasOwn(GENDERS, value);
export const isCompetitionMode = (value: unknown): value is keyof typeof COMPETITION_MODES =>
	typeof value === 'string' && Object.hasOwn(COMPETITION_MODES, value);
export const isTournamentScope = (value: unknown): value is keyof typeof TOURNAMENT_SCOPES =>
	typeof value === 'string' && Object.hasOwn(TOURNAMENT_SCOPES, value);
export const isCompetitionParticipants = (
	value: unknown
): value is keyof typeof COMPETITION_PARTICIPANTS =>
	typeof value === 'string' && Object.hasOwn(COMPETITION_PARTICIPANTS, value);
export const isIndividualFormat = (value: unknown): value is keyof typeof INDIVIDUAL_FORMATS =>
	typeof value === 'string' && Object.hasOwn(INDIVIDUAL_FORMATS, value);
export const isTeamFormat = (value: unknown): value is keyof typeof TEAM_FORMATS =>
	typeof value === 'string' && Object.hasOwn(TEAM_FORMATS, value);
export const isCompetitionFormat = (value: unknown): value is keyof typeof COMPETITION_FORMATS =>
	typeof value === 'string' && Object.hasOwn(COMPETITION_FORMATS, value);
export const isSparringFormat = (format: CompetitionFormat | undefined | null): boolean =>
	format === 'sparring';
export const isMultiWeaponFormat = (format: CompetitionFormat | undefined | null): boolean =>
	format === 'bucs_3w' || format === 'winton_6w';

/**
 * Normalise a `(participants, format)` pair, also accepting legacy single-field format strings
 * (`individual`, `team_relay`, etc.) from older offline devices or cached localStorage.
 * Always produces a valid `(participants, format)` pair matching the database CHECK constraint.
 */
export function normalizeCompetitionFormat(
	participants?: unknown,
	format?: unknown
): { participants: CompetitionParticipants; format: CompetitionFormat } {
	if (typeof format === 'string' && Object.hasOwn(LEGACY_FORMATS, format)) {
		const mapped = LEGACY_FORMATS[format];
		if (mapped) return mapped;
	}
	const resolvedParticipants: CompetitionParticipants = isCompetitionParticipants(participants)
		? participants
		: isTeamFormat(format)
			? 'team'
			: 'individual';
	if (resolvedParticipants === 'team') {
		return {
			participants: 'team',
			format: isTeamFormat(format) ? format : 'relay'
		};
	}
	return {
		participants: 'individual',
		format: isIndividualFormat(format) ? format : 'standard'
	};
}

/** Whether an event is a team event (prefers explicit `participants`, falls back to `format` and legacy `'… Team'` suffix). */
export const isTeamCompetition = (event: {
	participants?: CompetitionParticipants | null;
	format?: string | null;
	category?: string;
}): boolean =>
	event.participants
		? event.participants === 'team'
		: event.format
			? isTeamFormat(event.format) ||
				(typeof event.format === 'string' && LEGACY_FORMATS[event.format]?.participants === 'team')
			: Boolean(event.category?.endsWith(' Team'));

/** Whether an event category name implies a seated / wheelchair event. */
export const isSeatedCategory = (category: string) =>
	/\b(seated|wheelchair|para|fauteuil|cat(?:egory)?\s*[abc])\b/i.test(category);
/** An event's weapon, who it's for, its category, mode, participants and format, as sent: null if invalid. */
export function kindOf(
	weapon: unknown,
	gender: unknown,
	category: unknown,
	mode?: unknown,
	format?: unknown,
	participants?: unknown
) {
	const named = typeof category === 'string' ? category.trim() : '';
	const resolvedMode = isCompetitionMode(mode) ? mode : 'standing';
	const resolved = normalizeCompetitionFormat(participants, format);
	return isWeapon(weapon) && isGender(gender) && named && named.length <= 40
		? {
				weapon,
				gender,
				category: named,
				mode: resolvedMode,
				participants: resolved.participants,
				format: resolved.format
			}
		: null;
}
/** The usual age categories, offered as suggestions: an organiser can type any other. */
export const CATEGORIES = [
	'Senior',
	'Under 10',
	'Under 12',
	'Under 14',
	'Under 16',
	'Cadet',
	'Junior',
	'Under 23',
	'Veteran',
	'Seated',
	'Cat A',
	'Cat B'
];

const US_CATEGORIES = [
	'Open',
	'Div 2',
	'Div 3',
	'E & Under',
	'D & Under',
	'Unrated',
	'Y8',
	'Y10',
	'Y12',
	'Y14',
	'Cadet',
	'Junior',
	'Vet Combined',
	'Vet 40',
	'Vet 50',
	'Vet 60',
	'Vet 70',
	'Senior'
];

const INTERNATIONAL_CATEGORIES = [
	'Senior',
	'Under 23',
	'Junior',
	'Cadet',
	'Under 15',
	'Under 14',
	'Under 12',
	'Under 10',
	'Veteran',
	'Seated',
	'Cat A',
	'Cat B'
];

/** Country-appropriate category suggestions for "Add an event" (free-text still accepted). */
export function categoriesForCountry(country?: string | null): string[] {
	const code = country?.trim().toUpperCase() ?? '';
	if (code === 'USA' || code === 'US') return [...US_CATEGORIES];
	if (code === 'GBR' || code === 'GB') return [...CATEGORIES];
	return [...INTERNATIONAL_CATEGORIES];
}

/**
 * Whether a category normally fences 10-touch direct elimination bouts by default
 * (Youth 8/10/12 / Under 8/10/12 and Veteran / Vet 40–70). Editable on the Format tab.
 */
export const isTenTouchCategory = (category: string): boolean =>
	/\b(y\s?(8|10|12)|u(?:nder)?\s?(8|10|12)|vet(?:eran)?(?:\s+\w+)?|v(?:40|50|60|70|80))\b/i.test(
		category
	);

export type Weapon = keyof typeof WEAPONS;
export type CompetitionWeapon = keyof typeof ALL_WEAPONS;
export type Gender = keyof typeof GENDERS;
export type CompetitionMode = keyof typeof COMPETITION_MODES;
export type TournamentScope = keyof typeof TOURNAMENT_SCOPES;
export type CompetitionParticipants = keyof typeof COMPETITION_PARTICIPANTS;
export type IndividualFormat = keyof typeof INDIVIDUAL_FORMATS;
export type TeamFormat = keyof typeof TEAM_FORMATS;
export type CompetitionFormat = keyof typeof COMPETITION_FORMATS;

/** Senior Men’s Foil. */
export const title = (
	event: { weapon: CompetitionWeapon; gender: Gender; category: string },
	say = (word: string) => word
) => `${say(event.category)} ${say(GENDERS[event.gender])} ${say(ALL_WEAPONS[event.weapon])}`;

/** What a run of results or bouts mostly was, and when: "Women’s Foil, 2015–2026" (#873). */
export function mostly(
	rows: { weapon: Weapon; gender: Gender; starts: string }[],
	say = (word: string) => word
) {
	const [most = ''] = [
		...Map.groupBy(rows, (row) => `${say(GENDERS[row.gender])} ${say(WEAPONS[row.weapon])}`)
	]
		.toSorted((a, b) => b[1].length - a[1].length)
		.map(([one]) => one);
	const years = rows.map((row) => row.starts.slice(0, 4)).toSorted();
	const [first = '', last = ''] = [years.at(0), years.at(-1)];
	return [most, first === last ? first : `${first}–${last}`].filter(Boolean).join(', ');
}

const day = (date: string, options: Intl.DateTimeFormatOptions, locale = 'en-GB') =>
	new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
		new Date(`${date}T00:00:00Z`)
	);

const CYRILLIC: Record<string, string> = {
	а: 'a',
	б: 'b',
	в: 'v',
	г: 'g',
	ґ: 'g',
	ѓ: 'gj',
	д: 'd',
	ђ: 'dj',
	е: 'e',
	ё: 'yo',
	ж: 'zh',
	з: 'z',
	ѕ: 'dz',
	и: 'i',
	і: 'i',
	й: 'y',
	ј: 'j',
	к: 'k',
	ќ: 'kj',
	л: 'l',
	љ: 'lj',
	м: 'm',
	н: 'n',
	њ: 'nj',
	о: 'o',
	п: 'p',
	р: 'r',
	с: 's',
	т: 't',
	ћ: 'c',
	у: 'u',
	ў: 'u',
	ф: 'f',
	х: 'h',
	ц: 'ts',
	ч: 'ch',
	џ: 'dz',
	ш: 'sh',
	щ: 'shch',
	ы: 'y',
	ь: '',
	э: 'e',
	ю: 'yu',
	я: 'ya'
};

const GREEK: Record<string, string> = {
	α: 'a',
	β: 'v',
	γ: 'g',
	δ: 'd',
	ε: 'e',
	ζ: 'z',
	η: 'i',
	θ: 'th',
	ι: 'i',
	κ: 'k',
	λ: 'l',
	μ: 'm',
	ν: 'n',
	ξ: 'x',
	ο: 'o',
	π: 'p',
	ρ: 'r',
	σ: 's',
	ς: 's',
	τ: 't',
	υ: 'y',
	φ: 'f',
	χ: 'ch',
	ψ: 'ps',
	ω: 'o'
};

/** Transliterates Cyrillic (Ukrainian-aware) before NFD so й/ї/ё/ў keep their identity. */
function transliterateCyrillic(input: string): string {
	if (!/[\u0400-\u04FF]/.test(input)) return input;
	const uk = /[єїіґ]/.test(input);
	let out = '';
	for (let i = 0; i < input.length; i++) {
		const ch = input[i] ?? '';
		const prev = input[i - 1] ?? '';
		const next = input[i + 1] ?? '';
		const start = i === 0 || !/[\p{L}'’]/u.test(prev);
		if (ch === 'ъ') {
			out += /[еёюя]/.test(next) ? '' : 'a';
			continue;
		}
		if (ch === 'є') {
			out += start ? 'ye' : 'ie';
			continue;
		}
		if (ch === 'ї') {
			out += start ? 'yi' : 'i';
			continue;
		}
		if (uk) {
			if (ch === 'г') {
				out += prev === 'з' ? 'gh' : 'h';
				continue;
			}
			if (ch === 'и') {
				out += 'y';
				continue;
			}
			if (ch === 'й') {
				out += start ? 'y' : 'i';
				continue;
			}
			if (ch === 'х') {
				out += 'kh';
				continue;
			}
			if (ch === 'ю') {
				out += start ? 'yu' : 'iu';
				continue;
			}
			if (ch === 'я') {
				out += start ? 'ya' : 'ia';
				continue;
			}
		}
		out += CYRILLIC[ch] ?? ch;
	}
	return out;
}

/** A name as part of an address: "Cambridge Winter Open 2026" is cambridge-winter-open-2026. */
export const slug = (name: string) =>
	transliterateCyrillic(
		name
			.normalize('NFC')
			.replaceAll(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
			.toLowerCase()
	)
		.normalize('NFD')
		// An accent or an apostrophe is dropped, not turned into a dash: Men’s Épée is mens-epee.
		.replaceAll(/\p{M}|['’]/gu, '')
		.replaceAll(/[α-ως]/g, (ch) => GREEK[ch] ?? ch)
		.replaceAll(/[^a-z0-9]+/g, '-')
		.replaceAll(/^-|-$/g, '')
		.slice(0, 60);

/** Keep friendly links for the first occurrence and stable IDs for repeated source categories. */
export function competitionAddresses<
	T extends { id: string; weapon: Weapon; gender: Gender; category: string }
>(events: T[]) {
	const used = new Set<string>();
	return events.map((event) => {
		const address = slug(title(event));
		const found = used.has(address);
		used.add(address);
		return { ...event, address: found ? event.id : address };
	});
}

/** Saturday 3 October 2026, or 3 to 4 October 2026. */
const dayFirst = (locale: string) => {
	const parts = new Intl.DateTimeFormat(locale, {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	}).formatToParts(new Date('2026-10-03T00:00:00Z'));
	const dayIndex = parts.findIndex((part) => part.type === 'day');
	const monthIndex = parts.findIndex((part) => part.type === 'month');
	const yearIndex = parts.findIndex((part) => part.type === 'year');
	return dayIndex >= 0 && monthIndex >= 0 && dayIndex < monthIndex && monthIndex < yearIndex;
};

export function dates(
	{ starts, ends }: { starts: string; ends: string },
	locale = 'en-GB',
	range = (from: string, to: string) => `${from} to ${to}`
) {
	const long = { day: 'numeric', month: 'long', year: 'numeric' } as const;
	if (starts === ends) return day(starts, { weekday: 'long', ...long }, locale);
	if (!dayFirst(locale)) {
		return new Intl.DateTimeFormat(locale, { ...long, timeZone: 'UTC' }).formatRange(
			new Date(`${starts}T00:00:00Z`),
			new Date(`${ends}T00:00:00Z`)
		);
	}
	const sameMonth = starts.slice(0, 7) === ends.slice(0, 7);
	const from: Intl.DateTimeFormatOptions = sameMonth
		? { day: 'numeric' }
		: starts.slice(0, 4) === ends.slice(0, 4)
			? { day: 'numeric', month: 'long' }
			: long;
	let fromLabel = day(starts, from, locale);
	const toLabel = day(ends, long, locale);
	if (sameMonth && /^\d+\./.test(toLabel) && /^\d+$/.test(fromLabel)) {
		fromLabel = `${fromLabel}.`;
	}
	return range(fromLabel, toLabel);
}

// The email domains most addresses are at, to catch a slip of the fingers in one.
const DOMAINS = [
	'gmail.com',
	'googlemail.com',
	'hotmail.com',
	'hotmail.co.uk',
	'outlook.com',
	'live.co.uk',
	'yahoo.com',
	'yahoo.co.uk',
	'icloud.com',
	'me.com',
	'btinternet.com',
	'sky.com',
	'mail.com',
	'example.com'
];
/** How many letters are added, dropped, changed or swapped between two words, up to two. */
function slips(a: string, b: string) {
	if (a === b) return 0;
	if (Math.abs(a.length - b.length) > 1) return 2;
	let at = 0;
	while (a[at] === b[at]) at++;
	const rest = (from: number, other: number) => a.slice(at + from) === b.slice(at + other);
	// One letter changed, added or dropped; or two next to each other the wrong way round.
	return rest(1, 1) ||
		rest(1, 0) ||
		rest(0, 1) ||
		(a[at] === b[at + 1] && a[at + 1] === b[at] && rest(2, 2))
		? 1
		: 2;
}
/**
 * The address someone probably meant, where its domain is one slip from a common one
 * ("rae@gmial.com" for gmail.com), or null. A guess to show, never a correction to make.
 */
export function meant(email: string) {
	const [name, domain] = email.split('@');
	if (!name || !domain || DOMAINS.includes(domain)) return null;
	const near = DOMAINS.find((known) => slips(domain, known) === 1);
	return near ? `${name}@${near}` : null;
}

/**
 * Who a fencer is across competitions, from their licence: "GBR104233", however it was typed
 * and whether or not the nation was typed with it. Empty with no licence: a name alone would
 * make one person of two.
 */
export function fencerKey(fencer: { licence?: string | null; nation?: string | null }) {
	const licence = (fencer.licence ?? '')
		.toUpperCase()
		.replaceAll(/[^A-Z0-9]/g, '')
		.replace(/^USFA(?=\d+$)/, 'USA');
	if (!licence) return '';
	const nation = (fencer.nation ?? '').toUpperCase().replaceAll(/[^A-Z]/g, '');
	return /^[A-Z]/.test(licence) ? licence : `${nation}${licence}`;
}

/**
 * The licence to store on an entry from a stored fencer key ("GBR104233" with nation "GBR" ->
 * "104233", "FIE18238" -> "FIE18238"), or empty when the key is a synthetic source hash.
 */
export function licenceOf(key: string, nation: string) {
	if (!key || /^(?:OPHS[A-F0-9]{16,}|EPEEME\d+)$/i.test(key) || key.length > 24) return '';
	const code = nation.toUpperCase().replaceAll(/[^A-Z]/g, '');
	if (code.length === 3 && key.startsWith(code) && /^\d+$/.test(key.slice(3))) return key.slice(3);
	return key;
}

/**
 * Extracts a 3-letter IOC federation code from a national fencer key ("GBR107821" -> "GBR"),
 * returning empty for non-nation prefixes such as FIE, EFC, OPH, or synthetic source hashes.
 */
export function nationOfKey(key: string): string {
	const match = /^([A-Z]{3})\d+$/.exec(key.trim().toUpperCase());
	const code = match?.[1] ?? '';
	return code && flagCode(code) ? code : '';
}

/** Use the issuer prefix when supplied. Bare numbers in legacy entries use the recorded nation. */
export function membershipMatch(
	a: { licence: string; nation: string },
	b: { licence: string; nation: string }
) {
	const left = fencerKey(a);
	const right = fencerKey(b);
	if (!left || !right) return 'unknown';
	if (left === right) return 'same';
	if (
		(!a.nation && /^\d+$/.test(left) && right === b.nation + left) ||
		(!b.nation && /^\d+$/.test(right) && left === a.nation + right)
	)
		return 'unknown';
	return 'different';
}

/** Preserve a foreign issuer when the member represents another nation. */
export function preferredLicence(
	keys: readonly string[],
	nation: string,
	country?: string | null,
	typed = ''
) {
	const query = typed.toUpperCase().replace(/^USFA(?=\d+$)/, 'USA');
	if (/^[A-Z]+\d+$/.test(query) && keys.includes(query)) return licenceOf(query, nation);
	const exact = /^\d+$/.test(query)
		? keys.filter((key) => key.replace(/^[A-Z]+/, '') === query)
		: [];
	const candidates = exact.length ? exact : keys;
	for (const code of [country, nation]) {
		if (!code || !/^[A-Z]{3}$/.test(code)) continue;
		const matching = candidates.filter((key) => key.startsWith(code) && /^\d+$/.test(key.slice(3)));
		if (matching.length === 1 && matching[0]) return licenceOf(matching[0], nation);
		if (matching.length > 1) return '';
	}
	return candidates.map((key) => licenceOf(key, nation)).find(Boolean) ?? '';
}

type Credential = { licence?: string | null; nation?: string | null; federationKeys?: string[] };

/** Keep verified membership numbers for offline check-in. Changing an entry’s primary key
 * invalidates the snapshot. A name match alone never authorises a membership number. */
export function federationSnapshot(
	entry: Credential,
	keys: unknown
): { federationKeys?: string[] } {
	const primary = fencerKey(entry);
	if (!/^[A-Z]{3}\d{1,21}$/.test(primary) || !Array.isArray(keys) || !keys.includes(primary))
		return {};
	const linked = [
		...new Set([
			primary,
			...keys.filter(
				(key): key is string => typeof key === 'string' && /^[A-Z]{3}\d{1,21}$/.test(key)
			)
		])
	];
	return linked.length > 1 ? { federationKeys: linked } : {};
}

/** A bare licence belongs to the recorded country. For older records with no
 * country, accept only the target format, never another issuer's prefix. */
export function federationNumber(entry: Credential, issuer: 'USA' | 'GBR') {
	const raw = entry.licence?.trim().toUpperCase().replaceAll(/[\s-]/g, '') ?? '';
	if (!/^(?:[A-Z]{3}|USFA)?\d+$/.test(raw)) return '';
	const primary = fencerKey(entry);
	// Exports require a single unambiguous number for the requested federation.
	const matches = federationSnapshot(entry, entry.federationKeys).federationKeys?.filter((k) =>
		k.startsWith(issuer)
	);
	const key = primary.startsWith(issuer) ? primary : matches?.length === 1 ? matches[0] : undefined;
	const digits = key ? key.slice(3) : /^\d+$/.test(primary) ? primary : '';
	if (issuer === 'USA') return normalizeUsfaMemberNum(digits) ?? '';
	return key ? digits : /^\d{3,8}$/.test(digits) ? digits : '';
}

/** Normalise full imported dates without guessing a day for year-only records. */
export function fullDate(raw: string) {
	const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
	const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
	const year = iso?.[1] ?? local?.[3],
		month = iso?.[2] ?? local?.[2],
		date = iso?.[3] ?? local?.[1];
	if (!year || !month || !date) return;
	const value = year + '-' + month.padStart(2, '0') + '-' + date.padStart(2, '0');
	const parsed = new Date(value);
	if (Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value)) return value;
}

/** Calendar arithmetic on ISO days. No time zone or wall clock enters the decision. */
export function seasonStartYear(iso: string, starts: string) {
	return Number(iso.slice(0, 4)) - Number(iso.slice(5) < starts);
}
export const FIE_SEASON_START = '08-01';
/** FIE results label a season by its ending year. */
export const fieSeasonOf = (iso: string) => seasonStartYear(iso, FIE_SEASON_START) + 1;
