import { randomId } from '@fency/rules/id';
import { refereeName } from '@fency/rules/referee-identity';

type Details = {
	club?: string;
	nation?: string;
	licence?: string;
	category?: string;
	weapons?: string;
};
const field = (value?: string) => (typeof value === 'string' ? value.trim() : '');

/** Only these six fields may travel to another competition. */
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
export type Official = Profile & { id: string };
export type Saved = Profile & { uid: string };
export type Links = Record<string, string>;
export const describe = (person: Profile) =>
	[person.club, person.nation, person.licence, person.category, person.weapons]
		.filter(Boolean)
		.join(' · ');

export function credential(person: Profile) {
	return person.nation && person.licence
		? JSON.stringify([person.nation, person.licence].map(refereeName))
		: '';
}
export function sameDetails(a: Profile, b: Profile) {
	return (
		refereeName(a.name) === refereeName(b.name) &&
		refereeName(a.club) === refereeName(b.club) &&
		refereeName(a.nation) === refereeName(b.nation) &&
		refereeName(a.licence) === refereeName(b.licence)
	);
}

const weakKey = (person: Profile) =>
	JSON.stringify([person.name, person.club, person.nation, person.licence].map(refereeName));

/** Match by a confirmed competition link or a scoped licence. Names alone require review. */
export function compareRoster(roster: Official[], saved: Saved[], links: Links) {
	const matches = new Map<string, Official[]>();
	const possible = new Map<string, Official[]>();
	const additions: Official[] = [];
	const conflicts = new Set<string>();
	const linked = new Map(saved.map((person) => [links[person.uid], person]));
	const byCredential = new Map<string, Saved[]>();
	const byDetails = new Map<string, Saved[]>();
	const count = new Map<string, number>();
	for (const person of saved) {
		const key = credential(person);
		if (key) byCredential.set(key, [...(byCredential.get(key) ?? []), person]);
		else byDetails.set(weakKey(person), [...(byDetails.get(weakKey(person)) ?? []), person]);
	}
	for (const row of roster) {
		const key = credential(row);
		if (key) count.set(key, (count.get(key) ?? 0) + 1);
	}
	for (const row of roster) {
		const key = credential(row);
		const exact = linked.get(row.id);
		const licensed = byCredential.get(key) ?? [];
		if (
			(count.get(key) ?? 0) > 1 ||
			licensed.length > 1 ||
			(exact && licensed.some((person) => person.uid !== exact.uid))
		) {
			conflicts.add(row.id);
			for (const person of licensed) conflicts.add(person.uid);
			if (exact) conflicts.add(exact.uid);
			continue;
		}
		const confirmed = exact ?? licensed[0];
		if (confirmed) {
			matches.set(confirmed.uid, [...(matches.get(confirmed.uid) ?? []), row]);
		} else additions.push(row);
	}
	const fresh = additions.filter((row) => {
		const candidates =
			byDetails.get(weakKey(row))?.filter((person) => !matches.has(person.uid)) ?? [];
		for (const person of candidates)
			possible.set(person.uid, [...(possible.get(person.uid) ?? []), row]);
		return !candidates.length;
	});
	const available = (person: Saved) =>
		!matches.has(person.uid) && !possible.has(person.uid) && !conflicts.has(person.uid);
	return { matches, possible, conflicts, fresh, available };
}

export function mergeProfile(person: Profile, previous?: Saved): Saved {
	const next = profile(person.name, person);
	if (previous) {
		for (const key of ['club', 'category', 'weapons'] as const) next[key] ||= previous[key];
		if (!next.nation && !next.licence) {
			next.nation = previous.nation;
			next.licence = previous.licence;
		} else if (next.nation === previous.nation) next.licence ||= previous.licence;
	}
	return { ...next, uid: previous?.uid ?? randomId() };
}

/** Give pre-directory-ID rows a durable identity before the first add. */
export function readDirectory(key: string): Saved[] {
	const rows: Saved[] = JSON.parse(localStorage.getItem(key) ?? '[]');
	const seen = new Set<string>();
	const saved: Saved[] = [];
	let migrated = false;
	for (const row of rows) {
		if (!row || !field(row.name)) continue;
		const valid =
			typeof row.uid === 'string' && /^[a-f0-9-]{36}$/.test(row.uid) && !seen.has(row.uid);
		const uid = valid ? row.uid : randomId();
		migrated ||= !valid;
		seen.add(uid);
		saved.push({ ...profile(row.name, row), uid });
	}
	if (migrated) localStorage.setItem(key, JSON.stringify(saved));
	return saved;
}
