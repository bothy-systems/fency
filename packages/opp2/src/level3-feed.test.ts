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
