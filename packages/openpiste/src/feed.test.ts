// Unit tests for Level3LiveFeed (§4.3, §18-§20 browser/Node Level 3 + Level 2 join engine).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Level3Publisher, fencySoftware, type Level3TournamentSnapshot } from './level3.ts';
import {
	Level3LiveFeed,
	buildRefereeIndex,
	buildRosterIndex,
	formatInterpolatedClock,
	isValidWsBrokerUrl,
	joinMatchWithLivePiste,
	normalizePrefix,
	parsePrefixInput,
	sanitizeHttpUrl,
	stripBrokerUrlQuery,
	telemetryToLivePiste
} from './feed.ts';
import { OPP2_PROTOCOL, OPP2_VERSION, parseAnyLevel2Topic } from './level2.ts';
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
						{ id: 'ath-2', name: 'Rossi', first_name: 'Marco', nation: 'ITA' },
						{ id: 'ath-3', name: 'Sato', first_name: 'Kenji', nation: 'JPN' },
						{ id: 'ath-4', name: 'Smith', first_name: 'Alex', nation: 'GBR' }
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

test('parseAnyLevel2Topic validates local & §20 cloud topics, real calendar dates, and rejects wildcards/_provision', () => {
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
	assert.deepEqual(
		parseAnyLevel2Topic('openpiste/FRA/2026/01/16/paris2026/4/x_acme_cfg/net/wifi'),
		{
			piste: '4',
			publisher: 'x_acme_cfg',
			type: 'net/wifi',
			cloud: {
				country: 'FRA',
				startDate: '2026-01-16',
				tournamentId: 'paris2026'
			}
		}
	);
	assert.equal(parseAnyLevel2Topic('openpiste/paris2026/meta'), null);
	assert.equal(parseAnyLevel2Topic('openpiste/FR/2026/01/16/paris2026/4/apparatus/score'), null);
	assert.equal(parseAnyLevel2Topic('openpiste/FRA/2026/02/30/paris2026/4/apparatus/score'), null);
	assert.equal(parseAnyLevel2Topic('openpiste/FRA/2026/01/16/_provision/4/apparatus/score'), null);
	assert.equal(parseAnyLevel2Topic('openpiste/#/apparatus/score'), null);
});

