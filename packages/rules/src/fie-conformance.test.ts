// Automated FIE Conformance & Competition-Simulation Test Suite (Workstreams B1 + B2).
// Verifies fency.events end-to-end across every official Individual FIE competition format and
// Rules Commission edge-case ("trap") scenario, mapped explicitly to FIE rule articles.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	FORMAT_PRESETS,
	arrange,
	cards,
	fencers,
	fileBouts,
	fileResults,
	keys,
	pools,
	put,
	score,
	stageSeeds,
	stages,
	standings,
	tableau,
	tableScore
} from './competition.ts';
import { fieXml } from './export.ts';
import { fieSizes, orders, rank, sheet, splits } from './index.ts';
import { Log } from './log.ts';
import { drawTableReferees, parseReferees, type FieReferee } from './referee-draw.ts';
import { parseClock, schedulePools, scheduleTableau } from './schedule.ts';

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

const FIE_NATIONS = [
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
	'EGY',
	'UKR',
	'ROU',
	'SUI',
	'BEL',
	'NED',
	'CZE',
	'AUT',
	'CAN',
	'BRA',
	'ARG',
	'MEX',
	'AUS',
	'HKG',
	'SGP',
	'KAZ',
	'UZB',
	'TUN',
	'ALG',
	'GEO',
	'EST',
	'ISR',
	'TUR',
	'SWE',
	'DEN',
	'NOR',
	'FIN'
];

function makeFieReferees(count = 24): FieReferee[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `ref-${i + 1}`,
		label: `Referee ${i + 1}`,
		club: `RefClub ${i + 1}`,
		nation: FIE_NATIONS[i % FIE_NATIONS.length]!,
		licence: `FIE-REF-${1000 + i}`,
		category: i < 8 ? 'A' : 'B',
		weapons: ['F', 'E', 'S']
	}));
}

function scoreAllPools(
	desk: Log,
	event: string,
	drawn: NonNullable<ReturnType<typeof pools>>,
	target: number,
	rng: () => number
) {
	for (const pool of drawn.pools) {
		for (const bout of pool.bouts) {
			if (bout.annulled || bout.result) continue;
			const rightBias =
				bout.right.rank && bout.left.rank ? (bout.right.rank < bout.left.rank ? 0.65 : 0.35) : 0.5;
			const rightWins = rng() < rightBias;
			const loserHits = Math.floor(rng() * target);
			const [k, v] = score(
				event,
				drawn.draw,
				bout.right.id,
				bout.left.id,
				rightWins ? [target, loserHits] : [loserHits, target],
				rightWins ? 'right' : 'left'
			);
			desk.write(k, v);
		}
	}
}

function finishTableau(
	desk: Log,
	event: string,
	ordinal: number,
	target: number,
	rng: () => number
) {
	for (let pass = 0; pass < 16; pass++) {
		const table = tableau(desk.read(), event, ordinal)!;
		if (table.finished) return table;
		assert.ok(table.ready.length > 0, `stalled DE stage ${ordinal}`);
		for (const bout of table.ready) {
			const topWins = rng() < 0.65;
			const loserHits = Math.floor(rng() * target);
			const [k, v] = tableScore(
				event,
				table.id,
				bout.key,
				[bout.top!.fencer.id, bout.bottom!.fencer.id],
				topWins ? [target, loserHits] : [loserHits, target],
				topWins ? 'top' : 'bottom'
			);
			desk.write(k, v);
		}
	}
	throw new Error(`DE stage ${ordinal} did not finish within 16 passes`);
}

function assertCleanRanking(
	places: { place: number; fencer: { id: string } }[],
	expectedCount: number
) {
	assert.equal(places.length, expectedCount);
	const seen = new Set<string>();
	for (let i = 0; i < places.length; i++) {
		const row = places[i]!;
		assert.equal(seen.has(row.fencer.id), false, `duplicate fencer ${row.fencer.id}`);
		seen.add(row.fencer.id);
		assert.ok(row.place >= 1 && row.place <= expectedCount, `out-of-range place ${row.place}`);
		if (i > 0) assert.ok(row.place >= places[i - 1]!.place, 'non-monotonic final ranking');
	}
	assert.equal(places[0]!.place, 1);
	assert.equal(places[1]!.place, 2);
}

