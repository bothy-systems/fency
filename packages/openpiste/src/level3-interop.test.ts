// OpenPiste Protocol Level 3 & Level 2 interoperability test suite.
//
// Published specification source (per apps/fency/AGENTS.md #source-policy):
//   Repository: https://github.com/OpenPiste/protocols (MIT licence, author: Piet Wauters)
//   Commit:     a4109643
//   Documents:  docs/level3.md §§8–22 and docs/level2.md §§16, 17, 30, 31
//
// All JSON payloads below are copied verbatim from the published specification examples
// at commit a4109643 to verify wire-level interoperability with Piet Wauters' reference spec.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	Level3Store,
	buildMatch,
	buildTournamentIdentity,
	buildTournamentMeta,
	parseLevel3Message,
	toCloudTopic,
	type CloudBridgePrefix
} from './level3.ts';
import { Level3LiveFeed, formatInterpolatedClock, joinMatchWithLivePiste } from './feed.ts';
import type { WebSocketLike } from './mqtt-ws.ts';

// ---------------------------------------------------------------------------
// Verbatim JSON example payloads from docs/level3.md (commit a4109643)
// ---------------------------------------------------------------------------

/** docs/level3.md §8: openpiste/{tournament_id}/meta */
const SPEC_L3_TOURNAMENT_META = `{
  "protocol":     "OPP2",
  "version":      "1.0",
  "seq":          1,
  "tournament_id": "wc-paris-2026",
  "name":         "Paris World Cup 2026",
  "venue":        "Stade Roland Garros",
  "city":         "Paris",
  "nation":       "FRA",
  "start_date":   "2026-04-12",
  "end_date":     "2026-04-14",
  "year":         2026,
  "domain":       "I",
  "live_url":     "https://live.openpiste.org/wc-paris-2026",
  "video_url":    "https://fie.org/live/wc-paris-2026",
  "software": {
    "name":     "ExampleCMS",
    "vendor":   "Example Software Ltd",
    "version":  "4.2.1",
    "url":      "https://example-cms.org",
    "logo_url": "https://example-cms.org/logo.svg"
  }
}`;

/** docs/level3.md §9: openpiste/{tournament_id}/pistes */
const SPEC_L3_TOURNAMENT_PISTES = `{
  "protocol": "OPP2",
  "version":  "1.0",
  "seq":      2,
  "pistes":   ["1", "2", "3", "4", "5", "6", "7", "8", "podium"]
}`;

/** docs/level3.md §10: openpiste/{tournament_id}/officials */
const SPEC_L3_TOURNAMENT_OFFICIALS = `{
  "protocol":  "OPP2",
  "version":   "1.0",
  "seq":       3,
  "officials": [
    {
      "id":     "o1",
      "name":   "J. Smith",
      "nation": "GBR",
      "role":   "DT"
    },
    {
      "id":     "o2",
      "name":   "M. Dubois",
      "nation": "FRA",
      "role":   "DA"
    }
  ],
  "referees": [
    {
      "id":     "r1",
      "name":   "A. Fischer",
      "nation": "GER",
      "role":   "P"
    },
    {
      "id":     "r2",
      "name":   "L. Verdi",
      "nation": "ITA",
      "role":   "V"
    }
  ]
}`;

/** docs/level3.md §11: openpiste/{tournament_id}/competition/{competition_id}/meta */
const SPEC_L3_COMPETITION_META = `{
  "protocol":       "OPP2",
  "version":        "1.0",
  "seq":            4,
  "competition_id": "mens-epee-individual",
  "tournament_id":  "wc-paris-2026",
  "weapon":         "E",
  "type":           "I",
  "category":       "Senior",
  "sex":            "M",
  "domain":         "I",
  "title":          "Men's Épée Individual",
  "status":         "R"
}`;

