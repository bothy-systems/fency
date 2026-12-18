// OpenPiste Protocol Level 3 (OPP3) unit & conformance test suite.
// Covers §5 topic layout, §8-§18 all 11 message builders & parsers, §8.1 software provenance,
// §19 cross-layer consistency, §20 federation cloud bridge prefix rewriting, §21 FIE XML 3.3
// enumerations, §22 forward compatibility, incremental Level3Publisher diffing, and Level3Store.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPP2_PROTOCOL, OPP2_VERSION } from './opp2.ts';
import {
	Level3Publisher,
	Level3Store,
	buildCompetitionAthletes,
	buildCompetitionMeta,
	buildMatch,
	buildPhaseMeta,
	buildPhaseRanking,
	buildPhaseTableau,
	buildPoolComposition,
	buildPoolResults,
	buildTournamentMeta,
	buildTournamentOfficials,
	buildTournamentPistes,
	clearRetainedTopic,
	cloudPrefixString,
	fencySoftware,
	fromCloudTopic,
	fromFieLaterality,
	iocNation,
	level3MatchId,
	level3Topics,
	parseLevel3Message,
	parseLevel3Topic,
	slugifyLevel3Id,
	toCloudTopic,
	toFieLaterality,
	toLevel3Domain,
	toLevel3Sex,
	toLevel3Weapon,
	verifyLevel3Consistency,
	type CloudBridgePrefix,
	type Level3TournamentSnapshot
} from './level3.ts';

function sampleSnapshot(): Level3TournamentSnapshot {
	return {
		meta: {
			tournament_id: 'paris2026',
			name: 'Paris World Cup 2026',
			venue: 'Stade Pierre de Coubertin',
			city: 'Paris',
			nation: 'FRA',
			start_date: '2026-01-16',
			end_date: '2026-01-18',
			year: 2026,
			domain: 'I',
			live_url: 'https://fency.events/paris2026',
			video_url: 'https://youtube.com/@fencing',
			software: fencySoftware('1.2.3')
		},
		pistes: ['1', '2', 'blue', 'podium'],
		officials: [{ id: 'off-1', name: 'M. Directoire', nation: 'FRA', role: 'DT' }],
		referees: [
			{ id: 'ref-1', name: 'J. Smith', nation: 'GBR', role: 'P' },
			{ id: 'ref-2', name: 'A. Rossi', nation: 'ITA', role: 'V' }
		],
		competitions: [
			{
				meta: {
					competition_id: 's-m-e-i',
					tournament_id: 'paris2026',
					weapon: 'E',
					type: 'I',
					category: 'S',
					sex: 'M',
					domain: 'I',
					title: 'Senior Men Epee Individual',
					status: 'R',
					software: fencySoftware('1.2.3')
				},
				roster: {
					athletes: [
						{
							id: 'ath-1',
							name: 'DUPONT',
							first_name: 'Francois',
							nation: 'FRA',
							licence: 'FIE1001',
							club: 'CEP',
							laterality: 'R',
							initial_rank: 1,
							final_rank: null,
							status: null
						},
						{
							id: 'ath-2',
							name: 'KOWALSKI',
							first_name: 'Lukasz',
							nation: 'POL',
							laterality: 'L',
							initial_rank: 2
						},
						{
							id: 'ath-3',
							name: 'ROSSI',
							first_name: 'Marco',
							nation: 'ITA',
							initial_rank: 3
						}
					]
				},
				phases: [
					{
						meta: {
							phase_id: 'p1',
							competition_id: 's-m-e-i',
							phase_type: 'pool',
							title: 'Preliminary Pools',
							status: 'R',
							nb_athletes: 3,
							nb_qualifiers: 2
						},
						pools: [
							{
								composition: {
									pool_id: '1',
									phase_id: 'p1',
									competition_id: 's-m-e-i',
									piste: '1',
									scheduled: '2026-01-16T09:00:00Z',
									status: 'R',
									athletes: ['ath-1', 'ath-2', 'ath-3']
								},
								results: {
									pool_id: '1',
									phase_id: 'p1',
									competition_id: 's-m-e-i',
									status: 'R',
									results: [
										{
											athlete_id: 'ath-1',
											rank: 1,
											victories: 1,
											touches_scored: 5,
											touches_received: 3,
											status: 'Q'
										},
										{
											athlete_id: 'ath-2',
											rank: 2,
											victories: 0,
											touches_scored: 3,
											touches_received: 5,
											status: null
										}
									]
								}
							}
						],
						ranking: {
							phase_id: 'p1',
							competition_id: 's-m-e-i',
							status: 'R',
							ranking: [
								{ rank: 1, athlete_id: 'ath-1', status: 'Q' },
								{ rank: 2, athlete_id: 'ath-2', status: null }
							]
						}
					},
					{
						meta: {
							phase_id: 't2',
							competition_id: 's-m-e-i',
							phase_type: 'DE',
							title: 'Final',
							status: 'P',
							nb_athletes: 2,
							nb_qualifiers: 1
						},
						tableau: {
							phase_id: 't2',
							competition_id: 's-m-e-i',
							size: 2,
							title: 'Final',
							status: 'P',
							matches: [
								{
									match_id: 's-m-e-i-t2-t2-1',
									position: 1,
									athlete_left_id: 'ath-1',
									athlete_right_id: 'ath-2',
									score_left: null,
									score_right: null,
									status: 'P',
									winner_id: null
								}
							]
						}
					}
				]
			}
		],
		matches: [
			{
				match_id: 's-m-e-i-p1-p1-1',
				competition_id: 's-m-e-i',
				phase_id: 'p1',
				phase_type: 'pool',
				pool_id: '1',
				piste: '1',
				referee_id: 'ref-1',
				scheduled: '2026-01-16T09:05:00Z',
				status: 'F',
				athlete_left_id: 'ath-1',
				athlete_right_id: 'ath-2',
				score_left: 5,
				score_right: 3,
				winner_id: 'ath-1'
			},
			{
				match_id: 's-m-e-i-p1-p1-2',
				competition_id: 's-m-e-i',
				phase_id: 'p1',
				phase_type: 'pool',
				pool_id: '1',
				piste: 'podium',
				referee_id: 'ref-1',
				status: 'R',
				athlete_left_id: 'ath-2',
				athlete_right_id: 'ath-3',
				score_left: 2,
				score_right: 4,
				winner_id: null
			}
		]
	};
}

