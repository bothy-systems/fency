// OpenPiste Protocol Level 3 (OPP3) unit & conformance test suite.
// Covers §5 topic layout, §8-§18 all 11 message builders & parsers, §8.1 software provenance,
// §19 cross-layer consistency, §20 federation cloud bridge prefix rewriting, §21 FIE XML 3.3
// enumerations, §22 forward compatibility, incremental Level3Publisher diffing, and Level3Store.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPP2_PROTOCOL, OPP2_VERSION } from './level2.ts';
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
	buildTournamentIdentity,
	buildTournamentMeta,
	buildTournamentOfficials,
	buildTournamentPistes,
	clearRetainedTopic,
	cloudPrefixString,
	fencySoftware,
	fromCloudTopic,
	fromFieLaterality,
	iocNation,
	isValidTopicSegment,
	level3CompetitionId,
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
	type Level3MatchPayload,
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
			},
			{
				match_id: 's-m-e-i-t2-t2-1',
				competition_id: 's-m-e-i',
				phase_id: 't2',
				phase_type: 'DE',
				piste: 'podium',
				referee_id: 'ref-2',
				status: 'P',
				athlete_left_id: 'ath-1',
				athlete_right_id: 'ath-2',
				score_left: null,
				score_right: null,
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
	assert.equal(toLevel3Weapon('épée'), 'E');
	assert.equal(toLevel3Weapon('unknown'), undefined);
	assert.equal(toLevel3Weapon(''), undefined);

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
	assert.equal(level3CompetitionId('s-m-e-i'), 's-m-e-i');
	assert.equal(level3CompetitionId('Men Epee / 2026'), 'men-epee-2026');
	assert.equal(level3CompetitionId('_provision'), 'provision');
	assert.equal(level3CompetitionId('   ', 'fallback'), 'fallback');
});

test('topic routing distinguishes all 11 Level 3 topics plus identity from Level 2 piste topics, guards segments, and handles §20 cloud prefixes', () => {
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
		cloudPrefixString({ country: 'FRA', startDate: '2026-02-31', tournamentId: 'paris2026' }),
		null
	);
	assert.equal(
		cloudPrefixString({ country: 'FRA', startDate: '2026-99-99', tournamentId: 'paris2026' }),
		null
	);
	assert.equal(
		cloudPrefixString({ country: 'FRA', startDate: '2026-01-16', tournamentId: 'paris+2026' }),
		null
	);
	assert.equal(
		cloudPrefixString({ country: 'FRA', startDate: '2026-01-16', tournamentId: '_provision' }),
		null
	);

	// Topic segment safety & L4 _provision guard
	assert.equal(isValidTopicSegment('paris2026'), true);
	assert.equal(isValidTopicSegment(''), false);
	assert.equal(isValidTopicSegment('a/b'), false);
	assert.equal(isValidTopicSegment('a+b'), false);
	assert.equal(isValidTopicSegment('a#b'), false);
	assert.equal(isValidTopicSegment('a b'), false);
	assert.throws(() => level3Topics.tournamentMeta('bad/id'), RangeError);
	assert.throws(() => level3Topics.tournamentMeta('_provision'), RangeError);
	assert.throws(() => level3Topics.identity('_provision'), RangeError);
	assert.throws(() => level3Topics.match('_provision', 'm1'), RangeError);
	assert.throws(() => level3Topics.match('paris2026', 'm#1'), RangeError);
	assert.equal(parseLevel3Topic('openpiste/+/meta'), null);
	assert.equal(parseLevel3Topic('openpiste/paris2026/match/#'), null);
	assert.equal(parseLevel3Topic('openpiste/ /meta'), null);

	const localTopics = [
		level3Topics.identity('paris2026'),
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
		assert.equal(stripped.localLevel2Topic, null);

		const cloudParsed = parseLevel3Topic(bridged);
		assert.ok(cloudParsed);
		assert.deepEqual(cloudParsed.cloud, cloud);
		assert.equal(cloudParsed.kind, localParsed.kind);
	}

	// Whitespace-padded tournamentId trims cleanly and does not double-prefix
	assert.equal(
		toCloudTopic('openpiste/paris2026/meta', { ...cloud, tournamentId: ' paris2026 ' }),
		'openpiste/FRA/2026/01/16/paris2026/meta'
	);
	// Unrelated tournament topics and empty suffixes are rejected by toCloudTopic
	assert.equal(toCloudTopic('openpiste/other-event/meta', cloud), null);
	assert.equal(toCloudTopic('openpiste/paris2026/', cloud), null);
	assert.equal(toCloudTopic('openpiste/', cloud), null);

	// Level 2 piste topics rewrite under the same cloud prefix (§20 / Level 2 §31.2)
	const sameId = toCloudTopic('openpiste/4/apparatus/score', { ...cloud, tournamentId: '4' });
	assert.equal(fromCloudTopic(sameId!)?.localLevel2Topic, 'openpiste/4/apparatus/score');
	const cloudL2 = toCloudTopic('openpiste/4/apparatus/score', cloud);
	assert.equal(cloudL2, 'openpiste/FRA/2026/01/16/paris2026/4/apparatus/score');
	const strippedL2 = fromCloudTopic(cloudL2!);
	assert.ok(strippedL2);
	assert.equal(strippedL2.localLevel2Topic, 'openpiste/4/apparatus/score');
	assert.equal(strippedL2.localLevel3Topic, null);

	// Cloud Level 2 collision guard: piste named "competition" with type "meta" must NOT parse as Level 3
	const collidingCloudL2 = 'openpiste/FRA/2026/01/16/paris2026/competition/apparatus/meta';
	assert.equal(
		fromCloudTopic(collidingCloudL2)?.localLevel2Topic,
		'openpiste/competition/apparatus/meta'
	);
	assert.equal(parseLevel3Topic(collidingCloudL2), null);

	// Invalid calendar date in cloud topic rejected
	assert.equal(fromCloudTopic('openpiste/FRA/2026/02/31/paris2026/meta'), null);

	// Level 2 & _provision topics must NOT parse as Level 3
	assert.equal(parseLevel3Topic('openpiste/4/apparatus/score'), null);
	assert.equal(parseLevel3Topic('openpiste/podium/software/fencers'), null);
	assert.equal(parseLevel3Topic('openpiste/_provision/apparatus/request'), null);
	assert.equal(parseLevel3Topic('openpiste/FRA/2026/01/16/paris2026/4/apparatus/score'), null);
});

