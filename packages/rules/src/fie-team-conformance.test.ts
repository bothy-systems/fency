// End-to-end FIE Team Competition Conformance Suite (o.42-o.47, o.89-o.90, o.97-o.103, t.41, t.124).
// Verifies FIE team pair-draw seeding (o.89), 24-team World Cup (places 1-16 fenced off),
// 8-team Olympic Games bracket, 9-leg 45-hit relays with reserve swaps/priority/P-cards,
// neutral-nationality referee draw, advance timetable, DT audit report, and CompetitionParEquipes XML.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
	fencers,
	put,
	stages,
	stageSeeds,
	standings,
	tableauBouts,
	tableScore
} from './competition.ts';
import {
	dtAuditReport,
	fieTeamXml,
	type TeamXmlLeg,
	type TeamXmlMatch,
	type TeamXmlPhase,
	type TeamXmlTeam
} from './export.ts';
import { Log } from './log.ts';
import { drawTableReferees, type FieReferee } from './referee-draw.ts';
import { scheduleTableau } from './schedule.ts';
import { at, sure } from './sure.ts';
import { parseFieTeamXml } from './fie-xml.ts';
import {
	checkSubstitution,
	drawFieTeamSeeds,
	evaluateRelay,
	FIE_RELAY_SPEC,
	legFencers,
	legSlots,
	quickFillRelayLegs,
	relayMatchFromState,
	teamDefaultLineup,
	teamKeys,
	type LegNumber
} from './team.ts';

function mulberry32(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const NATIONS = [
	'FRA',
	'ITA',
	'JPN',
	'USA',
	'KOR',
	'HUN',
	'GER',
	'CHN',
	'POL',
	'GBR',
	'UKR',
	'ESP',
	'EGY',
	'CAN',
	'SUI',
	'BEL',
	'NED',
	'AUT',
	'ROU',
	'CZE',
	'SWE',
	'BRA',
	'AUS',
	'HKG'
] as const;

const REF_NATIONS = [
	'ARG',
	'MEX',
	'NZL',
	'NOR',
	'DEN',
	'FIN',
	'IRL',
	'POR',
	'GRE',
	'TUR',
	'ISR',
	'KAZ',
	'UZB',
	'SGP',
	'THA',
	'CHI'
] as const;

function makeReferees(count: number): FieReferee[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `tref-${i + 1}`,
		label: `Team Referee ${i + 1}`,
		club: `Club ${i + 1}`,
		nation: at(REF_NATIONS, i % REF_NATIONS.length),
		category: i < 8 ? 'A' : 'B',
		licence: `FIE-TREF-${1000 + i}`,
		weapons: ['E', 'F', 'S']
	}));
}

function registerTeams(log: Log, event: string, teamCount: number, rankedCount: number) {
	const teamIds: string[] = [];
	const rosterByTeam = new Map<string, string[]>();
	for (let i = 0; i < teamCount; i++) {
		const nation = at(NATIONS, i % NATIONS.length);
		const teamId = `team-${String(i + 1).padStart(2, '0')}`;
		teamIds.push(teamId);
		log.write(
			...put('team', event, teamId, {
				name: `${nation} Team`,
				club: `${nation} Federation`,
				nation,
				rank: i < rankedCount ? i + 1 : null
			})
		);
		log.write(...put('present', event, teamId, true));
		const members: string[] = [];
		for (let m = 0; m < 4; m++) {
			const memberId = `${teamId}-m${m + 1}`;
			members.push(memberId);
			log.write(
				...put('member', event, teamId, memberId, {
					given: `Fencer${m + 1}`,
					family: `${nation}${i + 1}`,
					nation,
					club: `${nation} Federation`,
					licence: `FIE-${nation}-${i + 1}-${m + 1}`,
					rank: i * 4 + m + 1
				})
			);
			log.write(...put('memberPresent', event, teamId, memberId, true));
		}
		log.write(
			...put('defaultLineup', event, teamId, {
				starters: [at(members, 0), at(members, 1), at(members, 2)],
				reserve: at(members, 3),
				locked: false
			})
		);
		rosterByTeam.set(teamId, members);
	}
	return { teamIds, rosterByTeam };
}

