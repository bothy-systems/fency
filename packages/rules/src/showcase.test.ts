import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fencers, pools, stages, standings, tableau } from './competition.ts';
import { evaluateLiveUsfa, publicRefereeRoster, stripAssignments } from './live-view.ts';
import { Log } from './log.ts';
import { buildTimetable } from './schedule.ts';
import {
	SHOWCASE_PISTES,
	SHOWCASE_REFEREES,
	showcaseBarrageLog,
	showcaseCompetitionLogs,
	showcaseLog,
	showcaseRepechageLog,
	showcaseSparringLog,
	showcaseTeamRelayLog
} from './showcase.ts';
import { sparringBouts, sparringStandings } from './sparring.ts';
import { relayMatchFromState, teamMembers } from './team.ts';

test('Senior Men’s Foil showcase completes 4 pools, cut at 16, 3rd-place fence-off, and USFA event rating', () => {
	const state = new Log('server', showcaseLog('e1', 'desk')).read();
	const drawn = pools(state, 'e1');
	assert.equal(drawn?.pools.length, 4);
	assert.equal(drawn?.fenced, drawn?.bouts);
	const table = tableau(state, 'e1');
	assert.equal(table?.finished, true);
	assert.equal(table?.placements.length, 1);
	const results = standings(state, 'e1');
	assert.equal(results?.final, true);
	assert.equal(results?.places.length, 24);
	assert.equal(results?.places[0]?.fencer.family, 'ASHBY');
	// Third place is decided outright (3rd & 4th distinct, not tied 3rd).
	assert.equal(results?.places[2]?.place, 3);
	assert.equal(results?.places[3]?.place, 4);
	const all = fencers(state, 'e1');
	const usfa = evaluateLiveUsfa(
		all,
		new Set(all.map((f) => f.id)),
		results,
		{ country: 'GBR', starts: '2026-12-07' },
		{ category: 'Senior', participants: 'individual', format: 'standard' }
	);
	assert.ok(usfa.eventRating, 'expected USFA event rating badge');
});

test('Senior Women’s Épée showcase runs live FIE repêchage from T16 with video referees and active pistes', () => {
	const state = new Log('server', showcaseRepechageLog('e2', 'desk')).read();
	const drawn = pools(state, 'e2');
	assert.equal(drawn?.ranking[15]?.place, 16);
	assert.equal(drawn?.ranking[16]?.place, 17);
	const table = tableau(state, 'e2');
	assert.ok(table);
	assert.equal(table.seeds.length, 16);
	assert.equal(table.finished, false);
	assert.equal(table.repechage.length > 0, true);
	const activeMain = table.tables[1]?.bouts.filter((b) => b.top && b.bottom && !b.winner) ?? [];
	const activeRep = table.repechage[0]?.bouts.filter((b) => b.top && b.bottom && !b.winner) ?? [];
	assert.equal(activeMain.length, 2);
	assert.equal(activeRep.length, 4);
	assert.ok(
		activeMain.every((b) => b.where.piste && b.where.referee && b.where.assistants?.length)
	);
});

test('Senior Mixed Sabre showcase has an active 3-way cut-line barrage with 1 scored and 2 live bouts', () => {
	const state = new Log('server', showcaseBarrageLog('e3', 'desk')).read();
	const stage = stages(state, 'e3')[0];
	assert.equal(stage?.kind, 'pools');
	assert.ok(stage.barrage, 'expected active barrage across cut line');
	assert.equal(stage.barrage.complete, false);
	assert.equal(stage.barrage.ranking.length, 3);
	assert.equal(stage.barrage.spots, 1);
	assert.equal(stage.barrage.place, 8);
	assert.equal(stage.barrage.bouts.filter((b) => b.result).length, 1);
	assert.equal(stage.barrage.remaining, 2);
});

