import type { Fencer } from '@fency/rules/competition';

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
		if (numeric && words.length > 1) return fencer.licence.replace(/\s/g, '').includes(number);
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
