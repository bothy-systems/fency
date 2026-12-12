// Wave 4 domain tests: Progressive Poules / Shark-Minnow banded pools, pools 13-16 & o.70
// constraint solver, FIE o.100 team pair randomisation, international 4/6/8/9-leg relays, and
// per-match team pool pistes.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
	arrange,
	drawFieTeamPairs,
	put,
	score,
	stages,
	stageSeeds,
	type PoolStage
} from './competition.ts';
import { Log } from './log.ts';
import { orders, sheet } from './orders.ts';
import { bandedSlots, compose, splits } from './pools.ts';
import { refereeUsage } from './referee-draw.ts';
import { buildTimetable } from './schedule.ts';
import {
	evaluateRelay,
	MIXED_6_RELAY_SPEC,
	PARA_20_RELAY_SPEC,
	PARA_40_RELAY_SPEC,
	quickFillRelayLegs,
	relaySpecForHits,
	USFA_CBA_RELAY_SPEC
} from './team.ts';

test('banded pools (Shark/Minnow and Progressive Poules) group seed bands and rank Pool 1 above Pool 2', () => {
	assert.deepEqual(bandedSlots([4, 4]), [0, 0, 0, 0, 1, 1, 1, 1]);

	const entries = Array.from({ length: 8 }, (_, i) => ({
		id: `f${i + 1}`,
		rank: i + 1,
		groups: { club: ['SameClub'] }
	}));
	const composed = compose(entries, [4, 4], ['club'], { banded: true });
	assert.deepEqual(composed.pools, [
		['f1', 'f2', 'f3', 'f4'],
		['f5', 'f6', 'f7', 'f8']
	]);
	assert.equal(composed.moves.length, 0);

	// End-to-end banded pool ranking: Pool 2 winner (3/3, +15) still ranks below Pool 1 last (0/3, -15).
	const desk = new Log('dt');
	const event = 'ev-shark';
	const ids = entries.map((e) => e.id);
	for (let i = 0; i < ids.length; i++) {
		const id = ids[i]!;
		desk.write(
			...put('fencer', event, id, {
				given: `F${i + 1}`,
				family: 'Test',
				club: 'Club',
				nation: 'GBR',
				licence: '',
				rank: i + 1
			})
		);
		desk.write(...put('present', event, id, true));
	}
	desk.write(...put('rounds', event, [{ kind: 'pools', hits: 5, banded: true }]));
	const made = arrange(
		ids.map((id, i) => ({ id, rank: i + 1, club: 'Club', seed: i + 1 })),
		[4, 4],
		false,
		false,
		true
	);
	desk.write(...put('pools', event, 1, { id: 'd1', sizes: [4, 4], order: ids, made, exempt: [] }));

	// Score Pool 1 (f1 beats all, f4 loses all) and Pool 2 (f5 beats all 5-0).
	const stageBefore = stages(desk.read(), event)[0] as PoolStage;
	for (const pool of stageBefore.drawn!.pools) {
		for (const bout of pool.bouts) {
			const rWin = bout.right.seed < bout.left.seed;
			desk.write(
				...score(
					event,
					'd1',
					bout.right.id,
					bout.left.id,
					rWin ? [5, 0] : [0, 5],
					rWin ? 'right' : 'left'
				)
			);
		}
	}

	const after = stages(desk.read(), event)[0] as PoolStage;
	const ranking = after.drawn!.ranking;
	assert.deepEqual(
		ranking.map((line) => [line.id, line.place]),
		[
			['f1', 1],
			['f2', 2],
			['f3', 3],
			['f4', 4],
			['f5', 5],
			['f6', 6],
			['f7', 7],
			['f8', 8]
		]
	);
});

