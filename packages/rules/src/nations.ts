// A nation's flag, from the three letters fencing knows it by. The FIE's codes are the IOC's,
// which aren't the two letters a flag is written with (ISO 3166): GER is DE, SUI is CH, RSA is
// ZA. A flag is those two letters as regional indicator symbols, which a phone or a Mac draws as
// the flag and Windows as the letters.
const ISO: Record<string, string> = {
	AFG: 'AF',
	ALB: 'AL',
	ALG: 'DZ',
	AND: 'AD',
	ANG: 'AO',
	ANT: 'AG',
	ARG: 'AR',
	ARM: 'AM',
	ARU: 'AW',
	ASA: 'AS',
	AUS: 'AU',
	AUT: 'AT',
	AZE: 'AZ',
	BAH: 'BS',
	BAN: 'BD',
	BAR: 'BB',
	BDI: 'BI',
	BEL: 'BE',
	BEN: 'BJ',
	BER: 'BM',
	BHU: 'BT',
	BIH: 'BA',
	BIZ: 'BZ',
	BLR: 'BY',
	BOL: 'BO',
	BOT: 'BW',
	BRA: 'BR',
	BRN: 'BH',
	BRU: 'BN',
	BUL: 'BG',
	BUR: 'BF',
	CAF: 'CF',
	CAM: 'KH',
	CAN: 'CA',
	CAY: 'KY',
	CGO: 'CG',
	CHA: 'TD',
	CHI: 'CL',
	CHN: 'CN',
	CIV: 'CI',
	CMR: 'CM',
	COD: 'CD',
	COK: 'CK',
	COL: 'CO',
	COM: 'KM',
	CPV: 'CV',
	CRC: 'CR',
	CRO: 'HR',
	CUB: 'CU',
	CYP: 'CY',
	CZE: 'CZ',
	DEN: 'DK',
	DJI: 'DJ',
	DMA: 'DM',
	DOM: 'DO',
	ECU: 'EC',
	EGY: 'EG',
	ERI: 'ER',
	ESA: 'SV',
	ESP: 'ES',
	EST: 'EE',
	ETH: 'ET',
	FIJ: 'FJ',
	FIN: 'FI',
	FRA: 'FR',
	FSM: 'FM',
	GAB: 'GA',
	GAM: 'GM',
	GBR: 'GB',
	GBS: 'GW',
	GEO: 'GE',
	GEQ: 'GQ',
	GER: 'DE',
	GHA: 'GH',
	GRE: 'GR',
	GRN: 'GD',
	GUA: 'GT',
	GUI: 'GN',
	GUM: 'GU',
	GUY: 'GY',
	HAI: 'HT',
	HKG: 'HK',
	HON: 'HN',
	HUN: 'HU',
	INA: 'ID',
	IND: 'IN',
	IRI: 'IR',
	IRL: 'IE',
	IRQ: 'IQ',
	ISL: 'IS',
	ISR: 'IL',
	ISV: 'VI',
	ITA: 'IT',
	IVB: 'VG',
	JAM: 'JM',
	JOR: 'JO',
	JPN: 'JP',
	KAZ: 'KZ',
	KEN: 'KE',
	KGZ: 'KG',
	KIR: 'KI',
	KOR: 'KR',
	KOS: 'XK',
	KSA: 'SA',
	KUW: 'KW',
	LAO: 'LA',
	LAT: 'LV',
	LBA: 'LY',
	LBN: 'LB',
	LBR: 'LR',
	LCA: 'LC',
	LES: 'LS',
	LIE: 'LI',
	LTU: 'LT',
	LUX: 'LU',
	MAC: 'MO',
	MAD: 'MG',
	MAR: 'MA',
	MAS: 'MY',
	MAW: 'MW',
	MDA: 'MD',
	MDV: 'MV',
	MEX: 'MX',
	MGL: 'MN',
	MHL: 'MH',
	MKD: 'MK',
	MLI: 'ML',
	MLT: 'MT',
	MNE: 'ME',
	MON: 'MC',
	MOZ: 'MZ',
	MRI: 'MU',
	MTN: 'MR',
	MYA: 'MM',
	NAM: 'NA',
	NCA: 'NI',
	NED: 'NL',
	NEP: 'NP',
	NGR: 'NG',
	NIG: 'NE',
	NOR: 'NO',
	NRU: 'NR',
	NZL: 'NZ',
	OMA: 'OM',
	PAK: 'PK',
	PAN: 'PA',
	PAR: 'PY',
	PER: 'PE',
	PHI: 'PH',
	PLE: 'PS',
	PLW: 'PW',
	PNG: 'PG',
	POL: 'PL',
	POR: 'PT',
	PRK: 'KP',
	PUR: 'PR',
	QAT: 'QA',
	ROU: 'RO',
	RSA: 'ZA',
	RUS: 'RU',
	RWA: 'RW',
	SAM: 'WS',
	SEN: 'SN',
	SEY: 'SC',
	SGP: 'SG',
	SKN: 'KN',
	SLE: 'SL',
	SLO: 'SI',
	SMR: 'SM',
	SOL: 'SB',
	SOM: 'SO',
	SRB: 'RS',
	SRI: 'LK',
	SSD: 'SS',
	STP: 'ST',
	SUD: 'SD',
	SUI: 'CH',
	SUR: 'SR',
	SVK: 'SK',
	SWE: 'SE',
	SWZ: 'SZ',
	SYR: 'SY',
	TAN: 'TZ',
	TGA: 'TO',
	THA: 'TH',
	TJK: 'TJ',
	TKM: 'TM',
	TLS: 'TL',
	TOG: 'TG',
	TPE: 'TW',
	TTO: 'TT',
	TUN: 'TN',
	TUR: 'TR',
	TUV: 'TV',
	UAE: 'AE',
	UGA: 'UG',
	UKR: 'UA',
	URU: 'UY',
	USA: 'US',
	UZB: 'UZ',
	VAN: 'VU',
	VEN: 'VE',
	VIE: 'VN',
	VIN: 'VC',
	YEM: 'YE',
	ZAM: 'ZM',
	ZIM: 'ZW'
};

