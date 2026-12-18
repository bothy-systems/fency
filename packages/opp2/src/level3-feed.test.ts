// Unit tests for Level3LiveFeed (§4.3, §18-§20 browser/Node Level 3 + Level 2 join engine).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Level3Publisher, fencySoftware, type Level3TournamentSnapshot } from './level3.ts';
import {
	Level3LiveFeed,
	formatInterpolatedClock,
	isValidWsBrokerUrl,
	joinMatchWithLivePiste,
	normalizePrefix,
	sanitizeHttpUrl,
	telemetryToLivePiste
} from './level3-feed.ts';
import { OPP2_PROTOCOL, OPP2_VERSION, parseAnyLevel2Topic } from './opp2.ts';
import type { WebSocketLike } from './mqtt-ws.ts';

const noopListener: WebSocketLike['addEventListener'] = () => {};

function fakeSocketFactory(): {
	create: (url: string, protocol: string) => WebSocketLike;
	sent: (ArrayBuffer | Uint8Array)[];
} {
	const sent: (ArrayBuffer | Uint8Array)[] = [];
	const create = (): WebSocketLike => ({
		readyState: 1,
		binaryType: 'arraybuffer',
		send(data: ArrayBuffer | Uint8Array) {
			sent.push(data);
		},
		close() {},
		addEventListener: noopListener
	});
	return { create, sent };
}

function sampleSnapshot(matchStatus: 'P' | 'R' | 'F'): Level3TournamentSnapshot {
	return {
		meta: {
			tournament_id: 'paris2026',
			name: 'Paris World Cup 2026',
			venue: 'Stade Pierre de Coubertin',
			nation: 'FRA',
			start_date: '2026-01-16',
			year: 2026,
			software: fencySoftware('0.2.0')
		},
		pistes: ['1', '4', 'Podium'],
		officials: [],
		referees: [{ id: 'ref-1', name: 'J. Smith', nation: 'GBR', role: 'P' }],
		competitions: [
			{
				meta: {
					competition_id: 'sme',
					tournament_id: 'paris2026',
					weapon: 'E',
					type: 'I',
					sex: 'M',
					title: "Senior Men's Epee",
					status: matchStatus
				},
				roster: {
					athletes: [
						{ id: 'ath-1', name: 'Dupont', first_name: 'Francois', nation: 'FRA' },
						{ id: 'ath-2', name: 'Rossi', first_name: 'Marco', nation: 'ITA' }
					]
				},
				phases: [
					{
						meta: {
							phase_id: 'p1',
							competition_id: 'sme',
							phase_type: 'pool',
							title: 'Pools',
							status: matchStatus
						}
					}
				]
			}
		],
		matches: [
			{
				match_id: 'sme-p1-pool-1-1',
				competition_id: 'sme',
				phase_id: 'p1',
				phase_type: 'pool',
				pool_id: '1',
				piste: '4',
				referee_id: 'ref-1',
				status: matchStatus,
				athlete_left_id: 'ath-1',
				athlete_right_id: 'ath-2',
				score_left: matchStatus === 'F' ? 5 : null,
				score_right: matchStatus === 'F' ? 3 : null,
				winner_id: matchStatus === 'F' ? 'ath-1' : null
			}
		]
	};
}

test('parseAnyLevel2Topic handles both local and §20 cloud-bridged Level 2 topics', () => {
	assert.deepEqual(parseAnyLevel2Topic('openpiste/4/apparatus/score'), {
		piste: '4',
		publisher: 'apparatus',
		type: 'score'
	});
	assert.deepEqual(parseAnyLevel2Topic('openpiste/FRA/2026/01/16/paris2026/4/apparatus/score'), {
		piste: '4',
		publisher: 'apparatus',
		type: 'score',
		cloud: {
			country: 'FRA',
			startDate: '2026-01-16',
			tournamentId: 'paris2026'
		}
	});
	assert.equal(parseAnyLevel2Topic('openpiste/paris2026/meta'), null);
	assert.equal(parseAnyLevel2Topic('openpiste/FR/2026/01/16/paris2026/4/apparatus/score'), null);
});

