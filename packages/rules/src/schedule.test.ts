import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys, pools, put, standings, tableau } from './competition.ts';
import { fieXml } from './export.ts';
import { Log } from './log.ts';
import {
	buildTimetable,
	callRoomQueue,
	defaultBoutMinutes,
	defaultPoolWaveMinutes,
	formatClock,
	parseClock,
	schedulePools,
	scheduleTableau
} from './schedule.ts';

const event = 'sched-event';

test('parseClock and formatClock handle valid, edge, and invalid HH:MM times', () => {
	assert.equal(parseClock('09:00'), 540);
	assert.equal(parseClock('18:45'), 1125);
	assert.equal(parseClock('0:05'), 5);
	assert.equal(parseClock('25:00'), null);
	assert.equal(parseClock('12:60'), null);
	assert.equal(parseClock('noon'), null);
	assert.equal(formatClock(540), '09:00');
	assert.equal(formatClock(1445), '00:05');
});

test('schedulePools assigns pistes and wave start times in advance without overlaps', () => {
	const desk = new Log('desk');
	const ids = Array.from({ length: 42 }, (_, i) => `f${i + 1}`);
	ids.forEach((id, i) => {
		desk.write(keys.fencer(event, id), {
			given: `A${i}`,
			family: `B${i}`,
			nation: 'GBR',
			club: `C${i % 8}`,
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	});
	desk.write(keys.pools(event, 1), {
		id: 'p1',
		sizes: [7, 7, 7, 7, 7, 7],
		order: ids
	});
	const drawn = pools(desk.read(), event, 1)!;
	const writes = schedulePools(drawn, ['1', '2', '3', '4'], {
		startTime: '09:00',
		waveMinutes: 90,
		date: '2026-12-06'
	});
	assert.equal(writes.length, 6);
	const aliases = schedulePools(drawn, ['Hall A', ' hall  a '], { startTime: '09:00' });
	assert.equal(new Set(aliases.map((w) => w.where.time)).size, 6);
	const custom = schedulePools(drawn, ['1', '2'], { startTime: '09:00', waveMinutes: 80 });
	for (const w of custom) desk.write(...put('where', event, w.place, w.where));
	const bout = drawn.pools[0]?.bouts[0];
	assert.ok(bout);
	const stamp = '2027-06-05T09:05:00Z';
	desk.write(bout.key, { hits: [5, 3], winner: 0 }, stamp);
	const assignment = buildTimetable(desk.read(), [{ id: event, name: 'Foil' }], {
		includeAssignments: true
	})[0]?.assignment;
	assert.equal(assignment?.minutes, 80);
	assert.deepEqual(assignment?.progress, { total: 21, remaining: 20, recorded: [stamp] });
	// First 4 pools start in wave 1 at 09:00 on pistes 1..4; next 2 start in wave 2 at 10:30 on pistes 1..2.
	assert.deepEqual(
		writes.map((w) => [w.where.piste, w.where.time, w.where.date]),
		[
			['1', '09:00', '2026-12-06'],
			['2', '09:00', '2026-12-06'],
			['3', '09:00', '2026-12-06'],
			['4', '09:00', '2026-12-06'],
			['1', '10:30', '2026-12-06'],
			['2', '10:30', '2026-12-06']
		]
	);
});

test('scheduleTableau schedules an entire T128 bracket in advance with zero piste overlaps, >= 10m rest, and FIE XML Heure/Date', () => {
	const desk = new Log('desk');
	const ids = Array.from({ length: 96 }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);
	ids.forEach((id, i) => {
		desk.write(keys.fencer(event, id), {
			given: `F${i + 1}`,
			family: `L${i + 1}`,
			nation: 'FRA',
			club: `Club${i}`,
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	});
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: true }]);
	desk.write(keys.tableau(event, 1), {
		id: 't1',
		pools: '',
		seeds: ids,
		third: true
	});
	const table = tableau(desk.read(), event, 1)!;
	const pistes = Array.from({ length: 12 }, (_, i) => String(i + 1));
	const boutMinutes = 20;
	const restMinutes = 10;
	const writes = scheduleTableau(table, pistes, {
		startTime: '11:00',
		boutMinutes,
		restMinutes,
		date: '2026-12-06'
	});
	// 96 fencers -> 95 main bouts + 1 third-place bout = 96 scheduled bouts!
	assert.equal(writes.length, 96);

	// Apply writes to the log and verify invariants across every bout.
	for (const w of writes) desk.write(...put('where', event, w.place, w.where));
	const scheduled = tableau(desk.read(), event, 1)!;

	// Invariant 1: zero overlapping bouts on any piste.
	const byPiste = new Map<string, number[]>();
	const startByKey = new Map<string, number>();
	for (const round of scheduled.tables) {
		for (const bout of round.bouts) {
			if (bout.bye) continue;
			assert.ok(bout.where.piste, `missing piste on ${bout.key}`);
			assert.ok(bout.where.time, `missing time on ${bout.key}`);
			const min = parseClock(bout.where.time)!;
			startByKey.set(bout.key, min);
			const list = byPiste.get(bout.where.piste) ?? [];
			list.push(min);
			byPiste.set(bout.where.piste, list);
		}
	}
	for (const [piste, starts] of byPiste) {
		const sorted = starts.toSorted((a, b) => a - b);
		for (let i = 1; i < sorted.length; i++) {
			assert.ok(
				sorted[i]! - sorted[i - 1]! >= boutMinutes,
				`overlap on piste ${piste}: ${sorted[i - 1]} and ${sorted[i]}`
			);
		}
	}

	// Invariant 2: every round-(N) bout starts >= boutMinutes + restMinutes after both feeders.
	for (const round of scheduled.tables.slice(1)) {
		for (const bout of round.bouts) {
			if (bout.bye) continue;
			const myStart = startByKey.get(bout.key)!;
			for (const feederKey of [
				`${round.size * 2}/${bout.number * 2 - 1}`,
				`${round.size * 2}/${bout.number * 2}`
			]) {
				const feederStart = startByKey.get(feederKey);
				if (feederStart !== undefined) {
					assert.ok(
						myStart >= feederStart + boutMinutes + restMinutes,
						`insufficient rest for ${bout.key} after ${feederKey}`
					);
				}
			}
		}
	}

	const live = buildTimetable(desk.read(), [{ id: event, name: 'Foil' }], {
		includeAssignments: true
	});
	assert.ok(live.some((row) => row.assignment?.waiting));
	assert.ok(live.some((row) => row.assignment?.feeders?.length));
	assert.ok(live.some((row) => row.assignment?.participants?.length === 2));
	assert.ok(live.some((row) => row.assignment?.waiting === false));
	assert.ok(live.every((row) => row.assignment?.bout));
	assert.ok(
		live.every(
			(row) => row.assignment?.minutes === boutMinutes && row.assignment.minimumRest === restMinutes
		)
	);
	// Invariant 3: FIE XML export contains Heure and Date attributes on Match elements.
	const xml = fieXml(
		{
			competition: { name: 'FIE Schedule Test', venue: 'Paris', starts: '2026-12-06' },
			event: { id: event, weapon: 'epee', gender: 'men', category: 'Senior' }
		},
		[],
		scheduled,
		standings(desk.read(), event)!
	);
	assert.match(xml, /<Match ID="\d+" Piste="1" Date="06\.12\.2026" Heure="11:00">/);
});

test('defaultBoutMinutes and defaultPoolWaveMinutes reflect weapon and format defaults', () => {
	assert.equal(defaultBoutMinutes('foil'), 25);
	assert.equal(defaultBoutMinutes('epee'), 25);
	assert.equal(defaultBoutMinutes('sabre'), 20);
	assert.equal(defaultBoutMinutes('foil', 'relay'), 75);
	assert.equal(defaultBoutMinutes('sabre', 'relay'), 60);
	assert.equal(defaultBoutMinutes('epee', 'best_of_9'), 60);
	assert.equal(defaultBoutMinutes('sabre', 'best_of_9'), 45);
	assert.equal(defaultBoutMinutes('foil', 'bucs_3w'), 90);
	assert.equal(defaultBoutMinutes('foil', 'sparring'), 25);
	assert.equal(defaultPoolWaveMinutes(7, 'epee'), 90);
	assert.equal(defaultPoolWaveMinutes(8, 'foil'), 120);
	assert.equal(defaultPoolWaveMinutes(8, 'sabre'), 100);
	assert.equal(defaultPoolWaveMinutes(12, 'foil'), 285);
	assert.equal(defaultPoolWaveMinutes(6, 'foil'), 75);
	assert.equal(defaultPoolWaveMinutes(5, 'sabre'), 45);
	assert.equal(defaultPoolWaveMinutes(3, 'foil', 'relay'), 120);
	assert.equal(defaultPoolWaveMinutes(6, 'foil', 'sparring'), 75);
});

test('schedulePools respects flights count and buildTimetable aggregates pools and DE across events', () => {
	const desk = new Log('desk');
	const evA = 'ev-foil';
	const evB = 'ev-sabre';
	const idsA = Array.from({ length: 24 }, (_, i) => `a${i + 1}`);
	idsA.forEach((id, i) => {
		desk.write(keys.fencer(evA, id), {
			given: `F${i + 1}`,
			family: `A${i + 1}`,
			club: `C${i % 4}`,
			nation: 'GBR',
			rank: i + 1
		});
		desk.write(keys.present(evA, id), true);
	});
	desk.write(keys.pools(evA), { id: 'pA', sizes: [6, 6, 6, 6], order: idsA });
	const drawnA = pools(desk.read(), evA)!;
	// 4 pools across 4 available pistes, split into 2 flights -> 2 pools at 09:00, 2 pools at 10:15.
	const flightWrites = schedulePools(drawnA, ['1', '2', '3', '4'], {
		startTime: '09:00',
		waveMinutes: 75,
		flights: 2,
		date: '2026-12-06'
	});
	assert.equal(flightWrites.length, 4);
	assert.deepEqual(
		flightWrites.map((w) => [w.where.piste, w.where.time]),
		[
			['1', '09:00'],
			['2', '09:00'],
			['1', '10:15'],
			['2', '10:15']
		]
	);
	for (const w of flightWrites) desk.write(...put('where', evA, w.place, w.where));

	// Second event with a scheduled DE bout at 10:00 on piste 3.
	const idsB = ['b1', 'b2'];
	idsB.forEach((id, i) => {
		desk.write(keys.fencer(evB, id), {
			given: `S${i + 1}`,
			family: `B${i + 1}`,
			club: 'SClub',
			nation: 'GBR',
			rank: i + 1
		});
		desk.write(keys.present(evB, id), true);
	});
	desk.write(keys.rounds(evB), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(evB), { id: 'tB', pools: '', seeds: idsB });
	desk.write(...put('where', evB, 'de/tB/2/1', { piste: '3', referee: 'Ref X', time: '10:00' }));

	const rows = buildTimetable(
		desk.read(),
		[
			{ id: evA, name: 'Men Foil', weapon: 'foil' },
			{ id: evB, name: 'Women Sabre', weapon: 'sabre' }
		],
		{ defaultDate: '2026-12-06' }
	);
	assert.equal(rows.length, 5);
	assert.ok(rows.every((r) => !('assignment' in r) && !('participantNames' in r)));
	const lookup = buildTimetable(
		desk.read(),
		[
			{ id: evA, name: 'Foil' },
			{ id: evB, name: 'Sabre' }
		],
		{ includeParticipants: true }
	);
	assert.equal(lookup.find((r) => r.kind === 'de')?.participantNames?.length, 2);
	assert.deepEqual(
		lookup.find((r) => r.piste === '1' && r.time === '09:00')?.participantNames,
		drawnA.pools[0]?.fencers.map((f) => f.name)
	);
	const internal = buildTimetable(
		desk.read(),
		[{ id: evB, name: 'Women Sabre', weapon: 'sabre' }],
		{ includeAssignments: true }
	);
	assert.equal(internal[0]?.assignment?.minutes, 20);
	assert.equal(internal[0]?.assignment?.ordinal, 1);
	assert.deepEqual(
		rows.map((r) => `${r.time} P${r.piste} ${r.eventName} ${r.label}`),
		[
			'09:00 P1 Men Foil Pool 1',
			'09:00 P2 Men Foil Pool 2',
			'10:00 P3 Women Sabre Final',
			'10:15 P1 Men Foil Pool 3',
			'10:15 P2 Men Foil Pool 4'
		]
	);
});

test('call room subtracts the full lead and orders report days before clocks', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd'];
	for (const [i, id] of ids.entries()) {
		desk.write(keys.fencer(event, id), { given: id, family: 'Test', nation: 'GBR', rank: i + 1 });
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(event), { id: 't1', pools: '', seeds: ids, third: false });
	desk.write(
		...put('where', event, 'de/t1/4/1', {
			piste: '1',
			referee: '',
			date: '2027-01-01',
			time: '00:10'
		})
	);
	desk.write(
		...put('where', event, 'de/t1/4/2', {
			piste: '2',
			referee: '',
			date: '2027-01-01',
			time: '08:00'
		})
	);
	const table = tableau(desk.read(), event)!;
	assert.deepEqual(
		callRoomQueue(table, { callRoomMinutes: 20 }).map((c) => [c.callDate, c.callTime]),
		[
			['2026-12-31', '23:50'],
			['2027-01-01', '07:40']
		]
	);
	const slots = scheduleTableau(table, ['Hall A', 'hall  a'], { startTime: '09:00' });
	assert.deepEqual(
		slots.slice(0, 2).map((s) => [s.where.piste, s.where.time]),
		[
			['Hall A', '09:00'],
			['Hall A', '09:20']
		]
	);
});