test('Level3LiveFeed dynamically subscribes/unsubscribes, uses apparatus/fencers for side swaps, and isolates cross-bout telemetry', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		createSocket: fake.create
	});
	const pub = new Level3Publisher();

	// 1. Pending match -> no Level 2 piste subscriptions yet.
	for (const msg of pub.publish(sampleSnapshot('P'), 1000)) {
		feed.ingestMessage(msg.topic, msg.payload, 1000, true);
	}
	assert.equal(feed.getSubscribedPistes().length, 0);

	// 2. Match starts running -> subscribes to openpiste/4/* automatically (§19).
	for (const msg of pub.publish(sampleSnapshot('R'), 2000)) {
		feed.ingestMessage(msg.topic, msg.payload, 2000, true);
	}
	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/4']);

	// 3. Retained apparatus/fencers reports swapped physical sides + common.referee + live score & clock.
	feed.ingestMessage(
		'openpiste/4/apparatus/fencers',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 1,
			common: { referee: { id: 'ref-1', name: 'J. Smith', nation: 'GBR' } },
			left: { fencer: { id: 'ath-2', name: 'M. Rossi', nation: 'ITA' } },
			right: { fencer: { id: 'ath-1', name: 'F. Dupont', nation: 'FRA' } }
		}),
		2500,
		true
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
	const comp = tournament.competitions.get('sme')!;
	const match = tournament.matches.get('sme-p1-pool-1-1')!;
	const joined = joinMatchWithLivePiste(
		match,
		tournament,
		feed.getPisteTelemetry('4', tournament.cloud),
		4500,
		{ roster: buildRosterIndex(comp), referees: buildRefereeIndex(tournament) }
	);

	assert.equal(joined.live, true);
	assert.equal(joined.refereeName, 'J. Smith');
	assert.equal(joined.scoreLeft, 4);
	assert.equal(joined.scoreRight, 2);
	assert.equal(joined.piste.left.name, 'M. Rossi');
	assert.equal(joined.piste.left.score, '2');
	assert.equal(joined.piste.left.white, true);
	assert.equal(joined.piste.right.name, 'F. Dupont');
	assert.equal(joined.piste.right.score, '4');
	assert.equal(joined.piste.right.light, true);
	assert.equal(joined.piste.priority, 'R');
	assert.equal(joined.clockText, '2:03');
	assert.equal(joined.clockRunning, true);

	// 4. Cross-bout isolation: a different bout on piste 4 must NOT inherit ath-1/ath-2 telemetry!
	const otherBout = {
		...match,
		match_id: 'sme-p1-pool-1-2',
		athlete_left_id: 'ath-3',
		athlete_right_id: 'ath-4'
	};
	const otherJoined = joinMatchWithLivePiste(
		otherBout,
		tournament,
		feed.getPisteTelemetry('4', tournament.cloud),
		4500
	);
	assert.equal(otherJoined.live, false);
	assert.equal(otherJoined.scoreLeft, null);
	assert.equal(otherJoined.piste.left.name, 'K. Sato');

	// A single ID still constrains the physical side, or rules the match out.
	const telemetry = feed.getPisteTelemetry('4', tournament.cloud)!;
	for (const id of ['ath-2', 'ath-3']) {
		const partial = joinMatchWithLivePiste(
			match,
			tournament,
			{
				...telemetry,
				apparatusFencers: {
					left: { id, name: 'M. Rossi', nation: 'ITA' },
					right: { id: '', name: '', nation: '' }
				}
			},
			4500
		);
		assert.equal(partial.live, id === 'ath-2');
		assert.equal(partial.scoreLeft, id === 'ath-2' ? 4 : (match.score_left ?? null));
	}

	// 5. Retained LWT online: false is NOT overridden by a subsequent retained score packet.
	feed.ingestMessage(
		'openpiste/4/apparatus/connection',
		JSON.stringify({ online: false }),
		5000,
		true
	);
	feed.ingestMessage(
		'openpiste/4/apparatus/score',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 5,
			left: { score: 2 },
			right: { score: 4 },
			priority: 'N'
		}),
		5100,
		true
	);
	assert.equal(feed.getPisteTelemetry('4')?.online, false);

	// Empty retained payload clears score field cleanly.
	feed.ingestMessage('openpiste/4/apparatus/score', '', 5200, true);
	assert.equal(feed.getPisteTelemetry('4')?.score, undefined);

	// 6. Match finishes -> Level 2 piste subscription and cached pisteState are cleaned up.
	for (const msg of pub.publish(sampleSnapshot('F'), 6000)) {
		feed.ingestMessage(msg.topic, msg.payload, 6000, true);
	}
	assert.equal(feed.getSubscribedPistes().length, 0);
	assert.equal(feed.getPisteTelemetry('4'), undefined);
});

