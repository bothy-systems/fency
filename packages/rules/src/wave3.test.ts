import assert from 'node:assert/strict';
import test from 'node:test';
import {
	barrageNeeded,
	keys,
	put,
	score,
	stageSeeds,
	stages,
	standings,
	tableau
} from './competition.ts';
import { fieXml, refereeUsageCsv } from './export.ts';
import { Log } from './log.ts';
import { drawTableReferees, refereeUsage, type FieReferee } from './referee-draw.ts';
import { callRoomQueue } from './schedule.ts';

test('4-referee draw assigns pairwise-distinct P, V, A officials, exports FIE XML roles, and breaks down usage', () => {
	const desk = new Log('desk');
	const ev = 'ev-4ref';
	const ids = ['f1', 'f2', 'f3', 'f4'];
	const nations = ['GBR', 'FRA', 'ITA', 'USA'];
	ids.forEach((id, i) => {
		desk.write(keys.fencer(ev, id), {
			given: `F${i + 1}`,
			family: `Athlete`,
			club: `C${i + 1}`,
			nation: nations[i]!,
			rank: i + 1
		});
		desk.write(keys.present(ev, id), true);
	});
	desk.write(keys.rounds(ev), [
		{ kind: 'de', hits: 15, third: false, videoFrom: 4, callRoomFrom: 4, callRoomMinutes: 20 }
	]);
	desk.write(keys.tableau(ev), { id: 't1', pools: '', seeds: ids });
	desk.write(...put('where', ev, 'de/t1/4/1', { piste: '1', referee: '', time: '14:00' }));
	desk.write(...put('where', ev, 'de/t1/4/2', { piste: '2', referee: '', time: '14:00' }));
	desk.write(...put('where', ev, 'de/t1/2/1', { piste: '1', referee: '', time: '14:30' }));

	const refs: FieReferee[] = Array.from({ length: 10 }, (_, i) => ({
		id: `r${i + 1}`,
		label: `Ref ${i + 1}`,
		club: `RefClub${i + 1}`,
		nation: ['ESP', 'GER', 'JPN', 'CAN', 'POL', 'HUN', 'KOR', 'AUS', 'BEL', 'SUI'][i]!,
		category: i < 4 ? 'A' : 'B',
		weapons: ['foil']
	}));

	// Draw Principal, Video, and 2 Assistants for every bout.
	const pDraw = drawTableReferees(tableau(desk.read(), ev)!, refs, {
		weapon: 'foil',
		role: 'P',
		random: () => 0.1
	});
	for (const w of pDraw.writes) desk.write(...put('where', ev, w.place, w.where));

	const vDraw = drawTableReferees(tableau(desk.read(), ev)!, refs, {
		weapon: 'foil',
		role: 'V',
		fromRound: 4,
		random: () => 0.2
	});
	for (const w of vDraw.writes) desk.write(...put('where', ev, w.place, w.where));

	const aDraw = drawTableReferees(tableau(desk.read(), ev)!, refs, {
		weapon: 'foil',
		role: 'A',
		fromRound: 4,
		assistantCount: 2,
		random: () => 0.3
	});
	for (const w of aDraw.writes) desk.write(...put('where', ev, w.place, w.where));

	const table = tableau(desk.read(), ev)!;
	for (const round of table.tables) {
		for (const bout of round.bouts) {
			const assigned = [
				bout.where.official,
				...(bout.where.assistants ?? []).map((a) => a.official)
			].filter(Boolean);
			assert.equal(assigned.length, 4, `expected 4 officials on ${bout.key}`);
			assert.equal(new Set(assigned).size, 4, `all 4 officials must be distinct on ${bout.key}`);
		}
	}

	// Verify no referee is double-booked across concurrent 14:00 semi-finals (4/1 and 4/2).
	const sf1 = table.tables[0]!.bouts[0]!;
	const sf2 = table.tables[0]!.bouts[1]!;
	const idsSf1 = new Set([
		sf1.where.official,
		...(sf1.where.assistants ?? []).map((a) => a.official)
	]);
	const idsSf2 = [sf2.where.official, ...(sf2.where.assistants ?? []).map((a) => a.official)];
	for (const id of idsSf2) assert.ok(!idsSf1.has(id), `referee ${id} double-booked at 14:00`);

	// Verify FIE XML emits Role="P", Role="V", and Role="A".
	const xml = fieXml(
		{
			competition: { name: 'World Cup', venue: 'Paris', starts: '2026-12-06' },
			event: { id: ev, weapon: 'foil', gender: 'men', category: 'Senior' }
		},
		[],
		table,
		standings(desk.read(), ev) ?? { final: false, places: [], unplaced: [] },
		stages(desk.read(), ev),
		refs
	);
	assert.ok(xml.includes('Role="P"'));
	assert.ok(xml.includes('Role="V"'));
	assert.ok(xml.includes('Role="A"'));

	// Verify refereeUsage breaks down P, V, A counts and CSV includes Video/Assistant columns.
	const usage = refereeUsage(desk.read(), [{ id: ev, weapon: 'foil' }], refs, '2026-12-06');
	const totalP = usage.reduce((sum, r) => sum + r.deBouts, 0);
	const totalV = usage.reduce((sum, r) => sum + r.videoBouts, 0);
	const totalA = usage.reduce((sum, r) => sum + r.assistantBouts, 0);
	assert.equal(totalP, 3);
	assert.equal(totalV, 3);
	assert.equal(totalA, 6);
	const csv = refereeUsageCsv(usage);
	assert.ok(csv.includes('Video bouts,Assistant bouts'));

	// Verify Call Room queue computes callTime = boutTime - 20m and respects reported ticks.
	desk.write(...put('where', ev, 'de/t1/4/1', { ...sf1.where, reported: [true, true] }));
	const queue = callRoomQueue(tableau(desk.read(), ev)!, {
		callRoomFrom: 4,
		callRoomMinutes: 20,
		videoFrom: 4
	});
	assert.equal(queue.length, 2);
	const q1 = queue.find((q) => q.boutKey === '4/1')!;
	assert.equal(q1.callTime, '13:40');
	assert.equal(q1.video, true);
	assert.equal(q1.ready, true);
	const q2 = queue.find((q) => q.boutKey === '4/2')!;
	assert.equal(q2.ready, false);
});