// ---------------------------------------------------------------------------
// TIER 1: End-to-End Simulations of Every Official FIE Individual Competition
// ---------------------------------------------------------------------------

test('[FIE o.85-o.87] Senior World Cup / Grand Prix / Worlds: 210 fencers, 16 exempt, 25% cut, 16 pool bypass, Prelim T128->32, Main T64, 24-piste schedule, neutral ref draw & XML round-trip', () => {
	const rng = mulberry32(20261205);
	const event = 'senior-wc';
	const desk = new Log('desk');
	const total = 210;
	const ids = Array.from({ length: total }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);

	ids.forEach((id, i) => {
		desk.write(keys.fencer(event, id), {
			given: `Athlete${i + 1}`,
			family: `Surname${i + 1}`,
			nation: FIE_NATIONS[i % FIE_NATIONS.length]!,
			club: `Club ${i % 50}`,
			licence: `FIE-${20000 + i}`,
			dob: '1999-05-14',
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	});
	const preset = FORMAT_PRESETS.find((p) => p.id === 'fie_world_cup')!;
	desk.write(keys.rounds(event), preset.rounds);
	desk.write(...put('rankings', event, ['fie']));

	const exemptNow = ids.slice(0, 16);
	const present = fencers(desk.read(), event).filter((f) => f.present);
	const pistes = Array.from({ length: 24 }, (_, i) => String(i + 1));
	const referees = makeFieReferees(28);

	// Stage 1: Pools (194 fencers -> FIE 7s and 6s).
	const s1 = stageSeeds(stages(desk.read(), event)[0]!, present, exemptNow, rng);
	assert.equal(s1.order.length, 194);
	const sizes = fieSizes(s1.order.length)!;
	assert.ok(sizes && sizes.every((n) => n === 6 || n === 7));
	const byId = new Map(present.map((f) => [f.id, f]));
	const made = arrange(
		s1.order.map((id, i) => ({ ...byId.get(id)!, seed: i + 1 })),
		sizes,
		false,
		true
	);
	assert.equal(made.clashes.length, 0, 'zero nation clashes across 28 pools');
	desk.write(keys.pools(event, 1), {
		id: 'wc-pools',
		sizes,
		order: s1.order,
		made,
		exempt: s1.exempt
	});

	// Schedule all pools in advance across 24 pistes (2 waves).
	const p1 = pools(desk.read(), event, 1)!;
	const poolSched = schedulePools(p1, pistes, {
		startTime: '09:00',
		waveMinutes: 90,
		date: '2026-12-06'
	});
	assert.equal(poolSched.length, sizes.length);
	for (const w of poolSched) desk.write(...put('where', event, w.place, w.where));

	scoreAllPools(desk, event, pools(desk.read(), event, 1)!, 5, rng);

	// Stage 2: Prelim DE (25% cut -> >= ceil(194 * 0.75) = 146; top 16 bypass -> >= 130 fence T256 to 32).
	const s2 = stageSeeds(stages(desk.read(), event)[1]!, present, exemptNow, rng);
	assert.equal(s2.bypassed.length, 16);
	assert.ok(s2.order.length >= 130);
	desk.write(keys.tableau(event, 1), {
		id: 'wc-prelim',
		pools: 'wc-pools',
		seeds: s2.order,
		to: 32,
		bypass: s2.bypassed,
		exempt: s2.exempt
	});

	// Advance schedule + FIE neutral referee draw on Prelim DE (T256 -> 32).
	const prelimSched = scheduleTableau(tableau(desk.read(), event, 1)!, pistes, {
		startTime: '12:30',
		boutMinutes: 20,
		restMinutes: 10,
		date: '2026-12-06'
	});
	for (const w of prelimSched) desk.write(...put('where', event, w.place, w.where));
	const prelimRefs = drawTableReferees(tableau(desk.read(), event, 1)!, referees, {
		weapon: 'epee',
		boutMinutes: 20,
		random: rng
	});
	assert.equal(prelimRefs.conflicts.length, 0);
	for (const w of prelimRefs.writes) desk.write(...put('where', event, w.place, w.where));

	const prelimDone = finishTableau(desk, event, 1, 15, rng);
	assert.equal(prelimDone.advancing.length, 32);

	// Stage 3: Main T64 (16 exempt band-drawn + 16 pool-bypassed + 32 prelim winners = 64).
	const s3 = stageSeeds(stages(desk.read(), event)[2]!, present, exemptNow, rng);
	assert.equal(s3.order.length, 64);
	// Verify exempt stayed inside their exact FIE o.87 bands!
	assert.deepEqual(s3.order.slice(0, 2).toSorted(), exemptNow.slice(0, 2).toSorted());
	assert.deepEqual(s3.order.slice(2, 4).toSorted(), exemptNow.slice(2, 4).toSorted());
	assert.deepEqual(s3.order.slice(4, 8).toSorted(), exemptNow.slice(4, 8).toSorted());
	assert.deepEqual(s3.order.slice(8, 16).toSorted(), exemptNow.slice(8, 16).toSorted());
	assert.deepEqual(s3.order.slice(16, 32), s2.bypassed);

	desk.write(keys.tableau(event, 2), {
		id: 'wc-main64',
		pools: prelimDone.id,
		seeds: s3.order,
		exempt: s3.joining,
		fieBands: true
	});

	// Schedule + draw neutral referees for Day 2 Main T64 -> Final.
	const mainSched = scheduleTableau(tableau(desk.read(), event, 2)!, pistes.slice(0, 8), {
		startTime: '09:00',
		boutMinutes: 20,
		restMinutes: 10,
		date: '2026-12-07'
	});
	for (const w of mainSched) desk.write(...put('where', event, w.place, w.where));
	const mainRefs = drawTableReferees(tableau(desk.read(), event, 2)!, referees, {
		weapon: 'epee',
		boutMinutes: 20,
		random: rng
	});
	assert.equal(mainRefs.conflicts.length, 0);
	for (const w of mainRefs.writes) desk.write(...put('where', event, w.place, w.where));

	const mainDone = finishTableau(desk, event, 2, 15, rng);
	const finalStandings = standings(desk.read(), event)!;
	assertCleanRanking(finalStandings.places, total);
	// Third place equal (no 3rd place bout at World Cups: places[2] and places[3] both 3rd!).
	assert.equal(finalStandings.places[2]!.place, 3);
	assert.equal(finalStandings.places[3]!.place, 3);

	// Full FIE XML export & round-trip verification!
	const allStages = stages(desk.read(), event);
	const xml = fieXml(
		{
			competition: { name: 'FIE World Cup Test', venue: 'Paris', starts: '2026-12-06' },
			event: { id: event, weapon: 'epee', gender: 'men', category: 'Senior' }
		},
		[pools(desk.read(), event, 1)!],
		mainDone,
		finalStandings,
		allStages,
		referees
	);
	const parsedResults = fileResults(xml)!;
	assert.equal(parsedResults.length, total);
	assert.equal(parsedResults.filter((r) => r.place === 1).length, 1);
	assert.equal(parsedResults.filter((r) => r.place === 3).length, 2);
	const parsedBouts = fileBouts(xml);
	assert.ok(parsedBouts.length > 600);
	const parsedRefs = parseReferees(xml);
	assert.ok(parsedRefs.length > 0 && parsedRefs.every((r) => r.nation.length === 3));
});

test('[FIE o.35-o.41] Junior & Cadet World Cup (190 & 140 fencers, 25% cut, single T256/T128 DE)', () => {
	for (const { label, count } of [
		{ label: 'Junior WC', count: 190 },
		{ label: 'Cadet WC', count: 140 }
	]) {
		const rng = mulberry32(count * 97);
		const event = label.toLowerCase().replace(/\s+/g, '-');
		const desk = new Log('desk');
		const ids = Array.from({ length: count }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);
		ids.forEach((id, i) => {
			desk.write(keys.fencer(event, id), {
				given: `J${i + 1}`,
				family: `S${i + 1}`,
				nation: FIE_NATIONS[i % FIE_NATIONS.length]!,
				club: `Club ${i % 40}`,
				rank: i + 1
			});
			desk.write(keys.present(event, id), true);
		});
		const preset = FORMAT_PRESETS.find((p) => p.id === 'fie_cut')!;
		desk.write(keys.rounds(event), preset.rounds);
		desk.write(...put('rankings', event, ['fie']));

		const present = fencers(desk.read(), event).filter((f) => f.present);
		const s1 = stageSeeds(stages(desk.read(), event)[0]!, present, [], rng);
		const sizes = fieSizes(s1.order.length)!;
		assert.ok(sizes && sizes.every((n) => n === 6 || n === 7));
		desk.write(keys.pools(event, 1), { id: 'p1', sizes, order: s1.order });
		scoreAllPools(desk, event, pools(desk.read(), event, 1)!, 5, rng);

		const s2 = stageSeeds(stages(desk.read(), event)[1]!, present, [], rng);
		const expectedMinKeep = Math.ceil(count * 0.75);
		assert.ok(s2.order.length >= expectedMinKeep, `${label}: expected >= ${expectedMinKeep}`);
		desk.write(keys.tableau(event, 1), { id: 'de1', pools: 'p1', seeds: s2.order });
		finishTableau(desk, event, 1, 15, rng);

		const finalStandings = standings(desk.read(), event)!;
		assertCleanRanking(finalStandings.places, count);
		assert.equal(finalStandings.places[2]!.place, 3);
		assert.equal(finalStandings.places[3]!.place, 3);
	}
});

test('[FIE o.38 / Zonal / Satellite / Olympic / Veteran / Wheelchair] All specialised FIE competition formats', () => {
	// 1. Zonal Championships (max 4 per federation, 20 nations = 80 fencers -> zero nation clashes across 12 pools).
	{
		const rng = mulberry32(101);
		const event = 'zonal';
		const desk = new Log('desk');
		const nations = FIE_NATIONS.slice(0, 20);
		let idx = 0;
		for (const nation of nations) {
			for (let slot = 0; slot < 4; slot++) {
				const id = `z${String(++idx).padStart(2, '0')}`;
				desk.write(keys.fencer(event, id), {
					given: `Z${idx}`,
					family: nation,
					nation,
					club: `${nation} Club ${slot}`,
					rank: idx
				});
				desk.write(keys.present(event, id), true);
			}
		}
		desk.write(...put('rankings', event, ['fie']));
		desk.write(keys.rounds(event), FORMAT_PRESETS.find((p) => p.id === 'fie_cut')!.rounds);
		const present = fencers(desk.read(), event);
		const s1 = stageSeeds(stages(desk.read(), event)[0]!, present, [], rng);
		const sizes = fieSizes(80)!;
		const byId = new Map(present.map((f) => [f.id, f]));
		const made = arrange(
			s1.order.map((id, i) => ({ ...byId.get(id)!, seed: i + 1 })),
			sizes,
			false,
			true
		);
		assert.equal(made.clashes.length, 0);
		desk.write(keys.pools(event, 1), { id: 'zp', sizes, order: s1.order, made });
		scoreAllPools(desk, event, pools(desk.read(), event, 1)!, 5, rng);
		const s2 = stageSeeds(stages(desk.read(), event)[1]!, present, [], rng);
		desk.write(keys.tableau(event, 1), { id: 'zde', pools: 'zp', seeds: s2.order });
		finishTableau(desk, event, 1, 15, rng);
		assertCleanRanking(standings(desk.read(), event)!.places, 80);
	}

	// 2. Olympic Games (36 fencers, direct T64, strict seeding, bronze medal 3rd-place bout).
	{
		const rng = mulberry32(2024);
		const event = 'olympics';
		const desk = new Log('desk');
		const ids = Array.from({ length: 36 }, (_, i) => `o${String(i + 1).padStart(2, '0')}`);
		ids.forEach((id, i) => {
			desk.write(keys.fencer(event, id), {
				given: `Olympian${i + 1}`,
				family: `N${i + 1}`,
				nation: FIE_NATIONS[i % 24]!,
				club: '',
				rank: i + 1
			});
			desk.write(keys.present(event, id), true);
		});
		desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: true }]);
		desk.write(keys.tableau(event, 1), { id: 'oly', pools: '', seeds: ids, third: true });
		const done = finishTableau(desk, event, 1, 15, rng);
		assert.ok(done.third?.winner, 'Olympic bronze medal bout must be fenced');
		const res = standings(desk.read(), event)!;
		assertCleanRanking(res.places, 36);
		// Exact distinct 1st, 2nd, 3rd, 4th (NO tied 3rd!).
		assert.deepEqual(
			res.places.slice(0, 4).map((r) => r.place),
			[1, 2, 3, 4]
		);
	}

	// 3. Veteran World Championships (pools of 6/7 to 5 hits -> 10-hit DE) & Wheelchair IWFC 2-piste pools.
	{
		const rng = mulberry32(303);
		const event = 'veteran-wc';
		const desk = new Log('desk');
		const ids = Array.from({ length: 42 }, (_, i) => `v${String(i + 1).padStart(2, '0')}`);
		ids.forEach((id, i) => {
			desk.write(keys.fencer(event, id), {
				given: `Vet${i + 1}`,
				family: `V${i + 1}`,
				nation: FIE_NATIONS[i % 15]!,
				club: `Club ${i}`,
				rank: i + 1
			});
			desk.write(keys.present(event, id), true);
		});
		desk.write(keys.rounds(event), [
			{ kind: 'pools', hits: 5 },
			{ kind: 'cut', keep: 75, percent: true },
			{ kind: 'de', hits: 10, third: false }
		]);
		const present = fencers(desk.read(), event);
		desk.write(keys.pools(event, 1), { id: 'vp', sizes: fieSizes(42)!, order: ids });
		scoreAllPools(desk, event, pools(desk.read(), event, 1)!, 5, rng);
		const s2 = stageSeeds(stages(desk.read(), event)[1]!, present, [], rng);
		desk.write(keys.tableau(event, 1), { id: 'vde', pools: 'vp', seeds: s2.order });
		finishTableau(desk, event, 1, 10, rng);
		assertCleanRanking(standings(desk.read(), event)!.places, 42);
	}

	// 4. Wheelchair IWFC (2-piste pools of 6 & 7 -> DE).
	{
		const rng = mulberry32(404);
		const event = 'iwfc';
		const desk = new Log('desk');
		const ids = Array.from({ length: 13 }, (_, i) => `w${String(i + 1).padStart(2, '0')}`);
		ids.forEach((id, i) => {
			desk.write(keys.fencer(event, id), {
				given: `WC${i + 1}`,
				family: `W${i + 1}`,
				nation: FIE_NATIONS[i % 10]!,
				club: `Club ${i}`,
				rank: i + 1
			});
			desk.write(keys.present(event, id), true);
		});
		desk.write(keys.rounds(event), [
			{ kind: 'pools', hits: 5, wheelchair: true },
			{ kind: 'de', hits: 15, third: false }
		]);
		desk.write(keys.pools(event, 1), {
			id: 'wp',
			sizes: [7, 6],
			order: ids,
			wheelchair: true
		});
		const p1 = pools(desk.read(), event, 1)!;
		assert.ok(p1.pools.every((pool) => !!pool.second));
		scoreAllPools(desk, event, p1, 5, rng);
		const s2 = stageSeeds(stages(desk.read(), event)[1]!, fencers(desk.read(), event), [], rng);
		desk.write(keys.tableau(event, 1), { id: 'wde', pools: 'wp', seeds: s2.order });
		finishTableau(desk, event, 1, 15, rng);
		assertCleanRanking(standings(desk.read(), event)!.places, 13);
	}
});