test('Level3LiveFeed detects team side swaps via member-to-team resolution and isolates cloud vs local namespaces', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'wss://broker.federation.example/mqtt',
		createSocket: fake.create
	});
	const pub = new Level3Publisher();
	const teamSnap: Level3TournamentSnapshot = {
		meta: {
			tournament_id: 'paris2026',
			name: 'Paris Team Cup',
			year: 2026,
			nation: 'FRA'
		},
		pistes: ['4'],
		officials: [],
		referees: [],
		competitions: [
			{
				meta: {
					competition_id: 'team-e',
					tournament_id: 'paris2026',
					weapon: 'E',
					type: 'T',
					title: 'Men Team Epee',
					status: 'R'
				},
				roster: {
					teams: [
						{
							id: 'team-fra',
							name: 'FRANCE',
							nation: 'FRA',
							members: [{ id: 'mem-fra-1', name: 'Dupont', first_name: 'Francois' }]
						},
						{
							id: 'team-ita',
							name: 'ITALY',
							nation: 'ITA',
							members: [{ id: 'mem-ita-1', name: 'Rossi', first_name: 'Marco' }]
						}
					]
				},
				phases: []
			}
		],
		matches: [
			{
				match_id: 'team-final-1',
				competition_id: 'team-e',
				phase_id: 'final',
				phase_type: 'DE',
				piste: '4',
				status: 'R',
				athlete_left_id: 'team-fra',
				athlete_right_id: 'team-ita',
				round: 2,
				score_left: 5,
				score_right: 3,
				winner_id: null
			}
		]
	};

	const cloudPrefix = 'openpiste/FRA/2026/01/16';
	for (const msg of pub.publish(teamSnap, 1000)) {
		feed.ingestMessage(
			msg.topic.replace(/^openpiste\//, `${cloudPrefix}/`),
			msg.payload,
			1000,
			true
		);
	}
	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/FRA/2026/01/16/paris2026/4']);

	// Local piste 4 telemetry MUST NOT leak into the cloud tournament!
	feed.ingestMessage(
		'openpiste/4/apparatus/score',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 1,
			left: { score: 99 },
			right: { score: 88 },
			priority: 'N'
		}),
		1200
	);
	const tournament = feed.getSelectedTournament()!;
	assert.equal(feed.getPisteTelemetry('4', tournament.cloud), undefined);

	// Cloud piste 4 reports swapped team fencers (ITA on physical left, FRA on physical right).
	feed.ingestMessage(
		'openpiste/FRA/2026/01/16/paris2026/4/apparatus/fencers',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 1,
			left: {
				fencer: { id: 'mem-ita-1', name: 'M. Rossi', nation: 'ITA' },
				team: { name: 'ITALY' }
			},
			right: {
				fencer: { id: 'mem-fra-1', name: 'F. Dupont', nation: 'FRA' },
				team: { name: 'FRANCE' }
			}
		}),
		1500
	);
	feed.ingestMessage(
		'openpiste/FRA/2026/01/16/paris2026/4/apparatus/score',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 2,
			left: { score: 6 },
			right: { score: 10 },
			priority: 'N'
		}),
		1500
	);

	const match = tournament.matches.get('team-final-1')!;
	const joined = joinMatchWithLivePiste(
		match,
		tournament,
		feed.getPisteTelemetry('4', tournament.cloud),
		1500
	);
	assert.equal(joined.live, true);
	// team-fra (athlete_left_id) is on physical right -> scoreLeft is 10, scoreRight (team-ita) is 6!
	assert.equal(joined.scoreLeft, 10);
	assert.equal(joined.scoreRight, 6);
	assert.equal(joined.piste.team?.leftTeam, 'ITALY');
	assert.equal(joined.piste.team?.rightTeam, 'FRANCE');

	const standalone = telemetryToLivePiste(feed.getPisteTelemetry('4', tournament.cloud)!, 1500);
	assert.equal(standalone.left.score, '6');
	assert.equal(standalone.right.score, '10');
});

test('URL, prefix, piste-injection, and clock validators enforce security & protocol invariants', () => {
	assert.equal(sanitizeHttpUrl('https://fency.events'), 'https://fency.events/');
	assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
	assert.equal(sanitizeHttpUrl('data:text/html,hi'), null);

	assert.equal(isValidWsBrokerUrl('ws://openpiste.local:9001'), true);
	assert.equal(isValidWsBrokerUrl('wss://broker.example.org/mqtt'), true);
	assert.equal(isValidWsBrokerUrl('ws://user:secret@openpiste.local:9001'), false);
	assert.equal(isValidWsBrokerUrl('https://broker.example.org'), false);
	assert.equal(
		stripBrokerUrlQuery('wss://broker.example.org/mqtt?token=abc#frag'),
		'wss://broker.example.org/mqtt'
	);

	assert.equal(normalizePrefix('paris2026'), 'openpiste/paris2026');
	assert.equal(
		normalizePrefix('/openpiste/FRA/2026/01/16/paris2026/#'),
		'openpiste/FRA/2026/01/16/paris2026'
	);
	assert.equal(parsePrefixInput('openpiste'), null);
	assert.equal(parsePrefixInput('/openpiste/#'), null);
	assert.equal(parsePrefixInput('openpiste/+/meta'), null);
	assert.equal(parsePrefixInput('FRA/2026/02/30/paris2026'), null);
	assert.equal(parsePrefixInput('a/b/c'), null);

	// Malicious pinnedPiste (#, +, NUL, _provision) must never throw or subscribe.
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		pinnedPiste: '#\0',
		createSocket: fake.create
	});
	feed.connect();
	feed.setPinnedPiste('_provision');
	feed.setPinnedPiste('a/b');
	assert.equal(feed.getSubscribedPistes().length, 0);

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

