// A British Fencing member as BF's rankings give them (fency.events' src/lib/server/bf.ts), and how that
// compares with a fencer as entered here.
import type { Fencer } from './competition.ts';

/** One line of a member in one of BF's published rankings: only what's read of it. */
export type BfLine = {
	firstName: string;
	lastName: string;
	licenceNumber: number;
	licenceExpiryDate: string | null;
	FIENation: string | null;
	club: string | null;
	rank: number;
	storedRank: { subCategory: { name: string }; calculationDate?: string };
};

export type BfMember = {
	given: string;
	family: string;
	club: string;
	nation: string;
	licence: string;
	/** Their place in BF's ranking for this kind of event, where BF has one and they're in it. */
	rank: number | null;
	/** The day their membership runs out, or null where BF doesn't say. */
	expires: string | null;
};

const AGES: [RegExp, string][] = [
	[/^(under|u) ?14$/i, 'Under 14'],
	[/^cadet|^(under|u) ?17$/i, 'Cadet'],
	[/^junior|^(under|u) ?20$/i, 'Junior'],
	[/^(under|u) ?23$/i, 'U23'],
	[/^intermediate$/i, 'Intermediate'],
	[/^senior|^open$/i, 'Senior']
];

/** BF's name for the ranking an event of this kind goes by ("Cadet Women's Epee"), or null. */
export function rankingFor(event: { weapon: string; gender: string; category: string }) {
	const age = AGES.find(([like]) => like.test(event.category.trim()))?.[1];
	const who = { men: 'Men', women: 'Women' }[event.gender];
	const weapon = { foil: 'Foil', epee: 'Epee', sabre: 'Sabre' }[event.weapon];
	return age && who && weapon ? `${age} ${who}'s ${weapon}` : null;
}

/** A member from their lines in BF's rankings, with their place in the one this event goes by. */
export function rankingOf(
	lines: BfLine[],
	event: { weapon: string; gender: string; category: string }
): BfMember | null {
	const [first] = lines;
	if (!first) return null;
	const ranking = rankingFor(event);
	return {
		given: first.firstName,
		family: first.lastName,
		club: first.club ?? '',
		nation: first.FIENation ?? '',
		licence: String(first.licenceNumber),
		rank: lines.find((line) => line.storedRank.subCategory.name === ranking)?.rank ?? null,
		expires: first.licenceExpiryDate?.slice(0, 10) ?? null
	};
}

const same = (a: string, b: string) =>
	a.trim().toLowerCase().replaceAll(/\s+/g, ' ') === b.trim().toLowerCase().replaceAll(/\s+/g, ' ');

/**
 * Where a fencer as entered differs from BF's record of their licence, in words; empty when
 * they agree. `today` is the day it's asked, to say a membership has run out.
 */
export function differences(
	fencer: Pick<Fencer, 'given' | 'family' | 'club' | 'rank'>,
	bf: BfMember,
	today: string
) {
	const found: string[] = [];
	if (!same(`${fencer.given} ${fencer.family}`, `${bf.given} ${bf.family}`))
		found.push(`BF has this licence as ${bf.given} ${bf.family}`);
	if (bf.club && !same(fencer.club, bf.club)) found.push(`BF has their club as ${bf.club}`);
	if (bf.rank !== fencer.rank)
		found.push(
			bf.rank ? `BF ranks them ${bf.rank}` : 'BF has no ranking for them in this category'
		);
	if (bf.expires && bf.expires < today) found.push(`their membership ran out on ${bf.expires}`);
	return found;
}
