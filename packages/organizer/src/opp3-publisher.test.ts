// Unit tests for Fency CRDT-to-OPP3 tournament snapshot builder (opp3-publisher.ts).
import { expect, test } from 'vitest';
import { Level3Publisher, Level3Store, verifyLevel3Consistency } from '@fency/openpiste/level3';
import { keys, pools, put, score, tableau, tableScore } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { teamKeys } from '@fency/rules/team';
import type { MachinesCompetition } from './machines.ts';
import { buildTournamentSnapshot } from './opp3-publisher.ts';

function baseCompetition(): MachinesCompetition {
	return {
		competition: {
			id: 'comp-1',
			name: 'Paris World Cup 2026',
			slug: 'paris2026',
			starts: '2026-01-16',
			ends: '2026-01-18',
			venue: 'Stade Pierre de Coubertin',
			country: 'FRA',
			published: true,
			test: false,
			scope: 'club',
			pistes: ['1', '2', 'Podium']
		},
		events: [
			{
				id: 'sme-ind',
				weapon: 'epee',
				category: 'Senior',
				gender: 'men',
				participants: 'individual'
			}
		],
		referees: [
			{ id: 'ref-1', account: 'acc-ref-1', name: 'J. Smith', nation: 'GBR' },
			{ id: 'ref-2', name: 'A. Rossi', nation: 'ITA' },
			{ id: 'ref-email', name: 'private.ref@example.org', nation: 'FRA' }
		]
	};
}

function shortName(f: { given: string; family: string }): string {
	return `${f.given.charAt(0)}. ${f.family}`;
}

