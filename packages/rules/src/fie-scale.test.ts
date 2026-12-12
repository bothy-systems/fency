// Scale, performance, and multi-laptop offline CRDT resilience tests (Workstream B4b).
// Directly tests SEMI's "stability" criterion under a 350-fencer Senior World Cup load and
// concurrent 3-laptop + 16-referee offline split-brain scoring followed by CRDT reconciliation.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	FORMAT_PRESETS,
	arrange,
	conflicts,
	fencers,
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
import { fieSizes } from './index.ts';
import { Log } from './log.ts';
import { drawTableReferees, type FieReferee } from './referee-draw.ts';
import { schedulePools, scheduleTableau } from './schedule.ts';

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

const NATIONS = [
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
	'ALG'
];

test('[SEMI Stability / Scale] 350-fencer Senior World Cup completes pool draw, 50 pools, prelim T256, Main T64, scheduling, neutral ref draw, and FIE XML export within budget', () => {
	const t0 = performance.now();
	const rng = mulberry32(350);
	const event = 'wc-350';
	const desk = new Log('desk');
	const total = 350;
	const ids = Array.from({ length: total }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);

	ids.forEach((id, i) => {
		desk.write(keys.fencer(event, id), {
			given: `Fencer${i + 1}`,
			family: `World${i + 1}`,
			nation: NATIONS[i % NATIONS.length]!,
			club: `Club ${i % 80}`,
			licence: `FIE-${50000 + i}`,
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	});
	desk.write(keys.rounds(event), FORMAT_PRESETS.find((p) => p.id === 'fie_world_cup')!.rounds);
	desk.write(...put('rankings', event, ['fie']));

	const exemptNow = ids.slice(0, 16);
	const present = fencers(desk.read(), event);
	const pistes = Array.from({ length: 32 }, (_, i) => String(i + 1));
	const refs: FieReferee[] = Array.from({ length: 32 }, (_, i) => ({
		id: `r${i + 1}`,
		label: `Ref ${i + 1}`,
		club: `RClub ${i}`,
		nation: NATIONS[i % NATIONS.length]!,
		licence: `R-${i + 1}`,
		category: i < 10 ? 'A' : 'B',
		weapons: ['E']
	}));

	// Stage 1: 334 fencers -> 48 pools of 7 & 6 (984 pool bouts!).
	const s1 = stageSeeds(stages(desk.read(), event)[0]!, present, exemptNow, rng);
	const sizes = fieSizes(s1.order.length)!;
	const byId = new Map(present.map((f) => [f.id, f]));
	const made = arrange(
		s1.order.map((id, i) => ({ ...byId.get(id)!, seed: i + 1 })),
		sizes,
		false,
		true
	);
	desk.write(keys.pools(event, 1), { id: 'p1', sizes, order: s1.order, made, exempt: s1.exempt });
	const p1 = pools(desk.read(), event, 1)!;
	for (const w of schedulePools(p1, pistes, {
		startTime: '09:00',
		waveMinutes: 90,
		date: '2026-12-06'
	})) {
		desk.write(...put('where', event, w.place, w.where));
	}
	for (const pool of p1.pools) {
		for (const bout of pool.bouts) {
			const rightWins = rng() < 0.6;
			desk.write(
				...score(
					event,
					'p1',
					bout.right.id,
					bout.left.id,
					rightWins ? [5, 2] : [2, 5],
					rightWins ? 'right' : 'left'
				)
			);
		}
	}

	// Stage 2: Prelim DE (25% cut -> >= 251 qualify, 16 bypass -> >= 235 fence T256 -> 32).
	const s2 = stageSeeds(stages(desk.read(), event)[1]!, present, exemptNow, rng);
	assert.equal(s2.bypassed.length, 16);
	assert.ok(s2.order.length >= 235);
	desk.write(keys.tableau(event, 1), {
		id: 'prelim',
		pools: 'p1',
		seeds: s2.order,
		to: 32,
		bypass: s2.bypassed,
		exempt: s2.exempt
	});
	for (const w of scheduleTableau(tableau(desk.read(), event, 1)!, pistes, {
		startTime: '13:00',
		boutMinutes: 20,
		restMinutes: 10
	})) {
		desk.write(...put('where', event, w.place, w.where));
	}
	const refDraw = drawTableReferees(tableau(desk.read(), event, 1)!, refs, {
		weapon: 'epee',
		boutMinutes: 20,
		random: rng
	});
	assert.equal(refDraw.conflicts.length, 0);
	for (const w of refDraw.writes) desk.write(...put('where', event, w.place, w.where));

	for (let pass = 0; pass < 8; pass++) {
		const t = tableau(desk.read(), event, 1)!;
		if (t.finished) break;
		for (const bout of t.ready) {
			desk.write(
				...tableScore(
					event,
					t.id,
					bout.key,
					[bout.top!.fencer.id, bout.bottom!.fencer.id],
					[15, 9],
					'top'
				)
			);
		}
	}

	// Stage 3: Main T64 -> Final.
	const s3 = stageSeeds(stages(desk.read(), event)[2]!, present, exemptNow, rng);
	assert.equal(s3.order.length, 64);
	desk.write(keys.tableau(event, 2), {
		id: 'main64',
		pools: 'prelim',
		seeds: s3.order,
		exempt: s3.joining,
		fieBands: true
	});
	for (let pass = 0; pass < 8; pass++) {
		const t = tableau(desk.read(), event, 2)!;
		if (t.finished) break;
		for (const bout of t.ready) {
			desk.write(
				...tableScore(
					event,
					t.id,
					bout.key,
					[bout.top!.fencer.id, bout.bottom!.fencer.id],
					[15, 11],
					'top'
				)
			);
		}
	}

	const finalStandings = standings(desk.read(), event)!;
	assert.equal(finalStandings.places.length, total);
	const xml = fieXml(
		{
			competition: { name: 'FIE 350 Stress WC', venue: 'Bern', starts: '2026-12-06' },
			event: { id: event, weapon: 'epee', gender: 'men', category: 'Senior' }
		},
		[pools(desk.read(), event, 1)!],
		tableau(desk.read(), event, 2)!,
		finalStandings,
		stages(desk.read(), event),
		refs
	);
	assert.ok(xml.includes('<CompetitionIndividuelle'));
	const elapsedMs = performance.now() - t0;
	// Whole 350-fencer World Cup simulation + XML must stay responsive even under heavy parallel CI contention.
	assert.ok(elapsedMs < 60_000, `350-fencer WC took ${Math.round(elapsedMs)}ms`);
});

test('[SEMI Stability / Offline CRDT] 3 DT laptops + 16 referee phones score offline in split-brain and merge with zero lost bouts and exact conflict detection', () => {
	const event = 'offline-crdt';
	const dt1 = new Log('dt-laptop-1');
	const ids = Array.from({ length: 112 }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);
	ids.forEach((id, i) => {
		dt1.write(keys.fencer(event, id), {
			given: `F${i + 1}`,
			family: 'Offline',
			nation: NATIONS[i % 16]!,
			club: '',
			rank: i + 1
		});
		dt1.write(keys.present(event, id), true);
	});
	// 16 pools of 7.
	dt1.write(keys.pools(event, 1), {
		id: 'p1',
		sizes: Array.from({ length: 16 }, () => 7),
		order: ids
	});

	// Clone initial state to 2 other DT laptops + 16 offline referee phones.
	const initial = dt1.entries;
	const dt2 = new Log('dt-laptop-2');
	const dt3 = new Log('dt-laptop-3');
	dt2.merge(initial);
	dt3.merge(initial);
	const phones = Array.from({ length: 16 }, (_, i) => {
		const phone = new Log(`ref-phone-${i + 1}`);
		phone.merge(initial);
		return phone;
	});

	// All 16 referee phones score their entire pool completely offline (336 bouts total).
	const drawn = pools(dt1.read(), event, 1)!;
	drawn.pools.forEach((pool, poolIdx) => {
		const phone = phones[poolIdx]!;
		for (const bout of pool.bouts) {
			phone.write(...score(event, 'p1', bout.right.id, bout.left.id, [5, 3], 'right'));
		}
	});

	// Meanwhile DT laptop 2 edits a piste assignment offline, and DT laptop 3 accidentally enters
	// a conflicting score on Pool 1 bout 1 (5-4 instead of 5-3) while offline.
	dt2.write(
		...put('where', event, drawn.pools[0]!.place, { piste: '1', referee: 'Ref 1', time: '09:00' })
	);
	const firstBout = drawn.pools[0]!.bouts[0]!;
	dt3.write(...score(event, 'p1', firstBout.right.id, firstBout.left.id, [5, 4], 'right'));

	// Reconnect in arbitrary order across all 3 laptops: every laptop must converge identically!
	for (const phone of phones) {
		dt1.merge(phone.entries);
		dt2.merge(phone.entries);
		dt3.merge(phone.entries);
	}
	dt1.merge(dt2.entries);
	dt1.merge(dt3.entries);
	dt2.merge(dt1.entries);
	dt3.merge(dt1.entries);

	// All 336 bouts present on all 3 laptops, zero lost scores, and the 1 genuine conflict is surfaced cleanly!
	for (const laptop of [dt1, dt2, dt3]) {
		const p = pools(laptop.read(), event, 1)!;
		assert.equal(p.fenced, 336);
		assert.equal(p.pools[0]!.where.time, '09:00');
		const foundConflicts = conflicts(laptop.read(), event);
		assert.equal(
			foundConflicts.length,
			1,
			'exact single conflicting bout surfaced for DT resolution'
		);
	}
});
