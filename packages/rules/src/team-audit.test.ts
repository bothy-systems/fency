import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	checkTournamentRoster,
	checkRelayLeg,
	evaluateRelay,
	quickFillRelayLegs,
	seedTeamsFromIndividualPlaces
} from './team.ts';
import { buildTeamsFromFencers } from './team-import.ts';

test('t.41.5 overtime starts from a tie and ends on a single decisive hit', () => {
	for (const [a, b] of [
		[45, 44],
		[39, 40],
		[4, 4],
		[45, 41],
		[31, 38]
	] as const) {
		const errors = checkRelayLeg(
			9,
			{ cumulative: [a, b], endedBy: 'overtime_hit', priority: 0 },
			[3, 3]
		);
		assert.equal(errors.length === 0, Math.abs(a - b) === 1);
	}
});

test('t.124 a P-black cannot leave a relay live', () => {
	assert.ok(
		checkRelayLeg(
			2,
			{ cumulative: [1, 1], endedBy: 'time', pCard: 'p-black' },
			[1, 1],
			undefined,
			1
		).length
	);
});

test('o.99.7 a forfeiting side may be ahead and exclusion affects placement', () => {
	const legs = quickFillRelayLegs([39, 35], 0);
	legs.set(9, { cumulative: [39, 35], endedBy: 'forfeit' });
	const meta = { slots123: 0, pBlackAdvantage: 1 } as const;
	assert.equal(evaluateRelay(meta, [null, null], legs).winner, null);
	for (const reason of ['incomplete', 'excluded'] as const) {
		const result = evaluateRelay({ ...meta, terminated: { reason, loser: 0 } }, [null, null], legs);
		assert.equal(result.winner, 1);
		assert.equal(result.loserKeepsPlacement, reason === 'incomplete');
	}
	legs.set(1, { cumulative: [2, 1], endedBy: 'forfeit' });
	assert.equal(
		evaluateRelay({ ...meta, terminated: { reason: 'incomplete', loser: 0 } }, [null, null], legs)
			.status,
		'invalid'
	);
});

test('building squads retains offline card numbers and mixed relay eligibility', () => {
	const fencer = {
		id: 'a',
		name: 'Ada Alba',
		family: 'Alba',
		given: 'Ada',
		gender: 'women' as const,
		club: 'West',
		nation: 'USA',
		licence: '12345',
		federationKeys: ['USA12345', 'FIE54321'],
		present: true,
		rank: null
	};
	const member = buildTeamsFromFencers([fencer])[0]?.members[0];
	assert.deepEqual(member?.federationKeys, fencer.federationKeys);
	assert.equal(member?.gender, 'women');
	assert.equal(
		buildTeamsFromFencers([{ ...fencer, licence: '99999' }])[0]?.members[0]?.federationKeys,
		undefined
	);
});

test('team seeding counts each result once and never guesses between namesakes or conflicting IDs', () => {
	const team = { id: 't', name: 'West', club: 'West', nation: 'GBR', present: true, rank: null };
	const member = {
		...team,
		teamId: 't',
		id: 'a',
		name: 'Ada Alba',
		family: 'Alba',
		given: 'Ada',
		licence: ''
	};
	const entrant = { id: '1', name: 'Ada Alba', licence: 'GBR123' };
	const places = [
		{ place: 1, fencer: entrant },
		{ place: 2, fencer: { ...entrant, id: '2', licence: 'GBR456' } }
	];
	assert.equal(seedTeamsFromIndividualPlaces([team], new Map([['t', [member]]]), places).size, 0);
	assert.equal(
		seedTeamsFromIndividualPlaces(
			[team],
			new Map([['t', [{ ...member, licence: 'GBR999' }]]]),
			places.slice(0, 1)
		).size,
		0
	);
	const ranked = seedTeamsFromIndividualPlaces(
		[team, { ...team, id: 'u' }],
		new Map([
			[
				't',
				[
					{ ...member, licence: 'GBR123' },
					{ ...member, id: 'b', licence: 'GBR123' }
				]
			],
			[
				'u',
				[
					{ ...member, id: '1' },
					{ ...member, id: '2' }
				]
			]
		]),
		places
	);
	assert.equal(ranked.get('u'), 1);
	assert.equal(ranked.get('t'), 2);
});

test('o.97 validates the actual starters in each match and the whole locked roster', () => {
	const policy = { kind: 'fie_locked', minStarters: 3, maxRoster: 4 } as const;
	assert.ok(
		checkTournamentRoster(policy, [{ starters: ['a', 'b', ''], reserve: 'c', locked: true }]).length
	);
	assert.ok(
		checkTournamentRoster(
			policy,
			[{ starters: ['a', 'b', 'c'], reserve: null, locked: true }],
			new Set(['a', 'b', 'c', 'd', 'e'])
		).length
	);
});

test('a regulation P-red can precede a second sanction or overtime in the same leg', () => {
	const record: Parameters<typeof checkRelayLeg>[1] = {
		cumulative: [2, 1],
		endedBy: 'p_black',
		pCard: 'p-black',
		pRedAt: [1, 0]
	};
	assert.deepEqual(checkRelayLeg(1, record, [0, 0]), []);
	assert.ok(checkRelayLeg(1, record, [0, 0], undefined, 1).length);
	assert.ok(checkRelayLeg(1, { ...record, pRedAt: [2, 1] }, [0, 0]).length);
	assert.deepEqual(
		checkRelayLeg(
			9,
			{
				cumulative: [45, 44],
				endedBy: 'overtime_hit',
				priority: 1,
				pCard: 'p-red',
				pRedAt: [43, 43]
			},
			[40, 40]
		),
		[]
	);
	assert.ok(
		checkRelayLeg(
			9,
			{
				cumulative: [45, 44],
				endedBy: 'overtime_hit',
				priority: 1,
				pCard: 'p-red',
				pRedAt: [44, 43]
			},
			[40, 40]
		).length
	);
});

test('t.41.1 only the final hit and a simultaneous penalty permit the extra point', () => {
	const penalty = { penaltyOverTarget: true };
	assert.deepEqual(
		checkRelayLeg(1, { ...penalty, cumulative: [6, 3], endedBy: 'target' }, [0, 0]),
		[]
	);
	assert.ok(checkRelayLeg(1, { ...penalty, cumulative: [5, 3], endedBy: 'time' }, [0, 0]).length);
	assert.ok(checkRelayLeg(1, { ...penalty, cumulative: [6, 6], endedBy: 'target' }, [0, 0]).length);
	assert.ok(
		checkRelayLeg(
			9,
			{ ...penalty, cumulative: [46, 46], endedBy: 'overtime_priority', priority: 0 },
			[40, 40]
		).length
	);
	assert.ok(
		checkRelayLeg(
			2,
			{ cumulative: [10, 8], endedBy: 'p_black', pCard: 'p-black' },
			[4, 2],
			undefined,
			1
		).length
	);
});
