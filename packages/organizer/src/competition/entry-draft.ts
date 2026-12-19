import type { Fencer } from '@fency/rules/competition';

import { lookupClubRegion, type FencerSuggestion } from '../autocomplete.ts';
import { draftChannel } from './desk-drafts.svelte.ts';

/** Keep raw input, including incomplete dates and rankings. Parsing belongs to submission. */
export function entryFields(fencer?: Fencer) {
	return {
		family: fencer?.family ?? '',
		given: fencer?.given ?? '',
		club: fencer?.club ?? '',
		division: fencer?.division ?? '',
		nation: fencer?.nation ?? '',
		homeNation: fencer?.homeNation ?? '',
		licence: fencer?.licence ?? '',
		rating: fencer?.rating ?? '',
		ratingReport: fencer?.ratingReport,
		dob: fencer?.dob ?? '',
		rank: String(fencer?.rank ?? ''),
		second: String(fencer?.second ?? ''),
		third: String(fencer?.third ?? ''),
		fourth: String(fencer?.fourth ?? ''),
		fifth: String(fencer?.fifth ?? ''),
		gender: fencer?.gender ?? '',
		withheld: fencer?.hidden ?? false
	};
}
export const suggestedFields = [
	'club',
	'nation',
	'homeNation',
	'licence',
	'rating',
	'division'
] as const;
export type SuggestedFields = Pick<
	ReturnType<typeof entryFields>,
	(typeof suggestedFields)[number]
> & { keys?: string[] };

export const entryDraft = draftChannel<{
	id?: string;
	original: string;
	fields: ReturnType<typeof entryFields>;
	expanded: boolean;
	suggested?: SuggestedFields;
}>();

export const fieldPlaceholder = (field: string, changing: boolean, country: string) =>
	changing
		? undefined
		: field === 'nation'
			? country || 'GBR'
			: field === 'rating'
				? 'A26'
				: undefined;
export const fieldAutocomplete = (field: string) =>
	field === 'family' ? 'family-name' : field === 'given' ? 'given-name' : undefined;

export function suggestionFields(
	picked: FencerSuggestion,
	clubRegions: Readonly<Record<string, string>>
): SuggestedFields {
	return {
		keys: [...new Set([picked.key, ...(picked.keys ?? [])])],
		club: picked.club || '',
		nation: picked.nation || '',
		homeNation: picked.homeNation ?? '',
		licence: picked.licence || '',
		rating: '',
		division: picked.region || lookupClubRegion(picked.club, clubRegions) || ''
	};
}

export function applySuggestion(
	draft: ReturnType<typeof entryFields>,
	picked: FencerSuggestion,
	clubRegions: Readonly<Record<string, string>>,
	suggested?: SuggestedFields
) {
	const next = suggestionFields(picked, clubRegions);
	// A replacement match may lack details. Retire the previous match's autofill
	// without clearing fields the organiser has since typed by hand.
	for (const field of suggestedFields) {
		if (next[field] || suggested?.[field] === draft[field]) draft[field] = next[field];
	}
	draft.ratingReport = picked.ratingReport;
	draft.rating = '';
	return next;
}
