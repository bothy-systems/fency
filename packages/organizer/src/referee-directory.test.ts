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