test('all 11 message builders produce QoS 1 retained OPP2 frames, ignore inherited headers, and round-trip via parseLevel3Message', () => {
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

	// Re-passing a parsed *Payload (carrying stale seq/ts) into buildMatch must NOT overwrite new seq/ts
	const parsedMatch = parseLevel3Message(frames[10]!.topic, frames[10]!.payload);
	assert.ok(parsedMatch && parsedMatch.kind === 'match');
	const rebuilt = buildMatch('paris2026', parsedMatch.payload, 99, 2_000_000);
	const reparsed = parseLevel3Message(rebuilt.topic, rebuilt.payload);
	assert.ok(reparsed && reparsed.kind === 'match');
	assert.equal(reparsed.payload.seq, 99);
	assert.equal(reparsed.payload.ts, 2_000_000);

	// Pool composition supports piste: null and scheduled: null
	const nullPool = buildPoolComposition(
		'paris2026',
		{ ...pool.composition, piste: null, scheduled: null },
		13
	);
	const parsedNullPool = parseLevel3Message(nullPool.topic, nullPool.payload);
	assert.ok(parsedNullPool && parsedNullPool.kind === 'pool_composition');
	assert.equal(parsedNullPool.payload.piste, null);
	assert.equal(parsedNullPool.payload.scheduled, null);

	// Team roster payload round-trip (§12) emits x_fency_* rank extensions on the wire & parses both x_fency_* and legacy fields
	const teamFrame = buildCompetitionAthletes(
		'paris2026',
		's-m-e-t',
		{
			teams: [
				{
					id: 'team-fra',
					name: 'FRANCE',
					nation: 'FRA',
					x_fency_initial_rank: 1,
					x_fency_final_rank: null,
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
	const rawTeamWire: unknown = JSON.parse(teamFrame.payload);
	assert.ok(
		typeof rawTeamWire === 'object' &&
			rawTeamWire !== null &&
			'teams' in rawTeamWire &&
			Array.isArray(rawTeamWire.teams)
	);
	const wireFirstTeam: unknown = rawTeamWire.teams[0];
	assert.ok(typeof wireFirstTeam === 'object' && wireFirstTeam !== null);
	assert.equal(
		'x_fency_initial_rank' in wireFirstTeam ? wireFirstTeam.x_fency_initial_rank : undefined,
		1
	);
	assert.equal(
		'x_fency_final_rank' in wireFirstTeam ? wireFirstTeam.x_fency_final_rank : undefined,
		null
	);
	assert.equal('initial_rank' in wireFirstTeam, false);
	assert.equal('final_rank' in wireFirstTeam, false);

	const parsedTeam = parseLevel3Message(
		teamFrame.topic,
		new TextEncoder().encode(teamFrame.payload)
	);
	assert.ok(parsedTeam && parsedTeam.kind === 'competition_athletes');
	assert.equal(parsedTeam.payload.teams?.length, 1);
	assert.equal(parsedTeam.payload.teams?.[0]?.x_fency_initial_rank, 1);
	assert.equal(parsedTeam.payload.teams?.[0]?.x_fency_final_rank, null);
	assert.equal(parsedTeam.payload.teams?.[0]?.initial_rank, 1);
	assert.equal(parsedTeam.payload.teams?.[0]?.final_rank, null);
	assert.equal(parsedTeam.payload.teams?.[0]?.members.length, 2);

	// Backwards-compatible parse of legacy bare initial_rank/final_rank on teams
	const legacyTeamParsed = parseLevel3Message(
		'openpiste/paris2026/competition/s-m-e-t/athletes',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			seq: 13,
			teams: [
				{
					id: 'team-ita',
					name: 'ITALY',
					nation: 'ITA',
					initial_rank: 2,
					final_rank: 3,
					members: []
				}
			]
		})
	);
	assert.ok(legacyTeamParsed && legacyTeamParsed.kind === 'competition_athletes');
	assert.equal(legacyTeamParsed.payload.teams?.[0]?.x_fency_initial_rank, 2);
	assert.equal(legacyTeamParsed.payload.teams?.[0]?.x_fency_final_rank, 3);
	assert.equal(legacyTeamParsed.payload.teams?.[0]?.initial_rank, 2);
	assert.equal(legacyTeamParsed.payload.teams?.[0]?.final_rank, 3);
});

test('parseLevel3Message enforces exact 0-byte clears, route ID matching, numeric/status validation, and §22 forward compatibility', () => {
	// Exact 0-byte clear accepted; whitespace is malformed JSON, NOT a clear
	const cleared = parseLevel3Message('openpiste/paris2026/match/m1', '');
	assert.deepEqual(cleared, {
		kind: 'cleared',
		route: { kind: 'match', tournamentId: 'paris2026', matchId: 'm1' },
		cleared: true
	});
	assert.equal(parseLevel3Message('openpiste/paris2026/match/m1', '   '), null);
	assert.deepEqual(parseLevel3Message('openpiste/paris2026/match/m1', new Uint8Array(0)), {
		kind: 'cleared',
		route: { kind: 'match', tournamentId: 'paris2026', matchId: 'm1' },
		cleared: true
	});

	// §22 / L2 §26.3 forward-compatible versions (1.1, 2.0) & unknown optional fields accepted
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

	const v2Meta = parseLevel3Message(
		'openpiste/paris2026/meta',
		JSON.stringify({
			protocol: 'OPP2',
			version: '2.0',
			seq: 1,
			tournament_id: 'paris2026',
			name: 'Paris',
			year: 2026
		})
	);
	assert.ok(v2Meta && v2Meta.kind === 'tournament_meta');
	assert.equal(v2Meta.payload.version, '2.0');

	// Non-semver version strings rejected
	for (const badVersion of ['v1.0', '1', 'abc', '']) {
		assert.equal(
			parseLevel3Message(
				'openpiste/paris2026/meta',
				JSON.stringify({
					protocol: 'OPP2',
					version: badVersion,
					seq: 1,
					tournament_id: 'paris2026',
					name: 'Paris',
					year: 2026
				})
			),
			null
		);
	}

	// Route-vs-payload ID mismatch rejected
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/meta',
			JSON.stringify({
				protocol: 'OPP2',
				version: '1.0',
				seq: 1,
				tournament_id: 'other-id',
				name: 'Paris',
				year: 2026
			})
		),
		null
	);
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/match/m1',
			JSON.stringify({
				protocol: 'OPP2',
				version: '1.0',
				seq: 1,
				match_id: 'm2',
				competition_id: 'c1',
				phase_id: 'p1',
				phase_type: 'pool',
				status: 'P'
			})
		),
		null
	);

	// Missing or invalid status rejected consistently (no silent fallback to 'P')
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/match/m1',
			JSON.stringify({
				protocol: 'OPP2',
				version: '1.0',
				seq: 1,
				match_id: 'm1',
				competition_id: 'c1',
				phase_id: 'p1',
				phase_type: 'pool',
				status: 'BAD'
			})
		),
		null
	);

	// Negative ts rejected
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/meta',
			JSON.stringify({
				protocol: 'OPP2',
				version: '1.0',
				seq: 1,
				ts: -5,
				tournament_id: 'paris2026',
				name: 'Paris',
				year: 2026
			})
		),
		null
	);

	// §10 tournament/officials: both arrays are optional (default []); non-array still rejected
	const emptyOfficials = parseLevel3Message(
		'openpiste/paris2026/officials',
		JSON.stringify({ protocol: 'OPP2', version: '1.0', seq: 1 })
	);
	assert.ok(emptyOfficials && emptyOfficials.kind === 'tournament_officials');
	assert.deepEqual(emptyOfficials.payload.officials, []);
	assert.deepEqual(emptyOfficials.payload.referees, []);
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/officials',
			JSON.stringify({ protocol: 'OPP2', version: '1.0', seq: 1, officials: 'bad' })
		),
		null
	);
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/officials',
			JSON.stringify({ protocol: 'OPP2', version: '1.0', seq: 1, referees: 42 })
		),
		null
	);

	// Wrong protocol or invalid JSON rejected
	assert.equal(parseLevel3Message('openpiste/paris2026/meta', '{not-json'), null);
	assert.equal(
		parseLevel3Message(
			'openpiste/paris2026/meta',
			JSON.stringify({
				protocol: 'WRONG',
				version: '1.0',
				seq: 1,
				tournament_id: 'paris2026',
				name: 'X',
				year: 2026
			})
		),
		null
	);
	assert.equal(parseLevel3Message('openpiste/4/apparatus/score', '{}'), null);
});

