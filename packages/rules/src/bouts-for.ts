const plain = (name: string) =>
	name.trim().replaceAll(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Index recorded bouts once; duplicate names cannot identify an entrant safely. */
export function boutsFor<Bout extends { sides: { name: string }[] }>(
	people: { name: string }[],
	recorded: Bout[]
) {
	const names = Map.groupBy(people, (person) => plain(person.name));
	const found = new Map<string, Bout[]>();
	for (const bout of recorded)
		for (const name of new Set(bout.sides.map((side) => plain(side.name)))) {
			if (!name || names.get(name)?.length !== 1) continue;
			const previous = found.get(name);
			if (previous) previous.push(bout);
			else found.set(name, [bout]);
		}
	return (name: string) => found.get(plain(name)) ?? [];
}

/**
 * Return `{ self, opponent }` oriented from `name`'s perspective, or `null` if `name`
 * cannot be uniquely identified in a two-sided bout.
 */
export function orientBoutFor<Side extends { name: string }>(
	sides: readonly Side[],
	name: string
): { self: Side; opponent: Side } | null {
	if (sides.length !== 2) return null;
	const target = plain(name);
	if (!target) return null;
	const [a, b] = sides;
	if (!a || !b) return null;
	const aMatch = plain(a.name) === target;
	const bMatch = plain(b.name) === target;
	if (aMatch === bMatch) return null;
	return aMatch ? { self: a, opponent: b } : { self: b, opponent: a };
}