/** docs/level3.md §12 (individual): openpiste/{tournament_id}/competition/{competition_id}/athletes */
const SPEC_L3_COMPETITION_ATHLETES_INDIVIDUAL = `{
  "protocol":  "OPP2",
  "version":   "1.0",
  "seq":       5,
  "athletes": [
    {
      "id":           "32",
      "name":         "PANINI",
      "first_name":   "Bruno",
      "nation":       "ITA",
      "licence":      "ITA001234",
      "club":         "CS Pino Torinese",
      "laterality":   "R",
      "initial_rank": 3,
      "final_rank":   null,
      "status":       null,
      "photo_url":    "https://fie.org/athletes/32.jpg"
    }
  ]
}`;

/** docs/level3.md §12 (team): openpiste/{tournament_id}/competition/{competition_id}/athletes */
const SPEC_L3_COMPETITION_ATHLETES_TEAM = `{
  "protocol": "OPP2",
  "version":  "1.0",
  "seq":      6,
  "teams": [
    {
      "id":     "ita-team",
      "name":   "ITA",
      "nation": "ITA",
      "status": null,
      "members": [
        {
          "id":         "32",
          "name":       "PANINI",
          "first_name": "Bruno",
          "licence":    "ITA001234",
          "laterality": "R"
        }
      ]
    }
  ]
}`;

/** docs/level3.md §13: openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/meta */
const SPEC_L3_PHASE_META = `{
  "protocol":       "OPP2",
  "version":        "1.0",
  "seq":            7,
  "phase_id":       "1",
  "competition_id": "mens-epee-individual",
  "phase_type":     "pool",
  "title":          "Pool Round",
  "status":         "R",
  "nb_athletes":    200,
  "nb_qualifiers":  64
}`;

/** docs/level3.md §14: openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/pool/{pool_id}/composition */
const SPEC_L3_POOL_COMPOSITION = `{
  "protocol":       "OPP2",
  "version":        "1.0",
  "seq":            8,
  "pool_id":        "A1",
  "phase_id":       "1",
  "competition_id": "mens-epee-individual",
  "piste":          "5",
  "scheduled":      "09:00",
  "status":         "P",
  "athletes":       ["32", "28", "45", "67", "89", "12"]
}`;

/** docs/level3.md §15: openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/pool/{pool_id}/results */
const SPEC_L3_POOL_RESULTS = `{
  "protocol":       "OPP2",
  "version":        "1.0",
  "seq":            9,
  "pool_id":        "A1",
  "phase_id":       "1",
  "competition_id": "mens-epee-individual",
  "status":         "R",
  "results": [
    {
      "athlete_id":        "32",
      "rank":              1,
      "victories":         5,
      "touches_scored":    25,
      "touches_received":  15,
      "status":            "V"
    },
    {
      "athlete_id":        "28",
      "rank":              2,
      "victories":         4,
      "touches_scored":    21,
      "touches_received":  16,
      "status":            "V"
    }
  ]
}`;

/** docs/level3.md §16: openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/ranking */
const SPEC_L3_PHASE_RANKING = `{
  "protocol":       "OPP2",
  "version":        "1.0",
  "seq":            10,
  "phase_id":       "1",
  "competition_id": "mens-epee-individual",
  "status":         "F",
  "ranking": [
    {
      "rank":       1,
      "athlete_id": "32",
      "status":     "V"
    },
    {
      "rank":       2,
      "athlete_id": "28",
      "status":     "V"
    },
    {
      "rank":       null,
      "athlete_id": "45",
      "status":     "DNS"
    }
  ]
}`;

/** docs/level3.md §17: openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/tableau */
const SPEC_L3_PHASE_TABLEAU = `{
  "protocol":       "OPP2",
  "version":        "1.0",
  "seq":            11,
  "phase_id":       "2",
  "competition_id": "mens-epee-individual",
  "size":           64,
  "title":          "Tableau of 64",
  "status":         "R",
  "matches": [
    {
      "match_id":            "de-001",
      "position":            1,
      "athlete_left_id":     "32",
      "athlete_right_id":    "28",
      "score_left":          null,
      "score_right":         null,
      "status":              "P",
      "winner_id":           null,
      "loser_destination":   "classification-of-32"
    },
    {
      "match_id":            "de-002",
      "position":            2,
      "athlete_left_id":     "45",
      "athlete_right_id":    "67",
      "score_left":          15,
      "score_right":         12,
      "status":              "F",
      "winner_id":           "45",
      "loser_destination":   "classification-of-32"
    }
  ]
}`;