test('Level3LiveFeed tournament switch A -> B -> A accepts re-delivered retained detail topics with same seq', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		createSocket: fake.create
	});
	const pubA = new Level3Publisher();
	const pubB = new Level3Publisher();

	const snapA = sampleSnapshot('R');
	const snapB: Level3TournamentSnapshot = {
		...sampleSnapshot('P'),
		meta: {
			tournament_id: 'london2026',
			name: 'London Grand Prix 2026',
			year: 2026,
			nation: 'GBR'
		},
		pistes: ['2'],
		competitions: [
			{
				meta: {
					competition_id: 'swf',
					tournament_id: 'london2026',
					weapon: 'F',
					type: 'I',
					title: "Senior Women's Foil",
					status: 'P'
				},
				roster: { athletes: [] },
				phases: []
			}
		],
		matches: []
	};

	const msgsA = pubA.publish(snapA, 1000);
	const msgsB = pubB.publish(snapB, 1000);

	for (const msg of msgsA) feed.ingestMessage(msg.topic, msg.payload, 1000, true);
	for (const msg of msgsB) {
		if (msg.topic.endsWith('/meta')) feed.ingestMessage(msg.topic, msg.payload, 1000, true);
	}
	assert.equal(feed.getSelectedTournamentKey(), 'paris2026');
	assert.equal(feed.getSelectedTournament()?.competitions.size, 1);
	assert.equal(feed.getSelectedTournament()?.matches.size, 1);

	// Switch A -> B: A's detail cache and detail topicSeq watermarks are cleared while meta remains.
	feed.setTournament('london2026');
	for (const msg of msgsB) feed.ingestMessage(msg.topic, msg.payload, 2000, true);
	assert.equal(feed.getSelectedTournamentKey(), 'london2026');
	assert.equal(feed.getSelectedTournament()?.competitions.size, 1);

	// Switch B -> A and replay the exact same retained messages (identical seq numbers) from the broker.
	feed.setTournament('paris2026');
	for (const msg of msgsA) feed.ingestMessage(msg.topic, msg.payload, 3000, true);
	const restoredA = feed.getSelectedTournament();
	assert.equal(restoredA?.tournamentId, 'paris2026');
	assert.equal(restoredA?.competitions.size, 1);
	assert.equal(restoredA?.matches.size, 1);
	assert.deepEqual(restoredA?.pistes, ['1', '4', 'Podium']);
	assert.equal(restoredA?.referees.length, 1);
	feed.close();
});