test('buildTournamentSnapshot matches real abbreviated OPP2/Cyrano names, excludes email PII, deduplicates pistes, and passes verifyLevel3Consistency', () => {
	const desk = new Log('desk');
	const ev = 'sme-ind';
	const ids = ['ath-1', 'ath-2', 'ath-3', 'ath-4'];
	const names: [string, string, string][] = [
		['Francois', 'Dupont', 'FRA'],
		['Lukasz', 'Kowalski', 'POL'],
		['Marco', 'Rossi', 'ITA'],
		['Alex', 'Smith', 'GBR']
	];
	ids.forEach((id, i) => {
		const [given, family, nation] = names[i]!;
		desk.write(keys.fencer(ev, id), { given, family, nation, club: 'CEP', rank: i + 1 });
		desk.write(keys.present(ev, id), true);
	});
	desk.write(keys.rounds(ev), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: false }
	]);
	desk.write(keys.pools(ev, 1), { id: 'p1', sizes: [4], order: ids });
	const drawn = pools(desk.read(), ev, 1)!;
	// Assign via `official` ID and lowercase 'podium' (should deduplicate with comp.pistes 'Podium')
	desk.write(
		...put('where', ev, drawn.pools[0]!.place, {
			piste: 'podium',
			referee: '',
			official: 'acc-ref-1'
		})
	);

	// Score bout 0 (5-3) and put bout 1 live with real OPP2/Cyrano abbreviated names ("F. Dupont")
	const bout0 = drawn.pools[0]!.bouts[0]!;
	const bout1 = drawn.pools[0]!.bouts[1]!;
	desk.write(...score(ev, drawn.draw, bout0.right.id, bout0.left.id, [5, 3], 'right'));

	const snap = buildTournamentSnapshot({
		data: baseCompetition(),
		state: desk.read(),
		liveBaseUrl: 'https://fency.events',
		appVersion: '0.1.99',
		livePistes: [
			{
				piste: 'Podium',
				source: 'machine',
				state: 'F',
				weapon: 'E',
				stopwatch: '2:15',
				priority: '',
				context: '',
				updatedAt: Date.now(),
				right: {
					name: shortName(bout1.right),
					score: '3',
					nation: bout1.right.nation,
					status: '',
					yellow: false,
					red: false,
					light: false,
					white: false,
					pcard: ''
				},
				left: {
					name: shortName(bout1.left),
					score: '2',
					nation: bout1.left.nation,
					status: '',
					yellow: false,
					red: false,
					light: false,
					white: false,
					pcard: ''
				}
			}
		]
	});

	expect(snap.meta.tournament_id).toBe('paris2026');
	expect(snap.meta.nation).toBe('FRA');
	expect(snap.meta.domain).toBe('C');
	expect(snap.meta.live_url).toBe('https://fency.events/live/paris2026');
	expect(snap.meta.software?.version).toBe('0.1.99');
	// Email-named referee must NEVER be published to public retained officials
	expect(snap.referees.some((r) => r.name.includes('@'))).toBe(false);
	// Case-insensitive piste dedup keeps 'Podium' once
	expect(snap.pistes.filter((p) => p.toLowerCase() === 'podium')).toEqual(['Podium']);

	const finished = snap.matches.filter((m) => m.status === 'F');
	const running = snap.matches.filter((m) => m.status === 'R');
	expect(finished).toHaveLength(1);
	expect(finished[0]!.score_right).toBe(5);
	expect(finished[0]!.score_left).toBe(3);
	expect(running).toHaveLength(1);
	expect(running[0]!.piste).toBe('Podium');
	expect(running[0]!.referee_id).toBe('ref-1');
	// H4: live provisional scores stay on Level 2 apparatus/score; Level 3 carries null until finished.
	expect(running[0]!.score_right).toBeNull();
	expect(running[0]!.score_left).toBeNull();
	// M4: athlete family names are uppercased.
	expect(snap.competitions[0]!.roster.athletes?.map((a) => a.name)).toEqual([
		'DUPONT',
		'KOWALSKI',
		'ROSSI',
		'SMITH'
	]);

	expect(verifyLevel3Consistency(snap)).toEqual([]);

	const pub = new Level3Publisher();
	const store = new Level3Store();
	const frames = pub.publish(snap, 1000);
	expect(frames.length).toBeGreaterThanOrEqual(10);
	for (const frame of frames) {
		expect(store.ingest(frame.topic, frame.payload)).toBe(true);
	}
	expect(store.runningMatchesByPiste('paris2026').get('Podium')?.match_id).toBe(
		running[0]!.match_id
	);

	// Finish pool bouts and draw DE tableau
	for (const b of drawn.pools[0]!.bouts.slice(1)) {
		desk.write(...score(ev, drawn.draw, b.right.id, b.left.id, [5, 2], 'right'));
	}
	const completedPools = pools(desk.read(), ev, 1)!;
	desk.write(keys.tableau(ev, 1), {
		id: 't1',
		pools: completedPools.draw,
		seeds: completedPools.ranking.map((r) => r.id)
	});
	const drawnTable = tableau(desk.read(), ev, 1)!;
	const semi0 = drawnTable.tables[0]!.bouts[0]!;
	desk.write(
		...tableScore(
			ev,
			drawnTable.id,
			semi0.key,
			[semi0.top!.fencer.id, semi0.bottom!.fencer.id],
			[15, 11],
			'top'
		)
	);

	const deSnap = buildTournamentSnapshot({ data: baseCompetition(), state: desk.read() });
	expect(verifyLevel3Consistency(deSnap)).toEqual([]);
	expect(
		deSnap.competitions[0]!.phases.some((p) => p.meta.phase_type === 'DE' && Boolean(p.tableau))
	).toBe(true);
	// H4: unresolved Final slot is in phase/tableau but NOT emitted as match/{match_id}.
	const deMatches = deSnap.matches.filter((m) => m.phase_type === 'DE');
	expect(deMatches).toHaveLength(2);
	expect(deMatches.every((m) => m.pool_id === null)).toBe(true);
	expect(deMatches.every((m) => m.athlete_left_id !== null && m.athlete_right_id !== null)).toBe(
		true
	);
});

test('buildTournamentSnapshot maps pool Did not start / Did not finish withdrawals to DNS / DNF', () => {
	const desk = new Log('desk');
	const ev = 'sme-ind';
	const ids = ['ath-1', 'ath-2', 'ath-3', 'ath-4'];
	ids.forEach((id, i) => {
		desk.write(keys.fencer(ev, id), {
			given: `Fencer${i + 1}`,
			family: `Family${i + 1}`,
			nation: 'FRA',
			club: 'CEP',
			rank: i + 1
		});
		desk.write(keys.present(ev, id), true);
	});
	desk.write(keys.rounds(ev), [{ kind: 'pools', hits: 5 }]);
	desk.write(keys.pools(ev, 1), { id: 'p1', sizes: [4], order: ids });
	const drawn = pools(desk.read(), ev, 1)!;
	// ath-4 withdraws before fencing -> DNS in pool and final standings
	desk.write(keys.out(ev, drawn.draw, 'ath-4'), 'withdrew');
	// Score remaining 3-fencer bouts so standings finalize
	for (const b of drawn.pools[0]!.bouts) {
		if (b.left.id === 'ath-4' || b.right.id === 'ath-4') continue;
		desk.write(...score(ev, drawn.draw, b.right.id, b.left.id, [5, 2], 'right'));
	}

	const snap = buildTournamentSnapshot({ data: baseCompetition(), state: desk.read() });
	const ath4 = snap.competitions[0]!.roster.athletes?.find((a) => a.id === 'ath-4');
	expect(ath4?.status).toBe('DNS');
	expect(verifyLevel3Consistency(snap)).toEqual([]);
});