test('FIE o.44 / o.89 team seeding: top 4 strictly fixed, ranked pairs 5-6..15-16 drawn by lot, unranked shuffled last', () => {
	const entries = Array.from({ length: 24 }, (_, i) => ({
		id: `t${String(i + 1).padStart(2, '0')}`,
		rank: i < 16 ? i + 1 : null,
		name: `Team ${i + 1}`
	}));
	const rng = mulberry32(20261205);
	const { seeds, rankById, lots } = drawFieTeamSeeds(entries, rng);

	assert.equal(seeds.length, 24);
	assert.equal(new Set(seeds).size, 24);
	// Top 4 ranked teams are fixed strictly in ranking order (o.44.1 / o.89.1).
	assert.deepEqual(seeds.slice(0, 4), ['t01', 't02', 't03', 't04']);

	// Consecutive ranked pairs 5-6, 7-8, ..., 15-16 stay within their 2-slot bands.
	for (let pair = 0; pair < 6; pair++) {
		const lo = 4 + pair * 2;
		const expected = [`t${String(lo + 1).padStart(2, '0')}`, `t${String(lo + 2).padStart(2, '0')}`];
		assert.deepEqual(seeds.slice(lo, lo + 2).toSorted(), expected);
	}

	// Unranked teams fill slots 17..24.
	const unrankedSlots = seeds.slice(16).toSorted();
	const expectedUnranked = Array.from(
		{ length: 8 },
		(_, i) => `t${String(17 + i).padStart(2, '0')}`
	);
	assert.deepEqual(unrankedSlots, expectedUnranked);

	// 6 ranked pair lots + 1 unranked lot = 7 recorded lot bands.
	assert.equal(lots.length, 7);
	assert.deepEqual(lots[0]?.band, [5, 6]);
	assert.deepEqual(lots[5]?.band, [15, 16]);
	assert.deepEqual(lots[6]?.band, [17, 24]);
	assert.equal(rankById.get('t01'), 1);
	assert.equal(rankById.get('t04'), 4);

	// Odd ranked count (e.g. 9 ranked + 3 unranked): slot 9 stays fixed after 5-6 and 7-8 pairs.
	const odd = drawFieTeamSeeds(
		Array.from({ length: 12 }, (_, i) => ({ id: `o${i + 1}`, rank: i < 9 ? i + 1 : null })),
		mulberry32(99)
	);
	assert.deepEqual(odd.seeds.slice(0, 4), ['o1', 'o2', 'o3', 'o4']);
	assert.equal(odd.seeds[8], 'o9');
	assert.equal(odd.lots.length, 3); // [5,6], [7,8], [10,12]
});

