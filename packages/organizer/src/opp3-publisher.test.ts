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
			pistes: ['1', '2', 'podium']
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
			{ id: 'ref-1', name: 'J. Smith', nation: 'GBR' },
			{ id: 'ref-2', name: 'A. Rossi', nation: 'ITA' }
		]
	};
}

test('buildTournamentSnapshot projects individual pools + DE + live running bout and passes verifyLevel3Consistency', () => {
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
	desk.write(...put('where', ev, drawn.pools[0]!.place, { piste: '1', referee: 'J. Smith' }));

	// Score the first bout (5-3) and leave the second bout live on piste 1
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
				piste: '1',
				source: 'machine',
				state: 'F',
				weapon: 'E',
				stopwatch: '2:15',
				priority: '',
				context: '',
				updatedAt: Date.now(),
				right: {
					name: bout1.right.name,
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
					name: bout1.left.name,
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
	expect(snap.competitions).toHaveLength(1);
	expect(snap.competitions[0]!.meta.status).toBe('R');
	expect(snap.competitions[0]!.roster.athletes).toHaveLength(4);
	expect(snap.matches).toHaveLength(6);

	const finished = snap.matches.filter((m) => m.status === 'F');
	const running = snap.matches.filter((m) => m.status === 'R');
	expect(finished).toHaveLength(1);
	expect(running).toHaveLength(1);
	expect(running[0]!.piste).toBe('1');
	expect(running[0]!.referee_id).toBe('ref-1');

	// Must pass full §19 consistency verification with zero errors
	expect(verifyLevel3Consistency(snap)).toEqual([]);

	// Round-trip through Level3Publisher -> Level3Store cleanly
	const pub = new Level3Publisher();
	const store = new Level3Store();
	const frames = pub.publish(snap, 1000);
	expect(frames.length).toBeGreaterThanOrEqual(10);
	for (const frame of frames) {
		expect(store.ingest(frame.topic, frame.payload)).toBe(true);
	}
	expect(store.runningMatchesByPiste('paris2026').get('1')?.match_id).toBe(running[0]!.match_id);

	// Now finish all remaining pool bouts and draw DE tableau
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

test('buildTournamentSnapshot projects team competitions with teams[] and members[] cleanly', () => {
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

	const snap = buildTournamentSnapshot({ data, state: desk.read() });
	expect(snap.competitions[0]!.meta.type).toBe('T');
	expect(snap.competitions[0]!.roster.teams).toHaveLength(2);
	expect(snap.competitions[0]!.roster.teams?.[0]?.members).toHaveLength(1);
	expect(verifyLevel3Consistency(snap)).toEqual([]);
});