test('buildTournamentSnapshot projects team competitions, live team status + round, null provisional scores, and x_fency rank fields', () => {
	const desk = new Log('desk');
	const ev = 'sme-team';
	const data = baseCompetition();
	data.events = [
		{
			id: ev,
			weapon: 'epee',
			category: 'Senior',
			gender: 'men',
			participants: 'team'
		}
	];
	desk.write(teamKeys.team(ev, 'team-fra'), { name: 'FRANCE', nation: 'FRA', club: '', rank: 1 });
	desk.write(teamKeys.team(ev, 'team-ita'), { name: 'ITALY', nation: 'ITA', club: '', rank: 2 });
	desk.write(teamKeys.member(ev, 'team-fra', 'mem-1'), {
		given: 'Francois',
		family: 'Dupont',
		nation: 'FRA',
		club: 'CEP'
	});
	desk.write(teamKeys.member(ev, 'team-ita', 'mem-2'), {
		given: 'Marco',
		family: 'Rossi',
		nation: 'ITA',
		club: 'CSR'
	});
	desk.write(keys.present(ev, 'team-fra'), true);
	desk.write(keys.present(ev, 'team-ita'), true);
	desk.write(keys.rounds(ev), [{ kind: 'de', hits: 45, third: false }]);
	desk.write(keys.tableau(ev, 1), { id: 't1', pools: '', seeds: ['team-fra', 'team-ita'] });
	const drawnTable = tableau(desk.read(), ev, 1)!;
	const finalBout = drawnTable.tables[0]!.bouts[0]!;
	const relayMatchId = `${drawnTable.id}/${finalBout.key}`;
	desk.write(...put('where', ev, finalBout.place, { piste: '1', referee: 'J. Smith' }));
	// Record leg 1 (5-3) so the relay is actively in leg 2
	desk.write(teamKeys.leg(ev, relayMatchId, 1), {
		cumulative: [5, 3],
		endedBy: 'target'
	});

	// Between legs (no live piste state yet): status 'R' & leg 2 project, but provisional scores stay null (H4).
	const betweenLegs = buildTournamentSnapshot({
		data,
		state: desk.read(),
		livePistes: []
	});
	expect(betweenLegs.matches[0]!.status).toBe('R');
	expect(betweenLegs.matches[0]!.round).toBe(2);
	expect(betweenLegs.matches[0]!.pool_id).toBeNull();
	expect(betweenLegs.matches[0]!.score_right).toBeNull();
	expect(betweenLegs.matches[0]!.score_left).toBeNull();
	const betweenTableauMatch = betweenLegs.competitions[0]!.phases[0]!.tableau!.matches[0]!;
	expect(betweenTableauMatch.score_right).toBeNull();
	expect(betweenTableauMatch.score_left).toBeNull();

	const snap = buildTournamentSnapshot({
		data,
		state: desk.read(),
		livePistes: [
			{
				piste: '1',
				source: 'machine',
				state: 'F',
				weapon: 'E',
				stopwatch: '2:40',
				priority: '',
				context: 'Final',
				updatedAt: Date.now(),
				right: {
					name: 'F. Dupont',
					score: '7',
					nation: 'FRA',
					status: '',
					yellow: false,
					red: false,
					light: false,
					white: false,
					pcard: ''
				},
				left: {
					name: 'M. Rossi',
					score: '4',
					nation: 'ITA',
					status: '',
					yellow: false,
					red: false,
					light: false,
					white: false,
					pcard: ''
				},
				team: {
					leg: 2,
					totalLegs: 9,
					target: 10,
					rightTeam: 'FRANCE',
					leftTeam: 'ITALY'
				}
			}
		]
	});

	expect(snap.competitions[0]!.meta.type).toBe('T');
	expect(snap.competitions[0]!.meta.status).toBe('R');
	const teams = snap.competitions[0]!.roster.teams!;
	expect(teams).toHaveLength(2);
	expect(teams[0]!.members).toHaveLength(1);
	expect(teams[0]!.members[0]!.name).toBe('DUPONT');
	expect(teams[1]!.members[0]!.name).toBe('ROSSI');
	// M5: vendor-prefixed team rank fields instead of unprefixed initial_rank / final_rank.
	expect(teams[0]!.x_fency_initial_rank).toBe(1);
	expect(teams[0]!.x_fency_final_rank).toBeNull();
	expect('initial_rank' in teams[0]!).toBe(false);
	expect('final_rank' in teams[0]!).toBe(false);
	expect(snap.matches[0]!.status).toBe('R');
	expect(snap.matches[0]!.round).toBe(2);
	expect(snap.matches[0]!.score_right).toBeNull();
	expect(snap.matches[0]!.score_left).toBeNull();
	expect(verifyLevel3Consistency(snap)).toEqual([]);
});