test('Senior Men’s Épée Team showcase has 9-leg semifinals (with reserve sub) and a live 30-28 Final at Leg 6', () => {
	const state = new Log('server', showcaseTeamRelayLog('e4', 'desk')).read();
	assert.equal(fencers(state, 'e4').length, 4);
	assert.equal(teamMembers(state, 'e4').length, 16);
	const table = tableau(state, 'e4');
	assert.ok(table);
	assert.equal(table.finished, false);
	const sf1 = table.tables[0]?.bouts[0];
	const finalBout = table.tables[1]?.bouts[0];
	assert.ok(sf1 && finalBout);
	const sf1Relay = relayMatchFromState(state, 'e4', `${table.id}/${sf1.key}`);
	assert.equal(sf1Relay.status, 'complete');
	assert.equal(sf1Relay.legs.length, 9);
	assert.equal(
		sf1Relay.legs.some((leg) => leg.isReserve[0]),
		true
	);
	const finalRelay = relayMatchFromState(state, 'e4', `${table.id}/${finalBout.key}`);
	assert.equal(finalRelay.status, 'live');
	assert.equal(finalRelay.legs.length, 6);
	assert.deepEqual(finalRelay.score, [30, 28]);
});

test('Open Sparring showcase records 12 bouts with rematches and live standings', () => {
	const state = new Log('server', showcaseSparringLog('e5', 'desk')).read();
	assert.equal(sparringBouts(state, 'e5').length, 12);
	const standing = sparringStandings(state, 'e5');
	assert.equal(standing.rows.length, 8);
	assert.equal(standing.boutCount, 12);
});

test('combined showcase populates strip queues, referee roster, and competition timetable', () => {
	const ids = { foil: 'e1', epee: 'e2', sabre: 'e3', teamEpee: 'e4', sparring: 'e5' };
	const state = new Log('server', showcaseCompetitionLogs(ids, 'desk')).read();
	const liveEvents = [
		{ id: 'e1', name: 'Senior Men’s Foil', address: 'senior-mens-foil', weapon: 'foil' },
		{ id: 'e2', name: 'Senior Women’s Épée', address: 'senior-womens-epee', weapon: 'epee' },
		{ id: 'e3', name: 'Senior Mixed Sabre', address: 'senior-mixed-sabre', weapon: 'sabre' },
		{
			id: 'e4',
			name: 'Senior Men’s Épée',
			address: 'senior-mens-epee',
			weapon: 'epee',
			participants: 'team' as const,
			format: 'standard' as const
		},
		{
			id: 'e5',
			name: 'Sparring Mixed Foil',
			address: 'sparring-mixed-foil',
			weapon: 'foil',
			participants: 'individual' as const,
			format: 'sparring' as const
		}
	];
	const strips = stripAssignments(state, liveEvents, [], {
		defaultDate: '2026-12-07',
		venuePistes: SHOWCASE_PISTES
	});
	assert.ok(
		strips.some((s) => s.current),
		'expected active strips'
	);
	assert.ok(
		strips.some((s) => s.upNext.length > 0),
		'expected queued up-next bouts'
	);

	const roster = publicRefereeRoster(
		state,
		liveEvents,
		SHOWCASE_REFEREES.map((ref, idx) => ({
			id: `r${idx}`,
			name: ref.name,
			club: ref.club,
			nation: ref.nation,
			category: ref.category,
			weapons: ref.weapons,
			desk: false
		})),
		{ defaultDate: '2026-12-07' }
	);
	assert.equal(roster.length, SHOWCASE_REFEREES.length);
	assert.ok(
		roster.some((r) => r.current),
		'expected on-duty referees'
	);
	assert.ok(
		roster.some((r) => r.assignments.some((a) => a.role === 'V')),
		'expected video referee assignments'
	);
	for (const ref of roster) {
		const activeTimes = ref.assignments.filter((a) => !a.done && a.time).map((a) => a.time);
		assert.equal(
			new Set(activeTimes).size,
			activeTimes.length,
			`referee ${ref.name} double-booked at ${activeTimes.join(', ')}`
		);
	}

	const timetable = buildTimetable(state, liveEvents, { defaultDate: '2026-12-07' });
	assert.ok(timetable.length >= 15, 'expected populated multi-event timetable');
});
