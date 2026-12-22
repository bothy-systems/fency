import { fencerKey, membershipMatch } from '@fency/rules/events';
import type { SuggestedFields } from './entry-draft.ts';
import {
	sameEntry,
	type Details,
	PLACES,
	compareRank,
	type Fencer,
	type SeedingConfig
} from '@fency/rules/competition';

/** Fold name punctuation and accents consistently at check-in and in the ready queue. */
export const searchText = (text: string) =>
	text
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[’']/g, '')
		.replace(/[-,]/g, ' ');

/** The desk may hear the given name first, or scan a licence with spaces. */
export function rosterMatches(query: string) {
	const words = searchText(query).trim().split(/\s+/).filter(Boolean);
	const number = query.replace(/\s/g, '');
	const numeric = /^\d+$/.test(number);
	return (fencer: Fencer) => {
		if (!number) return true;
		if (!words.length) return false;
		if (numeric) return fencer.licence.replace(/\s/g, '').includes(number);
		const text = searchText(
			[
				fencer.name,
				fencer.club,
				fencer.division,
				fencer.licence.replace(/\s/g, ''),
				fencer.rating
			].join(' ')
		);
		return words.every((word) => text.includes(word));
	};
}

/** Use the same order for the check-in list and the full sign-in sheet. */
export function orderRoster(
	entered: Fencer[],
	sort: 'name' | 'seeding',
	seeds: Map<string, number>,
	seeding?: SeedingConfig
) {
	if (sort !== 'seeding' || !seeds.size) return entered;
	return entered.toSorted(
		(a, b) =>
			(seeds.get(a.id) ?? Infinity) - (seeds.get(b.id) ?? Infinity) || compareRank(a, b, seeding)
	);
}

/** A fencer's place in the first ranking, or in brackets the next they have one in. */
export const rankOf = (fencer: Fencer) => {
	const later = PLACES.slice(1).find((place) => fencer[place]);
	return fencer.rank ?? (later ? `(${fencer[later]})` : '\u2014');
};

const fold = (s: string) => searchText(s).trim().replace(/\s+/g, ' ');

/** A matching name warrants review when at least one licence is unknown. */
export function entryMatches(entered: Fencer[], candidate: Details, suggested?: SuggestedFields) {
	const keys = suggested && membershipMatch(candidate, suggested) === 'same' ? suggested.keys : [];
	return entered.filter(
		(one) =>
			keys?.includes(fencerKey(one)) ||
			sameEntry(one, candidate) ||
			(membershipMatch(one, candidate) === 'unknown' &&
				fold(one.family) === fold(candidate.family) &&
				fold(one.given) === fold(candidate.given))
	);
}

/** Formats club, regional division (e.g. LFV), nation, birth year, and licence for roster display. */
export const fencerAffiliation = (fencer: Fencer) => {
	const birthYear = fencer.dob ? fencer.dob.slice(0, 4) : '';
	return [fencer.club, fencer.division, fencer.nation, birthYear, fencer.licence]
		.filter(Boolean)
		.join(' · ');
};