test('Level3Publisher diffs canonically, ignores inherited headers, wraps uint32 seq, and clears removed topics', () => {
	const publisher = new Level3Publisher();
	const snap = sampleSnapshot();

	const first = publisher.publish(snap, 1000);
	assert.equal(first.length, 14);
	assert.equal(publisher.currentSeq(), 14);
	assert.equal(publisher.topicCount(), 14);

	// Re-publishing identical content with reordered object keys and inherited seq/ts emits 0 frames
	const reordered = structuredClone(snap);
	const m0 = reordered.matches[0]!;
	const withStaleHeader: Level3MatchPayload = {
		protocol: OPP2_PROTOCOL,
		version: OPP2_VERSION,
		seq: 999,
		ts: 12345,
		winner_id: m0.winner_id,
		score_right: m0.score_right,
		score_left: m0.score_left,
		athlete_right_id: m0.athlete_right_id,
		athlete_left_id: m0.athlete_left_id,
		status: m0.status,
		scheduled: m0.scheduled,
		referee_id: m0.referee_id,
		piste: m0.piste,
		pool_id: m0.pool_id,
		phase_type: m0.phase_type,
		phase_id: m0.phase_id,
		competition_id: m0.competition_id,
		match_id: m0.match_id
	};
	reordered.matches[0] = withStaleHeader;
	assert.equal(publisher.publish(reordered, 2000).length, 0);
	assert.equal(publisher.currentSeq(), 14);

	// Updating one match score emits only that single topic
	const updated = structuredClone(snap);
	updated.matches[1]!.score_left = 3;
	const delta = publisher.publish(updated, 3000);
	assert.equal(delta.length, 1);
	assert.equal(delta[0]!.topic, 'openpiste/paris2026/match/s-m-e-i-p1-p1-2');
	assert.equal(publisher.currentSeq(), 15);

	// Removing a match emits an empty retained payload clear without touching other topics
	const removed = structuredClone(updated);
	removed.matches.splice(1, 1);
	const clearDelta = publisher.publish(removed, 4000);
	assert.equal(clearDelta.length, 1);
	assert.deepEqual(clearDelta[0], clearRetainedTopic('openpiste/paris2026/match/s-m-e-i-p1-p1-2'));
	assert.equal(publisher.topicCount(), 13);

	// reset() forces full re-emit with advancing seq
	publisher.reset();
	assert.equal(publisher.topicCount(), 0);
	const reemitted = publisher.publish(removed, 5000);
	assert.equal(reemitted.length, 13);
	assert.equal(publisher.currentSeq(), 28);

	// clearAll clears every remaining topic
	const allClears = publisher.clearAll();
	assert.equal(allClears.length, 13);
	assert.ok(allClears.every((f) => f.payload === '' && f.retain === true && f.qos === 1));
	assert.equal(publisher.topicCount(), 0);

	// uint32 seq wraparound (0xffffffff -> 1) and constructor validation
	assert.throws(() => new Level3Publisher(-1), RangeError);
	const wrapping = new Level3Publisher(0xffff_ffff);
	const wrapped = wrapping.publish(snap, 6000);
	const firstWrapped = parseLevel3Message(wrapped[0]!.topic, wrapped[0]!.payload);
	assert.ok(firstWrapped && !firstWrapped.cleared);
	assert.equal(firstWrapped.payload.seq, 1);
});