/** docs/level3.md §18: openpiste/{tournament_id}/match/{match_id} */
const SPEC_L3_MATCH = `{
  "protocol":       "OPP2",
  "version":        "1.0",
  "seq":            12,
  "match_id":       "de-007",
  "competition_id": "mens-epee-individual",
  "phase_id":       "2",
  "phase_type":     "DE",
  "pool_id":        null,
  "piste":          "podium",
  "referee_id":     "r1",
  "scheduled":      "14:30",
  "status":         "R",
  "athlete_left_id":  "32",
  "athlete_right_id": "28",
  "round":          1,
  "score_left":     null,
  "score_right":    null,
  "winner_id":      null
}`;

// ---------------------------------------------------------------------------
// Verbatim JSON example payloads from docs/level2.md (commit a4109643)
// ---------------------------------------------------------------------------

/** docs/level2.md §31.5: openpiste/{country}/{year}/{month}/{day}/{tournament_id}/identity */
const SPEC_L2_TOURNAMENT_IDENTITY = `{
  "protocol": "OPP2",
  "version":  "1.0",
  "tournament": {
    "id":         "eur-champ-2026",
    "name":       "European Fencing Championships 2026",
    "city":       "Genova",
    "country":    "ITA",
    "start_date": "2026-06-15",
    "end_date":   "2026-06-22",
    "organiser":  "EFC",
    "ext_id":     "EFC-2026-007"
  },
  "competitions": [
    {
      "id":       "efj-eq",
      "name":     "Junior Men's Épée Individual",
      "weapon":   "E",
      "type":     "I",
      "category": "Junior",
      "gender":   "M"
    },
    {
      "id":       "esf-foil",
      "name":     "Senior Women's Foil Individual",
      "weapon":   "F",
      "type":     "I",
      "category": "Senior",
      "gender":   "F"
    }
  ]
}`;

/** docs/level2.md §16: openpiste/{piste_id}/apparatus/match */
const SPEC_L2_APPARATUS_MATCH = `{
  "protocol":    "OPP2",
  "version":     "1.0",
  "seq":         46,
  "weapon":      "E",
  "type":        "I",
  "competition": "efj-eq",
  "phase_type":  "DE",
  "phase":       "3",
  "poule":       "A32",
  "match":       12,
  "round":       1,
  "periods":     3,
  "scheduled":   "13:15"
}`;

/** docs/level2.md §17: openpiste/{piste_id}/software/record */
const SPEC_L2_SOFTWARE_RECORD = `{
  "protocol":    "OPP2",
  "version":     "1.0",
  "seq":         53,
  "slot_id":     "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "competition": "efj-eq",
  "phase_type":  "pool",
  "label":       "Pool A",
  "active_bout": 3,
  "referee": {
    "id":     "132",
    "name":   "J. Smith",
    "nation": "GBR"
  },
  "referee2": {
    "id":     "145",
    "name":   "K. Andersson",
    "nation": "SWE"
  },
  "video_official": {
    "id":     "ref002",
    "name":   "L. Dubois",
    "nation": "FRA"
  },
  "assessor1": {
    "id":     "88",
    "name":   "R. Kim",
    "nation": "KOR"
  },
  "participants": [
    { "position": 1, "id": "32", "name": "B. Panini", "nation": "ITA", "club_abbr": "CSR" },
    { "position": 2, "id": "28", "name": "P. Martin", "nation": "FRA", "club_abbr": "CEP" },
    { "position": 3, "id": "15", "name": "A. Koch",   "nation": "GER", "club_abbr": "BFC" }
  ],
  "bouts": [
    {
      "id": 1,
      "left":   { "id": "32", "name": "B. Panini", "nation": "ITA" },
      "right":  { "id": "28", "name": "P. Martin", "nation": "FRA" },
      "result": { "left_score": 5, "right_score": 3, "left_status": "V", "right_status": "D" }
    },
    {
      "id": 2,
      "left":   { "id": "15", "name": "A. Koch",   "nation": "GER" },
      "right":  { "id": "32", "name": "B. Panini", "nation": "ITA" },
      "result": null
    },
    {
      "id": 3,
      "left":   { "id": "28", "name": "P. Martin", "nation": "FRA" },
      "right":  { "id": "15", "name": "A. Koch",   "nation": "GER" },
      "result": null
    }
  ]
}`;

