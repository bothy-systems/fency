import { put } from '@fency/rules/kept';
import { Log } from '@fency/rules/log';
import { it, expect } from 'vitest';
import { contact, latestScore, lineupLocks, scoreAuthor } from './staff-handoff.ts';
import type { LocalServerPeerSession } from './lan.ts';

const now = Date.parse('2026-03-26T12:00:00Z');
const peer: LocalServerPeerSession = {
	peerId: 'a',
	devicePrefix: 'chief.r-a',
	label: 'Phone',
	role: 'referee',
	officialId: 'ref',
	createdAt: new Date(now - 200000).toISOString(),
	lastSeenAt: new Date(now - 90000).toISOString(),
	entriesWritten: 1,
	isHost: false,
	revoked: false
};
const event = {
	id: 'e',
	uploaded: false,
	category: 'Open',
	gender: 'mixed' as const,
	weapon: 'foil' as const
};
it('distinguishes a stale phone from an absent referee and ignores revoked and host sessions', () => {
	expect(contact([peer], now).active).toBe(true);
	expect(contact([peer], now + 1)).toEqual({ last: peer, active: false });
	expect(
		contact(
			[
				{ ...peer, isHost: true },
				{ ...peer, revoked: true }
			],
			now
		).last
	).toBeUndefined();
});
it('attributes a LAN score to the exact referee device, never the host account', () => {
	const log = new Log('chief.r-a-12345678', []);
	log.write(...put('bout', 'e', 'd', 'a', 'b', { hits: [5, 3], winner: 0 }));
	const score = latestScore(log.read(), [event])!;
	const people = ['ref', 'chief'].map((id) => ({ id, name: id, email: '', lost: false }));
	expect(scoreAuthor(score, [peer], people)).toBe('ref');
	expect(scoreAuthor(score, [], people)).toBeFalsy();
	expect(scoreAuthor({ ...score, id: 'chief.abcd1234/000009' }, [], people)).toBe('chief');
	expect(latestScore(log.read(), [{ ...event, uploaded: true }])).toBeUndefined();
	const state = log.read();
	state.set(score.key, [score, score]);
	expect(latestScore(state, [event])).toBeUndefined();
	state.set(score.key, [{ ...score, value: null }]);
	expect(latestScore(state, [event])).toBeUndefined();
});
it('locks each team independently until the first leg locks both sides', () => {
	const log = new Log('desk', []);
	log.write(
		...put('lineup', 'e', 'm', 1, { starters: ['a', 'b', 'c'], reserve: null, locked: true })
	);
	expect(lineupLocks(log.read(), 'e', 'm')).toEqual([false, true]);
	log.write(...put('leg', 'e', 'm', 1, { cumulative: [5, 0], endedBy: 'target' }));
	expect(lineupLocks(log.read(), 'e', 'm')).toEqual([true, true]);
	expect(lineupLocks(log.read(), 'e', 'other')).toEqual([false, false]);
});
it('locks both lineups once any best-of-9 bout is recorded, whichever came first', () => {
	const log = new Log('desk', []);
	log.write(...put('boutLeg', 'e', 'm', 7, { hits: [5, 2], winner: 0 }));
	expect(lineupLocks(log.read(), 'e', 'm')).toEqual([true, true]);
	log.write(...put('boutLeg', 'e', 'm', 7, null));
	expect(lineupLocks(log.read(), 'e', 'm')).toEqual([false, false]);
});
