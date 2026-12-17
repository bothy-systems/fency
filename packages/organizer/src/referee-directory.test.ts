import { pending, reconcile } from './referee-sync.ts';
import { afterEach, expect, it, vi } from 'vitest';
import { compareRoster, mergeProfile, profile, readDirectory } from './referee-directory.ts';

afterEach(() => vi.unstubAllGlobals());
const west = {
	id: 'official',
	...profile('Rae', { club: 'West', licence: '123', weapons: 'E', category: 'A', nation: 'BEL' })
};
it('migrates namesakes separately once without carrying privileges or emails', () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key),
		setItem: (key: string, value: string) => data.set(key, value)
	});
	const legacy = { ...west, email: 'private@example.test', desk: true, licence: '' };
	data.set('one', JSON.stringify([legacy, legacy]));
	expect(readDirectory('two')).toEqual([]);
	const saved = readDirectory('one');
	expect(readDirectory('one')).toEqual(saved);
	expect(new Set(saved.map((row) => row.uid)).size).toBe(2);
	expect(saved[0]).toEqual({ ...profile('Rae', legacy), uid: expect.any(String) });
});
it('recognises a changed club and name by scoped licence without dropping credentials', () => {
	const saved = mergeProfile(west);
	const changed = { ...west, name: 'Ray', club: 'East', category: '', weapons: '' };
	expect(compareRoster([changed], [saved], {}).matches.get(saved.uid)).toEqual([changed]);
	expect(compareRoster([changed], [saved], {}).available(saved)).toBe(false);
	expect(mergeProfile({ ...changed, nation: 'FRA', licence: '' }, saved).licence).toBe('');
	expect(mergeProfile(changed, saved)).toMatchObject({ ...saved, name: 'Ray', club: 'East' });
	expect(compareRoster([{ ...changed, nation: 'FRA' }], [saved], {}).matches.size).toBe(0);
});
it('distinguishes unlicensed namesakes by explicit links', () => {
	const person = { ...west, licence: '' };
	const first = mergeProfile(person);
	const second = mergeProfile(person);
	const links = { [first.uid]: person.id };
	const linked = compareRoster([person], [first, second], links);
	expect(linked.matches.get(first.uid)).toEqual([person]);
	expect(linked.available(second)).toBe(true);
	const unlinked = compareRoster([{ ...person, id: 'other' }], [first, second], links);
	expect(unlinked.matches.size).toBe(0);
	expect(unlinked.possible.size).toBe(2);
	expect(unlinked.fresh).toEqual([]);
});

it('keeps licence pairs intact, replays independent edits and respects remote removal', () => {
	const a = mergeProfile(west);
	const b = mergeProfile(west);
	const c = mergeProfile(west);
	const local = {
		revision: 1,
		base: [a, b],
		people: [{ ...a, licence: '456' }, b, c],
		forgotten: []
	};
	const sent = { owner: 'one', revision: 1, people: local.people };
	const remote = {
		...sent,
		revision: 2,
		people: [{ ...a, nation: 'USA', licence: '789', club: 'New' }]
	};
	expect(reconcile(local, sent, remote).people).toEqual([{ ...a, licence: '456', club: 'New' }, c]);
});

it('retains edits and removals across delayed or lost creation acknowledgements', () => {
	const a = mergeProfile(west);
	const sent = { owner: 'one', revision: 0, people: [a] };
	const local = { revision: 0, base: [], people: [{ ...a, name: 'Updated' }], forgotten: [] };
	const reply = { owner: 'one', revision: 1 };
	for (const response of [reply, { ...reply, people: [a] }]) {
		const changed = reconcile(local, sent, response);
		expect(changed.people).toEqual(local.people);
		expect(pending(changed)).toBe(true);
		const removed = reconcile({ ...local, people: [], forgotten: [a.uid] }, sent, response);
		expect(removed.people).toEqual([]);
		expect(pending(removed)).toBe(true);
	}
});

it('does not recreate a forgotten profile after a lost create response', () => {
	const a = mergeProfile(west);
	const sent = { owner: 'one', revision: 0, people: [a] };
	const local = { revision: 0, base: [], people: [a], forgotten: [] };
	const reply = { owner: 'one', revision: 2, people: [], removed: [a.uid] };
	expect(pending(reconcile(local, sent, reply))).toBe(false);
});