const ALL_SPEC_L3_MESSAGES = [
	{
		topic: 'openpiste/wc-paris-2026/meta',
		kind: 'tournament_meta',
		payload: SPEC_L3_TOURNAMENT_META
	},
	{
		topic: 'openpiste/wc-paris-2026/pistes',
		kind: 'tournament_pistes',
		payload: SPEC_L3_TOURNAMENT_PISTES
	},
	{
		topic: 'openpiste/wc-paris-2026/officials',
		kind: 'tournament_officials',
		payload: SPEC_L3_TOURNAMENT_OFFICIALS
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-individual/meta',
		kind: 'competition_meta',
		payload: SPEC_L3_COMPETITION_META
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-individual/athletes',
		kind: 'competition_athletes',
		payload: SPEC_L3_COMPETITION_ATHLETES_INDIVIDUAL
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-team/athletes',
		kind: 'competition_athletes',
		payload: SPEC_L3_COMPETITION_ATHLETES_TEAM
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-individual/phase/1/meta',
		kind: 'phase_meta',
		payload: SPEC_L3_PHASE_META
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-individual/phase/1/pool/A1/composition',
		kind: 'pool_composition',
		payload: SPEC_L3_POOL_COMPOSITION
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-individual/phase/1/pool/A1/results',
		kind: 'pool_results',
		payload: SPEC_L3_POOL_RESULTS
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-individual/phase/1/ranking',
		kind: 'phase_ranking',
		payload: SPEC_L3_PHASE_RANKING
	},
	{
		topic: 'openpiste/wc-paris-2026/competition/mens-epee-individual/phase/2/tableau',
		kind: 'phase_tableau',
		payload: SPEC_L3_PHASE_TABLEAU
	},
	{
		topic: 'openpiste/wc-paris-2026/match/de-007',
		kind: 'match',
		payload: SPEC_L3_MATCH
	}
] as const;

const noopSocket = (): WebSocketLike => ({
	readyState: 1,
	binaryType: 'arraybuffer',
	send() {},
	close() {},
	addEventListener() {}
});

