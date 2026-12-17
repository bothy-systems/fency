import { readDirectory, type Saved } from './referee-directory.ts';

export type Directory = {
	revision: number;
	base: Saved[];
	people: Saved[];
	forgotten: string[];
	legacy?: boolean;
};
export type Exchange = { owner: string; revision: number; people?: Saved[]; removed?: string[] };

export function directory(key: string): Directory {
	const stored = JSON.parse(localStorage.getItem(key) ?? '[]');
	if (Array.isArray(stored))
		return {
			revision: 0,
			base: [],
			people: readDirectory(key),
			forgotten: [],
			legacy: stored.length > 0
		};
	return stored;
}

export function pending(data: Directory) {
	return data.forgotten.length > 0 || JSON.stringify(data.people) !== JSON.stringify(data.base);
}

/** Only replay edits made here. Remote removal beats a stale edit. A local removal may
 * also race the acknowledgement of a new profile that isn't yet in the base. */
export function reconcile(current: Directory, sent: Exchange, reply: Exchange): Directory {
	if (reply.revision < current.revision) return current;
	if (!reply.people) {
		if (!sent.people) return current;
		return {
			...current,
			revision: reply.revision,
			base: sent.people,
			forgotten: current.forgotten.filter((id) => sent.people?.some((row) => row.uid === id))
		};
	}
	const base = reply.people;
	const old = new Map(current.base.map((row) => [row.uid, row]));
	const local = new Map(current.people.map((row) => [row.uid, row]));
	const removed = new Set(current.forgotten);
	const people: Saved[] = [];
	for (const row of base) {
		const edit = local.get(row.uid);
		local.delete(row.uid);
		if (removed.has(row.uid) || (!edit && old.has(row.uid))) continue;
		const before = old.get(row.uid);
		if (!edit || !before) {
			// The server may have accepted our create before the connection dropped.
			people.push(edit ?? row);
			continue;
		}
		const merged = { ...row };
		for (const key of ['name', 'club', 'weapons', 'category'] as const)
			if (before[key] !== edit[key]) merged[key] = edit[key];
		if (before.nation !== edit.nation || before.licence !== edit.licence) {
			merged.nation = edit.nation;
			merged.licence = edit.licence;
		}
		people.push(merged);
	}
	const deleted = new Set(reply.removed);
	for (const row of local.values())
		if (!old.has(row.uid) && !deleted.has(row.uid)) people.push(row);
	return { revision: reply.revision, base, people, forgotten: [] };
}