test('H4: omits DE byes and unresolved slots from match/{match_id} while keeping them in phase/tableau with pool_id: null on resolved DE matches', () => {
	const desk = new Log('desk');
	const ev = 'sme-ind';
	const ids = ['ath-1', 'ath-2', 'ath-3'];
	ids.forEach((id, i) => {
		desk.write(keys.fencer(ev, id), {
			given: `Given${i + 1}`,
			family: `Family${i + 1}`,
			nation: 'FRA',
			club: 'CEP',
			rank: i + 1
		});
		desk.write(keys.present(ev, id), true);
	});
	desk.write(keys.rounds(ev), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(ev, 1), { id: 't1', pools: '', seeds: ids });
	const drawnTable = tableau(desk.read(), ev, 1)!;
	const semiLive = drawnTable.tables[0]!.bouts.find((b) => !b.bye)!;
	desk.write(...put('where', ev, semiLive.place, { piste: '1', time: '14:30' }));

	const snap = buildTournamentSnapshot({
		data: baseCompetition(),
		state: desk.read(),
		livePistes: [
			{
				piste: '1',
				source: 'machine',
				state: 'F',
				weapon: 'E',
				stopwatch: '2:10',
				priority: '',
				context: '',
				updatedAt: Date.now(),
				right: {
					name: `${semiLive.top!.fencer.given.charAt(0)}. ${semiLive.top!.fencer.family}`,
					score: '9',
					nation: 'FRA',
					status: '',
					yellow: false,
					red: false,
					light: false,
					white: false,
					pcard: ''
				},
				left: {
					name: `${semiLive.bottom!.fencer.given.charAt(0)}. ${semiLive.bottom!.fencer.family}`,
					score: '8',
					nation: 'FRA',
					status: '',
					yellow: false,
					red: false,
					light: false,
					white: false,
					pcard: ''
				}
			}
		]
	});

	// Tableau has 2 semifinal entries (1 bye + 1 real) and 1 unresolved final entry.
	const phases = snap.competitions[0]!.phases;
	expect(phases).toHaveLength(2);
	expect(phases[0]!.tableau!.matches).toHaveLength(2);
	expect(phases[1]!.tableau!.matches).toHaveLength(1);
	const byeTableauEntry = phases[0]!.tableau!.matches.find((m) => m.status === 'F')!;
	expect(byeTableauEntry.winner_id).toBe('ath-1');
	expect(byeTableauEntry.score_left).toBeNull();
	expect(byeTableauEntry.score_right).toBeNull();
	const runningTableauEntry = phases[0]!.tableau!.matches.find((m) => m.status === 'R')!;
	expect(runningTableauEntry.score_left).toBeNull();
	expect(runningTableauEntry.score_right).toBeNull();

	// Only the single resolved non-bye semifinal appears in match/{match_id}.
	expect(snap.matches).toHaveLength(1);
	const m = snap.matches[0]!;
	expect(m.pool_id).toBeNull();
	expect(m.scheduled).toBe('14:30');
	expect(m.status).toBe('R');
	expect(m.score_left).toBeNull();
	expect(m.score_right).toBeNull();
	expect(verifyLevel3Consistency(snap)).toEqual([]);

	// Once the semifinal finishes, final scores appear and the Final becomes a match/{match_id}.
	desk.write(
		...tableScore(
			ev,
			drawnTable.id,
			semiLive.key,
			[semiLive.top!.fencer.id, semiLive.bottom!.fencer.id],
			[15, 12],
			'top'
		)
	);
	const afterSemi = buildTournamentSnapshot({ data: baseCompetition(), state: desk.read() });
	expect(afterSemi.matches).toHaveLength(2);
	const finishedSemi = afterSemi.matches.find((x) => x.status === 'F')!;
	expect(finishedSemi.score_right).toBe(15);
	expect(finishedSemi.score_left).toBe(12);
	const pendingFinal = afterSemi.matches.find((x) => x.status === 'P')!;
	expect(pendingFinal.pool_id).toBeNull();
	expect(pendingFinal.athlete_left_id).not.toBeNull();
	expect(pendingFinal.athlete_right_id).not.toBeNull();
	expect(pendingFinal.score_left).toBeNull();
	expect(pendingFinal.score_right).toBeNull();
	expect(verifyLevel3Consistency(afterSemi)).toEqual([]);
});

