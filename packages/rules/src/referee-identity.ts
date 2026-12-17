import type { Where } from './competition.ts';

type Appointment = Pick<Where, 'official' | 'referee'>;
type Referee = { id?: string; label: string };

export const refereeName = (value: string) =>
	value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** A missing ID is a legacy name-only appointment. An explicit empty ID is a
 * one-off. Neither an old ID nor a one-off may acquire a new namesake's identity.
 * Build the index before filtering by weapon or availability. */
export function refereeIndex<T extends Referee>(refs: readonly T[]) {
	const ids = new Map<string, T>();
	const names = new Map<string, T | undefined>();
	for (const ref of refs) {
		if (ref.id) ids.set(ref.id, ref);
		const key = refereeName(ref.label);
		if (key) names.set(key, names.has(key) ? undefined : ref);
	}
	const named = (name: string) => names.get(refereeName(name));
	const resolve = (person: Appointment) =>
		person.official === undefined ? named(person.referee) : ids.get(person.official);
	const idOf = (person: Appointment) =>
		person.official === undefined ? named(person.referee)?.id : person.official || undefined;
	const keyOf = (person: Appointment) => {
		const id = idOf(person);
		return id ? 'id:' + id : 'name:' + refereeName(person.referee);
	};
	return { named, idOf, resolve, keyOf };
}

export function uniqueReferee<T extends Referee>(refs: readonly T[], name: string) {
	return refereeIndex(refs).named(name);
}
