import { refereeName } from '@fency/rules/referee-identity';

type Details = {
	club?: string;
	nation?: string;
	licence?: string;
	category?: string;
	weapons?: string;
};

const field = (value?: string) => (typeof value === 'string' ? value.trim() : '');
/** Whitelist profile fields. A saved referee never carries a login, a role or a competition ID. */
export function profile(name: string, details: Details) {
	return {
		name: field(name),
		club: field(details.club),
		nation: field(details.nation),
		licence: field(details.licence),
		category: field(details.category),
		weapons: field(details.weapons)
	};
}
export type Profile = ReturnType<typeof profile>;

export function profileKey(person: Profile) {
	return JSON.stringify([person.name, person.club, person.nation, person.licence].map(refereeName));
}

export function readDirectory(key: string) {
	const rows: Profile[] = JSON.parse(localStorage.getItem(key) ?? '[]');
	return rows.map((row) => profile(row.name, row)).filter((row) => row.name);
}

export function changeDirectory(key: string, people: Profile[], remove = false) {
	const entries = new Map(readDirectory(key).map((person) => [profileKey(person), person]));
	for (const person of people) {
		if (remove) entries.delete(profileKey(person));
		else entries.set(profileKey(person), profile(person.name, person));
	}
	const next = [...entries.values()];
	localStorage.setItem(key, JSON.stringify(next));
	return next;
}