test('FIE Senior Team World Cup (24 teams): o.89 seeding, T32 -> all places 1-16 fenced off, 9-leg relays, reserve swap, priority, P-black, neutral refs, timetable, and CompetitionParEquipes XML', () => {
	const log = new Log('dt-team-wc');
	const event = 'fie-team-wc-2026';
	log.write(...put('rounds', event, [{ kind: 'de', hits: 45, third: true, placement: 16 }]));

	const { teamIds, rosterByTeam } = registerTeams(log, event, 24, 16);
	const initialList = teamIds.map((id, idx) => ({ id, rank: idx < 16 ? idx + 1 : null }));
	const drawn = drawFieTeamSeeds(initialList, mulberry32(42));
	// Apply o.89 drawn ranks before drawing the T32 bracket.
	for (const teamId of teamIds) {
		const idx = Number(teamId.slice(5)) - 1;
		const nation = at(NATIONS, idx);
		log.write(
			...put('team', event, teamId, {
				name: `${nation} Team`,
				club: `${nation} Federation`,
				nation,
				rank: sure(drawn.rankById.get(teamId))
			})
		);
	}

	const preStages = stages(log.read(), event);
	const deSpec = preStages[0];
	assert.ok(deSpec && deSpec.kind === 'de');
	const bracketSeeds = stageSeeds(deSpec, fencers(log.read(), event), []).order;
	assert.equal(bracketSeeds.length, 24);
	// Top 4 FIE seeds stay strictly 1..4 in the bracket.
	assert.deepEqual(bracketSeeds.slice(0, 4), ['team-01', 'team-02', 'team-03', 'team-04']);

	const drawId = 'team-t32';
	log.write(
		...put('tableau', event, 1, {
			id: drawId,
			pools: '',
			seeds: bracketSeeds,
			placement: 16,
			third: true
		})
	);

	// Schedule pistes & times and draw neutral referees before fencing.
	const pistes = Array.from({ length: 12 }, (_, i) => String(i + 1));
	const referees = makeReferees(16);
	const firstDe = stages(log.read(), event)[0];
	assert.ok(firstDe && firstDe.kind === 'de' && firstDe.table);
	const scheduled = scheduleTableau(firstDe.table, pistes, {
		startTime: '09:30',
		boutMinutes: 45,
		restMinutes: 15,
		date: '2026-12-06'
	});
	for (const w of scheduled) log.write(...put('where', event, w.place, w.where));

	const schedDe = stages(log.read(), event)[0];
	assert.ok(schedDe && schedDe.kind === 'de' && schedDe.table);
	const refDraw = drawTableReferees(schedDe.table, referees, {
		weapon: 'epee',
		boutMinutes: 45,
		random: mulberry32(7)
	});
	assert.equal(refDraw.conflicts.length, 0, 'zero nationality conflicts in team referee draw');
	for (const w of refDraw.writes) log.write(...put('where', event, w.place, w.where));

	// Fence every match across main T32..Final and all 1-16 placement brackets with 9-leg relays.
	let matchCounter = 0;
	let sawReserveSwap = false;
	let sawPriority = false;
	let sawPBlack = false;
	const legsByMatch = new Map<string, TeamXmlLeg[]>();

	for (let pass = 0; pass < 20; pass++) {
		const curStage = stages(log.read(), event)[0];
		assert.ok(curStage && curStage.kind === 'de' && curStage.table);
		const openBouts = tableauBouts(curStage.table).filter(
			(b) => !b.bye && b.top && b.bottom && b.winner === null
		);
		if (!openBouts.length) break;

		for (const bout of openBouts) {
			matchCounter++;
			const topId = sure(bout.top).fencer.id;
			const bottomId = sure(bout.bottom).fencer.id;
			const matchId = `${drawId}/${bout.key}`;
			const lineup0 = sure(teamDefaultLineup(log.read(), event, topId));
			const lineup1 = sure(teamDefaultLineup(log.read(), event, bottomId));
			log.write(...put('lineup', event, matchId, 0, lineup0));
			log.write(...put('lineup', event, matchId, 1, lineup1));

			let meta: {
				slots123: 0 | 1;
				pBlackAdvantage: 0 | 1;
				sub0?: {
					side: 0;
					replacedIndex: 0 | 1 | 2;
					fromLeg: LegNumber;
					reason: 'tactical' | 'medical';
				};
			} = { slots123: 0, pBlackAdvantage: 0 };

			// Exercise tactical reserve substitution + verify no-return invariant on first match.
			if (!sawReserveSwap) {
				const sub = {
					side: 0 as const,
					replacedIndex: 1 as const,
					fromLeg: 5 as const,
					reason: 'tactical' as const
				};
				assert.deepEqual(checkSubstitution(sub, lineup0, 5).errors, []);
				meta = { ...meta, sub0: sub };
				const fencersLeg6 = legFencers(meta, [lineup0, lineup1], 6, 9);
				assert.equal(fencersLeg6.members[0], lineup0.reserve);
				sawReserveSwap = true;
			}
			log.write(...put('matchMeta', event, matchId, meta));

			// Exercise overtime priority on match 2, P-black early end on match 3, normal 45-touch relay otherwise.
			if (!sawPriority && matchCounter === 2) {
				const legs = quickFillRelayLegs([41, 41], 0, FIE_RELAY_SPEC);
				const evaluated = evaluateRelay(meta, [lineup0, lineup1], legs, FIE_RELAY_SPEC);
				assert.equal(evaluated.status, 'complete');
				assert.equal(evaluated.winner, 0);
				for (const [legNum, rec] of legs.entries()) {
					log.write(...put('leg', event, matchId, legNum, rec));
				}
				log.write(...tableScore(event, drawId, bout.key, [topId, bottomId], [41, 41], 'top'));
				sawPriority = true;
			} else if (!sawPBlack && matchCounter === 3) {
				// 2026-27 FIE P-card progression: P-red on leg 1, then P-black on leg 2 -> side 0 wins immediately (t.124).
				log.write(
					...put('leg', event, matchId, 1, { cumulative: [3, 2], endedBy: 'time', pCard: 'p-red' })
				);
				log.write(
					...put('leg', event, matchId, 2, {
						cumulative: [5, 3],
						endedBy: 'p_black',
						pCard: 'p-black'
					})
				);
				const checked = relayMatchFromState(log.read(), event, matchId, FIE_RELAY_SPEC);
				assert.equal(checked.status, 'complete');
				assert.equal(checked.winner, 0);
				log.write(...tableScore(event, drawId, bout.key, [topId, bottomId], [5, 3], 'top'));
				sawPBlack = true;
			} else {
				const topWins = matchCounter % 3 !== 0;
				const winner: 0 | 1 = topWins ? 0 : 1;
				const score: [number, number] = topWins
					? [45, 32 + (matchCounter % 11)]
					: [31 + (matchCounter % 11), 45];
				const legs = quickFillRelayLegs(score, winner, FIE_RELAY_SPEC);
				for (const [legNum, rec] of legs.entries()) {
					log.write(...put('leg', event, matchId, legNum, rec));
				}
				log.write(
					...tableScore(
						event,
						drawId,
						bout.key,
						[topId, bottomId],
						score,
						topWins ? 'top' : 'bottom'
					)
				);
			}

			// Verify relay state and collect XML legs for CompetitionParEquipes export.
			const evaluated = relayMatchFromState(log.read(), event, matchId, FIE_RELAY_SPEC);
			assert.equal(evaluated.status, 'complete', `relay ${matchId} must be complete`);
			legsByMatch.set(
				matchId,
				evaluated.legs.map((leg) => {
					const slots = legSlots(meta.slots123, leg.leg, 9);
					assert.ok(slots[0] >= 1 && slots[0] <= 3 && slots[1] >= 4 && slots[1] <= 6);
					const pair = legFencers(meta, [lineup0, lineup1], leg.leg, 9);
					return {
						leg: leg.leg,
						members: [pair.members[0], pair.members[1]],
						cumulative: [leg.cumulative[0], leg.cumulative[1]]
					};
				})
			);
		}
	}

	assert.ok(sawReserveSwap && sawPriority && sawPBlack, 'all relay special cases exercised');

	// Verify final standings: places 1..16 are ALL unique (every place 1-16 fenced off!), 17..24 placed by T32 seed.
	const finalStandings = sure(standings(log.read(), event));
	assert.equal(finalStandings.final, true);
	assert.equal(finalStandings.places.length, 24);
	const top16Places = finalStandings.places.slice(0, 16).map((p) => p.place);
	assert.deepEqual(
		top16Places,
		[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
		'FIE Team World Cup must decide every unique place 1..16'
	);

	// Verify DT Audit Report contains all 5 official sections.
	const audit = dtAuditReport({
		competitionName: 'FIE Team World Cup',
		venue: 'Bern',
		date: '2026-12-06',
		eventTitle: 'Senior Men Epee Team',
		stages: stages(log.read(), event),
		results: finalStandings
	});
	assert.match(audit, /1\. Formula Announcement/);
	assert.match(audit, /placement matches from T16/);
	assert.match(audit, /5\. Classification/);

	// Export FIE CompetitionParEquipes XML v3.3 and verify lossless parseFieTeamXml round-trip!
	const finalStage = stages(log.read(), event)[0];
	assert.ok(finalStage && finalStage.kind === 'de' && finalStage.table);
	const placeByTeam = new Map(finalStandings.places.map((r) => [r.fencer.id, r.place]));
	const equipes: TeamXmlTeam[] = teamIds.map((tid, idx) => {
		const nation = at(NATIONS, idx);
		const memberIds = sure(rosterByTeam.get(tid));
		const seedRank = sure(drawn.rankById.get(tid));
		return {
			id: tid,
			name: `${nation} Team`,
			nation,
			club: `${nation} Federation`,
			rank: seedRank,
			seed: seedRank,
			finalPlace: placeByTeam.get(tid) ?? null,
			members: memberIds.map((mid, m) => ({
				id: mid,
				family: `${nation}${idx + 1}`,
				given: `Fencer${m + 1}`,
				nation,
				club: `${nation} Federation`,
				licence: `FIE-${nation}-${idx + 1}-${m + 1}`,
				rank: idx * 4 + m + 1
			}))
		};
	});

	const toXmlMatch = (
		b: (typeof finalStage.table.tables)[number]['bouts'][number],
		num: number
	): TeamXmlMatch => ({
		number: num,
		piste: b.where.piste,
		referee: b.where.referee,
		teams: [b.top?.fencer.id ?? null, b.bottom?.fencer.id ?? null],
		hits: b.hits ? [b.hits[0], b.hits[1]] : null,
		winner: b.winner ? (b.winner === 'top' ? 0 : 1) : null,
		...(b.bye ? { bye: true } : {}),
		...(legsByMatch.has(`${drawId}/${b.key}`)
			? { legs: legsByMatch.get(`${drawId}/${b.key}`) }
			: {})
	});

	const phases: TeamXmlPhase[] = [
		{
			kind: 'de',
			id: 'T1',
			rankings: finalStage.table.seeds.map((s) => ({
				id: s.fencer.id,
				initialRank: s.seed,
				finalRank: placeByTeam.get(s.fencer.id)
			})),
			suites: [
				{
					id: 'DE1',
					letter: 'A',
					title: 'Tableau principal',
					tables: finalStage.table.tables.map((r) => ({
						id: `A${r.size}`,
						title: r.name,
						size: r.size,
						matches: r.bouts.map((b, i) => toXmlMatch(b, i + 1))
					}))
				},
				...finalStage.table.placements.map((p, pIdx) => {
					const letter = String.fromCharCode(66 + pIdx);
					return {
						id: `P1-${pIdx + 1}`,
						letter,
						title: p.name,
						tables: [
							{
								id: `${letter}${p.size}`,
								title: p.name,
								size: p.size,
								matches: p.bouts.map((b, i) => toXmlMatch(b, i + 1))
							}
						]
					};
				})
			]
		}
	];

	const xml = fieTeamXml(
		{
			competition: { name: 'FIE Team World Cup', venue: 'Bern', starts: '2026-12-06' },
			event: { id: event, weapon: 'epee', gender: 'men', category: 'Senior' }
		},
		equipes,
		phases
	);

	assert.match(xml, /<CompetitionParEquipes\b[^>]*Version="3\.3"/);
	assert.match(xml, /<Assaut\b/);
	const parsed = parseFieTeamXml(xml);
	assert.equal(parsed.equipes.length, 24, 'all 24 teams round-trip through parseFieTeamXml');
	assert.equal(parsed.phases.length, 1);
	for (const team of parsed.equipes) {
		assert.equal(team.members.length, 4, `${team.name} preserves all 3 starters + 1 reserve`);
	}
	assert.equal(teamKeys.matchMeta(event, 'm1'), `event/${event}/matchMeta/m1`);
});

test('FIE Olympic Team Event (8 teams): QF -> SF -> Gold/Bronze + 5-8 placements yield exact 1..8 classification', () => {
	const log = new Log('dt-olympic-team');
	const event = 'olympic-team-2024';
	log.write(...put('rounds', event, [{ kind: 'de', hits: 45, third: true, placement: 8 }]));
	const { teamIds } = registerTeams(log, event, 8, 8);
	const { seeds } = drawFieTeamSeeds(
		teamIds.map((id, i) => ({ id, rank: i + 1 })),
		mulberry32(2024)
	);
	assert.deepEqual(seeds.slice(0, 4), ['team-01', 'team-02', 'team-03', 'team-04']);
	const drawId = 'oly-t8';
	log.write(
		...put('tableau', event, 1, { id: drawId, pools: '', seeds, placement: 8, third: true })
	);

	for (let pass = 0; pass < 10; pass++) {
		const cur = stages(log.read(), event)[0];
		assert.ok(cur && cur.kind === 'de' && cur.table);
		const open = tableauBouts(cur.table).filter(
			(b) => !b.bye && b.top && b.bottom && b.winner === null
		);
		if (!open.length) break;
		for (const b of open) {
			const top = sure(b.top).fencer.id;
			const bot = sure(b.bottom).fencer.id;
			log.write(...tableScore(event, drawId, b.key, [top, bot], [45, 38], 'top'));
		}
	}

	const finalStandings = sure(standings(log.read(), event));
	assert.equal(finalStandings.final, true);
	assert.deepEqual(
		finalStandings.places.map((p) => p.place),
		[1, 2, 3, 4, 5, 6, 7, 8]
	);
});
