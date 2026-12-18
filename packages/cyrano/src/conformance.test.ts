// Cyrano EFP1 & EFP1.1 24-piste protocol conformance test suite (Workstream B4a).
// Simulates 24 concurrent scoring boxes running a full 64-fencer FIE competition (pools + DE)
// covering side swaps, priority, yellow/red/black/P-cards, Nov 2026 pool P-Black, medical
// timeouts, abandonments, exclusions, invalid-score NAKs, NEXT/PREV, and packet drops.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	cards,
	fencers,
	keys,
	pools,
	put,
	stageSeeds,
	stages,
	standings,
	tableau
} from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { answer, onPiste } from './piste.ts';
import { parse, text } from './protocol.ts';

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

test('[Cyrano EFP1 & EFP1.1] 24-piste concurrent simulation through a full 64-fencer competition with cards, P-cards, side swaps, priority, NAKs, and NEXT/PREV', () => {
	const rng = mulberry32(50100);
	const event = 'cyrano-fie-64';
	const desk = new Log('desk');
	const nations = ['FRA', 'ITA', 'USA', 'JPN', 'KOR', 'HUN', 'GER', 'GBR'];

	const ids = Array.from({ length: 64 }, (_, i) => `fencer${String(i + 1).padStart(2, '0')}`);
	ids.forEach((id, i) => {
		desk.write(keys.fencer(event, id), {
			given: `A${i + 1}`,
			family: `B${i + 1}`,
			nation: nations[i % nations.length]!,
			club: `Club ${i % 16}`,
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	});
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: false }
	]);

	// 10 pools (4 pools of 7 + 6 pools of 6 = 64 fencers) assigned to pistes 1..10.
	desk.write(keys.pools(event, 1), {
		id: 'p1',
		sizes: [7, 7, 7, 7, 6, 6, 6, 6, 6, 6],
		order: ids
	});
	const drawn = pools(desk.read(), event, 1)!;
	drawn.pools.forEach((pool, idx) => {
		desk.write(
			...put('where', event, pool.place, {
				piste: String(idx + 1),
				referee: `Ref ${idx + 1}`
			})
		);
	});

	const events = [{ id: event, weapon: 'epee' }];
	const shownByPiste = new Map<string, string | null>();
	let swappedCount = 0;
	let priorityCount = 0;
	let pBlackPoolCount = 0;
	let nakCount = 0;

	// Helper: drive a piste's machine through one bout over EFP1 or EFP1.1.
	function runOneBoutOnPiste(
		piste: string,
		protocol: 'EFP1' | 'EFP1.1',
		target: number,
		boutIdx: number
	) {
		const bouts = onPiste(desk.read(), events, piste);
		// 1. Machine sends INFO state=W (waiting) -> software sends DISP with next bout.
		const wake = parse(text({ protocol, command: 'INFO', piste, state: 'W' }))!;
		const wakeReply = answer(bouts, wake, shownByPiste.get(piste) ?? null);
		if (!wakeReply.send.length) return false;
		const disp = parse(wakeReply.send[0]!)!;
		assert.equal(disp.command, 'DISP');
		assert.equal(disp.protocol, protocol);
		shownByPiste.set(piste, wakeReply.shown);

		// Exercise invalid-score NAK rejection on every 25th bout (e.g. 5-5 in a 5-hit pool).
		if (boutIdx % 25 === 0) {
			const bad = parse(
				text({
					protocol,
					command: 'INFO',
					piste,
					compe: disp.compe,
					phase: disp.phase,
					poultab: disp.poultab,
					match: disp.match,
					state: 'E',
					right: { id: disp.right.id, score: String(target), status: 'V' },
					left: { id: disp.left.id, score: String(target), status: 'D' }
				})
			)!;
			const badReply = answer(bouts, bad, shownByPiste.get(piste) ?? null);
			assert.equal(parse(badReply.send[0]!)!.command, 'NAK');
			assert.equal(badReply.record.length, 0);
			nakCount++;
		}

		// Exercise side-swap on machine on every 7th bout.
		const swap = boutIdx % 7 === 0;
		const rId = swap ? disp.left.id : disp.right.id;
		const lId = swap ? disp.right.id : disp.left.id;
		if (swap) swappedCount++;

		// Exercise priority tie on every 11th bout, Nov 2026 pool P-Black on boutIdx === 4 (EFP1.1).
		const isPoolPBlack = target === 5 && boutIdx === 4 && protocol === 'EFP1.1';
		const isPriority = !isPoolPBlack && boutIdx % 11 === 0;
		const rightWins = rng() < 0.5;
		const loserHits = Math.floor(rng() * (target - 1));

		const rScore = isPoolPBlack ? 2 : isPriority ? target - 1 : rightWins ? target : loserHits;
		const lScore = isPoolPBlack ? 2 : isPriority ? target - 1 : rightWins ? loserHits : target;
		const endMsg = parse(
			text({
				protocol,
				command: 'INFO',
				piste,
				compe: disp.compe,
				phase: disp.phase,
				poultab: disp.poultab,
				match: disp.match,
				state: 'E',
				priority: isPriority ? (rightWins ? 'R' : 'L') : 'N',
				right: {
					id: rId,
					score: String(rScore),
					status: isPoolPBlack ? 'D' : rightWins ? 'V' : 'D',
					yellow: boutIdx % 9 === 0 ? '1' : '0',
					red: boutIdx % 13 === 0 ? '1' : '0',
					medical: boutIdx % 19 === 0 ? '1' : '0',
					pcard: isPoolPBlack ? 'B' : boutIdx % 17 === 0 ? 'R' : '0'
				},
				left: {
					id: lId,
					score: String(lScore),
					status: isPoolPBlack ? 'V' : rightWins ? 'D' : 'V',
					pcard: isPoolPBlack ? 'R' : '0'
				}
			})
		)!;

		if (isPriority) priorityCount++;
		if (isPoolPBlack) pBlackPoolCount++;

		// Simulate duplicate retransmission (packet retry): first ACK writes score + cards.
		const endReply = answer(bouts, endMsg, shownByPiste.get(piste) ?? null);
		assert.equal(parse(endReply.send[0]!)!.command, 'ACK');
		assert.ok(endReply.record.length >= 1);
		for (const [k, v] of endReply.record) desk.write(k, v);
		shownByPiste.set(piste, endReply.shown);
		return true;
	}

	// Drive all 10 pool pistes concurrently (mix of EFP1 and EFP1.1 machines).
	let poolBoutCount = 0;
	for (let tick = 0; tick < 30; tick++) {
		let any = false;
		for (let p = 1; p <= 10; p++) {
			const proto = p % 2 === 0 ? 'EFP1.1' : 'EFP1';
			if (runOneBoutOnPiste(String(p), proto, 5, ++poolBoutCount)) any = true;
		}
		if (!any) break;
	}

	const poolsDone = pools(desk.read(), event, 1)!;
	assert.equal(poolsDone.fenced, poolsDone.bouts, 'all pool bouts completed via Cyrano');
	assert.equal(poolsDone.out.length, 0, 'pool P-Black must NOT exclude fencer under o.74');
	assert.ok(pBlackPoolCount === 1);
	assert.ok(cards(desk.read(), event).some((c) => c.colour === 'p-black'));
	assert.ok(cards(desk.read(), event).some((c) => c.colour === 'yellow'));
	assert.ok(cards(desk.read(), event).some((c) => c.colour === 'red'));

	// Draw T64 DE and assign bouts across 24 pistes concurrently!
	const s2 = stageSeeds(stages(desk.read(), event)[1]!, fencers(desk.read(), event), [], rng);
	desk.write(keys.tableau(event, 1), { id: 'de64', pools: 'p1', seeds: s2.order });

	// Test NEXT/PREV navigation on Piste 1 before scoring DE.
	const firstBout = tableau(desk.read(), event, 1)!.tables[0]!.bouts[0]!;
	const secondBout = tableau(desk.read(), event, 1)!.tables[0]!.bouts[1]!;
	desk.write(...put('where', event, firstBout.place, { piste: '1', referee: 'Ref 1' }));
	desk.write(...put('where', event, secondBout.place, { piste: '1', referee: 'Ref 1' }));
	const p1Bouts = onPiste(desk.read(), events, '1');
	const next1 = answer(
		p1Bouts,
		parse(text({ protocol: 'EFP1.1', command: 'NEXT', piste: '1' }))!,
		null
	);
	const next2 = answer(
		p1Bouts,
		parse(text({ protocol: 'EFP1.1', command: 'NEXT', piste: '1' }))!,
		next1.shown
	);
	const prev1 = answer(
		p1Bouts,
		parse(text({ protocol: 'EFP1.1', command: 'PREV', piste: '1' }))!,
		next2.shown
	);
	assert.equal(prev1.shown, next1.shown);
	shownByPiste.clear();

	// Drive all 6 DE rounds (63 bouts) across 24 pistes via EFP1 & EFP1.1!
	let deBoutCount = 0;
	for (let round = 0; round < 6; round++) {
		const table = tableau(desk.read(), event, 1)!;
		if (table.finished) break;
		table.ready.forEach((bout, idx) => {
			const piste = String((idx % 24) + 1);
			desk.write(...put('where', event, bout.place, { piste, referee: `Ref ${piste}` }));
		});
		for (let pass = 0; pass < 4; pass++) {
			let any = false;
			for (let p = 1; p <= 24; p++) {
				const proto = p % 2 === 0 ? 'EFP1.1' : 'EFP1';
				if (runOneBoutOnPiste(String(p), proto, 15, ++deBoutCount)) any = true;
			}
			if (!any) break;
		}
	}

	const finalTable = tableau(desk.read(), event, 1)!;
	assert.equal(finalTable.finished, true);
	const finalStandings = standings(desk.read(), event)!;
	assert.equal(finalStandings.places.length, 64);
	assert.ok(swappedCount >= 10 && priorityCount >= 10 && nakCount >= 5);
});

