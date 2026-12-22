// OpenPiste Protocol Level 2 (OPP2) unit & conformance test suite.
// Covers topic parsing, LWT, UTF-8 names, seq deduplication & reboot detection (§27),
// NEXT/PREV/END/ACK/NAK (§24-25), software/record active_bout rules (§17),
// referee side-swap & mismatch-forced NAK (§15 & §25.4), team relays + RESERVE,
// cards + UW2F P-cards, and LivePiste projection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	cards,
	keys,
	pools,
	put,
	score as poolScore,
	stages,
	standings
} from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import {
	OPP2_PROTOCOL,
	OPP2_VERSION,
	Opp2Session,
	formatOpp2Time,
	level3CompetitionId,
	opp2ToLivePiste,
	parseTopic,
	softwareFencers,
	softwareMatch,
	softwareRecord,
	timestampMs,
	topicFor
} from './level2.ts';
import { onPiste } from '@fency/piste/bout';

function envelope(seq: number | null, ts: number, body: Record<string, unknown>) {
	return JSON.stringify({
		protocol: OPP2_PROTOCOL,
		version: OPP2_VERSION,
		...(seq !== null ? { seq } : {}),
		ts,
		...body
	});
}

function noTs(seq: number, body: Record<string, unknown>) {
	return JSON.stringify({ protocol: OPP2_PROTOCOL, version: OPP2_VERSION, seq, ...body });
}

test('parseTopic accepts valid OPP2 Level 2 topics, vendor x_* roles, and >=4-segment subtopics while rejecting _provision or malformed paths', () => {
	assert.deepEqual(parseTopic('openpiste/17/apparatus/score'), {
		piste: '17',
		publisher: 'apparatus',
		type: 'score'
	});
	assert.deepEqual(parseTopic('openpiste/podium/scoresheet/control'), {
		piste: 'podium',
		publisher: 'scoresheet',
		type: 'control'
	});
	// L6: §29.5 vendor publisher roles and multi-segment subtopics
	assert.deepEqual(parseTopic('openpiste/17/x_acme_settingsmanager/config'), {
		piste: '17',
		publisher: 'x_acme_settingsmanager',
		type: 'config'
	});
	assert.deepEqual(parseTopic('openpiste/17/x_acme_settingsmanager/audio/gain'), {
		piste: '17',
		publisher: 'x_acme_settingsmanager',
		type: 'audio/gain'
	});
	assert.deepEqual(parseTopic('openpiste/17/apparatus/x_acme_diag/power'), {
		piste: '17',
		publisher: 'apparatus',
		type: 'x_acme_diag/power'
	});
	assert.equal(parseTopic('openpiste/_provision/apparatus/request'), null);
	assert.equal(parseTopic('openpiste/17/unknown/score'), null);
	assert.equal(parseTopic('openpiste/17/x_/score'), null);
	assert.equal(parseTopic('openpiste/17/apparatus/score/'), null);
	assert.equal(parseTopic('openpiste/17/apparatus/a//b'), null);
	assert.equal(parseTopic('openpiste/17/score'), null);
	assert.equal(parseTopic('other/17/apparatus/score'), null);
	assert.equal(topicFor('4', 'software', 'fencers'), 'openpiste/4/software/fencers');
});

test('timestampMs distinguishes NTP UTC timestamps from session-relative timestamps (§28)', () => {
	const ntp = timestampMs(1_715_539_200_123);
	assert.deepEqual(ntp, { kind: 'ntp', ms: 1_715_539_200_123 });
	// Upper byte 0x01 = 2^56
	const session = timestampMs(0x0100_0000_0000_0000 + 45_000);
	assert.equal(session?.kind, 'session');
	assert.equal(timestampMs(-1), null);
});