test('FIE XML 3.3 helpers map laterality, weapon, sex, domain, nation, and IDs', () => {
	assert.equal(toFieLaterality('R'), 'D');
	assert.equal(toFieLaterality('L'), 'G');
	assert.equal(fromFieLaterality('D'), 'R');
	assert.equal(fromFieLaterality('g'), 'L');
	assert.equal(fromFieLaterality('right'), 'R');
	assert.equal(fromFieLaterality('left'), 'L');
	assert.equal(fromFieLaterality('unknown'), undefined);

	assert.equal(toLevel3Weapon('foil'), 'F');
	assert.equal(toLevel3Weapon('Fleuret'), 'F');
	assert.equal(toLevel3Weapon('sabre'), 'S');
	assert.equal(toLevel3Weapon('saber'), 'S');
	assert.equal(toLevel3Weapon('epee'), 'E');

	assert.equal(toLevel3Sex('men'), 'M');
	assert.equal(toLevel3Sex('H'), 'M');
	assert.equal(toLevel3Sex('women'), 'F');
	assert.equal(toLevel3Sex('D'), 'F');
	assert.equal(toLevel3Sex('mixed'), 'X');
	assert.equal(toLevel3Sex(''), undefined);

	assert.equal(toLevel3Domain('international'), 'I');
	assert.equal(toLevel3Domain('FIE'), 'I');
	assert.equal(toLevel3Domain('national'), 'N');
	assert.equal(toLevel3Domain('regional'), 'R');
	assert.equal(toLevel3Domain('local'), 'L');
	assert.equal(toLevel3Domain('club'), 'C');
	assert.equal(toLevel3Domain('other'), 'Z');
	assert.equal(toLevel3Domain(null), undefined);

	assert.equal(iocNation(' gbr '), 'GBR');
	assert.equal(iocNation('fr-1a'), 'FRA');
	assert.equal(slugifyLevel3Id('Épée Senior Men / 2026!'), 'epee-senior-men-2026');
	assert.equal(level3MatchId('S-M-E-I', 'P1', 'Pool 1', '3'), 's-m-e-i-p1-pool-1-3');
});

