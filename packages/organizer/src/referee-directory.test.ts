import { afterEach, expect, it, vi } from 'vitest';
import { changeDirectory, profile, readDirectory } from './referee-directory.ts';

afterEach(() => vi.unstubAllGlobals());

it('keeps only public fencing details and separates accounts and namesakes', () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key),
		setItem: (key: string, value: string) => data.set(key, value)
	});
	const staff = {
		id: 'desk',
		name: 'Rae',
		email: 'private@example.test',
		desk: true,
		club: 'West',
		licence: '123',
		weapons: 'E',
		nation: 'BEL',
		category: 'A'
	};
	const west = profile(staff.name, staff);
	const east = { ...west, club: 'East', licence: '456' };
	changeDirectory('one', [{ ...staff, ...west }, east]);
	expect(readDirectory('two')).toEqual([]);
	expect(readDirectory('one')).toEqual([
		{
			name: 'Rae',
			club: 'West',
			licence: '123',
			weapons: 'E',
			nation: 'BEL',
			category: 'A'
		},
		east
	]);
	expect(changeDirectory('one', [{ ...west, category: 'B' }])).toHaveLength(2);
	expect(readDirectory('one')[0]?.category).toBe('B');
	expect(changeDirectory('one', [west], true)).toEqual([east]);
});
