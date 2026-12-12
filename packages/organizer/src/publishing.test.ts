import { put } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { it, expect } from 'vitest';
import { discovery, namePreview } from './publishing.ts';

it('separates tournament discovery, club listing and test access', () => {
	expect(discovery({}, false)).toBe('tournament');
	expect(discovery({ scope: 'tournament', club: 'example' }, false)).toBe('tournament');
	expect(discovery({ scope: 'club' }, false)).toBe('link');
	expect(discovery({ scope: 'club', club: 'example' }, false)).toBe('club');
	expect(discovery({ scope: 'club', club: 'example' }, true)).toBe('test');
	expect(discovery({ scope: 'tournament' }, true)).toBe('test');
});
it('counts visible and withheld entries separately per event and labels imported results', () => {
	const log = new Log('desk', []);
	const team = { name: 'Private team', club: '', nation: '', rank: 1, hidden: true };
	log.write(...put('team', 'a', 'first', team));
	log.write(...put('team', 'a', 'second', { ...team, name: 'Second', hidden: false }));
	log.write(...put('team', 'b', 'first', team));
	log.write(...put('team', 'removed', 'first', team));
	const events = ['a', 'b', 'c'].map((id) => ({
		id,
		uploaded: id === 'c',
		category: 'Open',
		gender: 'mixed' as const,
		weapon: 'foil' as const
	}));
	const preview = namePreview(events, log.read());
	expect(preview).toMatchObject({ shown: 1, hidden: 2 });
	expect(preview.rows.map((r) => r.counts)).toEqual([
		{ shown: 1, hidden: 1 },
		{ shown: 0, hidden: 1 },
		null
	]);
	expect(JSON.stringify(preview)).not.toContain('Private team');
});