test('pools 13-16 have complete conflict-free Berger orders and o.70 solver schedules arbitrary teams cleanly', () => {
	assert.ok(splits(16).some((s) => s.length === 1 && s[0] === 16));
	assert.ok(splits(15).some((s) => s.length === 1 && s[0] === 15));

	for (const size of [13, 14, 15, 16]) {
		const list = orders[size]!;
		assert.equal(list.length, (size * (size - 1)) / 2, `size ${size} bout count`);
		const seen = new Set<string>();
		for (let i = 0; i < list.length; i++) {
			const [a, b] = list[i]!;
			assert.notEqual(a, b);
			const key = a < b ? `${a}-${b}` : `${b}-${a}`;
			assert.ok(!seen.has(key), `duplicate pair ${key} in pool of ${size}`);
			seen.add(key);
			if (i > 0) {
				const prev = list[i - 1]!;
				assert.ok(
					!prev.includes(a) && !prev.includes(b),
					`back-to-back bout at ${i} in pool of ${size}`
				);
			}
		}
	}

	// 4 teammates in a pool of 9: strict o.70 + zero back-to-back bouts.
	const fencers = [
		{ id: 'a1', team: 'A' },
		{ id: 'a2', team: 'A' },
		{ id: 'a3', team: 'A' },
		{ id: 'a4', team: 'A' },
		{ id: 'x1', team: 'X' },
		{ id: 'x2', team: 'Y' },
		{ id: 'x3', team: 'Z' },
		{ id: 'x4', team: 'W' },
		{ id: 'x5', team: 'V' }
	];
	const built = sheet(fencers);
	assert.equal(built.bouts.length, 36);
	const teamOf = new Map(fencers.map((f, idx) => [idx + 1, f.team]));
	const nonTeamSeen = new Set<number>();
	for (let i = 0; i < built.bouts.length; i++) {
		const [r, l] = built.bouts[i]!;
		const same = teamOf.get(r) === teamOf.get(l);
		if (same) {
			assert.ok(
				!nonTeamSeen.has(r) && !nonTeamSeen.has(l),
				'teammate bout came after non-team bout'
			);
		} else {
			nonTeamSeen.add(r);
			nonTeamSeen.add(l);
		}
		if (i > 0) {
			const prev = built.bouts[i - 1]!;
			assert.ok(!prev.includes(r) && !prev.includes(l), `back-to-back bout at ${i}`);
		}
	}
});

test('FIE o.100 team pair randomisation keeps top 4 fixed and draws pairs 5-6, 7-8 by lot', () => {
	const ids = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'];
	const swapped = drawFieTeamPairs(ids, () => 0.9);
	assert.deepEqual(swapped, ['t1', 't2', 't3', 't4', 't6', 't5', 't8', 't7', 't9']);

	const desk = new Log('dt');
	const event = 'ev-team-o100';
	desk.write(...put('rounds', event, [{ kind: 'de', hits: 45, third: true, fieBands: true }]));
	const present = ids.map((id, i) => ({
		id,
		given: id,
		family: '',
		name: id,
		club: '',
		nation: '',
		licence: '',
		rank: i + 1,
		present: true
	}));
	const deStage = stages(desk.read(), event)[0]!;
	const seeded = stageSeeds(deStage, present, [], () => 0.9);
	assert.deepEqual(seeded.order.slice(0, 4), ['t1', 't2', 't3', 't4']);
	assert.deepEqual(seeded.order.slice(4, 8), ['t6', 't5', 't8', 't7']);
});