test('barrage exact-number cut holds downstream handoff until tie across cut line is fenced off', () => {
	// Quick pure check on barrageNeeded.
	const need = barrageNeeded(
		[
			{ id: 'a', place: 1 },
			{ id: 'b', place: 2 },
			{ id: 'c', place: 2 },
			{ id: 'd', place: 4 }
		],
		2
	);
	assert.equal(need?.spots, 1);
	assert.deepEqual(
		need?.tied.map((x) => x.id),
		['b', 'c']
	);

	// Full integration: 4-fencer pool where #2 and #3 finish completely tied on V/M, Ind, HS,
	// with a cut of top 2 + barrage: true.
	const desk = new Log('desk');
	const ev = 'ev-barrage';
	const ids = ['f1', 'f2', 'f3', 'f4'];
	ids.forEach((id, i) => {
		desk.write(keys.fencer(ev, id), {
			given: `F${i + 1}`,
			family: 'Test',
			club: `C${i + 1}`,
			nation: 'GBR',
			rank: i + 1
		});
		desk.write(keys.present(ev, id), true);
	});
	desk.write(keys.rounds(ev), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 2, barrage: true },
		{ kind: 'de', hits: 15, third: false }
	]);
	desk.write(keys.pools(ev), { id: 'p1', sizes: [4], order: ids });

	// f1 wins all 3 bouts; f2/f3/f4 form a 3-way 5-2 cycle (all 1V/3, Ind -5, HS 7) for 1 spot.
	desk.write(...score(ev, 'p1', 'f1', 'f2', [5, 0], 'right'));
	desk.write(...score(ev, 'p1', 'f1', 'f3', [5, 0], 'right'));
	desk.write(...score(ev, 'p1', 'f1', 'f4', [5, 0], 'right'));
	desk.write(...score(ev, 'p1', 'f2', 'f3', [5, 2], 'right'));
	desk.write(...score(ev, 'p1', 'f3', 'f4', [5, 2], 'right'));
	desk.write(...score(ev, 'p1', 'f4', 'f2', [5, 2], 'right'));

	const beforeBarrage = stages(desk.read(), ev);
	const poolStage = beforeBarrage[0]!;
	const deStage = beforeBarrage[1]!;
	assert.equal(poolStage.kind, 'pools');
	assert.ok(poolStage.barrage, 'barrage should trigger on 3-way tie for 1 remaining cut spot');
	assert.equal(poolStage.barrage.spots, 1);
	assert.equal(poolStage.barrage.fencers.length, 3);
	assert.equal(poolStage.barrage.bouts.length, 3);
	assert.equal(poolStage.barrage.complete, false);
	assert.equal(deStage.before?.complete, false, 'DE handoff must wait for barrage');

	// Fence the 3-way barrage mini-pool: f3 wins both bouts!
	const bDraw = poolStage.barrage.draw;
	desk.write(...score(ev, bDraw, 'f3', 'f2', [5, 1], 'right'));
	desk.write(...score(ev, bDraw, 'f3', 'f4', [5, 2], 'right'));
	desk.write(...score(ev, bDraw, 'f2', 'f4', [5, 4], 'right'));

	const afterBarrage = stages(desk.read(), ev);
	const poolAfter = afterBarrage[0]!;
	const deAfter = afterBarrage[1]!;
	assert.equal(poolAfter.kind, 'pools');
	assert.equal(poolAfter.barrage?.complete, true);
	assert.equal(deAfter.before?.complete, true);

	const seeded = stageSeeds(
		deAfter,
		ids.map((id) => ({
			id,
			given: id,
			family: 'Test',
			name: id,
			club: '',
			nation: 'GBR',
			licence: '',
			rank: null,
			present: true
		})),
		[],
		() => 0
	);
	// Exact 2 qualifiers promoted: f1 (#1) and barrage winner f3 (#2)!
	assert.deepEqual(seeded.order, ['f1', 'f3']);
});
