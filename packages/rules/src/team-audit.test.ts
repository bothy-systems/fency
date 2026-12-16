import { Log } from './log.ts';
import {
	LOCAL_RULES,
	formatWrite,
	keys,
	put,
	stages,
	stageSeeds,
	fencers,
	drawBasis,
	get
} from './competition.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	checkTournamentRoster,
	canReturn,
	legFencers,
	FIE_RELAY_SPEC,
	relaySpecForMatch,
	relayMatchFromState,
	type Substitution,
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

test('o.98 and o.102: only ranked teams enter bands, without overwriting any entry ranks', () => {
	const log = new Log('teams');
	const event = 'teams';
	for (let i = 1; i <= 10; i++) {
		const id = String(i);
		log.write(
			...put('team', event, id, { name: id, nation: '', club: '', rank: i <= 7 ? i : null })
		);
		log.write(keys.present(event, id), true);
	}
	const entries = fencers(log.read(), event);
	const order = (fixed: number, band: number) => {
		log.write(
			...formatWrite(event, [{ kind: 'de', hits: 45, third: true, placement: 16 }], {
				...LOCAL_RULES,
				teamDraw: {
					fixed,
					band,
					source: 'ind',
					fallback: [
						{ id: '9', place: 1 },
						{ id: '10', place: 2 }
					]
				}
			})
		);
		const first = stages(log.read(), event)[0];
		assert.ok(first);
		return stageSeeds(first, entries, [], () => 0.99).order;
	};
	assert.deepEqual(order(4, 2), ['1', '2', '3', '4', '6', '5', '7', '9', '10', '8']);
	assert.deepEqual(order(0, 1), ['1', '2', '3', '4', '5', '6', '7', '9', '10', '8']);
	assert.equal(get(log.read(), 'team', event, '8')?.rank, null);
	assert.equal(get(log.read(), 'team', event, '6')?.rank, 6);
});
test('o.102.2: the last place plus one for missing results can yield a genuine zonal tie', () => {
	const team = { id: 't', name: 'A', club: '', nation: '', present: true, rank: null };
	const members = [1, 2, 3, 4, 5].map((n) => ({
		...team,
		id: String(n),
		name: String(n),
		family: String(n),
		given: '',
		licence: '',
		teamId: n <= 2 ? 't' : 'u'
	}));
	const ranks = seedTeamsFromIndividualPlaces(
		[team, { ...team, id: 'u' }],
		new Map([
			['t', members.slice(0, 2)],
			['u', members.slice(2)]
		]),
		members.map((fencer, i) => ({ place: [1, 4, 2, 3, 6][i]!, fencer })),
		'sum'
	);
	// 1+4+7 = 12, 2+3+6 = 11.
	assert.equal(ranks.get('u'), 1);
	assert.equal(ranks.get('t'), 2);
	const tied = seedTeamsFromIndividualPlaces(
		[team, { ...team, id: 'u' }],
		new Map([
			['t', members.slice(0, 2)],
			['u', members.slice(2)]
		]),
		members.map((fencer, i) => ({ place: [1, 4, 2, 4, 6][i]!, fencer })),
		'sum'
	);
	assert.equal(tied.get('u'), tied.get('t'));
});
test('o.99.5–6: the starter gets one final appearance only after a tactical change', () => {
	const spec = { ...FIE_RELAY_SPEC, tacticalReturn: true };
	const sub: Substitution = { side: 0, fromLeg: 5, replacedIndex: 2, reason: 'tactical' };
	assert.equal(canReturn(sub, 0, 5, spec), false);
	assert.equal(canReturn(sub, 0, 9, spec), true);
	assert.equal(canReturn(sub, 0, 9, FIE_RELAY_SPEC), false);
	assert.equal(canReturn({ ...sub, reason: 'medical' }, 0, 9, spec), false);
	const meta = {
		slots123: 0 as const,
		pBlackAdvantage: 0 as const,
		sub0: { ...sub, returnLeg: 9 as const }
	};
	const lineup = {
		starters: ['a', 'b', 'c'] as [string, string, string],
		reserve: 'r',
		locked: true
	};
	assert.equal(legFencers(meta, [lineup, null], 5, spec).members[0], 'r');
	assert.equal(legFencers(meta, [lineup, null], 9, spec).members[0], 'c');
	const legs = quickFillRelayLegs([45, 32], 0);
	assert.equal(evaluateRelay(meta, [lineup, null], legs, spec).status, 'complete');
	assert.equal(evaluateRelay(meta, [lineup, null], legs).status, 'invalid');
	const early = { ...meta.sub0, fromLeg: 1 as const };
	assert.equal(canReturn(early, 0, 9, spec), false);
	assert.equal(
		evaluateRelay({ ...meta, sub0: early }, [lineup, null], legs, spec).status,
		'invalid'
	);
	assert.equal(evaluateRelay(meta, [lineup, null], new Map(), spec).status, 'invalid');
	const medical = { ...sub, fromLeg: 1 as const, reason: 'medical' as const };
	assert.equal(
		evaluateRelay({ ...meta, sub0: medical }, [lineup, null], legs, spec).status,
		'complete'
	);
	assert.equal(canReturn({ ...sub, reason: 'unspecified' }, 0, 9, spec), false);
});
test('the same event resolves a four-leg pool and an eight-leg tableau from their draw keys', () => {
	const log = new Log('desk');
	const e = 'relay';
	log.write(
		...formatWrite(
			e,
			[
				{ kind: 'pools', hits: 20 },
				{ kind: 'de', hits: 40, third: true }
			],
			{ ...LOCAL_RULES, tacticalReturn: true }
		)
	);
	const basis = drawBasis(log.read(), e, 'Open', [], [], []);
	log.write(keys.pools(e), { id: 'pool', sizes: [2], order: ['a', 'b'], basis });
	log.write(keys.tableau(e), { id: 'table', pools: 'pool', seeds: ['a', 'b'], basis });
	const id = keys.bout(e, 'pool', 'a', 'b');
	assert.equal(relaySpecForMatch(log.read(), e, id).legs, 4);
	assert.equal(relaySpecForMatch(log.read(), e, 'table/2/1').legs, 8);
	assert.equal(relaySpecForMatch(log.read(), e, 'other/2/1').legs, 9);
	for (const leg of [1, 2, 3, 4] as const)
		log.write(...put('leg', e, id, leg, { cumulative: [leg * 5, leg], endedBy: 'target' }));
	assert.equal(relayMatchFromState(log.read(), e, id).status, 'complete');
});

