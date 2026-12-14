import type { Fencer } from '@fency/rules/competition';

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
>;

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
	field === 'family'
		? 'family-name'
		: field === 'given'
			? 'given-name'
			: field === 'dob'
				? 'bday'
				: undefined;
