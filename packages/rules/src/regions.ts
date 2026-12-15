// Fencing regions, divisions, age categories and autocomplete ranking helpers.
// Used by organiser and entry forms so regional / division fields suggest real federation
// subdivisions ordered by country, browser timezone, and entries already in the event.
import { fromIso, guessNation } from './nations.ts';
import { REGIONS_BY_NATION, type RegionEntry } from './regions-data.ts';

export type AutocompleteOption = {
	value: string;
	label?: string;
	detail?: string;
	keywords?: readonly string[];
	group?: string;
};

const fold = (value: string) =>
	value
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.trim();

const slugFold = (value: string) =>
	fold(value)
		.replaceAll(/[-_/]+/g, ' ')
		.replaceAll(/\s+/g, ' ');

/**
 * Filter and rank autocomplete options against a typed query while preserving the caller's smart
 * locale/location order within each relevance tier.
 */
export function filterOptions(
	options: readonly AutocompleteOption[],
	query: string,
	limit = 24
): AutocompleteOption[] {
	const needle = fold(query);
	if (!needle) return options.slice(0, limit);

	const scored: { option: AutocompleteOption; tier: number; index: number }[] = [];
	for (const [index, option] of options.entries()) {
		const val = fold(option.value);
		const lbl = fold(option.label ?? option.value);
		const det = option.detail ? fold(option.detail) : '';
		const kws = (option.keywords ?? []).map(fold);

		let tier = 99;
		if (val === needle || lbl === needle) tier = 0;
		else if (kws.some((k) => k === needle)) tier = 1;
		else if (lbl.startsWith(needle) || val.startsWith(needle)) tier = 2;
		else if (
			lbl.split(/[\s\-/,()]+/).some((w) => w.startsWith(needle)) ||
			val.split(/[\s\-/,()]+/).some((w) => w.startsWith(needle))
		)
			tier = 3;
		else if (kws.some((k) => k.startsWith(needle))) tier = 4;
		else if (
			lbl.includes(needle) ||
			val.includes(needle) ||
			det.includes(needle) ||
			kws.some((k) => k.includes(needle))
		)
			tier = 5;

		if (tier < 99) scored.push({ option, tier, index });
	}

	scored.sort((a, b) => a.tier - b.tier || a.index - b.index);
	return scored.slice(0, limit).map((one) => one.option);
}

function resolveNation(
	raw?: string | null,
	options?: { timeZone?: string; languages?: readonly string[] }
): string {
	const up = (raw ?? '').trim().toUpperCase();
	if (up.length === 3 && up in REGIONS_BY_NATION) return up;
	if (up.length === 2) {
		const ioc = fromIso(up);
		if (ioc in REGIONS_BY_NATION) return ioc;
	}
	if (!up) {
		const guessed = guessNation(options);
		if (guessed in REGIONS_BY_NATION) return guessed;
	}
	return up;
}

/** Whether we have a curated fencing region/division catalogue for this country (IOC or ISO). */
export function hasRegions(
	country?: string | null,
	options?: { timeZone?: string; languages?: readonly string[] }
): boolean {
	return resolveNation(country, options) in REGIONS_BY_NATION;
}

/**
 * Resolves a stored region slug or club area (e.g. `"south-east"`, `"west-midlands"`, `"Scotland"`)
 * into its canonical fencing region name from the country's catalogue.
 */
export function canonicalRegion(
	country?: string | null,
	rawRegion?: string | null,
	fallbackArea?: string | null
): string {
	const nation = resolveNation(country);
	const catalogue = REGIONS_BY_NATION[nation];
	const region = (rawRegion ?? '').trim();
	const area = (fallbackArea ?? '').trim();

	if (!catalogue) return region;

	const matchInCatalogue = (candidate: string): string => {
		const key = slugFold(candidate);
		if (!key) return '';
		for (const entry of catalogue) {
			if (slugFold(entry.name) === key) return entry.name;
		}
		for (const entry of catalogue) {
			if (entry.keywords?.some((kw) => slugFold(kw) === key)) return entry.name;
		}
		return '';
	};

	if (region) {
		const matched = matchInCatalogue(region);
		if (matched) return matched;
	}
	if (area) {
		const matched = matchInCatalogue(area);
		if (matched) return matched;
	}
	return region;
}