test('Level3LiveFeed preserves selected tournament and Level 2 pistes across reconnect and falls back after settle', async () => {
	type Listener = (ev: { data: unknown }) => void;
	const sockets: {
		emit: (type: string, ev?: { data: unknown }) => void;
	}[] = [];

	const createInteractiveSocket = (): WebSocketLike => {
		const listeners = new Map<string, Listener[]>();
		const handle = {
			emit(type: string, ev: { data: unknown } = { data: undefined }) {
				for (const fn of listeners.get(type) ?? []) fn(ev);
			}
		};
		sockets.push(handle);
		const addEventListener: WebSocketLike['addEventListener'] = (
			type: string,
			fn: (ev: { data: unknown }) => void
		) => {
			const list = listeners.get(type) ?? [];
			list.push(fn);
			listeners.set(type, list);
		};
		return {
			readyState: 1,
			binaryType: 'arraybuffer',
			send() {},
			close() {},
			addEventListener
		};
	};

	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		reconnectSettleMs: 30,
		createSocket: createInteractiveSocket
	});

	const pubA = new Level3Publisher();
	const pubB = new Level3Publisher();
	const msgsA = pubA.publish(sampleSnapshot('P'), 1000);
	const msgsB = pubB.publish(
		{
			...sampleSnapshot('R'),
			meta: {
				tournament_id: 'london2026',
				name: 'London Cup',
				year: 2026,
				nation: 'GBR'
			},
			competitions: [
				{
					...sampleSnapshot('R').competitions[0]!,
					meta: {
						...sampleSnapshot('R').competitions[0]!.meta,
						tournament_id: 'london2026'
					}
				}
			]
		},
		1000
	);

	// Initial connection & CONNACK.
	feed.connect();
	const connack = new Uint8Array([0x20, 0x02, 0x00, 0x00]).buffer;
	sockets[0]!.emit('open');
	sockets[0]!.emit('message', { data: connack });

	for (const msg of msgsA) {
		if (msg.topic.endsWith('/meta')) feed.ingestMessage(msg.topic, msg.payload, 1000, true);
	}
	for (const msg of msgsB) {
		if (msg.topic.endsWith('/meta')) feed.ingestMessage(msg.topic, msg.payload, 1000, true);
	}
	feed.setTournament('london2026');
	for (const msg of msgsB) feed.ingestMessage(msg.topic, msg.payload, 1000, true);
	assert.equal(feed.getSelectedTournamentKey(), 'london2026');
	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/4']);

	// Drop and reconnect immediately.
	sockets[0]!.emit('close');
	feed.connect();
	sockets[1]!.emit('open');
	sockets[1]!.emit('message', { data: connack });

	// Retained burst delivers tourA meta BEFORE tourB -> must NOT hijack selection or drop piste 4.
	const metaA = msgsA.find((m) => m.topic.endsWith('/meta'))!;
	feed.ingestMessage(metaA.topic, metaA.payload, 2000, true);
	assert.equal(feed.getSelectedTournamentKey(), 'london2026');
	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/4']);

	// Now tourB's retained messages arrive before settle expires.
	for (const msg of msgsB) feed.ingestMessage(msg.topic, msg.payload, 2010, true);
	assert.equal(feed.getSelectedTournamentKey(), 'london2026');
	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/4']);

	// Second reconnect where london2026 no longer exists on broker -> falls back to paris2026 after settle.
	sockets[1]!.emit('close');
	feed.connect();
	sockets[2]!.emit('open');
	sockets[2]!.emit('message', { data: connack });
	feed.ingestMessage(metaA.topic, metaA.payload, 3000, true);
	assert.equal(feed.getSelectedTournamentKey(), 'london2026');

	await new Promise((resolve) => setTimeout(resolve, 60));
	assert.equal(feed.getSelectedTournamentKey(), 'paris2026');
	assert.deepEqual(feed.getSubscribedPistes(), []);
	feed.close();
});

test('joinMatchWithLivePiste rejects all stale team/referee/context/weapon telemetry when useLive is false', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		createSocket: fake.create
	});
	const pub = new Level3Publisher();
	const snap: Level3TournamentSnapshot = {
		meta: { tournament_id: 'cup', name: 'Cup', year: 2026 },
		pistes: ['4'],
		officials: [],
		referees: [],
		competitions: [
			{
				meta: {
					competition_id: 'team-x',
					tournament_id: 'cup',
					weapon: 'E',
					type: 'T',
					title: 'Team Event',
					status: 'R'
				},
				roster: {
					teams: [
						{ id: 'team-fra', name: 'FRANCE', nation: 'FRA', members: [] },
						{ id: 'team-ita', name: 'ITALY', nation: 'ITA', members: [] }
					]
				},
				phases: []
			}
		],
		matches: [
			{
				match_id: 'tm-1',
				competition_id: 'team-x',
				phase_id: 'de',
				phase_type: 'DE',
				piste: '4',
				status: 'R',
				athlete_left_id: 'team-fra',
				athlete_right_id: 'team-ita',
				round: 2,
				score_left: 8,
				score_right: 6,
				winner_id: null
			}
		]
	};
	for (const msg of pub.publish(snap, 1000)) feed.ingestMessage(msg.topic, msg.payload, 1000, true);

	// Stale telemetry from a completely different team bout on piste 4.
	feed.ingestMessage(
		'openpiste/4/apparatus/fencers',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 1,
			common: { referee: { id: 'ref-wrong', name: 'Wrong Ref' } },
			left: { fencer: { id: 'esp-1', name: 'Garcia' }, team: { name: 'SPAIN' } },
			right: { fencer: { id: 'ger-1', name: 'Weber' }, team: { name: 'GERMANY' } }
		}),
		1200
	);
	feed.ingestMessage(
		'openpiste/4/software/match',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 2,
			weapon: 'S',
			slot_label: 'Wrong Slot',
			round: 7,
			total_rounds: 9,
			target: 35
		}),
		1200
	);

	const tournament = feed.getSelectedTournament()!;
	const match = tournament.matches.get('tm-1')!;
	const tel = feed.getPisteTelemetry('4');
	const joined = joinMatchWithLivePiste(match, tournament, tel, 1500);
	assert.equal(joined.live, false);
	assert.equal(joined.refereeName, null);
	assert.equal(joined.piste.context, '');
	assert.equal(joined.piste.weapon, 'E');
	assert.equal(joined.piste.team?.leftTeam, 'FRANCE');
	assert.equal(joined.piste.team?.rightTeam, 'ITALY');
	assert.equal(joined.piste.team?.leg, 2);
	assert.equal(joined.piste.team?.target, 10);

	// When competition meta has not arrived yet, stale telemetry weapon must not leak either.
	const unknownCompMatch = { ...match, competition_id: 'unknown-comp' };
	const joinedNoComp = joinMatchWithLivePiste(unknownCompMatch, tournament, tel, 1500);
	assert.equal(joinedNoComp.live, false);
	assert.equal(joinedNoComp.piste.weapon, '');
	feed.close();
});