test('all 12 verbatim Level 3 spec payloads and verbatim Level 2 §31.5 identity parse locally and under §20 cloud prefix', () => {
	const parisCloud: CloudBridgePrefix = {
		country: 'FRA',
		startDate: '2026-04-12',
		tournamentId: 'wc-paris-2026'
	};

	for (const item of ALL_SPEC_L3_MESSAGES) {
		const localParsed = parseLevel3Message(item.topic, item.payload);
		assert.ok(localParsed && !localParsed.cleared, `local parse failed for ${item.topic}`);
		assert.equal(localParsed.kind, item.kind);
		assert.equal(localParsed.route.cloud, undefined);

		const cloudTopic = toCloudTopic(item.topic, parisCloud);
		assert.ok(cloudTopic, `toCloudTopic failed for ${item.topic}`);
		const cloudParsed = parseLevel3Message(cloudTopic, item.payload);
		assert.ok(cloudParsed && !cloudParsed.cleared, `cloud parse failed for ${cloudTopic}`);
		assert.equal(cloudParsed.kind, item.kind);
		assert.deepEqual(cloudParsed.route.cloud, parisCloud);
	}

	// Verbatim Level 2 §31.5 identity payload (cloud and local Option B)
	const cloudIdentityTopic = 'openpiste/ITA/2026/06/15/eur-champ-2026/identity';
	const cloudIdentity = parseLevel3Message(cloudIdentityTopic, SPEC_L2_TOURNAMENT_IDENTITY);
	assert.ok(cloudIdentity && cloudIdentity.kind === 'identity');
	assert.equal(cloudIdentity.payload.seq, undefined);
	assert.equal(cloudIdentity.payload.tournament.id, 'eur-champ-2026');
	assert.equal(cloudIdentity.payload.tournament.organiser, 'EFC');
	assert.equal(cloudIdentity.payload.tournament.ext_id, 'EFC-2026-007');
	assert.equal(cloudIdentity.payload.competitions.length, 2);
	assert.equal(cloudIdentity.payload.competitions[0]?.id, 'efj-eq');
	assert.equal(cloudIdentity.payload.competitions[1]?.id, 'esf-foil');

	const localIdentity = parseLevel3Message(
		'openpiste/eur-champ-2026/identity',
		SPEC_L2_TOURNAMENT_IDENTITY
	);
	assert.ok(localIdentity && localIdentity.kind === 'identity');
	assert.equal(localIdentity.route.cloud, undefined);
	assert.equal(localIdentity.payload.tournament.city, 'Genova');
});

test('verbatim spec payloads populate Level3Store and Level3LiveFeed with §19 piste join (score, clock, apparatus/match periods, software/record)', () => {
	const store = new Level3Store();
	const feed = new Level3LiveFeed({
		url: 'ws://openpiste.local:9001',
		createSocket: noopSocket
	});

	for (const item of ALL_SPEC_L3_MESSAGES) {
		assert.equal(store.ingest(item.topic, item.payload), true, `store failed on ${item.topic}`);
		assert.equal(
			feed.ingestMessage(item.topic, item.payload, 10_000, true),
			true,
			`feed failed on ${item.topic}`
		);
	}

	// Verify Level3Store reconstruction
	const view = store.tournaments.get('wc-paris-2026');
	assert.ok(view);
	assert.equal(view.meta?.name, 'Paris World Cup 2026');
	assert.equal(view.meta?.software?.name, 'ExampleCMS');
	assert.equal(view.pistes.length, 9);
	assert.equal(view.officials.length, 2);
	assert.equal(view.referees.length, 2);
	assert.equal(view.competitions.get('mens-epee-individual')?.meta?.title, "Men's Épée Individual");
	assert.equal(
		view.competitions.get('mens-epee-individual')?.roster?.athletes?.[0]?.name,
		'PANINI'
	);
	assert.equal(view.competitions.get('mens-epee-team')?.roster?.teams?.[0]?.id, 'ita-team');
	assert.equal(
		view.competitions.get('mens-epee-individual')?.phases.get('1')?.pools.get('A1')?.composition
			?.athletes.length,
		6
	);
	assert.equal(
		view.competitions.get('mens-epee-individual')?.phases.get('1')?.pools.get('A1')?.results
			?.results.length,
		2
	);
	assert.equal(
		view.competitions.get('mens-epee-individual')?.phases.get('1')?.ranking?.ranking.length,
		3
	);
	assert.equal(
		view.competitions.get('mens-epee-individual')?.phases.get('2')?.tableau?.matches.length,
		2
	);
	assert.equal(store.runningMatchesByPiste('wc-paris-2026').get('podium')?.match_id, 'de-007');

	// Verify Level3LiveFeed subscribed to podium piste for running match de-007 (§19)
	assert.deepEqual(feed.getSubscribedPistes(), ['openpiste/podium']);

	// Feed live Level 2 telemetry on podium: score + clock + verbatim §16 apparatus/match + §17 software/record
	feed.ingestMessage(
		'openpiste/podium/apparatus/score',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			seq: 40,
			left: { score: 11, yellow_card: false, red_cards: 0, black_card: false, status: 'U' },
			right: { score: 9, yellow_card: true, red_cards: 0, black_card: false, status: 'U' },
			priority: 'N'
		}),
		10_500
	);
	feed.ingestMessage(
		'openpiste/podium/apparatus/clock',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			running: true,
			time_ms: 142_000,
			time: '2:22'
		}),
		10_500
	);
	feed.ingestMessage('openpiste/podium/apparatus/match', SPEC_L2_APPARATUS_MATCH, 10_500, true);
	feed.ingestMessage('openpiste/podium/software/record', SPEC_L2_SOFTWARE_RECORD, 10_500, true);

	const podiumTel = feed.getPisteTelemetry('podium')!;
	assert.equal(podiumTel.match?.periods, 3);
	assert.equal(podiumTel.match?.totalRounds, 3);
	assert.equal(podiumTel.record?.label, 'Pool A');
	assert.equal(podiumTel.record?.referee?.name, 'J. Smith');

	const tournament = feed.getSelectedTournament()!;
	const match = tournament.matches.get('de-007')!;
	const joined = joinMatchWithLivePiste(match, tournament, podiumTel, 12_500);
	assert.equal(joined.live, true);
	assert.equal(joined.scoreLeft, 11);
	assert.equal(joined.scoreRight, 9);
	assert.equal(joined.refereeName, 'A. Fischer');
	assert.equal(joined.clockRunning, true);
	assert.equal(joined.clockText, '2:20');
	assert.equal(joined.piste.left.name, 'B. PANINI');
	assert.equal(joined.piste.context, 'Pool A');
	feed.close();
});