/**
 * Smart-ordered fencing regions/divisions for a country:
 * 1. Already-used regions/divisions in the current event (`prioritized`)
 * 2. Local timezone regions (for multi-timezone nations like USA, CAN, AUS, BRA, MEX)
 * 3. Remaining regions in the country's fencing catalogue
 */
export function orderedRegions(
	country?: string | null,
	options?: {
		prioritized?: readonly (string | null | undefined)[];
		timeZone?: string;
		languages?: readonly string[];
	}
): AutocompleteOption[] {
	const nation = resolveNation(country, options);
	const catalogue = REGIONS_BY_NATION[nation] ?? [];
	const timeZone =
		options?.timeZone ??
		(typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : '');

	const byKey = new Map<string, RegionEntry>();
	for (const entry of catalogue) byKey.set(fold(entry.name), entry);

	const out: AutocompleteOption[] = [];
	const seen = new Set<string>();
	const push = (option: AutocompleteOption) => {
		const key = fold(option.value);
		if (!key || seen.has(key)) return;
		seen.add(key);
		out.push(option);
	};

	// 1. Regions already entered in this event float to the very top.
	for (const raw of options?.prioritized ?? []) {
		const trimmed = (raw ?? '').trim();
		if (!trimmed) continue;
		const match = byKey.get(fold(trimmed));
		push({
			value: match?.name ?? trimmed,
			detail: match?.detail,
			keywords: match?.keywords
		});
	}

	// 2. Regions matching the visitor's timezone (e.g. West Coast US divisions for America/Los_Angeles).
	if (timeZone) {
		for (const entry of catalogue) {
			if (entry.zones?.includes(timeZone)) {
				push({ value: entry.name, detail: entry.detail, keywords: entry.keywords });
			}
		}
	}

	// 3. All remaining regions in the country's catalogue.
	for (const entry of catalogue) {
		push({ value: entry.name, detail: entry.detail, keywords: entry.keywords });
	}

	return out;
}

/** Smart-ordered fencing age/rating categories tailored to the competition's country. */
export function orderedCategories(
	country?: string | null,
	extra: readonly string[] = []
): AutocompleteOption[] {
	const nation = (country ?? '').trim().toUpperCase();
	const base =
		nation === 'USA'
			? [
					'Senior',
					'Open',
					'Div 1',
					'Div 1A',
					'Div 2',
					'Div 3',
					'Junior',
					'Cadet',
					'Y14',
					'Y12',
					'Y10',
					'Y8',
					'Veteran',
					'V40',
					'V50',
					'V60',
					'V70',
					'Wheelchair'
				]
			: [
					'Senior',
					'Open',
					'Junior',
					'Cadet',
					'U20',
					'U17',
					'U15',
					'U14',
					'U13',
					'U12',
					'U11',
					'U10',
					'Veteran',
					'V40',
					'V50',
					'V60',
					'V70',
					'Wheelchair',
					'Y14',
					'Y12',
					'Y10'
				];
	const seen = new Set<string>();
	const out: AutocompleteOption[] = [];
	for (const item of [...extra, ...base]) {
		const trimmed = item.trim();
		if (!trimmed) continue;
		const key = fold(trimmed);
		if (seen.has(key)) continue;
		seen.add(key);
		out.push({ value: trimmed });
	}
	return out;
}

/** Smart-ordered USA Fencing ratings for autocomplete (current season first). */
export function usaRatings(
	year = new Date().getUTCFullYear(),
	month = new Date().getUTCMonth() + 1
): AutocompleteOption[] {
	const letters = ['A', 'B', 'C', 'D', 'E'] as const;
	const out: AutocompleteOption[] = [];
	for (let offset = 0; offset < (month < 8 ? 5 : 4); offset++) {
		const yy = String((year - offset) % 100).padStart(2, '0');
		for (const letter of letters) {
			out.push({ value: `${letter}${yy}` });
		}
	}
	out.push({ value: 'U', detail: 'Unrated', keywords: ['Unrated'] });
	return out;
}