test('verifyLevel3Consistency checks §19 references, parent-child IDs, rosters, and Level 2 bindings', () => {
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
	broken.matches[1]!.referee_id = 'ref-999'; // unknown referee
	broken.matches[1]!.winner_id = 'ath-1'; // winner not in match (ath-2 vs ath-3)
	broken.matches[1]!.athlete_right_id = 'ghost-fencer'; // unregistered athlete
	broken.matches[1]!.pool_id = '99'; // unknown pool
	broken.competitions[0]!.meta.type = 'T'; // type mismatch (has athletes, not teams)
	const problems = verifyLevel3Consistency(broken, [
		{ piste: 'unknown-piste', competitionId: 'unknown-comp', leftId: 'ath-1', rightId: 'ghost' }
	]);
	assert.ok(problems.some((p) => p.includes('Duplicate match_id')));
	assert.ok(problems.some((p) => p.includes('undeclared piste 99')));
	assert.ok(problems.some((p) => p.includes('unknown referee ref-999')));
	assert.ok(problems.some((p) => p.includes('neither left nor right')));
	assert.ok(problems.some((p) => p.includes('ghost-fencer')));
	assert.ok(problems.some((p) => p.includes('unknown pool 99')));
	assert.ok(problems.some((p) => p.includes('must provide teams roster')));
	assert.ok(problems.some((p) => p.includes('Level 2 piste unknown-piste')));
	assert.ok(problems.some((p) => p.includes('unknown-comp')));
});