test('H5: redacts hidden minors in individual and team rosters while preserving bracket geometry', () => {
	const desk = new Log('desk');
	const indEv = 'u15-ind';
	const teamEv = 'u15-team';
	const data = baseCompetition();
	data.events = [
		{
			id: indEv,
			weapon: 'foil',
			category: 'U15',
			gender: 'mixed',
			participants: 'individual'
		},
		{
			id: teamEv,
			weapon: 'foil',
			category: 'U15',
			gender: 'mixed',
			participants: 'team'
		}
	];

	// Individual: one hidden minor and one visible athlete
	desk.write(keys.fencer(indEv, 'minor-1'), {
		given: 'Secret',
		family: 'Child',
		nation: 'GBR',
		club: 'Private School',
		licence: 'GBR99999',
		rank: 1,
		hidden: true
	});
	desk.write(keys.fencer(indEv, 'vis-1'), {
		given: 'Claire',
		family: 'Müller',
		nation: 'GER',
		club: 'FC Tauber',
		licence: 'GER12345',
		rank: 2
	});
	desk.write(keys.present(indEv, 'minor-1'), true);
	desk.write(keys.present(indEv, 'vis-1'), true);
	desk.write(keys.rounds(indEv), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(indEv, 1), { id: 't1', pools: '', seeds: ['minor-1', 'vis-1'] });

	// Team: one hidden team (all members must be redacted) + one visible team with one hidden member
	desk.write(teamKeys.team(teamEv, 'team-hidden'), {
		name: 'Youth Academy',
		nation: 'GBR',
		club: 'Private School',
		rank: 1,
		hidden: true
	});
	desk.write(teamKeys.member(teamEv, 'team-hidden', 'tm-h1'), {
		given: 'Alice',
		family: 'Secret',
		nation: 'GBR',
		club: 'Private School',
		licence: 'GBR111'
	});
	desk.write(teamKeys.team(teamEv, 'team-visible'), {
		name: 'Public Club',
		nation: 'FRA',
		club: 'CEP',
		rank: 2
	});
	desk.write(teamKeys.member(teamEv, 'team-visible', 'tm-v1'), {
		given: 'Bob',
		family: 'Protected',
		nation: 'FRA',
		club: 'CEP',
		licence: 'FRA222',
		hidden: true
	});
	desk.write(teamKeys.member(teamEv, 'team-visible', 'tm-v2'), {
		given: 'Luc',
		family: 'Martin',
		nation: 'FRA',
		club: 'CEP',
		licence: 'FRA333'
	});
	desk.write(keys.present(teamEv, 'team-hidden'), true);
	desk.write(keys.present(teamEv, 'team-visible'), true);
	desk.write(keys.rounds(teamEv), [{ kind: 'de', hits: 45, third: false }]);
	desk.write(keys.tableau(teamEv, 1), {
		id: 't2',
		pools: '',
		seeds: ['team-hidden', 'team-visible']
	});

	const snap = buildTournamentSnapshot({ data, state: desk.read() });

	const indRoster = snap.competitions[0]!.roster.athletes!;
	const hiddenAth = indRoster.find((a) => a.id === 'minor-1')!;
	expect(hiddenAth.name).toBe('WITHHELD');
	expect(hiddenAth.nation).toBe('GBR');
	expect(hiddenAth.initial_rank).toBe(1);
	expect(hiddenAth.first_name).toBeUndefined();
	expect(hiddenAth.club).toBeUndefined();
	expect(hiddenAth.licence).toBeUndefined();
	expect(hiddenAth.photo_url).toBeUndefined();

	// M4 check: accented surname uppercased with 'en' locale
	const visAth = indRoster.find((a) => a.id === 'vis-1')!;
	expect(visAth.name).toBe('MÜLLER');
	expect(visAth.first_name).toBe('Claire');

	const teamRoster = snap.competitions[1]!.roster.teams!;
	const hiddenTeam = teamRoster.find((t) => t.id === 'team-hidden')!;
	expect(hiddenTeam.name).toBe('WITHHELD');
	expect(hiddenTeam.nation).toBe('GBR');
	expect(hiddenTeam.x_fency_initial_rank).toBe(1);
	expect(hiddenTeam.members).toEqual([{ id: 'tm-h1', name: 'WITHHELD' }]);

	const visibleTeam = teamRoster.find((t) => t.id === 'team-visible')!;
	expect(visibleTeam.name).toBe('Public Club');
	const redactedMember = visibleTeam.members.find((m) => m.id === 'tm-v1')!;
	expect(redactedMember).toEqual({ id: 'tm-v1', name: 'WITHHELD' });
	const visibleMember = visibleTeam.members.find((m) => m.id === 'tm-v2')!;
	expect(visibleMember).toEqual({
		id: 'tm-v2',
		name: 'MARTIN',
		first_name: 'Luc',
		licence: 'FRA333'
	});

	// Bracket geometry remains intact and passes consistency verification.
	expect(snap.matches).toHaveLength(2);
	expect(verifyLevel3Consistency(snap)).toEqual([]);
});