test('topic routing distinguishes all 11 Level 3 topics from Level 2 piste topics and handles §20 cloud prefixes', () => {
	const cloud: CloudBridgePrefix = {
		country: 'FRA',
		startDate: '2026-01-16',
		tournamentId: 'paris2026'
	};
	assert.equal(cloudPrefixString(cloud), 'openpiste/FRA/2026/01/16/paris2026');
	assert.equal(
		cloudPrefixString({ country: 'FR', startDate: '2026-01-16', tournamentId: 'paris2026' }),
		null
	);
	assert.equal(
		cloudPrefixString({ country: 'FRA', startDate: '2026/01/16', tournamentId: 'paris2026' }),
		null
	);

	const localTopics = [
		level3Topics.tournamentMeta('paris2026'),
		level3Topics.tournamentPistes('paris2026'),
		level3Topics.tournamentOfficials('paris2026'),
		level3Topics.competitionMeta('paris2026', 's-m-e-i'),
		level3Topics.competitionAthletes('paris2026', 's-m-e-i'),
		level3Topics.phaseMeta('paris2026', 's-m-e-i', 'p1'),
		level3Topics.poolComposition('paris2026', 's-m-e-i', 'p1', '1'),
		level3Topics.poolResults('paris2026', 's-m-e-i', 'p1', '1'),
		level3Topics.phaseRanking('paris2026', 's-m-e-i', 'p1'),
		level3Topics.phaseTableau('paris2026', 's-m-e-i', 't2'),
		level3Topics.match('paris2026', 's-m-e-i-p1-p1-1')
	];

	for (const topic of localTopics) {
		const localParsed = parseLevel3Topic(topic);
		assert.ok(localParsed, `expected local topic to parse: ${topic}`);
		assert.equal(localParsed.cloud, undefined);

		const bridged = toCloudTopic(topic, cloud);
		assert.ok(bridged, `expected cloud topic for: ${topic}`);
		assert.ok(bridged.startsWith('openpiste/FRA/2026/01/16/paris2026/'));

		const stripped = fromCloudTopic(bridged);
		assert.ok(stripped);
		assert.equal(stripped.localLevel3Topic, topic);

		const cloudParsed = parseLevel3Topic(bridged);
		assert.ok(cloudParsed);
		assert.deepEqual(cloudParsed.cloud, cloud);
		assert.equal(cloudParsed.kind, localParsed.kind);
	}

	// Level 2 piste topics rewrite under the same cloud prefix (§20 / Level 2 §31.2)
	assert.equal(
		toCloudTopic('openpiste/4/apparatus/score', cloud),
		'openpiste/FRA/2026/01/16/paris2026/4/apparatus/score'
	);

	// Level 2 & _provision topics must NOT parse as Level 3
	assert.equal(parseLevel3Topic('openpiste/4/apparatus/score'), null);
	assert.equal(parseLevel3Topic('openpiste/podium/software/fencers'), null);
	assert.equal(parseLevel3Topic('openpiste/_provision/apparatus/request'), null);
	assert.equal(parseLevel3Topic('openpiste/FRA/2026/01/16/paris2026/4/apparatus/score'), null);
});