test('software/fencers bout transition clears stale apparatusFencers and score even when joining mid-bout', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		createSocket: fake.create
	});

	// Join mid-bout: only apparatus/fencers + apparatus/score arrived (no prior software/fencers).
	feed.ingestMessage(
		'openpiste/4/apparatus/fencers',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 1,
			left: { fencer: { id: 'ath-1', name: 'Dupont' } },
			right: { fencer: { id: 'ath-2', name: 'Rossi' } }
		}),
		1000,
		true
	);
	feed.ingestMessage(
		'openpiste/4/apparatus/score',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 2,
			left: { score: 7 },
			right: { score: 5 },
			priority: 'N'
		}),
		1000,
		true
	);
	assert.equal(feed.getPisteTelemetry('4')?.apparatusFencers?.left?.id, 'ath-1');
	assert.equal(feed.getPisteTelemetry('4')?.score?.left.score, 7);

	// New bout starts via software/fencers with different fencers -> clears stale apparatusFencers & score.
	feed.ingestMessage(
		'openpiste/4/software/fencers',
		JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq: 3,
			left: { fencer: { id: 'ath-3', name: 'Sato' } },
			right: { fencer: { id: 'ath-4', name: 'Smith' } }
		}),
		2000
	);
	const tel = feed.getPisteTelemetry('4')!;
	assert.equal(tel.apparatusFencers, undefined);
	assert.equal(tel.score, undefined);
	assert.equal(tel.fencers?.left?.id, 'ath-3');
	feed.close();
});

