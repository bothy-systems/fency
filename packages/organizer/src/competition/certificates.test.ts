import { expect, it } from 'vitest';
import { put } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { buildCertificates } from './certificates.ts';

function fakeFencer(id: string, name: string, club: string, nation = 'GER') {
	const parts = name.split(' ');
	return {
		id,
		name,
		given: parts[0] ?? '',
		family: parts.slice(1).join(' '),
		club,
		nation,
		licence: '',
		rank: null,
		present: true
	};
}

it('buildCertificates keeps ties within top 8 for individual events', () => {
	const results = {
		final: true,
		places: [
			{ place: 1, fencer: fakeFencer('f1', 'Lukas Schneider', 'FC Tauberbischofsheim'), note: '' },
			{ place: 2, fencer: fakeFencer('f2', 'Moritz Bauer', 'Heidenheimer SB'), note: '' },
			{ place: 3, fencer: fakeFencer('f3', 'Tim Hoffmann', 'OFC Bonn'), note: '' },
			{ place: 3, fencer: fakeFencer('f4', 'Paul Krause', 'TSV Bayer 04'), note: '' },
			{ place: 5, fencer: fakeFencer('f5', 'Jonas Weber', 'FC Leipzig'), note: '' },
			{ place: 8, fencer: fakeFencer('f8', 'Felix Braun', 'TSV Weinheim'), note: '' },
			{ place: 9, fencer: fakeFencer('f9', 'Max Richter', 'SC Berlin'), note: '' }
		],
		unplaced: []
	};

	const top8 = buildCertificates(results, { topN: 8, isTeam: false });
	expect(top8.map((c) => [c.place, c.recipient])).toEqual([
		[1, 'Lukas Schneider'],
		[2, 'Moritz Bauer'],
		[3, 'Tim Hoffmann'],
		[3, 'Paul Krause'],
		[5, 'Jonas Weber'],
		[8, 'Felix Braun']
	]);

	const podium = buildCertificates(results, { topN: 3, isTeam: false });
	expect(podium).toHaveLength(4);
});

it('buildCertificates expands placing STG teams into one certificate per team member', () => {
	const log = new Log('cert-team-test');
	const eventId = 'dm-u17-team';
	log.write(
		...put('team', eventId, 'team-1', {
			name: 'STG Heidenheim / Tauberbischofsheim',
			club: 'Heidenheimer SB',
			nation: 'GER',
			rank: 1
		})
	);
	log.write(
		...put('member', eventId, 'team-1', 'm1', {
			given: 'Moritz',
			family: 'Bauer',
			club: 'Heidenheimer SB',
			nation: 'GER',
			licence: 'DE-101',
			rank: 1
		})
	);
	log.write(
		...put('member', eventId, 'team-1', 'm2', {
			given: 'Lukas',
			family: 'Schneider',
			club: 'FC Tauberbischofsheim',
			nation: 'GER',
			licence: 'DE-102',
			rank: 2
		})
	);
	log.write(
		...put('team', eventId, 'team-2', {
			name: 'OFC Bonn',
			club: 'OFC Bonn',
			nation: 'GER',
			rank: 2
		})
	);
	log.write(...put('present', eventId, 'team-1', true));
	log.write(...put('present', eventId, 'team-2', true));

	const results = {
		final: true,
		places: [
			{
				place: 1,
				fencer: fakeFencer('team-1', 'STG Heidenheim / Tauberbischofsheim', 'Heidenheimer SB'),
				note: ''
			},
			{ place: 2, fencer: fakeFencer('team-2', 'OFC Bonn', 'OFC Bonn'), note: '' }
		],
		unplaced: []
	};

	const items = buildCertificates(results, { topN: 8, isTeam: true, log: log.read(), eventId });
	expect(items.map((c) => [c.place, c.recipient, c.team ?? '', c.club])).toEqual([
		[1, 'Moritz BAUER', 'STG Heidenheim / Tauberbischofsheim', 'Heidenheimer SB'],
		[1, 'Lukas SCHNEIDER', 'STG Heidenheim / Tauberbischofsheim', 'FC Tauberbischofsheim'],
		[2, 'OFC Bonn', '', 'OFC Bonn']
	]);
});