test('generalized international relays support 4/6/8/9 legs, USFA CBA order, mixed gender slots, and per-match pool pistes', () => {
	assert.equal(relaySpecForHits(20), PARA_20_RELAY_SPEC);
	assert.equal(relaySpecForHits(40), PARA_40_RELAY_SPEC);

	// 4-leg Para 20-touch relay with 2 starters.
	const legs4 = quickFillRelayLegs([20, 14], 0, PARA_20_RELAY_SPEC);
	const res4 = evaluateRelay(
		{ slots123: 0, pBlackAdvantage: 0 },
		[
			{ starters: ['a1', 'a2', ''], reserve: null, locked: false },
			{ starters: ['b1', 'b2', ''], reserve: null, locked: false }
		],
		legs4,
		PARA_20_RELAY_SPEC
	);
	assert.equal(res4.status, 'complete');
	assert.equal(res4.winner, 0);
	assert.equal(res4.legs.length, 4);

	// USFA CBA 9-leg order: leg 2 is slot 2 vs slot 5 (B vs Y).
	const legs9 = quickFillRelayLegs([45, 38], 0, USFA_CBA_RELAY_SPEC);
	const resCba = evaluateRelay(
		{ slots123: 0, pBlackAdvantage: 0 },
		[
			{ starters: ['A', 'B', 'C'], reserve: null, locked: false },
			{ starters: ['X', 'Y', 'Z'], reserve: null, locked: false }
		],
		legs9,
		USFA_CBA_RELAY_SPEC
	);
	assert.equal(resCba.status, 'complete');
	assert.deepEqual(resCba.legs[1]!.slots, [2, 5]);
	assert.deepEqual(resCba.legs[1]!.members, ['B', 'Y']);

	// Mixed-gender 6-leg relay validates slotGenders when memberGenders map is provided.
	const legs6 = quickFillRelayLegs([30, 22], 0, MIXED_6_RELAY_SPEC);
	const genders = new Map<string, 'men' | 'women'>([
		['w1', 'women'],
		['m1', 'men'],
		['w2', 'women'],
		['m2', 'men']
	]);
	const badMixed = evaluateRelay(
		{ slots123: 0, pBlackAdvantage: 0 },
		[
			{ starters: ['m1', 'w1', 'w2'], reserve: null, locked: false },
			{ starters: ['w1', 'm1', 'w2'], reserve: null, locked: false }
		],
		legs6,
		MIXED_6_RELAY_SPEC,
		undefined,
		genders
	);
	assert.equal(badMixed.status, 'invalid');
	assert.ok(badMixed.errors.some((e) => e.includes('requires women')));

	// Per-match pool piste override via `bout.place`.
	const desk = new Log('dt');
	const event = 'ev-team-pool';
	for (const [i, id] of ['t1', 't2', 't3'].entries()) {
		desk.write(
			...put('fencer', event, id, {
				given: id,
				family: '',
				club: '',
				nation: '',
				licence: '',
				rank: i + 1
			})
		);
		desk.write(...put('present', event, id, true));
	}
	desk.write(...put('rounds', event, [{ kind: 'pools', hits: 45 }]));
	desk.write(
		...put('pools', event, 1, { id: 'p1', sizes: [3], order: ['t1', 't2', 't3'], exempt: [] })
	);
	const initial = stages(desk.read(), event)[0] as PoolStage;
	const firstBout = initial.drawn!.pools[0]!.bouts[0]!;
	desk.write(
		...put('where', event, initial.drawn!.pools[0]!.place, {
			piste: '1',
			referee: 'Ref A',
			time: '13:30'
		})
	);
	desk.write(...put('where', event, firstBout.place, { piste: '4', referee: 'Ref B' }));
	const updated = stages(desk.read(), event)[0] as PoolStage;
	assert.equal(updated.drawn!.pools[0]!.bouts[0]!.where?.piste, '4');
	assert.equal(updated.drawn!.pools[0]!.bouts[1]!.where, null);

	// Timetable labels team pools with "teams" and refereeUsage respects per-match overrides.
	const tt = buildTimetable(desk.read(), [
		{ id: event, name: 'Team Sabre', weapon: 'sabre', participants: 'team', format: 'relay' }
	]);
	assert.equal(tt[0]?.detail, '3 teams');
	const usage = refereeUsage(
		desk.read(),
		[{ id: event, weapon: 'sabre', participants: 'team', format: 'relay' }],
		[],
		'2026-12-05'
	);
	const refA = usage.find((r) => r.refereeName === 'Ref A');
	const refB = usage.find((r) => r.refereeName === 'Ref B');
	assert.equal(refA?.pools, 1);
	assert.equal(refA?.teamMatches, 2);
	assert.equal(refA?.estimatedMinutes, 120);
	assert.equal(refB?.pools, 1);
	assert.equal(refB?.teamMatches, 1);
	assert.equal(refB?.estimatedMinutes, 60);
});