test('H1: Level3LiveFeed subscribes to identity topics and discovers tournaments from §31.5 identity before meta arrives', () => {
	type Listener = (ev: { data: unknown }) => void;
	const sentBytes: Uint8Array[] = [];
	const listeners = new Map<string, Listener[]>();
	const createSocket = (): WebSocketLike => ({
		readyState: 1,
		binaryType: 'arraybuffer',
		send(data: ArrayBuffer | Uint8Array) {
			sentBytes.push(data instanceof Uint8Array ? data : new Uint8Array(data));
		},
		close() {},
		addEventListener(type, fn) {
			const list = listeners.get(type) ?? [];
			list.push(fn);
			listeners.set(type, list);
		}
	});
	const emit = (type: string, data?: unknown) => {
		for (const fn of listeners.get(type) ?? []) fn({ data });
	};

	const feed = new Level3LiveFeed({ url: 'wss://cloud.openpiste.org/mqtt', createSocket });
	feed.connect();
	emit('open');
	emit('message', new Uint8Array([0x20, 0x02, 0x00, 0x00]).buffer);

	const wireText = new TextDecoder().decode(
		new Uint8Array(sentBytes.flatMap((chunk) => [...chunk]))
	);
	assert.ok(wireText.includes('openpiste/+/+/+/+/+/identity'));
	assert.ok(wireText.includes('openpiste/+/+/+/+/+/meta'));

	// Ingest §31.5 identity before any Level 3 meta
	const ok = feed.ingestMessage(
		'openpiste/ITA/2026/06/15/eur-champ-2026/identity',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			tournament: {
				id: 'eur-champ-2026',
				name: 'European Fencing Championships 2026',
				city: 'Genova',
				country: 'ITA',
				start_date: '2026-06-15',
				end_date: '2026-06-22',
				organiser: 'EFC',
				ext_id: 'EFC-2026-007'
			},
			competitions: [
				{ id: 'efj-eq', name: "Junior Men's Épée", weapon: 'E', type: 'I', gender: 'M' }
			]
		}),
		1000,
		true
	);
	assert.equal(ok, true);
	assert.equal(feed.getTournaments().length, 1);
	const selected = feed.getSelectedTournament();
	assert.ok(selected);
	assert.equal(selected.meta?.name, 'European Fencing Championships 2026');
	assert.equal(selected.competitions.get('efj-eq')?.meta?.title, "Junior Men's Épée");

	// Scoped prefix feed subscribes to {prefix}/identity
	const scopedBytes: Uint8Array[] = [];
	const scopedListeners = new Map<string, Listener[]>();
	const scopedFeed = new Level3LiveFeed({
		url: 'wss://cloud.openpiste.org/mqtt',
		prefix: 'ITA/2026/06/15/eur-champ-2026',
		createSocket: () => ({
			readyState: 1,
			binaryType: 'arraybuffer',
			send(data: ArrayBuffer | Uint8Array) {
				scopedBytes.push(data instanceof Uint8Array ? data : new Uint8Array(data));
			},
			close() {},
			addEventListener(type, fn) {
				const list = scopedListeners.get(type) ?? [];
				list.push(fn);
				scopedListeners.set(type, list);
			}
		})
	});
	scopedFeed.connect();
	for (const fn of scopedListeners.get('open') ?? []) fn({ data: undefined });
	for (const fn of scopedListeners.get('message') ?? []) {
		fn({ data: new Uint8Array([0x20, 0x02, 0x00, 0x00]).buffer });
	}
	const scopedText = new TextDecoder().decode(
		new Uint8Array(scopedBytes.flatMap((chunk) => [...chunk]))
	);
	assert.ok(scopedText.includes('openpiste/ITA/2026/06/15/eur-champ-2026/identity'));
	feed.close();
	scopedFeed.close();
});

test('H7 & M2: Level3LiveFeed clamps stale retained cloud clocks and parses §16 periods, apparatus/match clears, and §17 software/record', () => {
	const fake = fakeSocketFactory();
	const feed = new Level3LiveFeed({
		url: 'wss://cloud.openpiste.org/mqtt',
		prefix: 'ITA/2026/06/15/eur-champ-2026',
		createSocket: fake.create
	});
	const cloud = { country: 'ITA', startDate: '2026-06-15', tournamentId: 'eur-champ-2026' };
	const base = 'openpiste/ITA/2026/06/15/eur-champ-2026/17';
	const now = 1_781_517_600_000;

	// H7: Retained cloud clock with missing ts clamps running -> false and sets clockStale = true
	feed.ingestMessage(
		`${base}/apparatus/clock`,
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			running: true,
			time_ms: 120_000,
			time: '2:00'
		}),
		now,
		true
	);
	let tel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(tel.clock?.running, false);
	assert.equal(tel.clockStale, true);
	assert.equal(formatInterpolatedClock(tel.clock, tel.clockReceivedAt, now + 5000), '2:00');

	// H7: Retained cloud clock with ts > 10s old clamps running -> false and sets clockStale = true
	feed.ingestMessage(
		`${base}/apparatus/clock`,
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			ts: now - 15_000,
			running: true,
			time_ms: 95_000,
			time: '1:35'
		}),
		now,
		true
	);
	tel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(tel.clock?.running, false);
	assert.equal(tel.clockStale, true);

	// H7: Fresh cloud clock within 10s keeps running -> true and clears clockStale
	feed.ingestMessage(
		`${base}/apparatus/clock`,
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			ts: now - 2_000,
			running: true,
			time_ms: 90_000,
			time: '1:30'
		}),
		now,
		true
	);
	tel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(tel.clock?.running, true);
	assert.equal(tel.clockStale, false);

	// M2: apparatus/match parses full metadata including periods
	feed.ingestMessage(
		`${base}/apparatus/match`,
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			seq: 46,
			weapon: 'E',
			type: 'I',
			competition: 'efj-eq',
			phase_type: 'DE',
			phase: '3',
			poule: 'A32',
			match: 12,
			round: 2,
			periods: 3
		}),
		now
	);
	tel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(tel.weapon, 'E');
	assert.equal(tel.match?.competition, 'efj-eq');
	assert.equal(tel.match?.phaseType, 'DE');
	assert.equal(tel.match?.phase, '3');
	assert.equal(tel.match?.poule, 'A32');
	assert.equal(tel.match?.match, 12);
	assert.equal(tel.match?.round, 2);
	assert.equal(tel.match?.periods, 3);
	assert.equal(tel.match?.totalRounds, 3);

	// M2: §16 between-bout clear (empty strings & match: 0) clears identifying fields
	feed.ingestMessage(
		`${base}/apparatus/match`,
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			seq: 47,
			weapon: 'E',
			type: 'I',
			competition: '',
			phase_type: 'pool',
			phase: '',
			poule: '',
			match: 0,
			round: 1,
			periods: 1
		}),
		now + 1000
	);
	tel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(tel.match?.competition, undefined);
	assert.equal(tel.match?.phase, undefined);
	assert.equal(tel.match?.poule, undefined);
	assert.equal(tel.match?.match, undefined);
	assert.equal(tel.match?.periods, 1);

	// M2: §17 software/record extracts competition, label, and referee
	feed.ingestMessage(
		`${base}/software/record`,
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			seq: 53,
			slot_id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
			competition: 'efj-eq',
			phase_type: 'pool',
			label: 'Pool A',
			active_bout: 3,
			referee: { id: '132', name: 'J. Smith', nation: 'GBR' },
			bouts: []
		}),
		now + 2000,
		true
	);
	tel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(tel.record?.competition, 'efj-eq');
	assert.equal(tel.record?.label, 'Pool A');
	assert.deepEqual(tel.record?.referee, { id: '132', name: 'J. Smith', nation: 'GBR' });
	assert.equal(tel.match?.slotLabel, 'Pool A');
	assert.equal(tel.match?.competition, 'efj-eq');
	feed.close();
});

