// Unit tests for Fency CRDT-to-OPP3 tournament snapshot builder (opp3-publisher.ts).
import { expect, test } from 'vitest';
import { Level3Publisher, Level3Store, verifyLevel3Consistency } from '@fency/opp2/level3';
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
	expect(running).toHaveLength(1);
	expect(running[0]!.piste).toBe('Podium');
	expect(running[0]!.referee_id).toBe('ref-1');
	expect(running[0]!.score_right).toBe(3);
	expect(running[0]!.score_left).toBe(2);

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

test('buildTournamentSnapshot projects team competitions, live team matches, and relay intermediate scores + round', () => {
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

	// Between legs (no live piste state yet): CRDT relay intermediate score & leg 2 still project.
	const betweenLegs = buildTournamentSnapshot({
		data,
		state: desk.read(),
		livePistes: []
	});
	expect(betweenLegs.matches[0]!.status).toBe('R');
	expect(betweenLegs.matches[0]!.round).toBe(2);
	expect(betweenLegs.matches[0]!.score_right).toBe(5);
	expect(betweenLegs.matches[0]!.score_left).toBe(3);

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
	expect(snap.competitions[0]!.roster.teams).toHaveLength(2);
	expect(snap.competitions[0]!.roster.teams?.[0]?.members).toHaveLength(1);
	expect(snap.matches[0]!.status).toBe('R');
	expect(snap.matches[0]!.round).toBe(2);
	expect(snap.matches[0]!.score_right).toBe(7);
	expect(snap.matches[0]!.score_left).toBe(4);
	expect(verifyLevel3Consistency(snap)).toEqual([]);
});
