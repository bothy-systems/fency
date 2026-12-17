import { isoOf } from './nations.ts';

type Located = {
	venue: string | null;
	country?: string | null;
	location?: {
		venue: string;
		country: string;
		place: { country: string; names: Record<string, string> } | null;
	} | null;
};
const same = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const SMALL_WORDS = new Set([
	'of',
	'the',
	'and',
	'in',
	'on',
	'at',
	'de',
	'du',
	'des',
	'da',
	'di',
	'la',
	'le',
	'les',
	'sur',
	'en',
	'van',
	'von',
	'am',
	'im'
]);

const titleCaseWord = (word: string, first: boolean): string =>
	!first && SMALL_WORDS.has(word)
		? word
		: word.replace(/(^|[-'’])(\p{Ll})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

/** Title-cases a segment only when the source string is completely lowercase (e.g. "maplewood"). */
const cleanSegment = (segment: string): string => {
	if (segment !== segment.toLowerCase() || segment === segment.toUpperCase()) return segment;
	return segment
		.split(/(\s+)/)
		.map((token, index) => (/^\s+$/.test(token) ? token : titleCaseWord(token, index === 0)))
		.join('');
};

/** One public location format. Keep source venue text separate from translated geography. */
export function locationOf(row: Located, locale = 'en-GB') {
	const code = row.country?.trim().toUpperCase() ?? '';
	const iso = isoOf(code);
	const country = iso ? (new Intl.DisplayNames([locale], { type: 'region' }).of(iso) ?? '') : '';
	const held = row.location;
	const place = held?.venue === row.venue && held.country === code ? held.place : null;
	if (place && place.country === iso) {
		const city = place.names[locale.split('-')[0] ?? 'en'] || place.names.en || place.names.und;
		if (city) return [cleanSegment(city), country].filter(Boolean).join(', ');
	}
	if (!country) {
		return (row.venue ?? '')
			.split(',')
			.map((part) => cleanSegment(part.trim()))
			.filter(Boolean)
			.join(', ');
	}
	const parts = (row.venue ?? '')
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);
	const countryNames = new Set(
		[
			code,
			iso,
			country,
			...[
				'en',
				'fr',
				'it',
				'de',
				'es',
				'nl',
				'zh',
				'ja',
				'ar',
				'ru',
				'hu',
				'pl',
				'sv',
				'da',
				'nb',
				'bg',
				'fi',
				'tr',
				'ko',
				'ro',
				'el',
				'uk'
			].map((lang) => new Intl.DisplayNames([lang], { type: 'region' }).of(iso) ?? '')
		].map(same)
	);
	const rest = parts
		.filter((part) => !countryNames.has(same(part)))
		.map(cleanSegment)
		.join(', ');
	return [rest, country].filter(Boolean).join(', ');
}