test('Level3Store enforces per-topic seq ordering with reboot reset, prunes cleared entries, and tie-breaks runningMatchesByPiste', () => {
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

	// Duplicate and stale seq on same topic are rejected
	const matchTopic = 'openpiste/paris2026/match/s-m-e-i-p1-p1-2';
	const freshMatch = buildMatch('paris2026', { ...snap.matches[1]!, score_left: 4 }, 25, 2000);
	assert.equal(store.ingest(freshMatch.topic, freshMatch.payload), true);
	assert.equal(localView.matches.get('s-m-e-i-p1-p1-2')?.score_left, 4);

	const staleMatch = buildMatch('paris2026', { ...snap.matches[1]!, score_left: 1 }, 20, 1500);
	assert.equal(store.ingest(staleMatch.topic, staleMatch.payload), false);
	assert.equal(localView.matches.get('s-m-e-i-p1-p1-2')?.score_left, 4);

	// Publisher reboot reset (seq resets to 1 with newer ts) is accepted
	const rebootMatch = buildMatch('paris2026', { ...snap.matches[1]!, score_left: 5 }, 1, 3000);
	assert.equal(store.ingest(rebootMatch.topic, rebootMatch.payload), true);
	assert.equal(localView.matches.get('s-m-e-i-p1-p1-2')?.score_left, 5);

	// A delayed metadata reset must not erase the new score's timestamp.
	const meta = buildTournamentMeta(
		{ tournament_id: 'paris2026', name: 'Paris World Cup 2026', year: 2026 },
		50,
		2100
	);
	const reset = buildTournamentMeta(
		{ tournament_id: 'paris2026', name: 'Paris World Cup 2026', year: 2026 },
		1,
		2900
	);
	assert.equal(store.ingest(meta.topic, meta.payload), true);
	assert.equal(store.ingest(reset.topic, reset.payload), true);
	assert.equal(store.ingest(freshMatch.topic, freshMatch.payload), false);
	assert.equal(localView.matches.get('s-m-e-i-p1-p1-2')?.score_left, 5);

	// Deterministic runningMatchesByPiste tie-break when two matches are 'R' on podium
	const newerPodium = buildMatch(
		'paris2026',
		{ ...snap.matches[2]!, status: 'R', score_left: 7 },
		30,
		4000
	);
	assert.equal(store.ingest(newerPodium.topic, newerPodium.payload), true);
	assert.equal(store.runningMatchesByPiste('paris2026').get('podium')?.match_id, 's-m-e-i-t2-t2-1');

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

	// Retained clears return false on no-op and prune empty pools/phases/competitions/tournaments
	assert.equal(store.ingest(matchTopic, ''), true);
	assert.equal(store.ingest(matchTopic, ''), false); // second clear is a no-op

	for (const clear of publisher.clearAll()) {
		store.ingest(clear.topic, clear.payload);
	}
	assert.equal(store.tournaments.has('paris2026'), false);
});