test('CMS reboot seq reset across >20 topics accepts all topics 1..25 without dropping topics 6..25', () => {
	const store = new Level3Store();
	const tid = 'wc-paris-2026';

	// Session 1: tournament_meta at seq 50 followed by 25 match topics at seq 51..75 (no timestamps)
	const meta1 = buildTournamentMeta({ tournament_id: tid, name: 'Paris 2026', year: 2026 }, 50);
	assert.equal(store.ingest(meta1.topic, meta1.payload), true);
	for (let i = 1; i <= 25; i++) {
		const m = buildMatch(
			tid,
			{
				match_id: `m-${String(i).padStart(2, '0')}`,
				competition_id: 'mens-epee-individual',
				phase_id: '1',
				phase_type: 'pool',
				status: 'R',
				athlete_left_id: '32',
				athlete_right_id: '28',
				score_left: 1,
				score_right: 0
			},
			50 + i
		);
		assert.equal(store.ingest(m.topic, m.payload), true);
	}
	assert.equal(store.tournaments.get(tid)?.matches.size, 25);

	// Duplicate exact seq in Session 1 is still rejected
	const dup = buildMatch(
		tid,
		{
			match_id: 'm-10',
			competition_id: 'mens-epee-individual',
			phase_id: '1',
			phase_type: 'pool',
			status: 'R',
			athlete_left_id: '32',
			athlete_right_id: '28',
			score_left: 99,
			score_right: 0
		},
		60
	);
	assert.equal(store.ingest(dup.topic, dup.payload), false);
	assert.equal(store.tournaments.get(tid)?.matches.get('m-10')?.score_left, 1);

	// Session 2 (after CMS reboot, NO timestamps): tournament_meta restarts at seq 1, followed by 25 matches (seq 2..26)
	const meta2 = buildTournamentMeta({ tournament_id: tid, name: 'Paris 2026', year: 2026 }, 1);
	assert.equal(store.ingest(meta2.topic, meta2.payload), true);
	for (let i = 1; i <= 25; i++) {
		const m = buildMatch(
			tid,
			{
				match_id: `m-${String(i).padStart(2, '0')}`,
				competition_id: 'mens-epee-individual',
				phase_id: '1',
				phase_type: 'pool',
				status: 'F',
				athlete_left_id: '32',
				athlete_right_id: '28',
				score_left: 5,
				score_right: 3,
				winner_id: '32'
			},
			i + 1
		);
		assert.equal(
			store.ingest(m.topic, m.payload),
			true,
			`post-reboot topic #${i} (seq=${i + 1}) must be accepted`
		);
	}

	const view = store.tournaments.get(tid)!;
	for (let i = 1; i <= 25; i++) {
		const entry = view.matches.get(`m-${String(i).padStart(2, '0')}`);
		assert.equal(entry?.status, 'F', `topic #${i} status not updated after reboot`);
		assert.equal(entry?.score_left, 5, `topic #${i} score_left not updated after reboot`);
	}

	// Duplicates in Session 2 are still rejected
	const dupSession2 = buildMatch(
		tid,
		{
			match_id: 'm-20',
			competition_id: 'mens-epee-individual',
			phase_id: '1',
			phase_type: 'pool',
			status: 'P',
			athlete_left_id: '32',
			athlete_right_id: '28',
			score_left: 0,
			score_right: 0
		},
		21
	);
	assert.equal(store.ingest(dupSession2.topic, dupSession2.payload), false);
	assert.equal(view.matches.get('m-20')?.status, 'F');
});

