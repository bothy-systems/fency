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