const SUB_NATIONS: Record<string, { flag: string; flagCode?: string; name: string; iso?: string }> =
	{
		ENG: { flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', flagCode: 'gb-eng', name: 'England' },
		SCO: { flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', flagCode: 'gb-sct', name: 'Scotland' },
		WAL: { flag: '🏴󠁧󠁢󠁷󠁬󠁳󠁿', flagCode: 'gb-wls', name: 'Wales' },
		NIR: { flag: '', flagCode: 'gb-nir', name: 'Northern Ireland' },
		IOM: { flag: '🇮🇲', flagCode: 'im', name: 'Isle of Man', iso: 'IM' },
		JEY: { flag: '🇯🇪', flagCode: 'je', name: 'Jersey', iso: 'JE' },
		GGY: { flag: '🇬🇬', flagCode: 'gg', name: 'Guernsey', iso: 'GG' }
	};

// Results retain the delegation at the time of competition. These codes have no
// current federation, flag or ISO mapping here. See the IOC country-code history
// (https://en.wikipedia.org/wiki/List_of_IOC_country_codes) and the delegation
// tables at https://en.wikipedia.org/wiki/New_Zealand_at_the_1958_British_Empire_and_Commonwealth_Games#Fencing.
const HISTORICAL: Record<string, string> = {
	BOH: 'Bohemia',
	EUA: 'United Team of Germany',
	EUN: 'Unified Team',
	FRG: 'West Germany',
	GDR: 'East Germany',
	// Kuwait at the 2010 Asian Games and the 2020 Russian Paralympic delegation.
	IOC: 'Athletes from Kuwait',
	IOP: 'Independent Olympic Participants',
	RPC: 'Russian Paralympic Committee',
	SCG: 'FR Yugoslavia / Serbia and Montenegro',
	SIN: 'Singapore (SIN)',
	SRH: 'Southern Rhodesia',
	TCH: 'Czechoslovakia',
	UAR: 'United Arab Republic',
	URS: 'Soviet Union',
	YUG: 'Yugoslavia',
	ZZX: 'Mixed team'
};

const ISO_FLAG_CODES = new Set(Object.values(ISO).map((code) => code.toLowerCase()));
const SUB_FLAG_CODES = new Set(
	Object.values(SUB_NATIONS)
		.map((sub) => sub.flagCode)
		.filter((code): code is string => Boolean(code))
);

/** The flag of a nation by its three letters, or nothing for one with none (AIN, a typo). */
export function flag(nation: string) {
	const up = nation.trim().toUpperCase();
	const sub = SUB_NATIONS[up];
	if (sub) return sub.flag;
	const iso = ISO[up];
	return iso
		? String.fromCodePoint(...[...iso].map((letter) => 0x1f1a5 + letter.charCodeAt(0)))
		: '';
}

/** Lowercase flag-icons SVG slug (`gb`, `de`, `gb-eng`, ...) for an IOC, sub-nation, or ISO code. */
export function flagCode(nation: string): string {
	const trimmed = nation.trim();
	if (!trimmed) return '';
	const up = trimmed.toUpperCase();
	const sub = SUB_NATIONS[up];
	if (sub) return sub.flagCode ?? '';
	const iso = ISO[up];
	if (iso) return iso.toLowerCase();
	const low = trimmed.toLowerCase();
	if (ISO_FLAG_CODES.has(low) || SUB_FLAG_CODES.has(low)) return low;
	return '';
}

const regions = new Intl.DisplayNames(['en-GB'], { type: 'region' });
/** ISO 3166 alpha-2 for stored IOC codes, or an already recognised ISO code. */
export const isoOf = (code: string) => {
	const up = code.trim().toUpperCase();
	return ISO[up] || SUB_NATIONS[up]?.iso || (Object.values(ISO).includes(up) ? up : '');
};
/** A delegation’s name, falling back to its original label for an unknown code. */
export function nameOf(nation: string, locale = 'en-GB') {
	const up = nation.trim().toUpperCase();
	const sub = SUB_NATIONS[up];
	if (sub) {
		if (sub.iso) {
			return (
				(locale === 'en-GB' ? regions : new Intl.DisplayNames([locale], { type: 'region' })).of(
					sub.iso
				) || sub.name
			);
		}
		return sub.name;
	}
	const iso = ISO[up];
	return (
		HISTORICAL[up] ||
		(iso &&
			(locale === 'en-GB' ? regions : new Intl.DisplayNames([locale], { type: 'region' })).of(
				iso
			)) ||
		nation
	);
}

/** A nation's three letters from the two of ISO 3166 ("GB" is GBR), or nothing. */
export const fromIso = (iso: string) =>
	Object.keys(ISO).find((code) => ISO[code] === iso.trim().toUpperCase()) ?? '';

/** All IOC federation codes recognised by nations.ts. */
export const ALL_IOC_CODES: readonly string[] = Object.keys(ISO);

// Unambiguous IANA time zones mapped to IOC codes, checked before browser language so a UK or
// European organiser running Chrome in en-US still gets their own country rather than USA.
const TIMEZONE_NATIONS: Record<string, string> = {
	'Africa/Cairo': 'EGY',
	'Africa/Johannesburg': 'RSA',
	'America/Anchorage': 'USA',
	'America/Argentina/Buenos_Aires': 'ARG',
	'America/Chicago': 'USA',
	'America/Denver': 'USA',
	'America/Detroit': 'USA',
	'America/Edmonton': 'CAN',
	'America/Halifax': 'CAN',
	'America/Indiana/Indianapolis': 'USA',
	'America/Los_Angeles': 'USA',
	'America/Mexico_City': 'MEX',
	'America/Montreal': 'CAN',
	'America/New_York': 'USA',
	'America/Phoenix': 'USA',
	'America/Santiago': 'CHI',
	'America/Sao_Paulo': 'BRA',
	'America/St_Johns': 'CAN',
	'America/Toronto': 'CAN',
	'America/Vancouver': 'CAN',
	'America/Winnipeg': 'CAN',
	'Asia/Dubai': 'UAE',
	'Asia/Hong_Kong': 'HKG',
	'Asia/Jerusalem': 'ISR',
	'Asia/Kolkata': 'IND',
	'Asia/Kuala_Lumpur': 'MAS',
	'Asia/Manila': 'PHI',
	'Asia/Seoul': 'KOR',
	'Asia/Shanghai': 'CHN',
	'Asia/Singapore': 'SGP',
	'Asia/Taipei': 'TPE',
	'Asia/Tokyo': 'JPN',
	'Europe/Amsterdam': 'NED',
	'Europe/Athens': 'GRE',
	'Europe/Belfast': 'GBR',
	'Europe/Berlin': 'GER',
	'Europe/Brussels': 'BEL',
	'Europe/Bucharest': 'ROU',
	'Europe/Budapest': 'HUN',
	'Europe/Copenhagen': 'DEN',
	'Europe/Dublin': 'IRL',
	'Europe/Guernsey': 'GBR',
	'Europe/Helsinki': 'FIN',
	'Europe/Isle_of_Man': 'GBR',
	'Europe/Istanbul': 'TUR',
	'Europe/Jersey': 'GBR',
	'Europe/Kyiv': 'UKR',
	'Europe/Lisbon': 'POR',
	'Europe/London': 'GBR',
	'Europe/Luxembourg': 'LUX',
	'Europe/Madrid': 'ESP',
	'Europe/Moscow': 'RUS',
	'Europe/Oslo': 'NOR',
	'Europe/Paris': 'FRA',
	'Europe/Prague': 'CZE',
	'Europe/Rome': 'ITA',
	'Europe/Sofia': 'BUL',
	'Europe/Stockholm': 'SWE',
	'Europe/Tallinn': 'EST',
	'Europe/Vienna': 'AUT',
	'Europe/Warsaw': 'POL',
	'Europe/Zagreb': 'CRO',
	'Europe/Zurich': 'SUI',
	'Pacific/Auckland': 'NZL',
	'Pacific/Honolulu': 'USA'
};

/**
 * Best guess at the organiser's country (IOC three-letter code) from their time zone and explicit
 * browser locale region. Avoids Locale.maximize(), so plain "en" never defaults to USA.
 */
export function guessNation(options?: {
	timeZone?: string;
	languages?: readonly string[];
}): string {
	const timeZone =
		options?.timeZone ??
		(typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : '');
	if (timeZone) {
		const byZone = TIMEZONE_NATIONS[timeZone];
		if (byZone) return byZone;
		if (timeZone.startsWith('Australia/')) return 'AUS';
	}
	const languages =
		options?.languages ??
		(globalThis.navigator
			? navigator.languages?.length
				? navigator.languages
				: navigator.language
					? [navigator.language]
					: []
			: []);
	for (const tag of languages) {
		try {
			const region = new Intl.Locale(tag).region;
			if (region) {
				const code = fromIso(region);
				if (code) return code;
			}
		} catch {
			// Ignore malformed language tags.
		}
	}
	return '';
}

/**
 * A team's name: for international national teams (no club), its nation's canonical name (#875)
 * ("Hong Kong, China" -> "Hong Kong"); for club or university teams, the team's own name.
 */
export const teamName = (name: string, nation: string, club = '') =>
	!club && nation && nameOf(nation) !== nation ? nameOf(nation) : name;

/** Every nation with a flag, by its name in English: one code for each name. */
export const everyNation = () =>
	[...new Map(Object.keys(ISO).map((code) => [nameOf(code), code]))]
		.map(([name, code]) => ({ code, name }))
		.toSorted((a, b) => a.name.localeCompare(b.name));

/** Geographical and fencing-circuit neighbours for smart ordering near the visitor's country. */
const NEIGHBORS: Record<string, readonly string[]> = {
	GBR: ['IRL', 'FRA', 'GER', 'ITA', 'NED', 'BEL', 'ESP', 'POL', 'SUI', 'USA', 'CAN'],
	IRL: ['GBR', 'FRA', 'USA', 'GER', 'ITA', 'NED', 'ESP'],
	USA: ['CAN', 'MEX', 'GBR', 'FRA', 'ITA', 'GER', 'JPN', 'KOR', 'CHN', 'BRA'],
	CAN: ['USA', 'GBR', 'FRA', 'MEX', 'GER', 'ITA', 'JPN', 'CHN'],
	MEX: ['USA', 'CAN', 'ESP', 'COL', 'BRA', 'ARG', 'FRA', 'ITA'],
	FRA: ['BEL', 'SUI', 'ITA', 'GER', 'ESP', 'GBR', 'NED', 'LUX', 'POR', 'USA'],
	GER: ['AUT', 'SUI', 'FRA', 'NED', 'POL', 'BEL', 'ITA', 'CZE', 'DEN', 'GBR'],
	ITA: ['FRA', 'SUI', 'AUT', 'ESP', 'GER', 'GBR', 'HUN', 'POL', 'ROU', 'USA'],
	ESP: ['POR', 'FRA', 'ITA', 'GBR', 'GER', 'MEX', 'ARG', 'COL', 'CHI'],
	POR: ['ESP', 'FRA', 'GBR', 'BRA', 'ITA', 'GER'],
	NED: ['BEL', 'GER', 'GBR', 'FRA', 'LUX', 'ITA', 'ESP'],
	BEL: ['NED', 'FRA', 'GER', 'LUX', 'GBR', 'SUI', 'ITA'],
	SUI: ['FRA', 'GER', 'ITA', 'AUT', 'GBR', 'NED', 'BEL'],
	AUT: ['GER', 'SUI', 'HUN', 'ITA', 'CZE', 'POL', 'FRA'],
	POL: ['GER', 'CZE', 'HUN', 'UKR', 'ITA', 'FRA', 'GBR', 'EST', 'LAT'],
	HUN: ['AUT', 'ROU', 'POL', 'GER', 'ITA', 'FRA', 'GBR', 'USA'],
	CZE: ['GER', 'AUT', 'POL', 'HUN', 'FRA', 'ITA', 'GBR'],
	ROU: ['HUN', 'BUL', 'POL', 'ITA', 'FRA', 'GER', 'GBR'],
	SWE: ['NOR', 'DEN', 'FIN', 'EST', 'GER', 'GBR', 'FRA'],
	NOR: ['SWE', 'DEN', 'FIN', 'GBR', 'GER', 'FRA'],
	DEN: ['SWE', 'NOR', 'GER', 'GBR', 'NED', 'FRA'],
	FIN: ['EST', 'SWE', 'NOR', 'GER', 'GBR', 'FRA'],
	EST: ['FIN', 'LAT', 'LTU', 'POL', 'SWE', 'GER', 'FRA'],
	GRE: ['ITA', 'BUL', 'TUR', 'FRA', 'GER', 'GBR'],
	TUR: ['GRE', 'BUL', 'ITA', 'GER', 'FRA', 'GBR'],
	UKR: ['POL', 'ROU', 'HUN', 'GER', 'ITA', 'FRA', 'GBR'],
	RUS: ['BLR', 'KAZ', 'GEO', 'ARM', 'ITA', 'FRA', 'GER'],
	JPN: ['KOR', 'CHN', 'HKG', 'TPE', 'SGP', 'AUS', 'USA', 'FRA', 'ITA'],
	KOR: ['JPN', 'CHN', 'HKG', 'TPE', 'SGP', 'USA', 'FRA', 'ITA'],
	CHN: ['HKG', 'TPE', 'JPN', 'KOR', 'SGP', 'AUS', 'USA', 'FRA', 'ITA'],
	HKG: ['CHN', 'TPE', 'JPN', 'KOR', 'SGP', 'GBR', 'AUS', 'USA'],
	TPE: ['HKG', 'CHN', 'JPN', 'KOR', 'SGP', 'USA'],
	SGP: ['MAS', 'HKG', 'JPN', 'KOR', 'CHN', 'AUS', 'GBR', 'USA'],
	AUS: ['NZL', 'SGP', 'JPN', 'HKG', 'GBR', 'USA', 'FRA', 'ITA'],
	NZL: ['AUS', 'GBR', 'USA', 'SGP', 'JPN'],
	BRA: ['ARG', 'CHI', 'COL', 'USA', 'POR', 'ESP', 'ITA', 'FRA'],
	ARG: ['BRA', 'CHI', 'ESP', 'ITA', 'USA', 'FRA'],
	CHI: ['ARG', 'BRA', 'PER', 'ESP', 'USA', 'ITA'],
	EGY: ['TUN', 'MAR', 'ALG', 'ITA', 'FRA', 'GBR', 'USA'],
	ISR: ['ITA', 'FRA', 'GER', 'GBR', 'USA'],
	RSA: ['GBR', 'FRA', 'ITA', 'GER', 'AUS', 'USA']
};

const DEFAULT_PRIORITY = [
	'GBR',
	'USA',
	'FRA',
	'ITA',
	'GER',
	'ESP',
	'NED',
	'POL',
	'HUN',
	'JPN',
	'KOR',
	'CHN'
] as const;

/** Common search aliases so typing "UK", "Britain", "Holland" or "America" finds the IOC code. */
const NATION_ALIASES: Record<string, readonly string[]> = {
	GBR: ['UK', 'Britain', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
	USA: ['US', 'America', 'United States', 'United States of America'],
	NED: ['Holland', 'The Netherlands', 'Nederland'],
	GER: ['Deutschland', 'Germany'],
	SUI: ['Schweiz', 'Suisse', 'Svizzera', 'Switzerland'],
	FRA: ['France'],
	ITA: ['Italia', 'Italy'],
	ESP: ['España', 'Spain'],
	AUT: ['Österreich', 'Austria'],
	POL: ['Polska', 'Poland'],
	HUN: ['Magyarország', 'Hungary'],
	JPN: ['Nippon', 'Nihon', 'Japan'],
	KOR: ['South Korea', 'Republic of Korea'],
	CHN: ['China', 'PRC'],
	HKG: ['Hong Kong', 'Hong Kong China'],
	TPE: ['Taiwan', 'Chinese Taipei'],
	CZE: ['Czechia', 'Czech Republic'],
	UAE: ['United Arab Emirates', 'Dubai', 'Abu Dhabi'],
	RSA: ['South Africa'],
	IRL: ['Ireland', 'Éire'],
	BEL: ['België', 'Belgique', 'Belgium'],
	GRE: ['Ellada', 'Hellas', 'Greece'],
	CRO: ['Hrvatska', 'Croatia'],
	SWE: ['Sverige', 'Sweden'],
	NOR: ['Norge', 'Norway'],
	DEN: ['Danmark', 'Denmark'],
	FIN: ['Suomi', 'Finland'],
	BRA: ['Brasil', 'Brazil'],
	TUR: ['Türkiye', 'Turkey']
};

export type OrderedNation = {
	code: string;
	iso: string;
	name: string;
	flag: string;
	keywords: string[];
	suggested: boolean;
};

const normalizeCode = (raw: string | null | undefined): string => {
	const up = (raw ?? '').trim().toUpperCase();
	if (!up) return '';
	if (up in ISO) return up;
	if (up.length === 2) return fromIso(up);
	return '';
};

const collators = new Map<string, Intl.Collator>();
const collatorOf = (locale: string) => {
	let cached = collators.get(locale);
	if (!cached) {
		cached = new Intl.Collator(locale);
		collators.set(locale, cached);
	}
	return cached;
};

/**
 * Every IOC nation smart-ordered for a form: preferred/context nations first, then the visitor's
 * local nation and neighbouring fencing nations, then all remaining nations alphabetically in the
 * visitor's locale.
 */
export function orderedNations(options?: {
	locale?: string;
	preferred?: string | readonly (string | null | undefined)[];
	local?: string;
	timeZone?: string;
	languages?: readonly string[];
}): OrderedNation[] {
	const locale = options?.locale ?? 'en-GB';
	const preferredList = Array.isArray(options?.preferred)
		? options.preferred
		: options?.preferred
			? [options.preferred]
			: [];
	const guessed =
		options?.local !== undefined
			? options.local.trim().toUpperCase()
			: guessNation({ timeZone: options?.timeZone, languages: options?.languages });

	const priorityCodes: string[] = [];
	const seenPriority = new Set<string>();
	const addPriority = (raw: string | null | undefined) => {
		const code = normalizeCode(raw);
		if (!code || seenPriority.has(code)) return;
		seenPriority.add(code);
		priorityCodes.push(code);
	};

	for (const p of preferredList) addPriority(p);
	addPriority(guessed);

	const anchor = priorityCodes[0] ?? '';
	const neighbors = anchor ? (NEIGHBORS[anchor] ?? DEFAULT_PRIORITY) : DEFAULT_PRIORITY;
	for (const n of neighbors) addPriority(n);

	// Deduplicate by display name (same as everyNation), preferring priority codes first.
	const isEnGb = locale === 'en-GB';
	const toEntry = (code: string, suggested: boolean): OrderedNation => {
		const iso = ISO[code] ?? '';
		const localName = nameOf(code, locale);
		const englishName = isEnGb ? localName : nameOf(code, 'en-GB');
		const keywords = [code];
		if (iso && iso !== code) keywords.push(iso);
		if (englishName && englishName !== localName) keywords.push(englishName);
		for (const alias of NATION_ALIASES[code] ?? []) keywords.push(alias);
		return { code, iso, name: localName, flag: flag(code), keywords, suggested };
	};

	const usedNames = new Set<string>();
	const top: OrderedNation[] = [];
	for (const code of priorityCodes) {
		const entry = toEntry(code, true);
		if (usedNames.has(entry.name)) continue;
		usedNames.add(entry.name);
		top.push(entry);
	}

	const rest: OrderedNation[] = [];
	for (const code of Object.keys(ISO)) {
		if (seenPriority.has(code)) continue;
		const entry = toEntry(code, false);
		if (usedNames.has(entry.name)) continue;
		usedNames.add(entry.name);
		rest.push(entry);
	}
	const compare = collatorOf(locale).compare;
	rest.sort((a, b) => compare(a.name, b.name));

	return [...top, ...rest];
}

/**
 * Smart-orders a list of ISO 3166-1 alpha-2 country codes (e.g. Stripe payout countries) using
 * the visitor's locale, timezone, and geographical neighbours.
 */
export function orderedCountriesByIso(
	isoCodes: readonly string[],
	options?: {
		locale?: string;
		preferred?: string;
		timeZone?: string;
		languages?: readonly string[];
	}
): { iso: string; name: string; suggested: boolean }[] {
	const locale = options?.locale ?? 'en-GB';
	const allowed = new Set(isoCodes.map((c) => c.trim().toUpperCase()).filter(Boolean));
	const regionNames = (() => {
		try {
			return new Intl.DisplayNames([locale], { type: 'region' });
		} catch {
			return null;
		}
	})();
	const labelOf = (iso: string) => regionNames?.of(iso) ?? iso;

	const ranked = orderedNations({
		locale,
		preferred: options?.preferred ? fromIso(options.preferred) || options.preferred : undefined,
		timeZone: options?.timeZone,
		languages: options?.languages
	});

	const top: { iso: string; name: string; suggested: boolean }[] = [];
	const seen = new Set<string>();
	for (const one of ranked) {
		if (!one.suggested || !one.iso || !allowed.has(one.iso) || seen.has(one.iso)) continue;
		seen.add(one.iso);
		top.push({ iso: one.iso, name: labelOf(one.iso), suggested: true });
	}
	const compare = collatorOf(locale).compare;
	const rest = [...allowed]
		.filter((iso) => !seen.has(iso))
		.map((iso) => ({ iso, name: labelOf(iso), suggested: false }))
		.toSorted((a, b) => compare(a.name, b.name));
	return [...top, ...rest];
}

/**
 * The nations a search is for: those whose three letters it is, or a word of whose name it
 * begins ("ital", "kingdom"), the closest first. One a name for each, under its first letters.
 */
export function findNations(typed: string, locale = 'en-GB') {
	const asked = typed.trim().toLowerCase();
	if (asked.length < 2) return [];
	const named = new Map(
		[...Object.keys(ISO), ...Object.keys(SUB_NATIONS), ...Object.keys(HISTORICAL)].flatMap(
			(code) => [
				[nameOf(code, locale), code],
				[nameOf(code), code]
			]
		)
	);
	return [...named]
		.map(([name, code]) => ({
			code,
			name,
			near:
				code.toLowerCase() === asked
					? 0
					: name.toLowerCase().startsWith(asked)
						? 1
						: name
									.toLowerCase()
									.split(/[\s-]+/)
									.some((word) => word.startsWith(asked))
							? 2
							: 3
		}))
		.filter((one) => one.near < 3)
		.toSorted(
			(a, b) =>
				a.near - b.near ||
				Number(!!HISTORICAL[a.code]) - Number(!!HISTORICAL[b.code]) ||
				a.name.localeCompare(b.name)
		)
		.filter((one, index, all) => all.findIndex((other) => other.code === one.code) === index)
		.map(({ code }) => ({ code, name: nameOf(code, locale) }));
}
