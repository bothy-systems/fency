import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { fromLog, fromMessage, mergeLive, readLivePiste, selectPistes } from './live.ts';
import { onPiste } from './piste.ts';
import { parse, text } from './protocol.ts';

test('fromMessage converts a Cyrano INFO packet with lights, cards, priority, and clock', () => {
	const raw = text({
		protocol: 'EFP1.1',
		command: 'INFO',
		piste: '3',
		poultab: 'A16',
		match: '2',
		weapon: 'E',
		stopwatch: '2:14',
		priority: 'R',
		state: 'F',
		right: { name: 'A. OKAFOR', nation: 'GBR', score: '11', yellow: '1', light: '1', pcard: '1' },
		left: { name: 'B. BERG', nation: 'FRA', score: '9', red: '1', white: '1', pcard: '0' }
	});
	const live = fromMessage(parse(raw)!, 1000);
	assert.equal(live.piste, '3');
	assert.equal(live.state, 'F');
	assert.equal(live.weapon, 'E');
	assert.equal(live.stopwatch, '2:14');
	assert.equal(live.priority, 'R');
	assert.equal(live.context, 'T16');
	assert.deepEqual(live.right, {
		name: 'A. OKAFOR',
		nation: 'GBR',
		score: '11',
		status: '',
		yellow: true,
		red: false,
		light: true,
		white: false,
		pcard: '1'
	});
	assert.deepEqual(live.left, {
		name: 'B. BERG',
		nation: 'FRA',
		score: '9',
		status: '',
		yellow: false,
		red: true,
		light: false,
		white: true,
		pcard: ''
	});
});

test('fromLog and mergeLive show assigned pistes and overlay fresh machine packets', () => {
	const desk = new Log('desk');
	const ev = '11111111-1111-1111-1111-111111111111';
	for (const [id, given] of [
		['a', 'Ada'],
		['b', 'Bo'],
		['c', 'Cy'],
		['d', 'Di']
	] as const) {
		desk.write(keys.fencer(ev, id), {
			given,
			family: 'Test',
			nation: 'GBR',
			club: '',
			rank: null
		});
		desk.write(keys.present(ev, id), true);
	}
	desk.write(keys.pools(ev), {
		id: 'd1',
		sizes: [4],
		order: ['a', 'b', 'c', 'd'],
		wheelchair: true
	});
	desk.write(keys.where(ev, 'pool/d1/1'), { piste: '1', referee: '' });
	desk.write(keys.where(ev, 'pool/d1/1/2'), { piste: '2', referee: '' });

	const logPistes = fromLog(desk.read(), [{ id: ev, weapon: 'foil', title: "Men's Foil" }], 1000);
	assert.deepEqual(
		logPistes.map((p) => p.piste),
		['1', '2']
	);
	assert.equal(logPistes[0]!.right.name, 'Ada TEST');
	assert.equal(logPistes[1]!.right.name, 'Cy TEST');

	const machine = fromMessage(
		parse(
			text({
				protocol: 'EFP1',
				command: 'INFO',
				piste: '2',
				state: 'F',
				stopwatch: '1:50',
				right: { name: 'C. TEST', nation: 'GBR', score: '4', light: '1' },
				left: { name: 'D. TEST', nation: 'GBR', score: '3' }
			})
		)!,
		5000
	);
	const merged = mergeLive([machine], logPistes, 6000);
	assert.equal(merged.length, 2);
	assert.equal(merged[0]!.source, 'log');
	assert.equal(merged[1]!.source, 'machine');
	assert.equal(merged[1]!.right.score, '4');
	assert.equal(merged[1]!.right.light, true);
	// Keeps richer event context from the log.
	assert.ok(merged[1]!.context.includes("Men's Foil"));

	// Stale machine packets fall back cleanly to log state.
	const stale = mergeLive([machine], logPistes, 500_000, 120_000);
	assert.equal(stale[1]!.source, 'log');

	assert.deepEqual(
		selectPistes(merged, ['2']).map((p) => p.piste),
		['2']
	);
	assert.equal(
		readLivePiste({ piste: '4', right: { name: 'A' }, left: { name: 'B' } }, 10)?.piste,
		'4'
	);
	assert.equal(readLivePiste({ piste: '' }), null);
});

