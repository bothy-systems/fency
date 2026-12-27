/** The year in a date of birth however it was typed, or nothing. */
export const birthYear = (dob: string | undefined): number | undefined => {
	const year = /(?:19|20)\d{2}/.exec(dob ?? '')?.[0];
	return year ? Number(year) : undefined;
};

export type AgeGroup<T> = { from: number; below?: number; places: (T & { overall: number })[] };

/**
 * Separate rankings of age groups that fenced together, taken from their combined final ranking
 * (o.118.5): the order stays, equals stay equal, and each group counts from first. Ages are those
 * reached in `year` (o.114). `unknown` holds anyone without a birth year or younger than them all.
 */
export function ageGroupRankings<T extends { place: number; fencer: { dob?: string } }>(
	places: readonly T[],
	groups: readonly number[],
	year: number
): { groups: AgeGroup<T>[]; unknown: T[] } {
	const bands = groups
		.toSorted((a, b) => a - b)
		.map((from, i, all): AgeGroup<T> => ({ from, below: all[i + 1], places: [] }));
	const unknown: T[] = [];
	for (const row of places.toSorted((a, b) => a.place - b.place)) {
		const born = birthYear(row.fencer.dob);
		const band = born ? bands.findLast(({ from }) => year - born >= from) : undefined;
		if (!band) {
			unknown.push(row);
			continue;
		}
		const above = band.places.at(-1);
		const place = above?.overall === row.place ? above.place : band.places.length + 1;
		band.places.push({ ...row, place, overall: row.place });
	}
	return { groups: bands.filter((band) => band.places.length), unknown };
}