test('all 11 message builders produce QoS 1 retained OPP2 frames and round-trip via parseLevel3Message', () => {
	const snap = sampleSnapshot();
	const comp = snap.competitions[0]!;
	const poolPhase = comp.phases[0]!;
	const dePhase = comp.phases[1]!;
	const pool = poolPhase.pools![0]!;
	const ts = 1_768_554_000_000;

	const frames = [
		buildTournamentMeta(snap.meta, 1, ts),
		buildTournamentPistes('paris2026', { pistes: snap.pistes }, 2, ts),
		buildTournamentOfficials(
			'paris2026',
			{ officials: snap.officials, referees: snap.referees },
			3,
			ts
		),
		buildCompetitionMeta(comp.meta, 4, ts),
		buildCompetitionAthletes('paris2026', 's-m-e-i', comp.roster, 5, ts),
		buildPhaseMeta('paris2026', poolPhase.meta, 6, ts),
		buildPoolComposition('paris2026', pool.composition, 7, ts),
		buildPoolResults('paris2026', pool.results!, 8, ts),
		buildPhaseRanking('paris2026', poolPhase.ranking!, 9, ts),
		buildPhaseTableau('paris2026', dePhase.tableau!, 10, ts),
		buildMatch('paris2026', snap.matches[0]!, 11, ts)
	];

	const expectedKinds = [
		'tournament_meta',
		'tournament_pistes',
		'tournament_officials',
		'competition_meta',
		'competition_athletes',
		'phase_meta',
		'pool_composition',
		'pool_results',
		'phase_ranking',
		'phase_tableau',
		'match'
	] as const;

	frames.forEach((frame, idx) => {
		assert.equal(frame.qos, 1);
		assert.equal(frame.retain, true);
		const raw: unknown = JSON.parse(frame.payload);
		assert.ok(typeof raw === 'object' && raw !== null);
		assert.equal('protocol' in raw ? raw.protocol : undefined, OPP2_PROTOCOL);
		assert.equal('version' in raw ? raw.version : undefined, OPP2_VERSION);
		assert.equal('seq' in raw ? raw.seq : undefined, idx + 1);
		assert.equal('ts' in raw ? raw.ts : undefined, ts);

		const parsed = parseLevel3Message(frame.topic, frame.payload);
		assert.ok(parsed && !parsed.cleared);
		assert.equal(parsed.route.kind, expectedKinds[idx]);
		assert.equal(parsed.payload.seq, idx + 1);
	});

	// Team roster payload round-trip (§12)
	const teamFrame = buildCompetitionAthletes(
		'paris2026',
		's-m-e-t',
		{
			teams: [
				{
					id: 'team-fra',
					name: 'FRANCE',
					nation: 'FRA',
					status: 'Q',
					members: [
						{ id: 'ath-1', name: 'DUPONT', first_name: 'Francois', laterality: 'R' },
						{ id: 'ath-4', name: 'MARTIN', first_name: 'Paul', laterality: 'L' }
					]
				}
			]
		},
		12
	);
	const parsedTeam = parseLevel3Message(
		teamFrame.topic,
		new TextEncoder().encode(teamFrame.payload)
	);
	assert.ok(parsedTeam && parsedTeam.kind === 'competition_athletes');
	assert.equal(parsedTeam.payload.teams?.length, 1);
	assert.equal(parsedTeam.payload.teams?.[0]?.members.length, 2);
});

test('parseLevel3Message handles retained clears, forward-compatible unknown fields (§22), and rejects bad input', () => {
	const cleared = parseLevel3Message('openpiste/paris2026/match/m1', '');
	assert.deepEqual(cleared, {
		kind: 'cleared',
		route: { kind: 'match', tournamentId: 'paris2026', matchId: 'm1' },
		cleared: true
	});

	const futureMeta = JSON.stringify({
		protocol: 'OPP2',
		version: '1.1',
		seq: 42,
		tournament_id: 'paris2026',
		name: 'Paris 2026',
		year: 2026,
		future_extra_field: { nested: true },
		domain: 'FUTURE_UNKNOWN'
	});
	const parsed = parseLevel3Message('openpiste/paris2026/meta', futureMeta);
	assert.ok(parsed && parsed.kind === 'tournament_meta');
	assert.equal(parsed.payload.version, '1.1');
	assert.equal(parsed.payload.domain, undefined);

	// Wrong protocol or invalid JSON rejected
	assert.equal(parseLevel3Message('openpiste/paris2026/meta', '{not-json'), null);
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/meta',
			JSON.stringify({
				protocol: 'WRONG',
				version: '1.0',
				seq: 1,
				tournament_id: 'x',
				name: 'X',
				year: 2026
			})
		),
		null
	);
	assert.equal(parseLevel3Message('openpiste/4/apparatus/score', '{}'), null);
});