test('§19 cross-layer join: real Opp2Session Level 2 fencers & match align 1:1 with Level 3 snapshot & store', async () => {
	const { keys, pools, put } = await import('@fency/rules/competition');
	const { Log } = await import('@fency/rules/log');
	const { onPiste } = await import('@fency/piste/bout');
	const { Opp2Session } = await import('./level2.ts');

	const eventId = 'senior-men-epee-individual-2026';
	const desk = new Log('desk');
	desk.write(keys.fencer(eventId, 'athlete-dupont-1001'), {
		given: 'Francois',
		family: 'Dupont',
		nation: 'FRA',
		club: 'CEP',
		rank: 1
	});
	desk.write(keys.fencer(eventId, 'athlete-kowalski-1002'), {
		given: 'Lukasz',
		family: 'Kowalski',
		nation: 'POL',
		club: 'AWF',
		rank: 2
	});
	desk.write(keys.fencer(eventId, 'athlete-rossi-1003'), {
		given: 'Marco',
		family: 'Rossi',
		nation: 'ITA',
		club: 'RM',
		rank: 3
	});
	for (const id of ['athlete-dupont-1001', 'athlete-kowalski-1002', 'athlete-rossi-1003']) {
		desk.write(keys.present(eventId, id), true);
	}
	desk.write(keys.rounds(eventId), [{ kind: 'pools', hits: 5 }]);
	desk.write(keys.pools(eventId, 1), {
		id: 'p1',
		sizes: [3],
		order: ['athlete-dupont-1001', 'athlete-kowalski-1002', 'athlete-rossi-1003']
	});
	const drawn = pools(desk.read(), eventId, 1)!;
	desk.write(...put('where', eventId, drawn.pools[0]!.place, { piste: '7', referee: 'J. Smith' }));

	const bouts = onPiste(desk.read(), [{ id: eventId, weapon: 'epee' }], '7');
	const session = new Opp2Session();
	const ts = 1_768_554_000_000;
	// Apparatus connects & requests NEXT bout -> Level 2 emits software/fencers and software/match with FULL IDs
	session.onMessage(
		'openpiste/7/apparatus/connection',
		JSON.stringify({ protocol: 'OPP2', version: '1.0', seq: 1, ts, online: true }),
		bouts,
		ts
	);
	const nextRes = session.onMessage(
		'openpiste/7/apparatus/control',
		JSON.stringify({ protocol: 'OPP2', version: '1.0', seq: 2, ts: ts + 100, command: 'NEXT' }),
		bouts,
		ts + 100
	);

	const fencersMsg = nextRes.publish.find((m) => m.topic === 'openpiste/7/software/fencers');
	const matchMsg = nextRes.publish.find((m) => m.topic === 'openpiste/7/software/match');
	const recordMsg = nextRes.publish.find((m) => m.topic === 'openpiste/7/software/record');
	assert.ok(fencersMsg && matchMsg && recordMsg);

	const parsedFencers: unknown = JSON.parse(fencersMsg.payload);
	const parsedMatch: unknown = JSON.parse(matchMsg.payload);
	const parsedRecord: unknown = JSON.parse(recordMsg.payload);
	assert.ok(typeof parsedFencers === 'object' && parsedFencers !== null);
	assert.ok(typeof parsedMatch === 'object' && parsedMatch !== null);
	assert.ok(typeof parsedRecord === 'object' && parsedRecord !== null);
	const leftObj = 'left' in parsedFencers ? parsedFencers.left : undefined;
	const rightObj = 'right' in parsedFencers ? parsedFencers.right : undefined;
	const leftFencer =
		typeof leftObj === 'object' && leftObj !== null && 'fencer' in leftObj
			? leftObj.fencer
			: undefined;
	const rightFencer =
		typeof rightObj === 'object' && rightObj !== null && 'fencer' in rightObj
			? rightObj.fencer
			: undefined;
	const leftId =
		typeof leftFencer === 'object' &&
		leftFencer !== null &&
		'id' in leftFencer &&
		typeof leftFencer.id === 'string'
			? leftFencer.id
			: '';
	const rightId =
		typeof rightFencer === 'object' &&
		rightFencer !== null &&
		'id' in rightFencer &&
		typeof rightFencer.id === 'string'
			? rightFencer.id
			: '';
	const matchCompetition =
		'competition' in parsedMatch && typeof parsedMatch.competition === 'string'
			? parsedMatch.competition
			: '';
	const recordCompetition =
		'competition' in parsedRecord && typeof parsedRecord.competition === 'string'
			? parsedRecord.competition
			: '';

	// Verify Level 2 emits full untruncated IDs matching Level 3 roster & competition_id
	assert.equal(matchCompetition, eventId);
	assert.equal(recordCompetition, eventId);
	assert.equal(leftId, 'athlete-rossi-1003');
	assert.equal(rightId, 'athlete-kowalski-1002');

	const l3Snap: Level3TournamentSnapshot = {
		meta: { tournament_id: 'paris2026', name: 'Paris 2026', year: 2026, software: fencySoftware() },
		pistes: ['7'],
		officials: [],
		referees: [],
		competitions: [
			{
				meta: {
					competition_id: eventId,
					tournament_id: 'paris2026',
					weapon: 'E',
					type: 'I',
					title: 'Senior Men Epee',
					status: 'R'
				},
				roster: {
					athletes: [
						{ id: 'athlete-dupont-1001', name: 'Dupont', first_name: 'Francois', nation: 'FRA' },
						{ id: 'athlete-kowalski-1002', name: 'Kowalski', first_name: 'Lukasz', nation: 'POL' },
						{ id: 'athlete-rossi-1003', name: 'Rossi', first_name: 'Marco', nation: 'ITA' }
					]
				},
				phases: [
					{
						meta: {
							phase_id: '1',
							competition_id: eventId,
							phase_type: 'pool',
							status: 'R'
						}
					}
				]
			}
		],
		matches: [
			{
				match_id: level3MatchId(eventId, '1', '1', '1'),
				competition_id: eventId,
				phase_id: '1',
				phase_type: 'pool',
				piste: '7',
				status: 'R',
				athlete_left_id: 'athlete-rossi-1003',
				athlete_right_id: 'athlete-kowalski-1002'
			}
		]
	};

	// §19 cross-layer check passes with 0 problems
	assert.deepEqual(
		verifyLevel3Consistency(l3Snap, [
			{
				piste: '7',
				competitionId: matchCompetition,
				leftId,
				rightId
			}
		]),
		[]
	);

	// And Level3Store runningMatchesByPiste resolves piste '7' to the exact running match
	const pub = new Level3Publisher();
	const store = new Level3Store();
	for (const frame of pub.publish(l3Snap, ts)) {
		store.ingest(frame.topic, frame.payload);
	}
	const running = store.runningMatchesByPiste('paris2026').get('7');
	assert.equal(running?.competition_id, matchCompetition);
	assert.equal(running?.athlete_left_id, leftId);
	assert.equal(running?.athlete_right_id, rightId);

	// Ambiguous 8-char prefix collision ('athlete-' matches both sides) MUST return null instead of guessing
	const { sideOrientation } = await import('@fency/piste/bout');
	assert.equal(sideOrientation('athlete-', 'athlete-', bouts[0]!), null);
	assert.equal(sideOrientation('athlete-kowalski-1002', 'athlete-rossi-1003', bouts[0]!), 'normal');
	assert.equal(
		sideOrientation('athlete-rossi-1003', 'athlete-kowalski-1002', bouts[0]!),
		'swapped'
	);
});

