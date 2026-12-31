import { put, type Fencer } from '@fency/rules/competition';
import { classificationAt, type RatingReport } from '@fency/rules/classification';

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
				: field === 'rank'
					? '1'
					: undefined;
export const fieldAutocomplete = (field: string) =>
	field === 'family' ? 'family-name' : field === 'given' ? 'given-name' : undefined;

/** Projects a reported classification to the event date when observed on or before that day. */
export function effectiveReportedRating(
	report: RatingReport | undefined,
	eventDate: string
): string {
	return report && report.observed <= eventDate ? classificationAt(report.reported, eventDate) : '';
}

export type PendingReportedRating = {
	fencer: Fencer;
	effective: string;
	write: [string, unknown];
};

/** Builds atomic fencer writes confirming each unconfirmed reported rating at its event-date value. */
export function confirmReportedRatingWrites(
	event: string,
	fencers: readonly Fencer[],
	eventDate: string,
	drawnIn?: ReadonlySet<string>
): PendingReportedRating[] {
	return fencers.flatMap((fencer) => {
		if (fencer.rating || !fencer.ratingReport || drawnIn?.has(fencer.id)) return [];
		const effective = effectiveReportedRating(fencer.ratingReport, eventDate);
		if (!effective) return [];
		const { id, name: _name, present: _present, ...details } = fencer;
		return [
			{
				fencer,
				effective,
				write: put('fencer', event, id, { ...details, rating: effective })
			}
		];
	});
}

/**
 * Re-matches approved `(fencerId -> effective)` pairs against live pending entries after a modal
 * confirmation so concurrent edits, manual confirmations, or removals are never overwritten.
 */
export function selectApprovedRatingWrites(
	livePending: readonly PendingReportedRating[],
	approved: ReadonlyMap<string, string>
): [string, unknown][] {
	return livePending
		.filter((item) => approved.get(item.fencer.id) === item.effective)
		.map((item) => item.write);
}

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