test('Level3Store isolates identity seq, does not wipe tournament on equal-seq update, and rejects delayed ts-less non-meta seq <= 5', () => {
	const store = new Level3Store();
	const tid = 'wc-paris-2026';

	const m1 = buildMatch(
		tid,
		{
			match_id: 'm-01',
			competition_id: 'mens-epee-individual',
			phase_id: '1',
			phase_type: 'pool',
			status: 'F',
			athlete_left_id: '32',
			athlete_right_id: '28',
			score_left: 5,
			score_right: 2,
			winner_id: '32'
		},
		100,
		10_000
	);
	const m2 = buildMatch(
		tid,
		{
			match_id: 'm-02',
			competition_id: 'mens-epee-individual',
			phase_id: '1',
			phase_type: 'pool',
			status: 'F',
			athlete_left_id: '32',
			athlete_right_id: '28',
			score_left: 5,
			score_right: 4,
			winner_id: '32'
		},
		101,
		10_000
	);
	assert.equal(store.ingest(m1.topic, m1.payload), true);
	assert.equal(store.ingest(m2.topic, m2.payload), true);

	// 1. Delayed ts-less QoS 1 non-meta topic with seq <= 5 MUST NOT overwrite seq 100 or wipe m-02's watermark.
	const delayedNonMeta = buildMatch(
		tid,
		{
			match_id: 'm-01',
			competition_id: 'mens-epee-individual',
			phase_id: '1',
			phase_type: 'pool',
			status: 'R',
			athlete_left_id: '32',
			athlete_right_id: '28',
			score_left: 1,
			score_right: 0
		},
		3
	);
	assert.equal(store.ingest(delayedNonMeta.topic, delayedNonMeta.payload), false);
	assert.equal(store.tournaments.get(tid)?.matches.get('m-01')?.score_left, 5);

	// 2. Identity update with lower/restarted seq and newer ISO ts MUST NOT wipe Level 3 watermarks.
	const id1 = buildTournamentIdentity({
		seq: 10,
		ts: '2026-04-12T10:00:00Z',
		tournament: {
			id: tid,
			name: 'Paris 2026',
			city: 'Paris',
			country: 'FRA',
			start_date: '2026-04-12',
			end_date: '2026-04-14'
		},
		competitions: []
	});
	const id2 = buildTournamentIdentity({
		seq: 1,
		ts: '2026-04-12T10:05:00Z',
		tournament: {
			id: tid,
			name: 'Paris 2026 Updated',
			city: 'Paris',
			country: 'FRA',
			start_date: '2026-04-12',
			end_date: '2026-04-14'
		},
		competitions: []
	});
	assert.equal(store.ingest(id1.topic, id1.payload), true);
	assert.equal(store.ingest(id2.topic, id2.payload), true);
	assert.equal(store.ingest(id1.topic, id1.payload), false);
	assert.equal(store.tournaments.get(tid)?.identity?.tournament.name, 'Paris 2026 Updated');

	// Stale m-02 (seq 50) MUST still be rejected because identity did NOT clear tourneySeq.
	const staleM2 = buildMatch(
		tid,
		{
			match_id: 'm-02',
			competition_id: 'mens-epee-individual',
			phase_id: '1',
			phase_type: 'pool',
			status: 'R',
			athlete_left_id: '32',
			athlete_right_id: '28',
			score_left: 0,
			score_right: 0
		},
		50,
		9_000
	);
	assert.equal(store.ingest(staleM2.topic, staleM2.payload), false);
	assert.equal(store.tournaments.get(tid)?.matches.get('m-02')?.score_left, 5);

	// 3. Equal seq with strictly newer ts on m-01 updates ONLY m-01 and MUST NOT wipe m-02's watermark.
	const sameSeqNewerTs = buildMatch(
		tid,
		{
			match_id: 'm-01',
			competition_id: 'mens-epee-individual',
			phase_id: '1',
			phase_type: 'pool',
			status: 'F',
			athlete_left_id: '32',
			athlete_right_id: '28',
			score_left: 5,
			score_right: 3,
			winner_id: '32'
		},
		100,
		20_000
	);
	assert.equal(store.ingest(sameSeqNewerTs.topic, sameSeqNewerTs.payload), true);
	assert.equal(store.tournaments.get(tid)?.matches.get('m-01')?.score_right, 3);
	// m-02 watermark (seq 101) is still intact, so stale seq 50 is still rejected.
	assert.equal(store.ingest(staleM2.topic, staleM2.payload), false);
	assert.equal(store.tournaments.get(tid)?.matches.get('m-02')?.score_left, 5);
});