// ---------------------------------------------------------------------------
// TIER 2: Rules Commission Trap & Edge-Case Gauntlet + Property-Based Runs
// ---------------------------------------------------------------------------

test('[FIE o.73.3 / o.70 / o.74 / t.124] Rules Commission trap gauntlet: cut ties, 4/6==2/3 integer V/M, same-nation pool orders, o.74 annulment vs Nov 2026 pool P-Black, DE exclusion vs withdrawal', () => {
	// Trap 1: Exact integer V/M equality across 6-fencer and 7-fencer pools (4/6 === 2/3, NO float drift).
	const mixedRank = rank(
		['p7_a', 'p6_b'],
		[
			// p7_a wins 4 of 6 (20-10 = +10)
			{ left: 'p7_a', right: 'x1', score: [5, 2], winner: 'left' },
			{ left: 'p7_a', right: 'x2', score: [5, 2], winner: 'left' },
			{ left: 'p7_a', right: 'x3', score: [5, 2], winner: 'left' },
			{ left: 'p7_a', right: 'x4', score: [5, 2], winner: 'left' },
			{ left: 'p7_a', right: 'x5', score: [0, 1], winner: 'right' },
			{ left: 'p7_a', right: 'x6', score: [0, 1], winner: 'right' },
			// p6_b wins 2 of 3 (15-5 = +10, but lower TD=15 vs 20 -> places 2nd; if same TD=20 -> exact tie!)
			{ left: 'p6_b', right: 'y1', score: [5, 0], winner: 'left' },
			{ left: 'p6_b', right: 'y2', score: [5, 0], winner: 'left' },
			{ left: 'p6_b', right: 'y3', score: [0, 0], winner: 'right' }
		]
	);
	assert.equal(mixedRank[0]!.id, 'p7_a');
	assert.equal(mixedRank[1]!.id, 'p6_b');

	// Trap 2: 3 and 4 same-nation teammates in pools of 6 and 7 fence each other first (o.70.3.b/c, o.70.4.b).
	const s3in7 = sheet([
		{ id: 'a1', team: 'FRA' },
		{ id: 'a2', team: 'FRA' },
		{ id: 'a3', team: 'FRA' },
		{ id: 'b1', team: 'ITA' },
		{ id: 'c1', team: 'GBR' },
		{ id: 'd1', team: 'USA' },
		{ id: 'e1', team: 'JPN' }
	]);
	assert.equal(s3in7.rule, 'team');
	// First 6 bouts must cover all 3 pairwise FRA-FRA bouts before non-teammate bouts interfere.
	const fraIdx = new Set(s3in7.order.flatMap((id, idx) => (id.startsWith('a') ? [idx + 1] : [])));
	const fraBouts = s3in7.bouts
		.map((b, i) => ({ b, i }))
		.filter(({ b }) => fraIdx.has(b[0]) && fraIdx.has(b[1]));
	assert.equal(fraBouts.length, 3);
	assert.ok(
		fraBouts.every(({ i }) => i < 6),
		'3 same-nation fencers must finish teammate bouts early'
	);
	assert.equal(orders[7]!.length, 21);

	// Trap 3: Pool black-card exclusion (o.74 annulment) vs Nov 2026 pool P-Black (loss only, continues!).
	const event = 'traps';
	const desk = new Log('desk');
	['a', 'b', 'c', 'd', 'e', 'f'].forEach((id, i) => {
		desk.write(keys.fencer(event, id), {
			given: id.toUpperCase(),
			family: 'T',
			nation: FIE_NATIONS[i]!,
			club: '',
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	});
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: false }
	]);
	desk.write(keys.pools(event, 1), { id: 'p1', sizes: [6], order: ['a', 'b', 'c', 'd', 'e', 'f'] });
	// Score a vs b: 'b' receives a Nov 2026 pool P-Black at 2-2 -> 'a' wins 2-2, 'b' CONTINUES the pool!
	desk.write(...score(event, 'p1', 'a', 'b', [2, 2], 'right'));
	desk.write(
		...put('card', event, 'c-pblack', {
			fencer: 'b',
			colour: 'p-black',
			at: 'Pool 1, bout 1',
			by: 'Ref'
		})
	);
	// Score b vs c: 'b' wins 5-1 -> counts normally!
	desk.write(...score(event, 'p1', 'b', 'c', [5, 1], 'right'));
	// Meanwhile 'f' is excluded with a Group 4 Black Card -> ALL bouts of 'f' are annulled under o.74!
	desk.write(...score(event, 'p1', 'a', 'f', [5, 0], 'right'));
	desk.write(...put('out', event, 'p1', 'f', 'excluded'));

	const p1 = pools(desk.read(), event, 1)!;
	const lineB = p1.ranking.find((l) => l.id === 'b')!;
	assert.ok(lineB, 'P-Black fencer stays ranked in the pool (Nov 2026 rule)');
	assert.equal(lineB.bouts, 2);
	assert.equal(lineB.victories, 1);
	assert.equal(
		p1.ranking.find((l) => l.id === 'f'),
		undefined,
		'Group-4 excluded fencer removed under o.74'
	);
	assert.equal(
		p1.ranking.find((l) => l.id === 'a')!.bouts,
		1,
		'bout against excluded fencer annulled under o.74'
	);
	assert.equal(cards(desk.read(), event).length, 1);

	// Trap 4: DE withdrawal (keeps round place) vs DE black-card exclusion (stripped of rank, Statut="E").
	desk.write(keys.tableau(event, 1), { id: 'de1', pools: 'p1', seeds: ['a', 'b', 'c', 'd'] });
	// Semifinal 1: a vs d -> d withdraws injured (keeps 3rd place with note 'Withdrew').
	desk.write(...tableScore(event, 'de1', '4/1', ['a', 'd'], null, 'top', 'withdrew'));
	// Semifinal 2: c vs b -> c is excluded with black card (unplaced, NO 3rd place!).
	desk.write(...tableScore(event, 'de1', '4/2', ['c', 'b'], null, 'bottom', 'excluded'));
	// Final: a beats b 14-14 on priority!
	desk.write(...tableScore(event, 'de1', '2/1', ['a', 'b'], [14, 14], 'top'));

	const deDone = tableau(desk.read(), event, 1)!;
	assert.equal(deDone.finished, true);
	assert.equal(deDone.places.find((r) => r.fencer.id === 'd')?.place, 3);
	assert.equal(deDone.places.find((r) => r.fencer.id === 'd')?.note, 'Withdrew');
	assert.equal(
		deDone.places.find((r) => r.fencer.id === 'c'),
		undefined
	);
	assert.ok(deDone.unplaced.some((r) => r.fencer.id === 'c' && r.note === 'Excluded'));
});