test('M5: falls back to tournament IOC nation for unset athlete, team, and referee nations', () => {
	const desk = new Log('desk');
	const data = baseCompetition();
	data.competition.country = 'gbr';
	data.events = [
		{ id: 'ind', weapon: 'epee', participants: 'individual' },
		{ id: 'team', weapon: 'epee', participants: 'team' }
	];
	data.referees = [{ id: 'ref-no-nat', name: 'P. Referee', nation: '' }];

	desk.write(keys.fencer('ind', 'a1'), { given: 'Sam', family: 'Lee', nation: '', club: 'Club' });
	desk.write(keys.fencer('ind', 'a2'), {
		given: 'Pat',
		family: 'Kim',
		nation: 'KOR',
		club: 'Club'
	});
	desk.write(teamKeys.team('team', 't1'), { name: 'Home Squad', nation: '', club: '' });

	const snap = buildTournamentSnapshot({ data, state: desk.read() });
	expect(snap.referees[0]!.nation).toBe('GBR');
	expect(snap.competitions[0]!.roster.athletes?.find((a) => a.id === 'a1')?.nation).toBe('GBR');
	expect(snap.competitions[0]!.roster.athletes?.find((a) => a.id === 'a2')?.nation).toBe('KOR');
	expect(snap.competitions[1]!.roster.teams?.[0]?.nation).toBe('GBR');

	// When tournament country is also unset, nation stays ''.
	const noCountryData = {
		...data,
		competition: { ...data.competition, country: '' }
	};
	const noCountrySnap = buildTournamentSnapshot({ data: noCountryData, state: desk.read() });
	expect(noCountrySnap.referees[0]!.nation).toBe('');
	expect(noCountrySnap.competitions[0]!.roster.athletes?.find((a) => a.id === 'a1')?.nation).toBe(
		''
	);
	expect(noCountrySnap.competitions[1]!.roster.teams?.[0]?.nation).toBe('');
});

