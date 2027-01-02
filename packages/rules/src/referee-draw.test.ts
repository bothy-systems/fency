import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys, pools, put, standings, tableau, tableScore, tableauRounds } from './competition.ts';
import { dtAuditReport, fieXml, refereeUsageCsv } from './export.ts';
import { Log } from './log.ts';
import {
	crewReview,
	drawPoolReferees,
	drawTableReferees,
	parseReferees,
	parseWeapons,
	refereeDraws,
	refereeDrawWrite,
	refereeUsage,
	type FieReferee
} from './referee-draw.ts';
import { callRoomQueue, parseClock, schedulePools, scheduleTableau } from './schedule.ts';

const event = 'ref-draw-event';

function mulberry32(seed: number) {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

test('drawTableReferees draws neutral-nationality referees across T256, T128, and T64 with zero compatriot or time-slot conflicts', () => {
	const nations = [
		'FRA',
		'ITA',
		'USA',
		'JPN',
		'KOR',
		'HUN',
		'GER',
		'GBR',
		'ESP',
		'POL',
		'CHN',
		'EGY'
	];
	const referees: FieReferee[] = nations.flatMap((nation, idx) => [
		{
			id: `ref-a-${nation}`,
			label: `RefA ${nation}`,
			club: `ClubA ${nation}`,
			nation,
			licence: `FIE-R-${100 + idx}`,
			category: idx < 6 ? 'A' : 'B',
			weapons: ['E', 'F']
		},
		{
			id: `ref-b-${nation}`,
			label: `RefB ${nation}`,
			club: `ClubB ${nation}`,
			nation,
			licence: `FIE-R-${200 + idx}`,
			category: 'B',
			weapons: ['E']
		}
	]);
	// Add a sabre-only referee who must NEVER be drawn for an epee table.
	referees.push({
		id: 'ref-sabre-only',
		label: 'Sabre Specialist',
		club: 'Neutral Club',
		nation: 'SUI',
		category: 'A',
		weapons: ['S']
	});

	for (const { count, to } of [
		{ count: 160, to: 32 }, // Incomplete T256 (prelim DE)
		{ count: 96, to: 1 }, // Complete T128
		{ count: 64, to: 1 } // Complete T64
	]) {
		const desk = new Log('desk');
		const ids = Array.from({ length: count }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);
		ids.forEach((id, i) => {
			desk.write(keys.fencer(event, id), {
				given: `F${i + 1}`,
				family: `N${i + 1}`,
				nation: nations[i % nations.length]!,
				club: `Club ${i % 24}`,
				rank: i + 1
			});
			desk.write(keys.present(event, id), true);
		});
		desk.write(keys.rounds(event), [
			{ kind: 'de', hits: 15, third: false, ...(to > 1 ? { to } : {}) }
		]);
		desk.write(keys.tableau(event, 1), {
			id: `t-${count}`,
			pools: '',
			seeds: ids,
			...(to > 1 ? { to } : {})
		});

		// Schedule bouts first across 12 pistes so referee draw must also respect time slots.
		const pistes = Array.from({ length: 12 }, (_, i) => String(i + 1));
		const sched = scheduleTableau(tableau(desk.read(), event, 1)!, pistes, {
			startTime: '10:00',
			boutMinutes: 20,
			restMinutes: 10
		});
		for (const w of sched) desk.write(...put('where', event, w.place, w.where));

		const scheduledTable = tableau(desk.read(), event, 1)!;
		const blocked = drawTableReferees(scheduledTable, referees, {
			boutMinutes: 5,
			available: (_ref, _where, minutes) => {
				assert.equal(minutes, 20);
				return false;
			}
		});
		assert.equal(blocked.writes.length, 0);
		assert.equal(blocked.unfilled.length, sched.length);
		const drawn = drawTableReferees(scheduledTable, referees, {
			weapon: 'epee',
			boutMinutes: 20,
			random: mulberry32(42 + count)
		});
		assert.equal(drawn.conflicts.length, 0);
		assert.equal(drawn.writes.length, sched.length);
		assert.equal(drawn.audit.length, sched.length);

		const assigned = new Map(drawn.writes.map((w) => [w.place, w.where]));
		// Replacing with one referee must not leave them on simultaneous bouts.
		const redraw = drawTableReferees(scheduledTable, referees.slice(0, 1), {
			assigned,
			onlyUnassigned: false,
			boutMinutes: 20
		});
		assert.equal(redraw.writes.length, 0);
		const video = drawTableReferees(scheduledTable, referees, {
			role: 'V',
			assigned,
			fromRound: 64,
			weapon: 'epee',
			onlyUnassigned: true,
			boutMinutes: 20
		});
		assert.ok(video.writes.length);
		for (const w of video.writes) {
			assert.equal(w.where.official, assigned.get(w.place)?.official);
			assert.notEqual(w.where.official, w.where.assistants?.[0]?.official);
		}
		assert.equal(
			drawTableReferees(scheduledTable, referees, { assigned, onlyUnassigned: true }).writes.length,
			0
		);
		// Apply referee writes and verify all FIE invariants.
		for (const w of drawn.writes) desk.write(...put('where', event, w.place, w.where));
		const finalTable = tableau(desk.read(), event, 1)!;

		const refIntervals = new Map<string, [number, number][]>();
		for (const round of finalTable.tables) {
			for (const bout of round.bouts) {
				if (bout.bye) continue;
				const ref = referees.find((r) => r.id === bout.where.official);
				assert.ok(ref, `missing referee on ${bout.key}`);
				assert.notEqual(ref.id, 'ref-sabre-only', 'sabre-only ref must not be assigned to epee');
				// This fixture has enough officials to avoid every nationality conflict.
				if (bout.top) assert.notEqual(ref.nation, bout.top.fencer.nation);
				if (bout.bottom) assert.notEqual(ref.nation, bout.bottom.fencer.nation);
				// In QF/SF/Final (size <= 8), Category A referees are preferred when free.
				if (round.size <= 8) assert.equal(ref.category, 'A');
				// Zero overlapping time slots per referee.
				const start = parseClock(bout.where.time!)!;
				const end = start + 20;
				const booked = refIntervals.get(ref.id) ?? [];
				assert.equal(
					booked.some(([s, e]) => start < e && end > s),
					false,
					`double-booked referee ${ref.id} at ${bout.where.time}`
				);
				booked.push([start, end]);
				refIntervals.set(ref.id, booked);
			}
		}

		// Verify FIE XML exports full <Arbitre> metadata and parseReferees round-trips it cleanly!
		if (count === 64) {
			const xml = fieXml(
				{
					competition: { name: 'FIE World Cup', venue: 'Paris', starts: '2026-12-06' },
					event: { id: event, weapon: 'epee', gender: 'men', category: 'Senior' }
				},
				[],
				finalTable,
				standings(desk.read(), event)!,
				undefined,
				referees
			);
			const parsed = parseReferees(xml);
			assert.ok(parsed.length > 0);
			assert.ok(parsed.every((r) => r.nation.length === 3 && r.licence.startsWith('FIE-R-')));
			assert.ok(parsed.some((r) => r.category === 'A'));
		}
	}

	assert.deepEqual(parseWeapons('F, epee, S'), ['F', 'E', 'S']);
	assert.deepEqual(parseWeapons('f, d, s'), ['F', 'E', 'S']);
	assert.deepEqual(parseWeapons('Épée, Saber, Florett'), ['E', 'S', 'F']);
	assert.deepEqual(parseWeapons('Florett, Degen, Säbel'), ['F', 'E', 'S']);
});

test('drawPoolReferees avoids compatriot/club conflicts and same-wave double-bookings, and refereeUsage sums hours', () => {
	const desk = new Log('desk');
	const ev = 'pool-ref-ev';
	const fencerSpecs = [
		// Pool 1: FRA + Salle A
		{ id: 'f1', club: 'Salle A', nation: 'FRA' },
		{ id: 'f2', club: 'Salle A', nation: 'FRA' },
		{ id: 'f3', club: 'Salle B', nation: 'FRA' },
		// Pool 2: ITA + Salle B
		{ id: 'f4', club: 'Salle B', nation: 'ITA' },
		{ id: 'f5', club: 'Salle B', nation: 'ITA' },
		{ id: 'f6', club: 'Salle C', nation: 'ITA' },
		// Pool 3: GBR + Salle C
		{ id: 'f7', club: 'Salle C', nation: 'GBR' },
		{ id: 'f8', club: 'Salle C', nation: 'GBR' },
		{ id: 'f9', club: 'Salle A', nation: 'GBR' },
		// Pool 4: GER + Salle D
		{ id: 'f10', club: 'Salle D', nation: 'GER' },
		{ id: 'f11', club: 'Salle D', nation: 'GER' },
		{ id: 'f12', club: 'Salle D', nation: 'GER' }
	];
	fencerSpecs.forEach((f, i) => {
		desk.write(keys.fencer(ev, f.id), {
			given: `P${i + 1}`,
			family: `F${i + 1}`,
			club: f.club,
			nation: f.nation,
			rank: i + 1
		});
		desk.write(keys.present(ev, f.id), true);
	});
	desk.write(keys.pools(ev), {
		id: 'dp1',
		sizes: [3, 3, 3, 3],
		order: fencerSpecs.map((f) => f.id),
		made: {
			pools: [
				['f1', 'f2', 'f3'],
				['f4', 'f5', 'f6'],
				['f7', 'f8', 'f9'],
				['f10', 'f11', 'f12']
			],
			moves: [],
			clashes: []
		}
	});
	// Schedule into 2 flights: Pools 1 & 2 at 09:00, Pools 3 & 4 at 10:30.
	const initial = pools(desk.read(), ev)!;
	for (const w of schedulePools(initial, ['1', '2'], {
		startTime: '09:00',
		waveMinutes: 90,
		date: '2026-12-06'
	})) {
		desk.write(...put('where', ev, w.place, w.where));
	}

	const refs: FieReferee[] = [
		{ id: 'r1', label: 'Ref FRA', club: 'Salle A', nation: 'FRA', category: 'A', weapons: ['F'] },
		{ id: 'r2', label: 'Ref ITA', club: 'Salle B', nation: 'ITA', category: 'A', weapons: ['F'] },
		{ id: 'r3', label: 'Ref GBR', club: 'Salle C', nation: 'GBR', category: 'B', weapons: ['F'] },
		{ id: 'r4', label: 'Ref Sabre', club: '', nation: 'USA', category: 'A', weapons: ['S'] }
	];

	const scheduled = pools(desk.read(), ev)!;
	const mixed = {
		...scheduled,
		pools: scheduled.pools.slice(0, 2).map((p, i) => ({
			...p,
			where: { ...p.where, time: i ? '09:30' : '09:00', durationMinutes: i ? 20 : 60 }
		}))
	};
	const mixedResult = drawPoolReferees(mixed, refs.slice(0, 1), {
		waveMinutes: 20,
		available: (_ref, where, minutes) => {
			assert.equal(minutes, where.durationMinutes);
			return true;
		}
	});
	assert.equal(mixedResult.writes.length, 1);
	// A shortage leaves work open rather than double-booking the one free referee.
	const short = drawPoolReferees(scheduled, refs, {
		weapon: 'foil',
		waveMinutes: 90,
		available: (ref) => ref.id === 'r1'
	});
	assert.equal(short.writes.length, 2);
	assert.equal(new Set(short.writes.map((w) => w.where.time)).size, 2);
	const drawn = drawPoolReferees(scheduled, refs, {
		weapon: 'foil',
		waveMinutes: 90,
		trials: 10,
		random: mulberry32(42)
	});
	assert.equal(drawn.writes.length, 4);
	const full = {
		...scheduled,
		pools: scheduled.pools.map((p) => ({
			...p,
			where: drawn.writes.find((w) => w.place === p.place)!.where
		}))
	};
	const retry = drawPoolReferees(full, refs.slice(0, 1), {
		onlyUnassigned: false,
		waveMinutes: 90
	});
	assert.equal(retry.writes.length, 0);
	assert.equal(drawn.conflicts.length, 0);
	for (const w of drawn.writes) {
		assert.notEqual(w.where.official, 'r4', 'sabre-only referee must be skipped for foil');
		desk.write(...put('where', ev, w.place, w.where));
	}

	// Verify zero same-wave double-booking!
	const after = pools(desk.read(), ev)!;
	const byWave = new Map<string, Set<string>>();
	for (const p of after.pools) {
		const wave = p.where.time ?? '';
		const set = byWave.get(wave) ?? new Set<string>();
		assert.equal(set.has(p.where.official!), false, `ref double-booked in wave ${wave}`);
		set.add(p.where.official!);
		byWave.set(wave, set);
	}

	// Verify refereeUsage sums pools, poolBouts, and estimatedMinutes accurately and exports CSV.
	const usage = refereeUsage(desk.read(), [{ id: ev, weapon: 'foil' }], refs, '2026-12-06');
	assert.equal(
		usage.reduce((s, r) => s + r.pools, 0),
		4
	);
	assert.equal(
		usage.reduce((s, r) => s + r.poolBouts, 0),
		12
	);
	assert.ok(usage.every((r) => r.date === '2026-12-06' && r.estimatedMinutes >= 60));
	const csv = refereeUsageCsv(usage);
	assert.ok(csv.startsWith('Date,Referee,Nation,Club,Category,Pools,Pool bouts,DE bouts'));
});

test('t.50 and o.80 stage settings restrict the whole quarter and preserve the rest floor', () => {
	const desk = new Log('desk');
	const ids = Array.from({ length: 16 }, (_, i) => 'id' + i);
	for (const [i, id] of ids.entries()) {
		desk.write(keys.fencer(event, id), {
			given: 'F',
			family: id,
			nation: i === 0 ? 'USA' : 'ITA',
			club: '',
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.rounds(event), [
		{
			kind: 'de',
			hits: 15,
			third: false,
			quarterNeutral: true,
			minimumRest: 10,
			videoFrom: 16,
			judgesFrom: 4
		}
	]);
	desk.write(keys.tableau(event, 1), { id: 'main', pools: '', seeds: ids });
	const table = tableau(desk.read(), event)!;
	assert.equal(table.judgesFrom, 4);
	const refs: FieReferee[] = [{ id: 'us', label: 'USA ref', nation: 'USA', club: '' }];
	const issues = crewReview(table, refs, 16);
	assert.equal(issues.filter((n) => n.role === 'V').length, 8);
	assert.equal(issues.filter((n) => n.role === 'A').length, 0);
	assert.equal(
		crewReview({ ...table, judgesFrom: 16 }, refs).filter((n) => n.role === 'A').length,
		16
	);
	const second = table.tables[0]!.bouts[1]!;
	desk.write(
		...put('where', event, second.place, { piste: '1', official: 'us', referee: 'USA ref' })
	);
	assert.ok(
		crewReview(tableau(desk.read(), event)!, refs).some(
			(n) => n.name === 'USA ref' && n.place === second.place
		)
	);
	const result = drawTableReferees(table, refs);
	assert.deepEqual(
		result.unfilled,
		table.tables[0]!.bouts.slice(0, 2).map((b) => b.place)
	);
	assert.equal(result.writes.length, 6);
	assert.equal(
		drawTableReferees({ ...table, quarterNeutral: false }, refs, { through: 16 }).writes.length,
		8
	);
	assert.equal(drawTableReferees(table, [{ ...refs[0]!, nation: '' }]).writes.length, 0);
	const times = scheduleTableau(
		table,
		Array.from({ length: 8 }, (_, i) => String(i + 1)),
		{ startTime: '10:00', boutMinutes: 15, restMinutes: 0 }
	);
	assert.equal(
		times.find((w) => w.place === table.tables[1]!.bouts[0]!.place)?.where.time,
		'10:25'
	);
});

function medalTable(repechage?: 16 | 32 | 64, placement?: 8) {
	const desk = new Log('desk');
	const ids = Array.from({ length: repechage ?? 8 }, (_, i) => 'id' + i);
	for (const [i, id] of ids.entries()) {
		desk.write(keys.fencer(event, id), {
			given: 'F',
			family: id,
			nation: i === 0 ? 'USA' : 'ITA',
			club: '',
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	}
	const spec = { third: true, ...(placement && { placement }), ...(repechage && { repechage }) };
	desk.write(keys.rounds(event), [
		{ kind: 'de', hits: 15, ...spec, quarterNeutral: true, judgesFrom: 4 }
	]);
	desk.write(keys.tableau(event, 1), { id: 'medals', pools: '', seeds: ids, ...spec });
	const read = () => tableau(desk.read(), event)!;
	const advance = () => {
		const table = read();
		for (const b of table.ready) {
			desk.write(
				...tableScore(
					event,
					table.id,
					b.key,
					[b.top!.fencer.id, b.bottom!.fencer.id],
					[15, 9],
					'top'
				)
			);
		}
		return read();
	};
	return { read, advance };
}

test('bronze waits for the semi-finals and uses the full field of four', () => {
	const { read, advance } = medalTable();
	const refs = [{ id: 'us', label: 'Ref US', nation: 'USA', club: '' }];
	const bronze = read().third!.place;
	assert.ok(!drawTableReferees(read(), refs).writes.some((w) => w.place === bronze));
	assert.ok(!drawTableReferees(advance(), refs).writes.some((w) => w.place === bronze));
	const table = advance();
	assert.equal(table.third!.top!.fencer.nation, 'ITA');
	assert.equal(table.third!.bottom!.fencer.nation, 'ITA');
	assert.ok(drawTableReferees(table, refs).unfilled.includes(bronze));
	assert.ok(crewReview(table, refs).some((n) => n.place === bronze && n.role === 'P'));
	assert.ok(
		drawTableReferees(table, [{ ...refs[0]!, nation: 'GER' }]).writes.some(
			(w) => w.place === bronze
		)
	);
});

test('repêchage medal rounds draw and review judges and share semi-final neutrality', () => {
	const { advance } = medalTable(16);
	advance();
	advance();
	advance();
	const table = advance();
	assert.deepEqual(
		table.ready.map((b) => b.key),
		['f/4/1', 'f/4/2']
	);
	const refs = ['GER', 'GER'].map((nation, i) => ({
		id: 'r' + i,
		label: 'Ref ' + i,
		nation,
		club: ''
	}));
	assert.equal(crewReview(table, refs).filter((n) => n.role === 'A').length, 4);
	const draw = drawTableReferees(table, refs, { role: 'A', fromRound: 4 });
	assert.equal(draw.writes.length, 2);
	assert.ok(draw.writes.every((w) => w.where.assistants?.length === 2));
	assert.equal(drawTableReferees(table, [], { role: 'A', fromRound: 4 }).unfilled.length, 2);
	const us = [{ ...refs[0]!, nation: 'USA' }];
	assert.equal(drawTableReferees(table, us).unfilled.length, 2);
});

test('placement draws use the places at stake, reserve retained crews and count bronze once', () => {
	const { advance, read } = medalTable(undefined, 8);
	const refs = [{ id: 'r', label: 'Ref', nation: 'GER', club: '' }];
	const first = read();
	first.quarterNeutral = false;
	const early = drawTableReferees(first, refs);
	assert.ok(first.placements.length);
	assert.ok(
		first.placements.every((r) =>
			r.bouts.every((b) => !early.writes.some((w) => w.place === b.place))
		)
	);
	const semi = advance();
	const side = semi.placements.find((r) => r.from === 5)!;
	assert.equal(side.bouts.length, 2);
	const medal = semi.tables.find((r) => r.size === 4)!.bouts[0]!;
	const retained = side.bouts[0]!;
	retained.where = { ...retained.where, time: '11:00', referee: 'Ref', official: 'r' };
	medal.where = { ...medal.where, time: '11:00' };
	const restricted = drawTableReferees(semi, refs, { fromRound: 4 });
	assert.ok(restricted.unfilled.includes(medal.place));
	assert.ok(!restricted.writes.some((w) => w.place === retained.place));
	const table = advance();
	const places = table.placements
		.flatMap((r) => r.bouts)
		.filter((b) => !b.winner)
		.map((b) => b.place);
	assert.equal(places.length, 3);
	const review = crewReview(table, refs, 8);
	assert.deepEqual(
		review.filter((n) => n.role === 'A' && places.includes(n.place)).map((n) => n.place),
		[table.third!.place, table.third!.place]
	);
	const video = drawTableReferees(table, refs, { role: 'V', fromRound: 8 });
	assert.deepEqual(
		video.writes.filter((w) => places.includes(w.place)).map((w) => w.place),
		places
	);
	assert.equal(drawTableReferees(table, refs, { role: 'V', fromRound: 2 }).writes.length, 1);
});

test('intermediate repêchage crews are reviewed and drawn only for resolved bouts', () => {
	const { advance } = medalTable(16);
	const refs = [{ id: 'r', label: 'Ref', nation: 'GER', club: '' }];
	for (let round = 1; round <= 2; round++) {
		const table = advance();
		const ready = table.ready.filter((b) => b.key.startsWith('r/')).map((b) => b.place);
		assert.equal(ready.length, 4);
		const places = new Set(table.repechage.flatMap((r) => r.bouts.map((b) => b.place)));
		const review = crewReview(table, refs, 8);
		assert.deepEqual(
			review.filter((n) => n.role === 'V' && places.has(n.place)).map((n) => n.place),
			ready
		);
		const draw = drawTableReferees(table, refs, { role: 'V', fromRound: 8 });
		assert.deepEqual(
			draw.writes.filter((w) => places.has(w.place)).map((w) => w.place),
			ready
		);
		assert.ok(
			!drawTableReferees(table, [{ ...refs[0]!, nation: 'ITA' }]).writes.some((w) =>
				places.has(w.place)
			)
		);
	}
});

test('principal-only review includes blank and conflicting referees across side draws', () => {
	for (const rep of [undefined, 16, 32, 64] as const) {
		const table = medalTable(rep, rep ? undefined : 8).advance();
		table.quarterNeutral = false;
		table.judgesFrom = 2;
		const b = table.ready.find((bout) => bout.key.startsWith(rep ? 'r/' : 'p/'))!;
		const refs = [
			{ id: 'it', label: 'Italian', nation: 'ITA', club: '' },
			{ id: 'de', label: 'German', nation: 'GER', club: '' }
		];
		const missing = () =>
			crewReview(table, refs)
				.filter((n) => n.place === b.place)
				.map((n) => n.role);
		assert.deepEqual(missing(), ['P']);
		b.where.referee = 'Italian';
		assert.deepEqual(missing(), ['P']);
		b.where.referee = 'German';
		assert.deepEqual(missing(), []);
	}
});

test('shortlisting video referees preserves nationality checks on the retained crew', () => {
	const table = medalTable(undefined, 8).advance();
	const b = table.ready.find((bout) => bout.key.startsWith('p/'))!;
	b.where.referee = 'Principal';
	const refs = ['Principal', 'Video', 'Alternate'].map((label, i) => ({
		label,
		id: label,
		nation: i === 2 ? 'FRA' : 'GER',
		club: ''
	}));
	const draw = (id: string) =>
		drawTableReferees(table, refs, {
			role: 'V',
			candidateIds: new Set([id]),
			onlyUnassigned: true,
			fromRound: 8
		});
	assert.ok(draw('Video').unfilled.includes(b.place));
	assert.equal(
		draw('Alternate').audit.find((entry) => entry.boutKey === b.key)?.refereeId,
		'Alternate'
	);
});

test('call room, timetable and manual role thresholds agree across placement branches', () => {
	const { advance } = medalTable(undefined, 8);
	advance();
	const table = advance();
	const rounds = tableauRounds(table);
	const queue = callRoomQueue(table, { callRoomFrom: 8, videoFrom: 2 });
	assert.equal(queue.length, 4);
	assert.deepEqual(
		queue.filter((c) => c.video).map((c) => c.boutKey),
		['2/1']
	);
	assert.equal(callRoomQueue(table, { callRoomFrom: 4 }).length, 2);
	const slots = scheduleTableau(table, ['1', '2'], { startTime: '10:00' });
	for (const b of table.ready) {
		const size = b.key.startsWith('p/') ? 8 : b === table.third ? 4 : 2;
		assert.equal(rounds.find((r) => r.bouts.includes(b))?.policySize, size);
		assert.equal(queue.find((c) => c.place === b.place)?.roundSize, size);
		assert.equal(slots.filter((s) => s.place === b.place).length, 1);
	}
});

test('repêchage and reseeded finals have complete schedules, calls and rest at every wave', () => {
	for (const rep of [16, 32, 64] as const) {
		const { read, advance } = medalTable(rep);
		let table = read();
		const options = { startTime: '09:00', boutMinutes: 20, restMinutes: 10 };
		const pistes = Array.from({ length: rep }, (_, i) => String(i + 1));
		const plan = scheduleTableau(table, pistes, options);
		const starts = new Map(plan.map((w) => [w.place, parseClock(w.where.time!)!]));
		const last = new Map<string, number>();
		while (table.ready.length) {
			const queue = callRoomQueue(table);
			assert.equal(queue.length, table.ready.length);
			const slots = scheduleTableau(table, pistes, options);
			for (const b of table.ready) {
				assert.ok(queue.some((c) => c.place === b.place));
				assert.ok(slots.some((s) => s.place === b.place));
				const start = starts.get(b.place)!;
				for (const side of [b.top!, b.bottom!]) {
					assert.ok(start >= (last.get(side.fencer.id) ?? 0) + 30, b.key);
					last.set(side.fencer.id, start);
				}
			}
			table = advance();
		}
	}
});

test('FIE referee imports preserve mixed XML attribute delimiters and quoted names', () => {
	const xml = `<Arbitres><Arbitre Nom='O&apos;Neil' Prenom="Jo" Nation='irl' Licence='007' Club='A > B &amp; C' Categorie="b"/></Arbitres>`;
	assert.deepEqual(parseReferees(xml), [
		{
			family: "O'Neil",
			given: 'Jo',
			nation: 'IRL',
			licence: '007',
			club: 'A > B & C',
			category: 'B'
		}
	]);
});

test('t.50.6: each draw of referees is kept, with who was submitted and what was redrawn', () => {
	const ana: FieReferee = { id: 'r1', label: 'Ana', club: '', nation: 'ESP' };
	const ben: FieReferee = { id: 'r2', label: 'Ben', club: '' };
	const log = new Log('desk');
	const draw = (id: string, role: 'P' | 'A', picks: [string, string][], at: string) =>
		log.write(
			...refereeDrawWrite(
				'e',
				id,
				role,
				[ana, ben],
				picks.map(([place, referee]) => ({ place, referee })),
				new Date(at)
			)
		);
	draw('b', 'P', [['de/t/2/1', 'r2']], '2027-01-02T10:00:00Z');
	draw('a', 'P', [['de/t/2/1', 'r1']], '2027-01-02T09:00:00Z');
	// Two judges for one bout are one draw, not a redraw.
	draw(
		'c',
		'A',
		[
			['de/t/2/1', 'r1'],
			['de/t/2/1', 'r2']
		],
		'2027-01-02T11:00:00Z'
	);
	const kept = refereeDraws(log.read(), 'e');
	assert.deepEqual(
		kept.map((one) => [one.role, one.picks.map((pick) => [pick.name, pick.redone])]),
		[
			['P', [['Ana', false]]],
			['P', [['Ben', true]]],
			[
				'A',
				[
					['Ana', false],
					['Ben', false]
				]
			]
		]
	);
	assert.deepEqual(kept[0]?.submitted, [
		{ id: 'r1', name: 'Ana', nation: 'ESP' },
		{ id: 'r2', name: 'Ben' }
	]);
	assert.deepEqual(refereeDraws(log.read(), 'other'), []);
	const report = (locale: 'en' | 'de') =>
		dtAuditReport({
			competitionName: 'World Cup',
			eventTitle: 'Foil',
			stages: [],
			results: { final: false, places: [], unplaced: [] },
			refereeDraws: kept,
			locale
		});
	assert.match(report('en'), /Submitted: Ana \(ESP\), Ben\n {4}de\/t\/2\/1: Ana\n/);
	assert.match(report('en'), /: Ben \[redrawn\]/);
	assert.match(report('de'), /: Ben \[neu ausgelost\]/);
});