test('Level3LiveFeed dynamically subscribes/unsubscribes Level 2 pistes and joins swapped sides', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		createSocket: fake.create
	});
	const pub = new Level3Publisher();

	// 1. Pending match -> no Level 2 piste subscriptions yet.
	for (const msg of pub.publish(sampleSnapshot('P'), 1000)) {
		feed.ingestMessage(msg.topic, msg.payload, 1000);
	}
	assert.equal(feed.getSubscribedPistes().length, 0);

	// 2. Match starts running -> subscribes to openpiste/4/* automatically (§19).
	for (const msg of pub.publish(sampleSnapshot('R'), 2000)) {
		feed.ingestMessage(msg.topic, msg.payload, 2000);
	}
	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/4']);

	// 3. Apparatus publishes swapped fencers (ath-2 on physical left/red, ath-1 on right/green) + live score 4-2 + running clock.
	feed.ingestMessage(
		'openpiste/4/software/fencers',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 1,
			left: { fencer: { id: 'ath-2', name: 'M. Rossi', nation: 'ITA' } },
			right: { fencer: { id: 'ath-1', name: 'F. Dupont', nation: 'FRA' } }
		}),
		2500
	);
	feed.ingestMessage(
		'openpiste/4/apparatus/score',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 2,
			left: { score: 2, yellow_card: true, red_cards: 0, black_card: false },
			right: { score: 4, yellow_card: false, red_cards: 1, black_card: false },
			priority: 'R'
		}),
		2500
	);
	feed.ingestMessage(
		'openpiste/4/apparatus/lights',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 3,
			left: { red: false, white: true },
			right: { green: true, white: false }
		}),
		2500
	);
	feed.ingestMessage(
		'openpiste/4/apparatus/clock',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 4,
			running: true,
			time_ms: 125_000,
			time: '2:05'
		}),
		2500
	);

	const tournament = feed.getSelectedTournament()!;
	const match = tournament.matches.get('sme-p1-pool-1-1')!;
	const joined = joinMatchWithLivePiste(
		match,
		tournament,
		feed.getPisteTelemetry('4', tournament.cloud),
		4500 // 2 seconds later
	);

	assert.equal(joined.live, true);
	assert.equal(joined.refereeName, 'J. Smith');
	// Level 3 left athlete (ath-1) is on physical right -> scoreLeft is 4, scoreRight (ath-2) is 2!
	assert.equal(joined.scoreLeft, 4);
	assert.equal(joined.scoreRight, 2);
	// Physical PisteStrip sides match the apparatus red (left) / green (right) lamps.
	assert.equal(joined.piste.left.name, 'M. Rossi');
	assert.equal(joined.piste.left.score, '2');
	assert.equal(joined.piste.left.white, true);
	assert.equal(joined.piste.right.name, 'F. Dupont');
	assert.equal(joined.piste.right.score, '4');
	assert.equal(joined.piste.right.light, true);
	assert.equal(joined.piste.priority, 'R');
	// Clock interpolated 2s forward from 2:05 -> 2:03.
	assert.equal(joined.clockText, '2:03');
	assert.equal(joined.clockRunning, true);

	// 4. Match finishes -> Level 2 piste subscription is cleaned up.
	for (const msg of pub.publish(sampleSnapshot('F'), 6000)) {
		feed.ingestMessage(msg.topic, msg.payload, 6000);
	}
	assert.equal(feed.getSubscribedPistes().length, 0);
});

test('Level3LiveFeed supports §20 cloud-bridged tournament and Level 2 topics', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'wss://broker.federation.example/mqtt',
		createSocket: fake.create
	});
	const pub = new Level3Publisher();
	const cloudPrefix = 'openpiste/FRA/2026/01/16';

	for (const msg of pub.publish(sampleSnapshot('R'), 1000)) {
		const bridgedTopic = msg.topic.replace(/^openpiste\//, `${cloudPrefix}/`);
		feed.ingestMessage(bridgedTopic, msg.payload, 1000);
	}

	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/FRA/2026/01/16/paris2026/4']);

	feed.ingestMessage(
		'openpiste/FRA/2026/01/16/paris2026/4/apparatus/score',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 1,
			left: { score: 3, yellow_card: false, red_cards: 0, black_card: false },
			right: { score: 1, yellow_card: false, red_cards: 0, black_card: false },
			priority: 'N'
		}),
		1500
	);

	const tournament = feed.getSelectedTournament()!;
	assert.equal(tournament.cloud?.country, 'FRA');
	const tele = feed.getPisteTelemetry('4', tournament.cloud);
	assert.ok(tele);
	assert.equal(tele.score?.left.score, 3);
	const standalone = telemetryToLivePiste(tele, 1500);
	assert.equal(standalone.left.score, '3');
	assert.equal(standalone.right.score, '1');
});

test('URL validators and clock interpolation enforce safety and FIE m.51.8 formatting', () => {
	assert.equal(sanitizeHttpUrl('https://fency.events'), 'https://fency.events/');
	assert.equal(sanitizeHttpUrl('http://localhost:8080/live'), 'http://localhost:8080/live');
	assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
	assert.equal(sanitizeHttpUrl('data:text/html,hi'), null);

	assert.equal(isValidWsBrokerUrl('ws://openpiste.local:9001'), true);
	assert.equal(isValidWsBrokerUrl('wss://broker.example.org/mqtt'), true);
	assert.equal(isValidWsBrokerUrl('https://broker.example.org'), false);
	assert.equal(isValidWsBrokerUrl('not-a-url'), false);

	assert.equal(normalizePrefix('paris2026'), 'openpiste/paris2026');
	assert.equal(
		normalizePrefix('/openpiste/FRA/2026/01/16/paris2026/#'),
		'openpiste/FRA/2026/01/16/paris2026'
	);
	assert.equal(normalizePrefix('openpiste/+/meta'), '');

	assert.equal(
		formatInterpolatedClock({ running: true, time_ms: 9_500, time: '0:09.50' }, 1000, 1400),
		'0:09.10'
	);
	assert.equal(
		formatInterpolatedClock({ running: true, time_ms: 1_000, time: '0:01.00' }, 1000, 5000),
		'0:00.00'
	);
	assert.equal(
		formatInterpolatedClock({ running: false, time_ms: 120_000, time: '2:00' }, 1000, 9000),
		'2:00'
	);
});