const scoreFrame = (seq: number, ts: number, score: number) =>
	JSON.stringify({
		protocol: OPP2_PROTOCOL,
		version: OPP2_VERSION,
		seq,
		ts,
		left: { score },
		right: { score: 0 },
		priority: 'N'
	});

test('live and retained retries preserve a score reduction without blocking other pistes or publishers', () => {
	const feed = new Level3LiveFeed({ url: 'ws://localhost:9001' });
	const topic = 'openpiste/1/apparatus/score';
	const old = scoreFrame(7, 1000, 4);
	feed.ingestMessage(topic, old, 1000);
	feed.ingestMessage(topic, scoreFrame(8, 2000, 2), 2000);
	for (const retained of [false, true]) {
		assert.equal(feed.ingestMessage(topic, old, 3000, retained), false);
		assert.equal(feed.getPisteTelemetry('1')?.score?.left.score, 2);
	}
	assert.equal(feed.ingestMessage('openpiste/2/apparatus/score', old, 4000), true);
	assert.equal(feed.ingestMessage('openpiste/1/software/score', old, 4000), true);
	feed.close();
});

test('late clock retries cannot resume a halt and clock time does not order scores', () => {
	const feed = new Level3LiveFeed({ url: 'ws://localhost:9001' });
	const topic = 'openpiste/1/apparatus/clock';
	const start = JSON.stringify({
		protocol: OPP2_PROTOCOL,
		version: OPP2_VERSION,
		seq: 1,
		ts: 1000,
		running: true,
		time_ms: 5000
	});
	const halt = JSON.stringify({
		protocol: OPP2_PROTOCOL,
		version: OPP2_VERSION,
		seq: 3,
		ts: 3000,
		running: false,
		time_ms: 3000
	});
	feed.ingestMessage(topic, start, 1000);
	feed.ingestMessage(topic, halt, 3000);
	for (const retained of [false, true])
		assert.equal(feed.ingestMessage(topic, start, 3500, retained), false);
	assert.equal(feed.getPisteTelemetry('1')?.clock?.running, false);
	assert.equal(feed.getPisteTelemetry('1')?.clock?.time_ms, 3000);
	assert.equal(
		feed.ingestMessage('openpiste/1/apparatus/score', scoreFrame(2, 2000, 4), 4000),
		true
	);
	assert.equal(feed.getPisteTelemetry('1')?.score?.left.score, 4);
	feed.close();
});
