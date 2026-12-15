// Smart-ordered option builders for Fency organizer & public forms.
import type { AutocompleteOption } from '@fency/design/ui';
import { names } from '@fency/rules/competition';
import { orderedNations } from '@fency/rules/nations';

export type FencerSuggestion = {
	keys?: string[];
	key: string;
	name: string;
	given?: string;
	family?: string;
	club: string;
	nation: string;
	licence: string;
	competition?: string;
	rating?: string;
	ratingReport?: import('@fency/rules/classification').RatingReport;
	region?: string;
	homeNation?: string;
	gender?: '' | 'men' | 'women';
};

/** Smart-ordered IOC nation options for Autocomplete inputs (3-letter IOC code value). */
export function nationAutocompleteOptions(options?: {
	locale?: string;
	preferred?: string | readonly (string | null | undefined)[];
	nearbyGroup?: string;
	allGroup?: string;
}): AutocompleteOption[] {
	return orderedNations({
		locale: options?.locale,
		preferred: options?.preferred
	}).map((one) => ({
		value: one.code,
		label: one.code,
		flag: one.code,
		detail: one.name,
		keywords: [one.name, ...one.keywords],
		group: one.suggested ? options?.nearbyGroup : options?.allGroup
	}));
}

/** Case-insensitive lookup for a club's canonical region from `/api/lookup/clubs`'s `clubRegions`. */
export function lookupClubRegion(
	club: string | null | undefined,
	clubRegions: Readonly<Record<string, string>> = {}
): string {
	const needle = (club ?? '').trim().toLowerCase();
	if (!needle) return '';
	for (const [name, region] of Object.entries(clubRegions)) {
		if (name.trim().toLowerCase() === needle) return region;
	}
	return '';
}

/**
 * Merge in-event / in-competition clubs first, then alphabetically sorted country clubs,
 * enriching known clubs with their canonical region as detail and searchable keyword.
 */
export function mergeClubOptions(
	prioritized: readonly (string | null | undefined)[],
	extra: readonly string[] = [],
	clubRegions: Readonly<Record<string, string>> = {}
): AutocompleteOption[] {
	const regionsByKey = new Map<string, string>();
	for (const [name, region] of Object.entries(clubRegions)) {
		const key = name.trim().toLowerCase();
		if (key && region && !regionsByKey.has(key)) regionsByKey.set(key, region);
	}
	const toOption = (value: string): AutocompleteOption => {
		const region = regionsByKey.get(value.toLowerCase());
		return region ? { value, detail: region, keywords: [region] } : { value };
	};

	const seen = new Set<string>();
	const top: AutocompleteOption[] = [];
	const rest: AutocompleteOption[] = [];

	for (const raw of prioritized) {
		const trimmed = (raw ?? '').trim();
		if (!trimmed) continue;
		const key = trimmed.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		top.push(toOption(trimmed));
	}

	const remaining: string[] = [];
	for (const raw of extra) {
		const trimmed = raw.trim();
		if (!trimmed) continue;
		const key = trimmed.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		remaining.push(trimmed);
	}
	remaining.sort((a, b) => a.localeCompare(b));
	for (const club of remaining) rest.push(toOption(club));

	return [...top, ...rest];
}

/** Splits a FencerSuggestion into `{ given, family }`. */
export function fencerSuggestionNames(one: FencerSuggestion): { given: string; family: string } {
	if (one.given !== undefined && one.family !== undefined) {
		return { given: one.given, family: one.family };
	}
	return names(one.name);
}

/** Maps `/api/lookup/fencers` matches into Autocomplete options for the family-name field. */
export function fencerSuggestionOptions(fencers: readonly FencerSuggestion[]): {
	options: AutocompleteOption[];
	byOption: Map<string, FencerSuggestion>;
} {
	const options: AutocompleteOption[] = [];
	const byOption = new Map<string, FencerSuggestion>();
	for (const one of fencers) {
		const { family } = fencerSuggestionNames(one);
		const value = family || one.name;
		const detail = [
			one.club,
			one.region,
			one.nation,
			one.licence,
			one.ratingReport && [one.ratingReport.reported, one.ratingReport.observed].join(' · ')
		]
			.filter(Boolean)
			.join(' · ');
		const key = `${value}\0${one.name}\0${detail}`;
		if (byOption.has(key)) continue;
		byOption.set(key, one);
		options.push({
			value,
			label: one.name,
			detail: detail || undefined
		});
	}
	return { options, byOption };
}

/** Standard FIE referee weapon combinations for quick entry. */
export const REFEREE_WEAPON_OPTIONS: readonly AutocompleteOption[] = [
	{ value: 'F', detail: 'Foil', keywords: ['Foil', 'Fleuret'] },
	{ value: 'E', detail: 'Épée', keywords: ['Epee'] },
	{ value: 'S', detail: 'Sabre', keywords: ['Sabre', 'Saber'] },
	{ value: 'FE', detail: 'Foil & Épée', keywords: ['Foil', 'Epee'] },
	{ value: 'FS', detail: 'Foil & Sabre', keywords: ['Foil', 'Sabre'] },
	{ value: 'ES', detail: 'Épée & Sabre', keywords: ['Epee', 'Sabre'] },
	{ value: 'FES', detail: 'All 3 weapons', keywords: ['Foil', 'Epee', 'Sabre', 'All'] }
];