test('fromLog, mergeLive, and readLivePiste carry team relay overlays for StripView and venue TVs', () => {
	const desk = new Log('desk');
	const ev = '22222222-2222-2222-2222-222222222222';
	desk.write(`event/${ev}/rounds`, [{ kind: 'de', hits: 45, third: false }]);
	desk.write(`event/${ev}/team/tA`, { name: 'GBR', club: 'GBR', nation: 'GBR', rank: 1 });
	desk.write(`event/${ev}/team/tB`, { name: 'FRA', club: 'FRA', nation: 'FRA', rank: 2 });
	desk.write(keys.present(ev, 'tA'), true);
	desk.write(keys.present(ev, 'tB'), true);
	desk.write(`event/${ev}/member/tA/a1`, {
		given: 'Alex',
		family: 'Cole',
		nation: 'GBR',
		club: 'GBR',
		rank: null
	});
	desk.write(`event/${ev}/member/tA/a2`, {
		given: 'Ben',
		family: 'Drew',
		nation: 'GBR',
		club: 'GBR',
		rank: null
	});
	desk.write(`event/${ev}/member/tA/a3`, {
		given: 'Carl',
		family: 'Ellis',
		nation: 'GBR',
		club: 'GBR',
		rank: null
	});
	desk.write(`event/${ev}/member/tB/b1`, {
		given: 'Luc',
		family: 'Morel',
		nation: 'FRA',
		club: 'FRA',
		rank: null
	});
	desk.write(`event/${ev}/member/tB/b2`, {
		given: 'Marc',
		family: 'Noel',
		nation: 'FRA',
		club: 'FRA',
		rank: null
	});
	desk.write(`event/${ev}/member/tB/b3`, {
		given: 'Paul',
		family: 'Roux',
		nation: 'FRA',
		club: 'FRA',
		rank: null
	});
	desk.write(keys.tableau(ev, 1), { id: 't1', pools: '', seeds: ['tA', 'tB'], third: false });
	desk.write(keys.where(ev, 'de/t1/2/1'), { piste: 'Finals', referee: 'Ref 1' });
	desk.write(`event/${ev}/lineup/t1/2/1/0`, {
		starters: ['a1', 'a2', 'a3'],
		reserve: null,
		locked: true
	});
	desk.write(`event/${ev}/lineup/t1/2/1/1`, {
		starters: ['b1', 'b2', 'b3'],
		reserve: null,
		locked: true
	});
	desk.write(`event/${ev}/leg/t1/2/1/1`, { cumulative: [5, 4], endedBy: 'target' });

	const logPistes = fromLog(
		desk.read(),
		[
			{
				id: ev,
				weapon: 'foil',
				participants: 'team',
				format: 'relay',
				title: "Men's Foil Team"
			}
		],
		1000
	);
	assert.equal(logPistes.length, 1);
	assert.equal(logPistes[0]!.piste, 'Finals');
	assert.equal(logPistes[0]!.right.name, 'Alex COLE');
	assert.equal(logPistes[0]!.left.name, 'Marc NOEL');
	assert.deepEqual(logPistes[0]!.team, {
		leg: 2,
		totalLegs: 9,
		target: 10,
		rightTeam: 'GBR',
		leftTeam: 'FRA'
	});

	// Overlaying a live E-mode Cyrano machine packet preserves team names while updating score & clock.
	const machine = fromMessage(
		parse(
			text({
				protocol: 'EFP1.1',
				command: 'INFO',
				piste: 'Finals',
				type: 'E',
				round: '2',
				state: 'F',
				stopwatch: '2:11',
				right: { name: 'A. COLE', nation: 'GBR', score: '8', light: '1' },
				left: { name: 'M. NOEL', nation: 'FRA', score: '7' }
			})
		)!,
		2000
	);
	const merged = mergeLive([machine], logPistes, 3000);
	assert.equal(merged[0]!.right.score, '8');
	assert.equal(merged[0]!.stopwatch, '2:11');
	assert.deepEqual(merged[0]!.team, {
		leg: 2,
		totalLegs: 9,
		target: 10,
		rightTeam: 'GBR',
		leftTeam: 'FRA'
	});

	// Untrusted POST payload sanitization preserves valid team overlay.
	const parsed = readLivePiste(merged[0], 4000);
	assert.deepEqual(parsed?.team, merged[0]!.team);
});

test('a best of 9 shows teams and bouts won on venue screens, and is never sent to a machine as a relay', () => {
	const desk = new Log('desk');
	const ev = '33333333-3333-3333-3333-333333333333';
	desk.write(`event/${ev}/rounds`, [{ kind: 'de', hits: 9, third: false }]);
	for (const [id, name] of [
		['tA', 'Alpha'],
		['tB', 'Beta']
	] as const) {
		desk.write(`event/${ev}/team/${id}`, { name, club: name, nation: 'GBR', rank: null });
		desk.write(keys.present(ev, id), true);
	}
	desk.write(`event/${ev}/tableau`, { id: 'table', pools: '', seeds: ['tA', 'tB'] });
	desk.write(keys.where(ev, 'de/table/2/1'), { piste: '4', referee: '' });
	for (const [bout, winner] of [
		[9, 1],
		[2, 0],
		[6, 1]
	] as const)
		desk.write(`event/${ev}/boutLeg/table/2/1/${bout}`, {
			hits: winner ? [3, 5] : [5, 3],
			winner
		});
	const events = [
		{ id: ev, weapon: 'foil', participants: 'team' as const, format: 'best_of_9' as const }
	];
	const [piste] = fromLog(desk.read(), events);
	assert.equal(piste?.state, 'F');
	assert.deepEqual(
		[piste.right.name, piste.right.score, piste.left.name, piste.left.score],
		['Alpha', '1', 'Beta', '2']
	);
	assert.equal(piste.team, undefined);
	assert.deepEqual(onPiste(desk.read(), events, '4'), []);
});