test('§31.7 stale retained cloud clock stops ticking while live non-retained cloud ticks tolerate >10s clock skew', () => {
	const feed = new Level3LiveFeed({
		url: 'wss://broker.openpiste.org/mqtt',
		createSocket: noopSocket
	});
	const cloud: CloudBridgePrefix = {
		country: 'ITA',
		startDate: '2026-06-15',
		tournamentId: 'eur-champ-2026'
	};
	const now = Date.parse('2026-06-15T14:00:00.000Z');

	// Discover tournament via verbatim §31.5 identity
	assert.equal(
		feed.ingestMessage(
			'openpiste/ITA/2026/06/15/eur-champ-2026/identity',
			SPEC_L2_TOURNAMENT_IDENTITY,
			now,
			true
		),
		true
	);
	assert.equal(feed.getSelectedTournament()?.meta?.name, 'European Fencing Championships 2026');

	// 1. Venue bridge disconnected 30s ago: cloud broker replays RETAINED clock with running: true & ts 30s old
	feed.ingestMessage(
		'openpiste/ITA/2026/06/15/eur-champ-2026/17/apparatus/clock',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			ts: now - 30_000,
			running: true,
			time_ms: 112_000,
			time: '1:52'
		}),
		now,
		true
	);

	const tel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(tel.clock?.running, false);
	assert.equal(tel.clockStale, true);
	// Even 5 seconds later, displayed clock remains frozen at 1:52 (no countdown interpolation)
	assert.equal(formatInterpolatedClock(tel.clock, tel.clockReceivedAt, now + 5_000), '1:52');

	// 2. LIVE (retained: false) cloud clock tick with >10s device clock skew MUST stay running and interpolate
	feed.ingestMessage(
		'openpiste/ITA/2026/06/15/eur-champ-2026/17/apparatus/clock',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			ts: now - 30_000,
			running: true,
			time_ms: 112_000,
			time: '1:52'
		}),
		now,
		false
	);

	const liveTel = feed.getPisteTelemetry('17', cloud)!;
	assert.equal(liveTel.clock?.running, true);
	assert.equal(liveTel.clockStale, false);
	assert.equal(
		formatInterpolatedClock(liveTel.clock, liveTel.clockReceivedAt, now + 5_000),
		'1:47'
	);
	feed.close();
});