test('H4: verifyLevel3Consistency allows unresolved DE slots and byes without match/{id}', () => {
	const snap = sampleSnapshot();
	const tableau = snap.competitions[0]!.phases[1]!.tableau!;
	// Add a bye (right athlete null) and an unresolved slot (both null): neither publishes match/{id}
	tableau.matches.push(
		{
			match_id: 's-m-e-i-t2-t2-bye',
			position: 2,
			athlete_left_id: 'ath-3',
			athlete_right_id: null,
			score_left: null,
			score_right: null,
			status: 'F',
			winner_id: 'ath-3'
		},
		{
			match_id: 's-m-e-i-t2-t2-tbd',
			position: 3,
			athlete_left_id: null,
			athlete_right_id: null,
			score_left: null,
			score_right: null,
			status: 'P',
			winner_id: null
		}
	);
	assert.deepEqual(verifyLevel3Consistency(snap), []);

	// A resolved DE slot with both athletes non-null MUST still reference an existing match/{id}
	tableau.matches.push({
		match_id: 's-m-e-i-t2-t2-missing',
		position: 4,
		athlete_left_id: 'ath-1',
		athlete_right_id: 'ath-3',
		score_left: null,
		score_right: null,
		status: 'P',
		winner_id: null
	});
	const problems = verifyLevel3Consistency(snap);
	assert.ok(problems.some((p) => p.includes('s-m-e-i-t2-t2-missing')));
});