test('t.124.2.b resolves the better seed without a side draw and requires a decision without seeds', () => {
	const log = new Log('desk');
	const event = 'teams';
	for (const id of ['1', '2', '3', '4']) {
		log.write(...put('team', event, id, { name: id, nation: '', club: '', rank: Number(id) }));
		log.write(keys.present(event, id), true);
	}
	log.write(
		...formatWrite(event, [{ kind: 'de', hits: 45, third: true, placement: 16 }], {
			...LOCAL_RULES,
			teamDraw: { fixed: 0, band: 1 },
			tacticalReturn: true
		})
	);
	log.write(keys.tableau(event), {
		id: 'table',
		pools: '',
		seeds: ['1', '2', '3', '4'],
		third: true,
		placement: 16
	});
	const match = 'table/4/2';
	const stage = stages(log.read(), event)[0];
	assert.ok(stage?.kind === 'de' && stage.table);
	const bout = stage.table.ready.find((b) => b.key === '4/2');
	assert.deepEqual([bout?.top?.fencer.id, bout?.bottom?.fencer.id], ['3', '2']);
	for (const id of [match, 'unknown']) {
		log.write(
			...put('leg', event, id, 1, {
				cumulative: [1, 1],
				endedBy: 'p_black',
				pCard: 'p-black',
				pRedAt: [0, 0]
			})
		);
	}
	assert.equal(relayMatchFromState(log.read(), event, match).winner, 1);
	assert.equal(relayMatchFromState(log.read(), event, 'unknown').winner, null);
	log.write(...put('matchMeta', event, match, { slots123: 1, pBlackAdvantage: 0 }));
	assert.equal(relayMatchFromState(log.read(), event, match).winner, 0);
});

test('o.98 unranked lots ignore secondary ranks and source order and retain malformed ranks', () => {
	const log = new Log('desk');
	const event = 'teams';
	for (const [id, rank, second] of [
		['a', null, 1],
		['b', null, 2],
		['c', -1, 3],
		['d', 1, 4]
	] as const) {
		log.write(...put('team', event, id, { name: id, nation: '', club: '', rank, second }));
		log.write(keys.present(event, id), true);
	}
	log.write(
		...formatWrite(event, [{ kind: 'de', hits: 45, third: true }], {
			...LOCAL_RULES,
			teamDraw: { fixed: 0, band: 1 }
		})
	);
	const stage = stages(log.read(), event)[0];
	assert.ok(stage);
	function order(lots: number[]) {
		assert.ok(stage);
		return stageSeeds(stage, fencers(log.read(), event), [], () => lots.shift() ?? 0, ['a', 'b'])
			.order;
	}
	assert.deepEqual(order([0, 0.8, 0.9]), ['d', 'a', 'b', 'c']);
	assert.deepEqual(order([0.9, 0.8, 0]), ['d', 'c', 'b', 'a']);
});