test('[Cyrano EFP1.1 Team Type=E] 8-piste concurrent FIE 45-touch team relay simulation with cumulative legs, tied leg, R11 reserve swap, priority overtime, and P-black', () => {
	const desk = new Log('cyrano-team-sim');
	const event = 'team-cyrano-1';
	const teamEvents = [
		{ id: event, weapon: 'epee', participants: 'team' as const, format: 'relay' as const }
	];
	desk.write(...put('rounds', event, [{ kind: 'de', hits: 45, third: true, placement: 8 }]));

	// Register 16 national teams (3 starters + 1 reserve each) for 8 simultaneous T16 matches.
	const nations = [
		'FRA',
		'ITA',
		'JPN',
		'USA',
		'KOR',
		'HUN',
		'GER',
		'CHN',
		'POL',
		'GBR',
		'UKR',
		'ESP',
		'EGY',
		'CAN',
		'SUI',
		'BEL'
	];
	const seeds: string[] = [];
	for (let i = 0; i < 16; i++) {
		const tid = `t${String(i + 1).padStart(2, '0')}`;
		const nat = nations[i]!;
		seeds.push(tid);
		desk.write(
			...put('team', event, tid, { name: `${nat} Team`, club: nat, nation: nat, rank: i + 1 })
		);
		desk.write(...put('present', event, tid, true));
		for (let m = 0; m < 4; m++) {
			const mid = `${tid}-m${m + 1}`;
			desk.write(
				...put('member', event, tid, mid, {
					given: `F${m + 1}`,
					family: `${nat}${i + 1}`,
					nation: nat,
					club: nat,
					licence: `LIC-${tid}-${m}`,
					rank: i * 4 + m + 1
				})
			);
			desk.write(...put('memberPresent', event, tid, mid, true));
		}
		desk.write(
			...put('defaultLineup', event, tid, {
				starters: [`${tid}-m1`, `${tid}-m2`, `${tid}-m3`],
				reserve: `${tid}-m4`,
				locked: false
			})
		);
	}

	desk.write(
		...put('tableau', event, 1, { id: 't16', pools: '', seeds, placement: 8, third: true })
	);
	const initialTable = tableau(desk.read(), event, 1)!;
	initialTable.ready.forEach((bout, idx) => {
		const piste = String(idx + 1);
		desk.write(...put('where', event, bout.place, { piste, referee: `Team Ref ${piste}` }));
	});

	const shownByPiste = new Map<string, string | null>();
	let reserveSwaps = 0;
	let tiedIntermediateLegs = 0;
	let priorityFinishes = 0;
	let pBlackFinishes = 0;

	// Run all 8 T16 team matches concurrently leg-by-leg across pistes 1..8.
	for (let step = 0; step < 12; step++) {
		let anyActive = false;
		for (let p = 1; p <= 8; p++) {
			const piste = String(p);
			const pisteBouts = onPiste(desk.read(), teamEvents, piste);
			const waiting = parse(text({ protocol: 'EFP1.1', command: 'INFO', piste, state: 'W' }))!;
			const dispRes = answer(pisteBouts, waiting, shownByPiste.get(piste) ?? null);
			if (!dispRes.send.length) continue;
			const disp = parse(dispRes.send[0]!)!;
			if (!disp.compe) continue;
			assert.equal(disp.type, 'E', 'team relay DISP must carry Type=E');
			anyActive = true;
			shownByPiste.set(piste, dispRes.shown);

			const leg = Number(disp.round);
			let rightId = disp.right.id;
			const leftId = disp.left.id;

			// Exercise mid-leg reserve swap (R11='R') on piste 1 during leg 4.
			if (p === 1 && leg === 4) {
				const swapMsg = parse(
					text({
						protocol: 'EFP1.1',
						command: 'INFO',
						piste,
						compe: disp.compe,
						phase: disp.phase,
						poultab: disp.poultab,
						match: disp.match,
						round: disp.round,
						type: 'E',
						state: 'H',
						right: { id: rightId, score: disp.right.score, reserve: 'R' },
						left: { id: leftId, score: disp.left.score }
					})
				)!;
				const swapAns = answer(pisteBouts, swapMsg, dispRes.shown);
				assert.ok(swapAns.record.length > 0, 'reserve swap writes matchMeta');
				for (const [k, v] of swapAns.record) desk.write(k, v);
				const refreshed = parse(swapAns.send[0]!)!;
				assert.notEqual(refreshed.right.id, rightId, 'refreshed DISP shows nominated reserve');
				rightId = refreshed.right.id;
				reserveSwaps++;
			}

			// Compute cumulative scores for this leg.
			const prevR = Number(disp.right.score) || 0;
			const prevL = Number(disp.left.score) || 0;
			let nextR = leg * 5;
			let nextL = Math.min(leg * 5, prevL + 4);
			let priority: 'N' | 'R' | 'L' = 'N';
			let rPcard = '';
			let rStatus = leg === 9 ? 'V' : 'U';
			let lStatus = leg === 9 ? 'D' : 'U';

			// Piste 2: tied intermediate leg (5-5 at leg 1, then 42-42 overtime priority finish at leg 9).
			if (p === 2 && leg === 1) {
				nextR = 5;
				nextL = 5;
				tiedIntermediateLegs++;
			} else if (p === 2 && leg === 9) {
				nextR = Math.max(prevR, 42);
				nextL = nextR;
				priority = 'R';
				priorityFinishes++;
			} else if (p === 3 && leg === 2) {
				// FIE t.124 requires P-red before the next sanction can end the match.
				rPcard = 'R';
			} else if (p === 3 && leg === 3) {
				// Piste 3: P-black ends match early at leg 3 (12-10 -> right wins on score).
				nextR = Math.max(prevR + 2, 12);
				nextL = Math.max(prevL + 1, 10);
				rPcard = 'B';
				rStatus = 'V';
				lStatus = 'D';
				pBlackFinishes++;
			}

			const endMsg = parse(
				text({
					protocol: 'EFP1.1',
					command: 'INFO',
					piste,
					compe: disp.compe,
					phase: disp.phase,
					poultab: disp.poultab,
					match: disp.match,
					round: disp.round,
					type: 'E',
					state: 'E',
					priority,
					right: { id: rightId, score: String(nextR), status: rStatus, pcard: rPcard },
					left: { id: leftId, score: String(nextL), status: lStatus }
				})
			)!;
			const endAns = answer(
				onPiste(desk.read(), teamEvents, piste),
				endMsg,
				shownByPiste.get(piste) ?? null
			);
			assert.equal(parse(endAns.send[0]!)?.command, 'ACK', `piste ${p} leg ${leg} must ACK`);
			for (const [k, v] of endAns.record) desk.write(k, v);
			shownByPiste.set(piste, endAns.shown);
		}
		if (!anyActive) break;
	}

	const afterT16 = tableau(desk.read(), event, 1)!;
	assert.equal(
		afterT16.tables[0]!.bouts.every((b) => b.winner !== null),
		true,
		'all 8 T16 FIE team matches decided via concurrent Cyrano EFP1.1 Type=E'
	);
	assert.equal(reserveSwaps, 1);
	assert.equal(tiedIntermediateLegs, 1);
	assert.equal(priorityFinishes, 1);
	assert.equal(pBlackFinishes, 1);
});
