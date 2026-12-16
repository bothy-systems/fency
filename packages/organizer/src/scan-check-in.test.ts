import { expect, test } from 'vitest';
import { Log } from '@fency/rules/log';
import { put } from '@fency/rules/competition';
import { canScan, scanMatches, scanRoster } from './scan-check-in.ts';

const event = { id: 'one', weapon: 'foil', gender: 'mixed', category: 'Senior' } as const;
const ada = {
	given: 'Ada',
	family: 'Alba',
	club: 'West',
	nation: 'USA',
	licence: '001234567',
	rank: null,
	federationKeys: ['USA001234567', 'FIE00987', 'FRA5555', 'GBR00012']
};

test('all stored issuers work offline, even after reloading and across events', () => {
	const log = new Log('desk');
	log.write(...put('fencer', 'one', 'a', ada));
	log.write(
		...put('fencer', 'two', 'b', { ...ada, licence: 'FIE00987', federationKeys: undefined })
	);
	const roster = scanRoster(new Log('offline', structuredClone(log.entries)).read(), [
		event,
		{ ...event, id: 'two' }
	]);
	for (const number of ['USFA-001 234 567', '001234567', 'FIE00987', '00987', 'fra5555', '00012']) {
		const answer = scanMatches(roster, number);
		expect(answer.auto).toBe(true);
		expect(answer.groups[0]).toHaveLength(2);
	}
	for (const number of ['987', '1234567', 'https://example.org/00987', 'Ada', ''])
		expect(scanMatches(roster, number).auto).toBe(false);
});
test('colliding numbers need a choice, and changing a licence invalidates its old links', () => {
	const log = new Log('desk');
	log.write(...put('fencer', 'one', 'a', ada));
	log.write(...put('fencer', 'one', 'b', { ...ada, given: 'Bo', licence: 'ITA00987' }));
	const roster = scanRoster(log.read(), [event]);
	expect(scanMatches(roster, '00987').groups).toHaveLength(2);
	expect(scanMatches(roster, '00987').auto).toBe(false);
	expect(
		scanMatches(roster, 'FIE00987')
			.groups.flat()
			.map((row) => row.name)
	).toEqual(['Ada ALBA']);
	expect(scanMatches(roster, 'ITA00987').auto).toBe(true);
});
test('cached links reach manual entries and a team scan only marks the member', () => {
	const log = new Log('desk');
	log.write(
		...put('team', 'one', 'team', { name: 'West', club: 'West', nation: 'USA', rank: null })
	);
	log.write(...put('member', 'one', 'team', 'a', { ...ada, federationKeys: undefined }));
	const team = { ...event, participants: 'team' as const };
	const roster = scanRoster(log.read(), [team], { USA001234567: ada.federationKeys });
	expect(scanMatches(roster, '00987').groups[0]?.[0]?.key).toBe('event/one/memberPresent/team/a');
	expect(scanRoster(log.read(), [{ ...team, uploaded: true }])).toHaveLength(0);
});

test('card scanning needs a usable number, and remains available for a repeat scan', () => {
	const log = new Log('desk');
	expect(canScan(log.read(), [event])).toBe(false);
	log.write(...put('fencer', 'one', 'a', { ...ada, licence: '', federationKeys: undefined }));
	expect(canScan(log.read(), [event])).toBe(false);
	log.write(...put('fencer', 'one', 'a', ada));
	expect(canScan(log.read(), [{ ...event, uploaded: true }])).toBe(false);
	expect(canScan(log.read(), [event])).toBe(true);
	log.write(...put('present', 'one', 'a', true));
	expect(canScan(log.read(), [event])).toBe(true);
});