test('Level 2 §31.5 tournament identity round-trips with optional seq/ts and yields to authoritative Level 3 meta', () => {
	const cloud: CloudBridgePrefix = {
		country: 'ITA',
		startDate: '2026-06-15',
		tournamentId: 'eur-champ-2026'
	};
	const frame = buildTournamentIdentity({
		cloud,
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
			{
				id: 'efj-eq',
				name: "Junior Men's Épée Individual",
				weapon: 'E',
				type: 'I',
				category: 'Junior',
				gender: 'M'
			}
		]
	});
	assert.equal(frame.topic, 'openpiste/ITA/2026/06/15/eur-champ-2026/identity');
	assert.equal(frame.qos, 1);
	assert.equal(frame.retain, true);

	const parsed = parseLevel3Message(frame.topic, frame.payload);
	assert.ok(parsed && parsed.kind === 'identity');
	assert.equal(parsed.payload.seq, undefined);
	assert.equal(parsed.payload.tournament.ext_id, 'EFC-2026-007');
	assert.equal(parsed.payload.competitions.length, 1);

	// Level3Store synthesizes fallback meta & competition when Level 3 meta is absent
	const store = new Level3Store();
	assert.equal(store.ingest(frame.topic, frame.payload), true);
	const key = 'ITA/2026-06-15/eur-champ-2026';
	const view = store.tournaments.get(key);
	assert.ok(view);
	assert.equal(view.identity?.tournament.organiser, 'EFC');
	assert.equal(view.meta?.name, 'European Fencing Championships 2026');
	assert.equal(view.meta?.year, 2026);
	assert.equal(view.competitions.get('efj-eq')?.meta?.title, "Junior Men's Épée Individual");

	// Authoritative Level 3 tournament/meta & competition/meta override synthesized fallback
	const l3Meta = buildTournamentMeta(
		{
			tournament_id: 'eur-champ-2026',
			name: 'Authoritative Level 3 Name',
			venue: 'Palasport Genova',
			year: 2026
		},
		1
	);
	const l3CompMeta = buildCompetitionMeta(
		{
			competition_id: 'efj-eq',
			tournament_id: 'eur-champ-2026',
			weapon: 'E',
			type: 'I',
			title: 'Authoritative Comp Title',
			status: 'R'
		},
		2
	);
	assert.equal(store.ingest(toCloudTopic(l3Meta.topic, cloud)!, l3Meta.payload), true);
	assert.equal(store.ingest(toCloudTopic(l3CompMeta.topic, cloud)!, l3CompMeta.payload), true);
	assert.equal(view.meta?.name, 'Authoritative Level 3 Name');
	assert.equal(view.competitions.get('efj-eq')?.meta?.title, 'Authoritative Comp Title');
	assert.equal(view.competitions.get('efj-eq')?.meta?.status, 'R');

	// Re-ingesting updated identity MUST NOT overwrite authoritative Level 3 meta/competition
	const updatedIdentity = buildTournamentIdentity({
		cloud,
		ts: '2026-06-15T09:00:00Z',
		tournament: {
			id: 'eur-champ-2026',
			name: 'Updated Identity Name',
			city: 'Genova',
			country: 'ITA',
			start_date: '2026-06-15',
			end_date: '2026-06-22'
		},
		competitions: [
			{
				id: 'efj-eq',
				name: 'Stale Identity Comp Name',
				weapon: 'E',
				type: 'I'
			},
			{
				id: 'esf-foil',
				name: "Senior Women's Foil Individual",
				weapon: 'F',
				type: 'I',
				gender: 'F'
			}
		]
	});
	assert.equal(store.ingest(updatedIdentity.topic, updatedIdentity.payload), true);
	assert.equal(view.meta?.name, 'Authoritative Level 3 Name');
	assert.equal(view.competitions.get('efj-eq')?.meta?.title, 'Authoritative Comp Title');
	// New competition without Level 3 meta gets synthesized fallback
	assert.equal(view.competitions.get('esf-foil')?.meta?.title, "Senior Women's Foil Individual");
});
