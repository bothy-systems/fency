import { expect, it } from 'vitest';
import { entryMatches, rosterMatches } from './roster.ts';

const fencer = {
	id: '1',
	given: 'Zoë',
	family: 'O’Neil-Smith',
	name: 'Zoë O’Neil-Smith',
	club: 'Salle 42',
	division: 'Eastern',
	nation: 'GBR',
	licence: '108 567',
	rank: null,
	present: false
};

it('finds names in either order and can narrow the result by club or region', () => {
	for (const query of ['oneil, zoe', "Zoë O'Neil", 'smith eastern', 'zoe salle', ''])
		expect(rosterMatches(query)(fencer)).toBe(true);
	expect(rosterMatches('smith northern')(fencer)).toBe(false);
	expect(rosterMatches('---')(fencer)).toBe(false);
});
it('matches spaced licence digits together without combining them with a club number', () => {
	for (const query of ['108567', '108 567', '10 8567'])
		expect(rosterMatches(query)(fencer)).toBe(true);
	expect(rosterMatches('42 108')(fencer)).toBe(false);
	expect(rosterMatches('42')(fencer)).toBe(false);
	expect(rosterMatches('salle 42')(fencer)).toBe(true);
});

it('reviews unlicensed namesakes across spelling and club changes, but respects distinct licences', () => {
	const roster = [fencer];
	expect(
		entryMatches(roster, { ...fencer, given: 'Zoe', family: 'ONEIL SMITH', licence: '', club: '' })
	).toEqual(roster);
	expect(entryMatches(roster, { ...fencer, licence: '999' })).toEqual([]);
	expect(entryMatches(roster, { ...fencer, family: 'New' })).toEqual(roster);
	expect(entryMatches(roster, { ...fencer, family: 'Oneil', licence: '' })).toEqual([]);
});

it('uses linked credentials only while the selected licence is still present', () => {
	const picked = {
		...fencer,
		licence: 'FIE12345',
		keys: ['GBR108567', 'FIE12345'],
		homeNation: '',
		rating: ''
	};
	expect(entryMatches([fencer], picked, picked)).toEqual([fencer]);
	expect(entryMatches([fencer], { ...picked, licence: 'FIE98765' }, picked)).toEqual([]);
	expect(entryMatches([fencer], { ...fencer, nation: 'CAN' })).toEqual([]);
});