test('[Property-Based Gauntlet] 100 randomized FIE competitions (12 to 180 fencers) satisfy all ranking, bracket, schedule, and referee neutrality invariants', () => {
	const rng = mulberry32(987654321);
	const refs = makeFieReferees(20);
	for (let trial = 0; trial < 100; trial++) {
		const count = 12 + Math.floor(rng() * 140);
		const event = `prop-${trial}`;
		const desk = new Log('desk');
		const ids = Array.from({ length: count }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);
		ids.forEach((id, i) => {
			desk.write(keys.fencer(event, id), {
				given: `P${i}`,
				family: `T${trial}`,
				nation: FIE_NATIONS[Math.floor(rng() * FIE_NATIONS.length)]!,
				club: `Club${i % 30}`,
				rank: rng() < 0.7 ? i + 1 : null
			});
			desk.write(keys.present(event, id), true);
		});
		const useCut = count >= 16 && rng() < 0.8;
		const useThird = rng() < 0.25;
		desk.write(keys.rounds(event), [
			{ kind: 'pools', hits: 5 },
			...(useCut ? [{ kind: 'cut' as const, keep: 75, percent: true }] : []),
			{ kind: 'de', hits: 15, third: useThird }
		]);
		const present = fencers(desk.read(), event);
		const s1 = stageSeeds(stages(desk.read(), event)[0]!, present, [], rng);
		const sizes = fieSizes(count) ?? splits(count).find((s) => s[0]! <= 7) ?? splits(count)[0]!;
		desk.write(keys.pools(event, 1), { id: 'p1', sizes, order: s1.order });
		scoreAllPools(desk, event, pools(desk.read(), event, 1)!, 5, rng);

		const s2 = stageSeeds(stages(desk.read(), event)[1]!, present, [], rng);
		desk.write(keys.tableau(event, 1), {
			id: 'de1',
			pools: 'p1',
			seeds: s2.order,
			third: useThird
		});

		// On every 10th trial also verify advance scheduling + neutral referee draw invariants.
		if (trial % 10 === 0) {
			const pistes = Array.from({ length: 8 }, (_, i) => String(i + 1));
			const sched = scheduleTableau(tableau(desk.read(), event, 1)!, pistes, {
				startTime: '11:00',
				boutMinutes: 20,
				restMinutes: 10
			});
			for (const w of sched) desk.write(...put('where', event, w.place, w.where));
			const drawnRefs = drawTableReferees(tableau(desk.read(), event, 1)!, refs, {
				weapon: 'foil',
				boutMinutes: 20,
				random: rng
			});
			assert.equal(drawnRefs.conflicts.length, 0);
			// Verify every scheduled bout has a valid HH:MM clock.
			assert.ok(sched.every((w) => parseClock(w.where.time ?? '') !== null));
		}

		finishTableau(desk, event, 1, 15, rng);
		const finalStandings = standings(desk.read(), event)!;
		assertCleanRanking(finalStandings.places, count);
		if (useThird && s2.order.length >= 4) {
			assert.deepEqual(
				finalStandings.places.slice(0, 4).map((r) => r.place),
				[1, 2, 3, 4]
			);
		}
	}
});