test('OPP2 full pool bout lifecycle: connection, NEXT, UTF-8 fencers, lights/clock/score/uw2f, END -> ACK, and software/record', () => {
	const event = 'opp2-pool-test';
	const desk = new Log('desk');
	desk.write(keys.fencer(event, 'fencer01'), {
		given: 'François',
		family: 'Dupont',
		nation: 'fra',
		club: 'CEP',
		rank: 1
	});
	desk.write(keys.fencer(event, 'fencer02'), {
		given: 'Łukasz',
		family: 'Kowalski',
		nation: 'pol',
		club: 'AWF',
		rank: 2
	});
	desk.write(keys.fencer(event, 'fencer03'), {
		given: 'Elena',
		family: 'Rossi',
		nation: 'ita',
		club: 'CSR',
		rank: 3
	});
	for (const id of ['fencer01', 'fencer02', 'fencer03']) desk.write(keys.present(event, id), true);
	desk.write(keys.rounds(event), [{ kind: 'pools', hits: 5 }]);
	desk.write(keys.pools(event, 1), {
		id: 'p1',
		sizes: [3],
		order: ['fencer01', 'fencer02', 'fencer03']
	});
	const drawn = pools(desk.read(), event, 1)!;
	desk.write(
		...put('where', event, drawn.pools[0]!.place, {
			piste: '7',
			referee: 'J. Smith'
		})
	);

	const events = [{ id: event, weapon: 'foil' }];
	const session = new Opp2Session({ swVersion: '0.1.9', makeSlotId: () => 'slot-uuid-1' });
	const now = 1_715_539_200_000;
	let seq = 0;

	const bouts1 = onPiste(desk.read(), events, '7');
	assert.equal(bouts1.length, 3);

	// 1. Apparatus connects -> Fency announces software/connection retained online.
	const connRes = session.onMessage(
		'openpiste/7/apparatus/connection',
		envelope(++seq, now, { online: true, device: 'OpenPiste-ESP32', fw_version: '1.2.0' }),
		bouts1,
		now
	);
	assert.equal(connRes.piste, '7');
	assert.equal(connRes.publish.length, 1);
	assert.equal(connRes.publish[0]!.topic, 'openpiste/7/software/connection');
	assert.equal(connRes.publish[0]!.retain, true);
	assert.equal(JSON.parse(connRes.publish[0]!.payload).online, true);
	assert.equal(JSON.parse(connRes.publish[0]!.payload).software, 'fency.events');

	// 2. Apparatus requests NEXT -> Fency publishes software/fencers (UTF-8!), software/match, software/record (with active_bout).
	const nextRes = session.onMessage(
		'openpiste/7/apparatus/control',
		envelope(++seq, now + 1000, { command: 'NEXT' }),
		bouts1,
		now + 1000
	);
	const byTopic = new Map(nextRes.publish.map((m) => [m.topic, m]));
	const fencersMsg = JSON.parse(byTopic.get('openpiste/7/software/fencers')!.payload);
	const matchMsg = JSON.parse(byTopic.get('openpiste/7/software/match')!.payload);
	const recordMsg = JSON.parse(byTopic.get('openpiste/7/software/record')!.payload);

	assert.equal(byTopic.get('openpiste/7/software/fencers')!.retain, false);
	assert.equal(byTopic.get('openpiste/7/software/match')!.retain, false);
	assert.equal(byTopic.get('openpiste/7/software/record')!.retain, true);
	const expectedNames = new Set([fencersMsg.right.fencer.name, fencersMsg.left.fencer.name]);
	assert.deepEqual(expectedNames, new Set(['Ł. Kowalski', 'E. Rossi']));
	assert.deepEqual(
		new Set([fencersMsg.right.fencer.nation, fencersMsg.left.fencer.nation]),
		new Set(['POL', 'ITA'])
	);
	assert.equal(fencersMsg.common.referee.name, 'J. Smith');
	assert.equal(matchMsg.weapon, 'F');
	assert.equal(matchMsg.type, 'I');
	assert.equal(matchMsg.phase_type, 'pool');
	assert.equal(matchMsg.match, 1);
	assert.equal(recordMsg.slot_id, 'slot-uuid-1');
	assert.equal(recordMsg.active_bout, 1);
	assert.equal(recordMsg.bouts.length, 3);

	// 3. Apparatus publishes live state, lights, clock, score (with cards), uw2f (with P-card).
	session.onMessage(
		'openpiste/7/apparatus/state',
		envelope(++seq, now + 2000, { state: 'F' }),
		bouts1,
		now + 2000
	);
	session.onMessage(
		'openpiste/7/apparatus/lights',
		envelope(++seq, now + 2500, {
			right: { green: true, white: false },
			left: { red: false, white: true }
		}),
		bouts1,
		now + 2500
	);
	session.onMessage(
		'openpiste/7/apparatus/clock',
		envelope(null, now + 3000, { running: true, time_ms: 142_000, time: '2:22' }),
		bouts1,
		now + 3000
	);
	session.onMessage(
		'openpiste/7/apparatus/score',
		envelope(++seq, now + 3500, {
			right: { score: 5, status: 'V', yellow_card: true, red_cards: 0, black_card: false },
			left: { score: 3, status: 'D', yellow_card: false, red_cards: 1, black_card: false },
			priority: 'N'
		}),
		bouts1,
		now + 3500
	);
	session.onMessage(
		'openpiste/7/apparatus/uw2f',
		envelope(++seq, now + 3600, {
			time_ms: 60_000,
			time: '1:00',
			right: { p_card: 0 },
			left: { p_card: 1 }
		}),
		bouts1,
		now + 3600
	);

	// LivePiste snapshot reflects all live fields cleanly.
	const live = opp2ToLivePiste(session.getPiste('7')!);
	assert.equal(live.piste, '7');
	assert.equal(live.state, 'F');
	assert.equal(live.weapon, 'F');
	assert.equal(live.stopwatch, '2:22');
	assert.equal(live.right.score, '5');
	assert.equal(live.right.light, true);
	assert.equal(live.right.yellow, true);
	assert.equal(live.left.score, '3');
	assert.equal(live.left.white, true);
	assert.equal(live.left.red, true);
	assert.equal(live.left.pcard, 'R');

	// 4. Duplicate QoS 1 seq is discarded (§27.3).
	const dupRes = session.onMessage(
		'openpiste/7/apparatus/score',
		envelope(seq, now + 3700, {
			right: { score: 0, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 0, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		bouts1,
		now + 3700
	);
	assert.equal(dupRes.piste, null);
	assert.equal(session.getPiste('7')!.score?.right.score, 5);

	// 5. Apparatus signals END -> Fency records score + cards, sends ACK + updated software/record (no active_bout per §17).
	const endRes = session.onMessage(
		'openpiste/7/apparatus/control',
		envelope(++seq, now + 4000, { command: 'END' }),
		bouts1,
		now + 4000
	);
	assert.ok(endRes.record.length > 0);
	for (const [key, value] of endRes.record) desk.write(key, value);

	const endTopics = new Map(endRes.publish.map((m) => [m.topic, JSON.parse(m.payload)]));
	assert.equal(endTopics.get('openpiste/7/software/control').command, 'ACK');
	const recAfter = endTopics.get('openpiste/7/software/record');
	assert.equal(recAfter.active_bout, undefined);
	assert.deepEqual(recAfter.bouts[0].result, {
		left_score: 3,
		right_score: 5,
		left_status: 'D',
		right_status: 'V'
	});

	// Cards recorded into competition log.
	const recordedCards = cards(desk.read(), event);
	assert.ok(recordedCards.some((c) => c.fencer === bouts1[0]!.right.id && c.colour === 'yellow'));
	assert.ok(recordedCards.some((c) => c.fencer === bouts1[0]!.left.id && c.colour === 'red'));
	assert.ok(recordedCards.some((c) => c.fencer === bouts1[0]!.left.id && c.colour === 'p-red'));

	// 6. Minimal LWT offline payload (§4.6) marks apparatus offline.
	const lwtRes = session.onMessage(
		'openpiste/7/apparatus/connection',
		JSON.stringify({ online: false }),
		bouts1,
		now + 5000
	);
	assert.equal(lwtRes.piste, '7');
	assert.equal(session.getPiste('7')!.online, false);

	// 7. Graceful software disconnect publishes offline announcements.
	const offlines = session.offlineAnnouncements(now + 6000);
	assert.equal(offlines.length, 1);
	assert.equal(offlines[0]!.topic, 'openpiste/7/software/connection');
	assert.deepEqual(JSON.parse(offlines[0]!.payload), { online: false });
});

test('OPP2 §15 & §25.4: clean referee side-swap maps scores accurately; unresolved mismatch forces NAK on END', () => {
	const event = 'opp2-swap';
	const desk = new Log('desk');
	desk.write(keys.fencer(event, 'fencerA1'), {
		given: 'Alice',
		family: 'Alpha',
		nation: 'GBR',
		rank: 1
	});
	desk.write(keys.fencer(event, 'fencerB2'), {
		given: 'Bob',
		family: 'Beta',
		nation: 'BEL',
		rank: 2
	});
	desk.write(keys.present(event, 'fencerA1'), true);
	desk.write(keys.present(event, 'fencerB2'), true);
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(event, 1), {
		id: 't1',
		pools: '',
		seeds: ['fencerA1', 'fencerB2'],
		third: false
	});
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: 'podium', referee: 'P. Wauters' });

	const events = [{ id: event, weapon: 'epee' }];
	const bouts = onPiste(desk.read(), events, 'podium');
	const session = new Opp2Session({ makeSlotId: () => 'slot-de-1' });
	const now = 1_715_539_300_000;
	let seq = 0;

	// NEXT loads Alice (right) vs Bob (left).
	session.onMessage(
		'openpiste/podium/apparatus/control',
		envelope(++seq, now, { command: 'NEXT' }),
		bouts,
		now
	);

	// Referee swaps sides on apparatus (FIE t.22): Bob now right, Alice now left.
	const swapRes = session.onMessage(
		'openpiste/podium/apparatus/fencers',
		envelope(++seq, now + 1000, {
			left: { fencer: { id: 'fencerA1', name: 'A. Alpha', nation: 'GBR' } },
			right: { fencer: { id: 'fencerB2', name: 'B. Beta', nation: 'BEL' } }
		}),
		bouts,
		now + 1000
	);
	assert.equal(swapRes.mismatchWarning, undefined);
	assert.equal(session.getPiste('podium')!.swapped, true);
	const swappedFencers = JSON.parse(
		swapRes.publish.find((p) => p.topic === 'openpiste/podium/software/fencers')!.payload
	);
	assert.equal(swappedFencers.left.fencer.id, 'fencerA1');
	assert.equal(swappedFencers.right.fencer.id, 'fencerB2');

	const retry = JSON.parse(session.resendBout('podium', bouts, now + 1500)[0]!.payload);
	assert.deepEqual(retry.left, swappedFencers.left);
	assert.deepEqual(retry.right, swappedFencers.right);

	// Apparatus reports bogus fencer id -> mismatch warning + forced NAK on END!
	const badSwap = session.onMessage(
		'openpiste/podium/apparatus/fencers',
		envelope(++seq, now + 2000, {
			left: { fencer: { id: 'stranger', name: 'Unknown', nation: 'FRA' } },
			right: { fencer: { id: 'fencerB2', name: 'B. Beta', nation: 'BEL' } }
		}),
		bouts,
		now + 2000
	);
	assert.ok(badSwap.mismatchWarning);
	assert.equal(session.getPiste('podium')!.fencerMismatch, true);

	session.onMessage(
		'openpiste/podium/apparatus/score',
		envelope(++seq, now + 2500, {
			right: { score: 15, status: 'V', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 12, status: 'D', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		bouts,
		now + 2500
	);
	const nakEnd = session.onMessage(
		'openpiste/podium/apparatus/control',
		envelope(++seq, now + 3000, { command: 'END' }),
		bouts,
		now + 3000
	);
	assert.equal(nakEnd.record.length, 0);
	assert.equal(JSON.parse(nakEnd.publish[0]!.payload).command, 'NAK');

	// Apparatus sends clean swapped fencers again -> mismatch clears, END succeeds with Bob (right on box) winning 15-12!
	session.onMessage(
		'openpiste/podium/apparatus/fencers',
		envelope(++seq, now + 4000, {
			left: { fencer: { id: 'fencerA1', name: 'A. Alpha', nation: 'GBR' } },
			right: { fencer: { id: 'fencerB2', name: 'B. Beta', nation: 'BEL' } }
		}),
		bouts,
		now + 4000
	);
	assert.equal(session.getPiste('podium')!.fencerMismatch, false);

	const okEnd = session.onMessage(
		'openpiste/podium/apparatus/control',
		envelope(++seq, now + 5000, { command: 'END' }),
		bouts,
		now + 5000
	);
	assert.ok(okEnd.record.length > 0);
	for (const [k, v] of okEnd.record) desk.write(k, v);
	assert.equal(
		JSON.parse(okEnd.publish.find((p) => p.topic === 'openpiste/podium/software/control')!.payload)
			.command,
		'ACK'
	);

	// Bob (bottom/left logically in tableau) won 15-12 against Alice!
	const ranked = standings(desk.read(), event);
	assert.equal(ranked?.places[0]?.fencer.id, 'fencerB2');
	assert.equal(ranked?.places[1]?.fencer.id, 'fencerA1');
});

test('OPP2 invalid tied score returns NAK and reboot seq reset is accepted (§27.4)', () => {
	const event = 'opp2-nak-reboot';
	const desk = new Log('desk');
	desk.write(keys.fencer(event, 'f1'), { given: 'A', family: 'One', nation: 'GBR', rank: 1 });
	desk.write(keys.fencer(event, 'f2'), { given: 'B', family: 'Two', nation: 'FRA', rank: 2 });
	desk.write(keys.present(event, 'f1'), true);
	desk.write(keys.present(event, 'f2'), true);
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(event, 1), { id: 't1', pools: '', seeds: ['f1', 'f2'], third: false });
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '3', referee: 'Ref' });

	const events = [{ id: event, weapon: 'sabre' }];
	const bouts = onPiste(desk.read(), events, '3');
	const session = new Opp2Session();
	const now = 1_715_540_000_000;

	session.onMessage(
		'openpiste/3/apparatus/control',
		envelope(10, now, { command: 'NEXT' }),
		bouts,
		now
	);
	// Tied 15-15 with priority N is illegal!
	session.onMessage(
		'openpiste/3/apparatus/score',
		envelope(11, now + 1000, {
			right: { score: 15, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 15, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		bouts,
		now + 1000
	);
	const badEnd = session.onMessage(
		'openpiste/3/apparatus/control',
		envelope(12, now + 1500, { command: 'END' }),
		bouts,
		now + 1500
	);
	assert.equal(badEnd.record.length, 0);
	assert.equal(JSON.parse(badEnd.publish[0]!.payload).command, 'NAK');

	// Apparatus reboots (seq resets to 1 with timestamp advanced >1s) and sends valid 15-14.
	const afterReboot = session.onMessage(
		'openpiste/3/apparatus/score',
		envelope(1, now + 10_000, {
			right: { score: 15, status: 'V', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 14, status: 'D', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		bouts,
		now + 10_000
	);
	assert.equal(afterReboot.piste, '3');
	assert.equal(session.getPiste('3')!.score?.right.score, 15);
	assert.equal(session.getPiste('3')!.score?.left.score, 14);
});

test('OPP2 team relay legs seed software/score with priorHits and support RESERVE control (§25.5 & §25.7)', () => {
	const event = 'opp2-team';
	const desk = new Log('desk');
	desk.write(`event/${event}/team/teamA`, { name: 'Belgium', nation: 'BEL', rank: 1 });
	desk.write(`event/${event}/team/teamB`, { name: 'Britain', nation: 'GBR', rank: 2 });
	desk.write(keys.present(event, 'teamA'), true);
	desk.write(keys.present(event, 'teamB'), true);
	for (const [idx, m] of [
		{ id: 'bel1', given: 'Piet', family: 'Wauters', nation: 'BEL' },
		{ id: 'bel2', given: 'Jan', family: 'Peeters', nation: 'BEL' },
		{ id: 'bel3', given: 'Luc', family: 'Maes', nation: 'BEL' },
		{ id: 'bel4', given: 'Tom', family: 'Reserve', nation: 'BEL' }
	].entries()) {
		desk.write(`event/${event}/member/teamA/${m.id}`, { ...m, order: idx + 1 });
	}
	for (const [idx, m] of [
		{ id: 'gbr1', given: 'Alex', family: 'One', nation: 'GBR' },
		{ id: 'gbr2', given: 'Sam', family: 'Two', nation: 'GBR' },
		{ id: 'gbr3', given: 'Pat', family: 'Three', nation: 'GBR' }
	].entries()) {
		desk.write(`event/${event}/member/teamB/${m.id}`, { ...m, order: idx + 1 });
	}
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 45, third: false }]);
	desk.write(keys.tableau(event, 1), {
		id: 't1',
		pools: '',
		seeds: ['teamA', 'teamB'],
		third: false
	});
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '1', referee: 'Ref Team' });
	desk.write(`event/${event}/lineup/t1/2/1/0`, {
		starters: ['bel1', 'bel2', 'bel3'],
		reserve: 'bel4',
		locked: true
	});

	const events = [
		{ id: event, weapon: 'epee', participants: 'team' as const, format: 'relay' as const }
	];
	const session = new Opp2Session();
	const now = 1_715_550_000_000;
	let seq = 0;

	// Leg 1: NEXT -> match type "T", round 1
	const leg1Bouts = onPiste(desk.read(), events, '1');
	const next1 = session.onMessage(
		'openpiste/1/apparatus/control',
		envelope(++seq, now, { command: 'NEXT' }),
		leg1Bouts,
		now
	);
	const match1 = JSON.parse(
		next1.publish.find((p) => p.topic === 'openpiste/1/software/match')!.payload
	);
	assert.equal(match1.type, 'T');
	assert.equal(match1.round, 1);

	// FIE t.124 (2026–27) and OPP2 §19: the first ordinal is P-red, the second P-black.
	session.onMessage(
		'openpiste/1/apparatus/uw2f',
		envelope(++seq, now + 500, { time_ms: 0, right: { p_card: 1 }, left: { p_card: 1 } }),
		leg1Bouts,
		now + 500
	);
	// Leg 1 ends 5-3
	session.onMessage(
		'openpiste/1/apparatus/score',
		envelope(++seq, now + 1000, {
			right: { score: 5, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 3, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		leg1Bouts,
		now + 1000
	);
	const end1 = session.onMessage(
		'openpiste/1/apparatus/control',
		envelope(++seq, now + 2000, { command: 'END' }),
		leg1Bouts,
		now + 2000
	);
	assert.equal(
		JSON.parse(end1.publish.find((p) => p.topic === 'openpiste/1/software/control')!.payload)
			.command,
		'ACK'
	);
	assert.deepEqual(end1.record.find(([k]) => k.includes('/leg/'))?.[1], {
		cumulative: [5, 3],
		endedBy: 'target',
		pCard: 'p-red'
	});
	for (const [k, v] of end1.record) desk.write(k, v);

	// Leg 2: NEXT seeds software/score with 5-3 priorHits!
	const leg2Bouts = onPiste(desk.read(), events, '1');
	const next2 = session.onMessage(
		'openpiste/1/apparatus/control',
		envelope(++seq, now + 3000, { command: 'NEXT' }),
		leg2Bouts,
		now + 3000
	);
	const match2 = JSON.parse(
		next2.publish.find((p) => p.topic === 'openpiste/1/software/match')!.payload
	);
	const seedScore2 = JSON.parse(
		next2.publish.find((p) => p.topic === 'openpiste/1/software/score')!.payload
	);
	assert.equal(match2.round, 2);
	assert.equal(seedScore2.right.score, 5);
	assert.equal(seedScore2.left.score, 3);

	// Referee introduces right reserve -> updates fencer and republishes software/fencers!
	const resv = session.onMessage(
		'openpiste/1/apparatus/control',
		envelope(++seq, now + 4000, { command: 'RESERVE', side: 'right' }),
		leg2Bouts,
		now + 4000
	);
	assert.ok(resv.record.length > 0);
	const updatedFencers = JSON.parse(
		resv.publish.find((p) => p.topic === 'openpiste/1/software/fencers')!.payload
	);
	assert.equal(updatedFencers.right.fencer.id, 'bel4');
	assert.equal(updatedFencers.right.fencer.name, 'T. Reserve');
	for (const [k, v] of resv.record) desk.write(k, v);
	const afterReserve = onPiste(desk.read(), events, '1');
	const hear = (type: string, data: Record<string, unknown>) =>
		session.onMessage(
			'openpiste/1/apparatus/' + type,
			envelope(++seq, now + 5000, data),
			afterReserve,
			now + 5000
		);
	hear('score', { right: { score: 7 }, left: { score: 5 }, priority: 'N' });
	hear('uw2f', { time_ms: 0, right: { p_card: 2 }, left: { p_card: 2 } });
	const finished = hear('control', { command: 'END' });
	assert.deepEqual(finished.record.find(([k]) => k.includes('/leg/'))?.[1], {
		cumulative: [7, 5],
		endedBy: 'p_black',
		pCard: 'p-black'
	});
	for (const [k, v] of finished.record) desk.write(k, v);
	assert.ok(onPiste(desk.read(), events, '1').every((b) => b.finished));
});

test('OPP2 6-fencer pool runs cleanly to completion across pistes and produces exact standings', () => {
	const event = 'opp2-full-pool';
	const desk = new Log('desk');
	const ids = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
	ids.forEach((id, i) => {
		desk.write(keys.fencer(event, id), {
			given: `Fencer`,
			family: `N${i + 1}`,
			nation: 'BEL',
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	});
	desk.write(keys.rounds(event), [{ kind: 'pools', hits: 5 }]);
	desk.write(keys.pools(event, 1), { id: 'p1', sizes: [6], order: ids });
	const drawn = pools(desk.read(), event, 1)!;
	desk.write(...put('where', event, drawn.pools[0]!.place, { piste: '2', referee: 'Ref' }));

	const events = [{ id: event, weapon: 'epee' }];
	const session = new Opp2Session();
	let seq = 0;
	let now = 1_715_600_000_000;

	for (let i = 0; i < 15; i++) {
		const bouts = onPiste(desk.read(), events, '2');
		const next = session.onMessage(
			'openpiste/2/apparatus/control',
			envelope(++seq, (now += 1000), { command: 'NEXT' }),
			bouts,
			now
		);
		assert.ok(next.publish.some((p) => p.topic === 'openpiste/2/software/fencers'));
		session.onMessage(
			'openpiste/2/apparatus/score',
			envelope(++seq, (now += 1000), {
				right: { score: 5, status: 'V', yellow_card: false, red_cards: 0, black_card: false },
				left: { score: i % 5, status: 'D', yellow_card: false, red_cards: 0, black_card: false },
				priority: 'N'
			}),
			bouts,
			now
		);
		const end = session.onMessage(
			'openpiste/2/apparatus/control',
			envelope(++seq, (now += 1000), { command: 'END' }),
			bouts,
			now
		);
		assert.equal(
			JSON.parse(end.publish.find((p) => p.topic === 'openpiste/2/software/control')!.payload)
				.command,
			'ACK'
		);
		for (const [k, v] of end.record) desk.write(k, v);
	}

	const poolStage = stages(desk.read(), event)[0];
	assert.equal(poolStage?.kind, 'pools');
	assert.equal(
		poolStage.drawn?.pools[0]?.bouts.every((b) => !!b.result),
		true
	);
});

test('OPP2 formatOpp2Time uses M:SS >= 10s and M:SS.cc below 10s (§26.1)', () => {
	assert.equal(formatOpp2Time(180_000), '3:00');
	assert.equal(formatOpp2Time(10_000), '0:10');
	assert.equal(formatOpp2Time(9_250), '0:09.25');
	assert.equal(formatOpp2Time(0), '0:00.00');
});

test('OPP2 retained broker burst in topic order and cross-topic out-of-order END are both accepted', () => {
	const event = 'opp2-esp32-interop';
	const desk = new Log('desk');
	desk.write(keys.fencer(event, 'f1'), { given: 'Ada', family: 'One', nation: 'GBR', rank: 1 });
	desk.write(keys.fencer(event, 'f2'), { given: 'Bea', family: 'Two', nation: 'BEL', rank: 2 });
	desk.write(keys.present(event, 'f1'), true);
	desk.write(keys.present(event, 'f2'), true);
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(event, 1), { id: 't1', pools: '', seeds: ['f1', 'f2'], third: false });
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '304', referee: 'Piet' });

	const events = [{ id: event, weapon: 'epee' }];
	const bouts = onPiste(desk.read(), events, '304');
	const session = new Opp2Session({ makeSlotId: () => 'slot-304' });
	const now = 1_715_700_000_000;

	// Broker delivers retained topics in alphabetical order with non-monotonic seqs (and no ts on score/state/match/uw2f).
	session.onMessage(
		'openpiste/304/apparatus/connection',
		noTs(1, { online: true, device: 'ESP32-Scoring', fw_version: '1.0.0' }),
		bouts,
		now,
		{ retained: true }
	);
	session.onMessage(
		'openpiste/304/apparatus/match',
		noTs(5, {
			weapon: 'S',
			type: 'I',
			competition: '',
			phase_type: 'pool',
			phase: '',
			poule: '',
			match: 0,
			round: 1
		}),
		bouts,
		now,
		{ retained: true }
	);
	session.onMessage(
		'openpiste/304/apparatus/score',
		noTs(48, {
			right: { score: 4, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 2, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		bouts,
		now,
		{ retained: true }
	);
	session.onMessage('openpiste/304/apparatus/state', noTs(42, { state: 'H' }), bouts, now, {
		retained: true
	});
	session.onMessage(
		'openpiste/304/apparatus/uw2f',
		noTs(12, { time_ms: 30_000, time: '0:30', right: { p_card: 1 }, left: { p_card: 0 } }),
		bouts,
		now,
		{ retained: true }
	);

	// None of the retained topics were dropped despite 48 -> 42 -> 12 seq order.
	const idleLive = opp2ToLivePiste(session.getPiste('304')!);
	assert.equal(idleLive.weapon, 'S');
	assert.equal(idleLive.state, 'H');
	assert.equal(idleLive.right.score, '4');
	assert.equal(idleLive.right.pcard, 'R');

	// A retained Halt cannot accept an assignment until the apparatus reports Waiting (§25).
	session.onMessage('openpiste/304/apparatus/state', noTs(47, { state: 'W' }), bouts, now + 500);
	// NEXT on fresh bout publishes software/score (0-0), software/clock (3:00 stopped), software/uw2f (0-0).
	const nextRes = session.onMessage(
		'openpiste/304/apparatus/control',
		envelope(49, now + 1000, { command: 'NEXT' }),
		bouts,
		now + 1000
	);
	const byTopic = new Map(nextRes.publish.map((m) => [m.topic, JSON.parse(m.payload)]));
	assert.equal(byTopic.get('openpiste/304/software/score').right.score, 0);
	assert.equal(byTopic.get('openpiste/304/software/score').left.score, 0);
	assert.equal(byTopic.get('openpiste/304/software/clock').running, false);
	assert.equal(byTopic.get('openpiste/304/software/clock').time_ms, 180_000);
	assert.equal(byTopic.get('openpiste/304/software/clock').time, '3:00');
	assert.equal(byTopic.get('openpiste/304/software/uw2f').right.p_card, 0);
	assert.equal(byTopic.get('openpiste/304/software/uw2f').left.p_card, 0);
	assert.equal(session.getPiste('304')!.score, undefined);
	assert.equal(session.getPiste('304')!.uw2f, undefined);

	// Live cross-topic out-of-order: score (seq 51) arrives ahead of control END (seq 50).
	session.onMessage(
		'openpiste/304/apparatus/score',
		noTs(51, {
			right: { score: 15, status: 'V', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 11, status: 'D', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		bouts,
		now + 2000
	);
	const endRes = session.onMessage(
		'openpiste/304/apparatus/control',
		envelope(50, now + 2005, { command: 'END' }),
		bouts,
		now + 2005
	);
	assert.ok(endRes.record.length > 0);
	assert.equal(
		JSON.parse(endRes.publish.find((p) => p.topic === 'openpiste/304/software/control')!.payload)
			.command,
		'ACK'
	);

	// Exact QoS 1 duplicate of seq 50 is still discarded.
	const dupEnd = session.onMessage(
		'openpiste/304/apparatus/control',
		envelope(50, now + 2010, { command: 'END' }),
		bouts,
		now + 2010
	);
	assert.equal(dupEnd.piste, null);

	// Reboot without ts (score omits ts in opp2-library) after >1s is accepted.
	const afterReboot = session.onMessage(
		'openpiste/304/apparatus/score',
		noTs(2, {
			right: { score: 0, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: 0, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		bouts,
		now + 10_000
	);
	assert.equal(afterReboot.piste, '304');
	assert.equal(session.getPiste('304')!.score?.right.score, 0);
});

test('OPP2 ignores stale retained apparatus/fencers while apparatus is offline', () => {
	const session = new Opp2Session();
	const now = 1_715_800_000_000;

	session.onMessage(
		'openpiste/9/apparatus/connection',
		JSON.stringify({ online: false }),
		[],
		now,
		{ retained: true }
	);
	const staleFencers = session.onMessage(
		'openpiste/9/apparatus/fencers',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 77,
			left: { fencer: { id: 'old1', name: 'Old Left', nation: 'FRA' } },
			right: { fencer: { id: 'old2', name: 'Old Right', nation: 'ITA' } }
		}),
		[],
		now + 10,
		{ retained: true }
	);
	assert.equal(staleFencers.mismatchWarning, undefined);
	assert.equal(session.getPiste('9')!.fencerMismatch, false);
});

function deSession() {
	const event = 'opp2-correct';
	const desk = new Log('desk');
	desk.write(keys.fencer(event, 'f1'), { given: 'A', family: 'One', nation: 'GBR', rank: 1 });
	desk.write(keys.fencer(event, 'f2'), { given: 'B', family: 'Two', nation: 'FRA', rank: 2 });
	desk.write(keys.present(event, 'f1'), true);
	desk.write(keys.present(event, 'f2'), true);
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(event, 1), { id: 't1', pools: '', seeds: ['f1', 'f2'], third: false });
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '3', referee: 'Ref' });

	const events = [{ id: event, weapon: 'sabre' }];
	const bouts = () => onPiste(desk.read(), events, '3');
	const session = new Opp2Session();
	let now = 1_715_540_000_000;
	let seq = 0;
	const hear = (type: string, body: Record<string, unknown>) =>
		session.onMessage(
			`openpiste/3/apparatus/${type}`,
			envelope(++seq, (now += 1000), body),
			bouts(),
			now
		);
	const score = (right: number, left: number) =>
		hear('score', {
			right: { score: right, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			left: { score: left, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		});
	const command = (said: ReturnType<typeof hear>) =>
		said.publish.map((one) => JSON.parse(one.payload).command).find(Boolean);

	return { desk, event, hear, score, command, bouts };
}

test('a returned DE bout needs a fresh assignment before END', () => {
	const { desk, event, hear, score, command, bouts } = deSession();
	hear('connection', { online: true });
	hear('control', { command: 'NEXT' });
	score(15, 9);
	for (const piste of ['4', '3'])
		desk.write(keys.where(event, 'de/t1/2/1'), { piste, referee: 'Ref' });
	const stale = hear('control', { command: 'END' });
	assert.equal(command(stale), 'NAK');
	assert.deepEqual(stale.record, []);
	hear('control', { command: 'NEXT' });
	score(7, 15);
	const fresh = hear('control', { command: 'END' });
	assert.equal(command(fresh), 'ACK');
	for (const [key, value] of fresh.record) desk.write(key, value);
	assert.deepEqual(bouts()[0]!.hits, [7, 15]);
});

test('OPP2 PREV puts a finished bout back up, and its corrected END is taken', () => {
	const { desk, hear, score, command, bouts } = deSession();
	hear('connection', { online: true, device: 'box', fw_version: '1' });
	hear('control', { command: 'NEXT' });
	hear('score', {
		right: { score: 15, status: 'U', yellow_card: true, red_cards: 0, black_card: false },
		left: { score: 9, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
		priority: 'N'
	});
	const ended = hear('control', { command: 'END' });
	assert.equal(command(ended), 'ACK');
	for (const [key, value] of ended.record) desk.write(key, value);
	const first = bouts()[0]!;
	assert.deepEqual(first.hits, [15, 9]);

	// PREV, and the machine says who it now shows, as it does after every assignment.
	const back = hear('control', { command: 'PREV' });
	// The bout comes back with the card it ended with.
	const sent = back.publish.find((one) => one.topic.endsWith('/software/score'));
	assert.equal(JSON.parse(sent!.payload).right.yellow_card, true);
	assert.equal(JSON.parse(sent!.payload).left.yellow_card, false);
	const echoed = hear('fencers', {
		right: { fencer: { id: first.right.id, name: 'A. ONE', nation: 'GBR' } },
		left: { fencer: { id: first.left.id, name: 'B. TWO', nation: 'FRA' } }
	});
	assert.equal(echoed.mismatchWarning, undefined);
	score(15, 8);
	const corrected = hear('control', { command: 'END' });
	assert.equal(command(corrected), 'ACK');
	for (const [key, value] of corrected.record) desk.write(key, value);
	assert.deepEqual(bouts()[0]!.hits, [15, 8]);

	// Another desk corrects the score after the referee loads it for review.
	hear('control', { command: 'PREV' });
	for (const [key, value] of bouts()[0]!.record([7, 15], 'left')) desk.write(key, value);
	score(15, 8);
	const stale = hear('control', { command: 'END' });
	assert.equal(command(stale), 'NAK');
	assert.deepEqual(stale.record, []);
	assert.deepEqual(bouts()[0]!.hits, [7, 15]);
});

test('OPP2 software restarted mid-bout takes the bout back up from the machine, and its END is taken', () => {
	const event = 'opp2-restart';
	const desk = new Log('desk');
	desk.write(keys.fencer(event, 'f1'), { given: 'A', family: 'One', nation: 'GBR', rank: 1 });
	desk.write(keys.fencer(event, 'f2'), { given: 'B', family: 'Two', nation: 'FRA', rank: 2 });
	desk.write(keys.present(event, 'f1'), true);
	desk.write(keys.present(event, 'f2'), true);
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(event, 1), { id: 't1', pools: '', seeds: ['f1', 'f2'], third: false });
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '3', referee: 'Ref' });

	const bouts = onPiste(desk.read(), [{ id: event, weapon: 'sabre' }], '3');
	const bout = bouts[0]!;
	// A new session knows nothing of the bout: the machine, reconnecting, says what it has.
	const session = new Opp2Session();
	let now = 1_715_540_000_000;
	let seq = 40;
	const hear = (type: string, body: Record<string, unknown>) =>
		session.onMessage(
			`openpiste/3/apparatus/${type}`,
			envelope(++seq, (now += 1000), body),
			bouts,
			now
		);
	hear('connection', { online: true, device: 'box', fw_version: '1' });
	hear('state', { state: 'H' });
	hear('score', {
		right: { score: 15, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
		left: { score: 9, status: 'U', yellow_card: false, red_cards: 0, black_card: false },
		priority: 'N'
	});
	const told = hear('fencers', {
		right: { fencer: { id: bout.right.id, name: 'A. ONE', nation: 'GBR' } },
		left: { fencer: { id: bout.left.id, name: 'B. TWO', nation: 'FRA' } }
	});
	assert.equal(told.mismatchWarning, undefined);

	const ended = hear('control', { command: 'END' });
	assert.equal(ended.publish.map((one) => JSON.parse(one.payload).command).find(Boolean), 'ACK');
	assert.equal(ended.record.length > 0, true);
});

// OpenPiste level2.md §§15–16, 25. The same pair may meet again after pools.
test('an unconfirmed DE assignment survives NEXT and manual resend without reseeding the score', () => {
	const event = 'handover';
	const desk = new Log('desk');
	const seeds = ['a', 'b', 'c'];
	for (const id of seeds) {
		desk.write(keys.fencer(event, id), {
			given: id,
			family: id,
			nation: 'GBR',
			rank: seeds.indexOf(id) + 1
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15 }
	]);
	desk.write(keys.pools(event, 1), { id: 'p1', sizes: [3], order: seeds });
	desk.write(keys.where(event, pools(desk.read(), event, 1)!.pools[0]!.place), {
		piste: '07',
		referee: ''
	});
	const session = new Opp2Session();
	const bouts = () => onPiste(desk.read(), [{ id: event, weapon: 'epee' }], '07');
	let seq = 0;
	const now = 1715540000000;
	const send = (type: string, body: Record<string, unknown>) => {
		const res = session.onMessage(
			'openpiste/07/apparatus/' + type,
			envelope(++seq, now + seq, body),
			bouts(),
			now + seq
		);
		for (const [key, value] of res.record) desk.write(key, value);
		return res.publish;
	};
	const next = () => send('control', { command: 'NEXT' });
	for (let i = 0; i < 3; i++) {
		next();
		send('score', {
			right: { score: 5, status: 'V' },
			left: { score: 3, status: 'D' },
			priority: 'N'
		});
		assert.ok(
			send('control', { command: 'END' }).some((p) => JSON.parse(p.payload).command === 'ACK')
		);
	}
	desk.write(keys.tableau(event, 1), { id: 't1', pools: 'p1', seeds });
	desk.write(keys.where(event, 'de/t1/4/2'), { piste: '07', referee: 'Sam' });
	send('state', { state: 'H' });
	assert.deepEqual(next(), []);
	send('state', { state: 'W' });
	const first = next();
	const match = JSON.parse(first.find((p) => p.topic.endsWith('/match'))!.payload);
	assert.equal(match.phase_type, 'DE');
	const topics = ['openpiste/07/software/fencers', 'openpiste/07/software/match'];
	assert.deepEqual(
		next().map((p) => p.topic),
		topics
	);
	assert.deepEqual(session.resendBout('07', [], now), []);
	send('state', { state: 'F' });
	assert.deepEqual(session.resendBout('07', bouts(), now), []);
	send('state', { state: 'W' });
	send('match', { ...match, phase_type: 'pool', seq: ++seq });
	assert.deepEqual(
		session.resendBout('07', bouts(), now).map((p) => p.topic),
		topics
	);
	// An upstream correction changes qualification. The original assignment
	// is unavailable until the redraw catches up with the new pool order.
	desk.write(...poolScore(event, 'p1', 'a', 'b', [3, 5], 'left'));
	assert.deepEqual(session.resendBout('07', bouts(), now), []);
	assert.deepEqual(next(), []);
	const corrected = pools(desk.read(), event, 1)!.ranking.map((row) => row.id);
	assert.deepEqual(corrected, ['b', 'a', 'c']);
	// Same tableau position after a redraw, with a different opponent.
	desk.write(keys.tableau(event, 1), { id: 't1', pools: 'p1', seeds: corrected });
	assert.deepEqual(session.resendBout('07', bouts(), now), []);
	const replacement = next();
	assert.ok(replacement.some((p) => p.topic.endsWith('/software/score')));
	assert.notEqual(
		JSON.parse(first[0]!.payload).right.fencer.id + JSON.parse(first[0]!.payload).left.fencer.id,
		JSON.parse(replacement[0]!.payload).right.fencer.id +
			JSON.parse(replacement[0]!.payload).left.fencer.id
	);
	send('match', { ...match, seq: ++seq });
	assert.deepEqual(next(), []);
	assert.deepEqual(session.resendBout('07', bouts(), now), []);
});

test('M6: softwareMatch and softwareRecord sanitize competition via level3CompetitionId for §19 parity', () => {
	const rawEvent = 'Épée Senior Men / 2026';
	const expectedComp = level3CompetitionId(rawEvent);
	assert.equal(expectedComp, 'epee-senior-men-2026');

	const desk = new Log('desk');
	desk.write(keys.fencer(rawEvent, 'a'), { given: 'A', family: 'One', nation: 'FRA' });
	desk.write(keys.fencer(rawEvent, 'b'), { given: 'B', family: 'Two', nation: 'ITA' });
	desk.write(keys.fencer(rawEvent, 'c'), { given: 'C', family: 'Three', nation: 'GBR' });
	desk.write(keys.present(rawEvent, 'a'), true);
	desk.write(keys.present(rawEvent, 'b'), true);
	desk.write(keys.present(rawEvent, 'c'), true);
	desk.write(keys.rounds(rawEvent), [{ kind: 'pools', hits: 5 }]);
	desk.write(keys.pools(rawEvent, 1), { id: 'p1', sizes: [3], order: ['a', 'b', 'c'] });
	const drawn = pools(desk.read(), rawEvent, 1)!;
	desk.write(...put('where', rawEvent, drawn.pools[0]!.place, { piste: '3' }));

	const bouts = onPiste(desk.read(), [{ id: rawEvent, weapon: 'epee' }], '3');
	assert.equal(bouts.length, 3);

	const matchFrame = softwareMatch('3', bouts[0]!, 1, 1000);
	const recordFrame = softwareRecord('3', 'slot-1', bouts, 1, 2, 1000);
	assert.equal(JSON.parse(matchFrame.payload).competition, expectedComp);
	assert.equal(JSON.parse(recordFrame.payload).competition, expectedComp);
});

test('hidden minors and hidden teams emit WITHHELD on software/fencers, retained software/record, and opp2ToLivePiste', () => {
	// 1. Individual pool bout with one hidden minor and one public fencer
	const indEvent = 'youth-foil-2026';
	const indDesk = new Log('desk');
	indDesk.write(keys.fencer(indEvent, 'minor-1'), {
		given: 'Alice',
		family: 'Secret',
		nation: 'GBR',
		club: 'Private Club',
		licence: 'GBR999',
		hidden: true
	});
	indDesk.write(keys.fencer(indEvent, 'adult-2'), {
		given: 'Bruno',
		family: 'Public',
		nation: 'FRA'
	});
	indDesk.write(keys.fencer(indEvent, 'adult-3'), {
		given: 'Claire',
		family: 'Open',
		nation: 'ITA'
	});
	for (const id of ['minor-1', 'adult-2', 'adult-3']) {
		indDesk.write(keys.present(indEvent, id), true);
	}
	indDesk.write(keys.rounds(indEvent), [{ kind: 'pools', hits: 5 }]);
	indDesk.write(keys.pools(indEvent, 1), {
		id: 'p1',
		sizes: [3],
		order: ['minor-1', 'adult-2', 'adult-3']
	});
	const drawn = pools(indDesk.read(), indEvent, 1)!;
	indDesk.write(...put('where', indEvent, drawn.pools[0]!.place, { piste: '4' }));

	const indBouts = onPiste(indDesk.read(), [{ id: indEvent, weapon: 'foil' }], '4');
	const minorBout = indBouts.find((b) => b.right.id === 'minor-1' || b.left.id === 'minor-1')!;
	assert.ok(minorBout);
	const minorSide = minorBout.right.id === 'minor-1' ? 'right' : 'left';
	assert.equal(minorBout[minorSide].hidden, true);
	// Local Bout object keeps real name for the organiser's own UI while marking hidden: true.
	assert.match(minorBout[minorSide].name, /Secret/i);

	const fencersFrame = softwareFencers('4', minorBout, 1, 1000);
	const fencersJson = JSON.parse(fencersFrame.payload);
	assert.equal(fencersJson[minorSide].fencer.name, 'WITHHELD');
	assert.equal(fencersFrame.payload.includes('Secret'), false);
	assert.equal(fencersFrame.payload.includes('Alice'), false);

	const recordFrame = softwareRecord('4', 'slot-ind', indBouts, 1, 2, 1000);
	assert.equal(recordFrame.retain, true);
	assert.equal(recordFrame.payload.includes('Secret'), false);
	assert.equal(recordFrame.payload.includes('Alice'), false);
	const recordJson = JSON.parse(recordFrame.payload);
	const minorRecordEntry = recordJson.bouts.find(
		(b: { left: { id: string }; right: { id: string } }) =>
			b.left.id === 'minor-1' || b.right.id === 'minor-1'
	);
	assert.ok(minorRecordEntry);
	assert.equal(
		minorRecordEntry.left.id === 'minor-1'
			? minorRecordEntry.left.name
			: minorRecordEntry.right.name,
		'WITHHELD'
	);

	// 2. Team relay bout with a hidden team and a public team containing a hidden member
	const teamEvent = 'youth-team-2026';
	const teamDesk = new Log('desk');
	teamDesk.write(`event/${teamEvent}/team/teamHidden`, {
		name: 'Secret Academy',
		nation: 'GBR',
		rank: 1,
		hidden: true
	});
	teamDesk.write(`event/${teamEvent}/team/teamPublic`, {
		name: 'Public Club',
		nation: 'FRA',
		rank: 2
	});
	teamDesk.write(keys.present(teamEvent, 'teamHidden'), true);
	teamDesk.write(keys.present(teamEvent, 'teamPublic'), true);
	for (const [idx, m] of [
		{ id: 'h1', given: 'Hidden', family: 'One', nation: 'GBR' },
		{ id: 'h2', given: 'Hidden', family: 'Two', nation: 'GBR' },
		{ id: 'h3', given: 'Hidden', family: 'Three', nation: 'GBR' }
	].entries()) {
		teamDesk.write(`event/${teamEvent}/member/teamHidden/${m.id}`, { ...m, order: idx + 1 });
	}
	for (const [idx, m] of [
		{ id: 'p1', given: 'Public', family: 'One', nation: 'FRA' },
		{ id: 'p2', given: 'Public', family: 'Two', nation: 'FRA' },
		{ id: 'p3', given: 'Minor', family: 'Masked', nation: 'FRA', hidden: true }
	].entries()) {
		teamDesk.write(`event/${teamEvent}/member/teamPublic/${m.id}`, { ...m, order: idx + 1 });
	}
	teamDesk.write(keys.rounds(teamEvent), [{ kind: 'de', hits: 45, third: false }]);
	teamDesk.write(keys.tableau(teamEvent, 1), {
		id: 't1',
		pools: '',
		seeds: ['teamHidden', 'teamPublic'],
		third: false
	});
	teamDesk.write(keys.where(teamEvent, 'de/t1/2/1'), { piste: '5', referee: 'Ref' });
	teamDesk.write(`event/${teamEvent}/lineup/t1/2/1/0`, {
		starters: ['h1', 'h2', 'h3'],
		reserve: null,
		locked: true
	});
	teamDesk.write(`event/${teamEvent}/lineup/t1/2/1/1`, {
		starters: ['p1', 'p2', 'p3'],
		reserve: null,
		locked: true
	});

	const teamBouts = onPiste(
		teamDesk.read(),
		[{ id: teamEvent, weapon: 'epee', participants: 'team' as const, format: 'relay' as const }],
		'5'
	);
	assert.equal(teamBouts.length, 1);
	const leg1 = teamBouts[0]!;
	assert.equal(leg1.right.hidden, true);
	assert.equal(leg1.left.hidden, true);
	assert.equal(leg1.team?.rightTeamHidden, true);
	assert.equal(leg1.team?.leftTeamHidden, undefined);

	const teamFencers = softwareFencers('5', leg1, 3, 2000);
	const teamFencersJson = JSON.parse(teamFencers.payload);
	assert.equal(teamFencersJson.right.fencer.name, 'WITHHELD');
	assert.equal(teamFencersJson.left.fencer.name, 'WITHHELD');
	assert.equal(teamFencers.payload.includes('Secret'), false);
	assert.equal(teamFencers.payload.includes('Masked'), false);

	const teamRecord = softwareRecord('5', 'slot-team', teamBouts, 1, 4, 2000);
	const teamRecordJson = JSON.parse(teamRecord.payload);
	assert.equal(teamRecordJson.bouts[0].right.name, 'WITHHELD');
	assert.equal(teamRecordJson.bouts[0].left.name, 'WITHHELD');
	assert.equal(teamRecord.payload.includes('Secret'), false);
	assert.equal(teamRecord.payload.includes('Masked'), false);

	const session = new Opp2Session();
	session.onMessage(
		'openpiste/5/apparatus/connection',
		envelope(1, 2000, { online: true }),
		teamBouts,
		2000
	);
	session.onMessage(
		'openpiste/5/apparatus/control',
		envelope(2, 2001, { command: 'NEXT' }),
		teamBouts,
		2001
	);
	const live = opp2ToLivePiste(session.getPiste('5')!);
	assert.equal(live.right.name, 'WITHHELD');
	assert.equal(live.left.name, 'WITHHELD');
	assert.equal(live.team?.rightTeam, 'WITHHELD');
	assert.equal(live.team?.leftTeam, 'Public Club');
});

test('a pre-restart score retry cannot change the winner or consume the new END sequence', () => {
	const { hear, command, bouts, desk } = deSession();
	hear('connection', { online: true });
	hear('control', { command: 'NEXT' });
	const old = {
		seq: 3,
		ts: 1715540003000,
		right: { score: 15, status: 'U' },
		left: { score: 2, status: 'U' },
		priority: 'N'
	};
	hear('score', old);
	hear('connection', { seq: 1, online: true });
	hear('score', { seq: 2, right: old.left, left: old.right, priority: 'N' });
	hear('score', old);
	const result = hear('control', { seq: 3, command: 'END' });
	assert.equal(command(result), 'ACK');
	for (const [key, value] of result.record) desk.write(key, value);
	assert.deepEqual(bouts()[0]!.hits, [2, 15]);
	assert.equal(bouts()[0]!.winner, 'left');
});

test('an old lineup cannot reverse a confirmed side exchange', () => {
	const { hear, score, bouts, desk, command } = deSession();
	hear('connection', { online: true });
	hear('control', { command: 'NEXT' });
	const { left, right } = bouts()[0]!;
	hear('fencers', { right: { fencer: left }, left: { fencer: right }, ts: 4000 });
	hear('clock', { time_ms: 0, running: false, ts: 8000 });
	hear('fencers', { right: { fencer: right }, left: { fencer: left }, ts: 3000 });
	score(15, 7);
	const end = hear('control', { command: 'END' });
	assert.equal(command(end), 'ACK');
	for (const [key, value] of end.record) desk.write(key, value);
	assert.equal(bouts()[0]!.winner, 'left');
});

test('late Waiting cannot load a bout during fencing, but a fresh Waiting can', () => {
	const { hear } = deSession();
	hear('connection', { online: true });
	hear('state', { state: 'F', ts: 2000 });
	hear('state', { state: 'W', ts: 1000 });
	const next = () =>
		hear('control', { command: 'NEXT' }).publish.some((p) => p.topic.endsWith('/software/match'));
	assert.equal(next(), false);
	hear('state', { state: 'W', ts: 3000 });
	assert.equal(next(), true);
});

test('malformed corrections invalidate the previous result until a complete score arrives', () => {
	const { hear, score, command } = deSession();
	hear('connection', { online: true });
	hear('control', { command: 'NEXT' });
	for (const value of [-1, 1.5, '2', null, undefined]) {
		score(15, 4);
		hear('score', { right: { score: 15 }, left: { score: value } });
		const end = hear('control', { command: 'END' });
		assert.equal(command(end), 'NAK');
		assert.deepEqual(end.record, []);
	}
	score(0, 15);
	assert.equal(command(hear('control', { command: 'END' })), 'ACK');
});