test('M6 & L2: prefers live Level 2 piste casing, filters invalid MQTT piste segments, uses level3CompetitionId, and keeps pool/composition clean', () => {
	const desk = new Log('desk');
	const rawEventId = 'Men Epee / 2026';
	const data = baseCompetition();
	data.competition.pistes = ['Podium', 'Piste 1', 'bad/piste', 'a+b', 'c#d', '_provision', '2'];
	data.events = [
		{
			id: rawEventId,
			weapon: 'epee',
			category: 'Senior',
			gender: 'men',
			participants: 'individual'
		}
	];
	const ids = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
	ids.forEach((id, i) => {
		desk.write(keys.fencer(rawEventId, id), {
			given: `G${i + 1}`,
			family: `F${i + 1}`,
			nation: 'FRA',
			club: 'CEP',
			rank: i + 1
		});
		desk.write(keys.present(rawEventId, id), true);
	});
	desk.write(keys.rounds(rawEventId), [{ kind: 'pools', hits: 5 }]);
	desk.write(keys.pools(rawEventId, 1), { id: 'p1', sizes: [3, 3], order: ids });
	const drawn = pools(desk.read(), rawEventId, 1)!;

	// Pool 1 assigned to 'PODIUM' at '9:05'; Pool 2 left unassigned with invalid piste 'Piste 1'
	desk.write(
		...put('where', rawEventId, drawn.pools[0]!.place, {
			piste: 'PODIUM',
			referee: '',
			time: '9:05'
		})
	);
	desk.write(
		...put('where', rawEventId, drawn.pools[1]!.place, {
			piste: 'Piste 1',
			referee: '',
			time: ''
		})
	);

	const bout0 = drawn.pools[0]!.bouts[0]!;
	const podiumLive = {
		piste: 'podium',
		source: 'machine' as const,
		state: 'F' as const,
		weapon: 'E' as const,
		stopwatch: '2:50',
		priority: '' as const,
		context: '',
		updatedAt: Date.now(),
		right: {
			name: `${bout0.right.given.charAt(0)}. ${bout0.right.family}`,
			score: '2',
			nation: 'FRA',
			status: '',
			yellow: false,
			red: false,
			light: false,
			white: false,
			pcard: ''
		},
		left: {
			name: `${bout0.left.given.charAt(0)}. ${bout0.left.family}`,
			score: '1',
			nation: 'FRA',
			status: '',
			yellow: false,
			red: false,
			light: false,
			white: false,
			pcard: ''
		}
	};
	const snap = buildTournamentSnapshot({
		data,
		state: desk.read(),
		activePisteBouts: [
			{
				piste: 'podium',
				eventId: rawEventId,
				leftId: bout0.left.id,
				rightId: bout0.right.id
			}
		],
		livePistes: [podiumLive]
	});

	// M6: competition_id matches level3CompetitionId
	expect(snap.competitions[0]!.meta.competition_id).toBe('men-epee-2026');
	// M6: live apparatus casing 'podium' wins over comp.pistes 'Podium', invalid segments filtered out
	expect(snap.pistes).toEqual(['2', 'podium']);

	const pool1 = snap.competitions[0]!.phases[0]!.pools![0]!;
	const pool2 = snap.competitions[0]!.phases[0]!.pools![1]!;
	expect(pool1.composition.piste).toBe('podium');
	expect(pool1.composition.scheduled).toBe('09:05');
	// L2: pool/composition.status remains 'P' while pool/results.status tracks 'R'
	expect(pool1.composition.status).toBe('P');
	expect(pool1.results?.status).toBe('R');
	// L2: unassigned/invalid piste omitted from pool/composition (not piste: null)
	expect('piste' in pool2.composition).toBe(false);
	expect('scheduled' in pool2.composition).toBe(false);

	const runningPoolMatch = snap.matches.find((m) => m.pool_id === '1' && m.status === 'R')!;
	expect(runningPoolMatch.piste).toBe('podium');
	expect(runningPoolMatch.scheduled).toBe('09:05');
	expect(runningPoolMatch.status).toBe('R');

	const unassignedPoolMatch = snap.matches.find((m) => m.pool_id === '2')!;
	expect(unassignedPoolMatch.piste).toBeNull();
	expect('scheduled' in unassignedPoolMatch).toBe(false);

	expect(verifyLevel3Consistency(snap)).toEqual([]);

	// Verify pool/composition is NOT republished when the bout finishes while apparatus remains on 'podium'
	const pub = new Level3Publisher();
	pub.publish(snap, 1000);
	desk.write(...score(rawEventId, drawn.draw, bout0.right.id, bout0.left.id, [5, 2], 'right'));
	const afterFinish = buildTournamentSnapshot({
		data,
		state: desk.read(),
		livePistes: [{ ...podiumLive, state: 'W' }]
	});
	const diffFrames = pub.publish(afterFinish, 2000);
	expect(diffFrames.some((f) => f.topic.endsWith('/pool/1/composition'))).toBe(false);
	expect(diffFrames.some((f) => f.topic.endsWith('/pool/1/results'))).toBe(true);
});