test('Level3Publisher diffs snapshots incrementally, bumps seq monotonically, and clears removed topics', () => {
	const publisher = new Level3Publisher();
	const snap = sampleSnapshot();

	const first = publisher.publish(snap, 1000);
	assert.equal(first.length, 13);
	assert.equal(publisher.currentSeq(), 13);
	assert.equal(publisher.topicCount(), 13);

	// Re-publishing identical content with a different timestamp emits zero frames
	const noop = publisher.publish(snap, 2000);
	assert.equal(noop.length, 0);
	assert.equal(publisher.currentSeq(), 13);

	// Updating one match score emits only that single topic
	const updated = structuredClone(snap);
	updated.matches[1]!.score_left = 3;
	const delta = publisher.publish(updated, 3000);
	assert.equal(delta.length, 1);
	assert.equal(delta[0]!.topic, 'openpiste/paris2026/match/s-m-e-i-p1-p1-2');
	assert.equal(publisher.currentSeq(), 14);

	// Removing a match emits an empty retained payload clear without touching other topics
	const removed = structuredClone(updated);
	removed.matches.pop();
	const clearDelta = publisher.publish(removed, 4000);
	assert.equal(clearDelta.length, 1);
	assert.deepEqual(clearDelta[0], clearRetainedTopic('openpiste/paris2026/match/s-m-e-i-p1-p1-2'));
	assert.equal(publisher.topicCount(), 12);

	// clearAll clears every remaining topic
	const allClears = publisher.clearAll();
	assert.equal(allClears.length, 12);
	assert.ok(allClears.every((f) => f.payload === '' && f.retain === true && f.qos === 1));
	assert.equal(publisher.topicCount(), 0);
});

test('verifyLevel3Consistency checks §19 references and Level 2 piste bindings', () => {
	const snap = sampleSnapshot();
	assert.deepEqual(
		verifyLevel3Consistency(snap, [
			{ piste: 'podium', competitionId: 's-m-e-i', leftId: 'ath-2', rightId: 'ath-3' }
		]),
		[]
	);

	const broken = structuredClone(snap);
	broken.matches.push({ ...broken.matches[0]! }); // duplicate match_id
	broken.matches[1]!.piste = '99'; // undeclared piste
	broken.matches[1]!.athlete_right_id = 'ghost-fencer'; // unregistered athlete
	const problems = verifyLevel3Consistency(broken, [
		{ piste: 'unknown-piste', competitionId: 'unknown-comp', leftId: 'ath-1', rightId: 'ghost' }
	]);
	assert.ok(problems.some((p) => p.includes('Duplicate match_id')));
	assert.ok(problems.some((p) => p.includes('undeclared piste 99')));
	assert.ok(problems.some((p) => p.includes('ghost-fencer')));
	assert.ok(problems.some((p) => p.includes('Level 2 piste unknown-piste')));
	assert.ok(problems.some((p) => p.includes('unknown-comp')));
});

test('Level3Store reconstructs local and §20 cloud tournaments, handles clears, and resolves runningMatchesByPiste', () => {
	const publisher = new Level3Publisher();
	const store = new Level3Store();
	const snap = sampleSnapshot();
	const frames = publisher.publish(snap, 1000);

	// Ingest local stream
	for (const frame of frames) {
		assert.equal(store.ingest(frame.topic, frame.payload), true);
	}
	const localView = store.tournaments.get('paris2026');
	assert.ok(localView);
	assert.equal(localView.meta?.name, 'Paris World Cup 2026');
	assert.equal(localView.meta?.software?.name, 'fency.events');
	assert.deepEqual(localView.pistes, ['1', '2', 'blue', 'podium']);
	assert.equal(
		localView.competitions.get('s-m-e-i')?.phases.get('p1')?.pools.get('1')?.results?.results
			.length,
		2
	);
	assert.equal(localView.competitions.get('s-m-e-i')?.phases.get('t2')?.tableau?.size, 2);

	const running = store.runningMatchesByPiste('paris2026');
	assert.equal(running.size, 1);
	assert.equal(running.get('podium')?.match_id, 's-m-e-i-p1-p1-2');

	// Ingest cloud-bridged copy simultaneously under distinct key
	const cloud: CloudBridgePrefix = {
		country: 'FRA',
		startDate: '2026-01-16',
		tournamentId: 'paris2026'
	};
	for (const frame of frames) {
		const cloudTopic = toCloudTopic(frame.topic, cloud)!;
		assert.equal(store.ingest(cloudTopic, frame.payload), true);
	}
	const cloudKey = 'FRA/2026-01-16/paris2026';
	assert.ok(store.tournaments.get(cloudKey));
	assert.equal(store.runningMatchesByPiste(cloudKey).get('podium')?.match_id, 's-m-e-i-p1-p1-2');

	// Retained clear removes running match
	assert.equal(store.ingest('openpiste/paris2026/match/s-m-e-i-p1-p1-2', ''), true);
	assert.equal(store.runningMatchesByPiste('paris2026').size, 0);
});
