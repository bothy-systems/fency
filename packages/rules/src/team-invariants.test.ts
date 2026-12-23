// Formal invariant & property-based proof suite for @fency/rules team events (Invariants I1–I18).
// Deterministic Mulberry32 PRNG ensures 100% reproducible fuzzing across CI runs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explain, fencers, put, stages, standings } from './competition.ts';
import { fieTeamXml, type TeamXmlPhase, type TeamXmlTeam } from './export.ts';
import { FieXmlError, parseFieTeamXml } from './fie-xml.ts';
import {
	get,
	keyOf,
	readAs,
	type MatchMeta,
	type RelayLegRecord,
	type TeamLineup
} from './kept.ts';
import { Log } from './log.ts';
import { teamName } from './nations.ts';
import {
	captainAllowedKeys,
	captainMayWrite,
	refereeAllowedKeys,
	refereeMayWrite
} from './permissions.ts';
import { autopilotStep } from './pods.ts';
import { replayTeamFieXml } from './replay.ts';
import { compose, places, play, playPlacements, rank, splits } from './index.ts';
import {
	BUCS_LEAGUE_CONFIG,
	BUCS_WEAPONS,
	DEFAULT_TEAM_ROUNDS,
	FIE_RELAY_SPEC,
	KNOCKOUT_BEST_OF_9_SPEC,
	RELAY_ORDER,
	WINTON_BEST_OF_9_SPEC,
	WINTON_LEAGUE_CONFIG,
	WINTON_SUBMATCHES,
	checkLineup,
	checkRelayLeg,
	checkTournamentRoster,
	evaluateBestOfNine,
	evaluateMultiWeaponFixture,
	evaluateRelay,
	fixtureFromState,
	generateCaptainCode,
	leagueTableFromState,
	memberTakenSlot,
	relayLegErrors,
	legFencers,
	normalizeCaptainCode,
	quickFillRelayLegs,
	rankLeague,
	relayMatchFromState,
	scheduleLeague,
	seedTeamsByMembers,
	seedTeamsFromIndividualPlaces,
	teamClubs,
	teamDefaultLineup,
	teamKeys,
	teamMembers,
	teams,
	type LegNumber,
	type TeamSide
} from './team.ts';

function makeRng(seed: number) {
	let s = seed >>> 0;
	const next = () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return {
		next,
		int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
		pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)]!,
		shuffle: <T>(arr: readonly T[]): T[] => {
			const copy = arr.slice();
			for (let i = copy.length - 1; i > 0; i--) {
				const j = Math.floor(next() * (i + 1));
				[copy[i], copy[j]] = [copy[j]!, copy[i]!];
			}
			return copy;
		}
	};
}

const EV = '11111111-1111-4111-8111-111111111111';
const REF_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REF_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const LINEUP_A: TeamLineup = { starters: ['a1', 'a2', 'a3'], reserve: 'aR', locked: true };
const LINEUP_B: TeamLineup = { starters: ['b1', 'b2', 'b3'], reserve: 'bR', locked: true };

/** Synthesises a valid random 9-leg FIE relay match (normal, time, overtime, or comeback legs). */
function randomValidRelay(rng: ReturnType<typeof makeRng>): {
	meta: MatchMeta;
	legs: Map<LegNumber, RelayLegRecord>;
} {
	const slots123: TeamSide = rng.int(0, 1) as TeamSide;
	const pBlackAdvantage: TeamSide = rng.int(0, 1) as TeamSide;
	const legs = new Map<LegNumber, RelayLegRecord>();
	let a = 0;
	let b = 0;
	for (let k = 1; k <= 9; k++) {
		const leg = k as LegNumber;
		const target = k * 5;
		if (k < 9) {
			const mode = rng.int(0, 3);
			if (mode === 0) {
				// Side 0 hits target (could be a huge comeback jump from e.g. 0 to 10!).
				a = target;
				b = rng.int(b, target); // includes épée double touch (target-target)!
				legs.set(leg, { cumulative: [a, b], endedBy: 'target' });
			} else if (mode === 1) {
				b = target;
				a = rng.int(a, target);
				legs.set(leg, { cumulative: [a, b], endedBy: 'target' });
			} else {
				// Time expires below target (including 0-0 leg!).
				a = rng.int(a, Math.max(a, target - 1));
				b = rng.int(b, Math.max(b, target - 1));
				legs.set(leg, { cumulative: [a, b], endedBy: 'time' });
			}
		} else {
			// Leg 9: target 45, time, overtime_hit, or overtime_priority.
			const mode = rng.int(0, 3);
			if (mode === 0) {
				const winSide: TeamSide = rng.int(0, 1) as TeamSide;
				if (winSide === 0) {
					a = 45;
					b = rng.int(b, 44);
				} else {
					b = 45;
					a = rng.int(a, 44);
				}
				legs.set(leg, { cumulative: [a, b], endedBy: 'target' });
			} else if (mode === 1) {
				// Time expires with unequal score < 45.
				const top = Math.min(44, Math.max(a, b) + rng.int(1, 5));
				const low = Math.min(top - 1, Math.min(a, b) + rng.int(0, 4));
				if (low >= a && top >= b) {
					a = low;
					b = top;
				} else if (top >= a && low >= b) {
					a = top;
					b = low;
				} else {
					a = 45;
					b = Math.min(44, b);
				}
				legs.set(leg, {
					cumulative: [a, b],
					endedBy: Math.max(a, b) === 45 ? 'target' : 'time'
				});
			} else if (mode === 2) {
				// Overtime priority win on equal score < 45.
				const tied = Math.min(44, Math.max(a, b) + rng.int(0, 3));
				const priority: TeamSide = rng.int(0, 1) as TeamSide;
				legs.set(leg, { cumulative: [tied, tied], endedBy: 'overtime_priority', priority });
			} else {
				// Overtime decisive hit (single hit breaks tie).
				const base = Math.min(44, Math.max(a, b) + rng.int(0, 2));
				const hitSide: TeamSide = rng.int(0, 1) as TeamSide;
				const priority: TeamSide = rng.int(0, 1) as TeamSide;
				const finalA = hitSide === 0 ? base + 1 : base;
				const finalB = hitSide === 1 ? base + 1 : base;
				legs.set(leg, {
					cumulative: [finalA, finalB],
					endedBy: 'overtime_hit',
					priority
				});
			}
		}
	}
	return { meta: { slots123, pBlackAdvantage }, legs };
}

describe('Team Events Formal Invariants (I1–I18)', () => {
	it('I1–I6: 200 seeded randomized FIE 45-touch relays obey monotonicity, leg caps, rotation, and decisive finish', () => {
		const rng = makeRng(20261204);
		for (let trial = 0; trial < 200; trial++) {
			const { meta, legs } = randomValidRelay(rng);
			const res = evaluateRelay(meta, [LINEUP_A, LINEUP_B], legs, FIE_RELAY_SPEC);
			assert.equal(res.status, 'complete', `trial ${trial} failed: ${res.errors.join('; ')}`);
			assert.equal(res.errors.length, 0);
			assert.ok(res.winner === 0 || res.winner === 1);
			assert.equal(res.legs.length, 9);

			// Verify I1 (monotonicity), I2 (cap), I4 (no 45-45), I6 (canonical rotation).
			let prevA = 0;
			let prevB = 0;
			const pairSet = new Set<string>();
			for (const leg of res.legs) {
				assert.ok(leg.cumulative[0] >= prevA && leg.cumulative[1] >= prevB, 'I1 violated');
				assert.equal(leg.delta[0], leg.cumulative[0] - prevA);
				assert.equal(leg.delta[1], leg.cumulative[1] - prevB);
				assert.ok(Math.max(leg.cumulative[0], leg.cumulative[1]) <= leg.leg * 5, 'I2 violated');
				pairSet.add(`${leg.members[0]}:${leg.members[1]}`);
				prevA = leg.cumulative[0];
				prevB = leg.cumulative[1];
			}
			// Every starter on Team A faces every starter on Team B exactly once across 9 legs!
			assert.equal(pairSet.size, 9, 'I6: all 9 distinct starter pairings must occur once');
			assert.notDeepEqual(res.score, [45, 45], 'I4: match cannot end 45-45');
		}
	});

	it('I1–I5 edge cases: rejects score drops, over-target, 45-45, missing legs; allows 0-0 -> 10-hit comeback & épée 5-5', () => {
		// 0-0 leg 1 followed by 10-hit jump in leg 2 is LEGAL (I2).
		assert.ok(
			checkRelayLeg(9, { cumulative: [40, 39], endedBy: 'overtime_hit', priority: 0 }, [40, 38])
				.length
		);
		assert.deepEqual(
			checkRelayLeg(9, { cumulative: [41, 40], endedBy: 'overtime_hit', priority: 0 }, [40, 38]),
			[]
		);
		assert.deepEqual(checkRelayLeg(1, { cumulative: [0, 0], endedBy: 'time' }, [0, 0]), []);
		assert.deepEqual(checkRelayLeg(2, { cumulative: [10, 0], endedBy: 'target' }, [0, 0]), []);

		// Épée double touch 5-5 in leg 1 and 40-40 in leg 8 are LEGAL (I3).
		assert.deepEqual(checkRelayLeg(1, { cumulative: [5, 5], endedBy: 'target' }, [0, 0]), []);
		assert.deepEqual(checkRelayLeg(8, { cumulative: [40, 40], endedBy: 'target' }, [35, 34]), []);

		// Leg 9 45-45 is FORBIDDEN (I4).
		assert.ok(checkRelayLeg(9, { cumulative: [45, 45], endedBy: 'target' }, [40, 40]).length > 0);
		// Tied leg 9 on time without priority is FORBIDDEN (I4).
		assert.ok(checkRelayLeg(9, { cumulative: [38, 38], endedBy: 'time' }, [35, 34]).length > 0);

		// Score drop violates I1.
		assert.ok(checkRelayLeg(2, { cumulative: [4, 6], endedBy: 'time' }, [5, 3]).length > 0);

		// Score above leg target without penaltyOverTarget violates I2, WITH penaltyOverTarget is allowed.
		assert.ok(checkRelayLeg(2, { cumulative: [11, 5], endedBy: 'target' }, [5, 3]).length > 0);
		assert.deepEqual(
			checkRelayLeg(2, { cumulative: [11, 5], endedBy: 'target', penaltyOverTarget: true }, [5, 3]),
			[]
		);

		// Contiguous legs (I5): skipping leg 2 is rejected.
		const gapped = new Map<LegNumber, RelayLegRecord>([
			[1, { cumulative: [5, 2], endedBy: 'target' }],
			[3, { cumulative: [15, 10], endedBy: 'target' }]
		]);
		const evaluated = evaluateRelay(
			{ slots123: 0, pBlackAdvantage: 0 },
			[LINEUP_A, LINEUP_B],
			gapped
		);
		assert.equal(evaluated.status, 'invalid');
		assert.ok(evaluated.errors.some((e) => e.includes('Missing leg 2')));

		// "5..45" quick-fill produces valid 9-leg relays for normal, time, and priority endings.
		for (const [score, winner] of [
			[[45, 31], 0],
			[[28, 45], 1],
			[[39, 36], 0],
			[[34, 34], 1]
		] as [[number, number], TeamSide][]) {
			const filled = quickFillRelayLegs(score, winner);
			const res = evaluateRelay({ slots123: 0, pBlackAdvantage: 0 }, [LINEUP_A, LINEUP_B], filled);
			assert.equal(
				res.status,
				'complete',
				`quickFill ${score.join('-')} failed: ${res.errors.join(';')}`
			);
			assert.deepEqual(res.score, score);
			assert.equal(res.winner, winner);
		}
	});

	it('I7–I10: lineup distinctness, substitution no-return rule, tactical warning, and FIE locked vs BUCS doubling', () => {
		// I7: duplicate starter or reserve == starter rejected.
		assert.ok(
			checkLineup({ starters: ['a1', 'a1', 'a3'], reserve: null, locked: false }).length > 0
		);
		assert.ok(
			checkLineup({ starters: ['a1', 'a2', 'a3'], reserve: 'a2', locked: false }).length > 0
		);
		assert.deepEqual(checkLineup(LINEUP_A, new Set(['a1', 'a2', 'a3', 'aR'])), []);
		assert.ok(checkLineup(LINEUP_A, new Set(['a1', 'a2', 'a3'])).length > 0);

		// I8: Reserve replaces starter index 0 (slot 1 on 1-2-3 side) from leg 4 onwards -> never returns!
		const metaWithSub: MatchMeta = {
			slots123: 0,
			pBlackAdvantage: 0,
			sub0: { side: 0, replacedIndex: 0, fromLeg: 4, reason: 'tactical' }
		};
		for (let k = 1; k <= 9; k++) {
			const leg = k as LegNumber;
			const resolved = legFencers(metaWithSub, [LINEUP_A, LINEUP_B], leg);
			const slotA = RELAY_ORDER[k - 1]![0];
			if (slotA === 1) {
				if (leg < 4) {
					assert.equal(resolved.members[0], 'a1');
					assert.equal(resolved.isReserve[0], false);
				} else {
					assert.equal(resolved.members[0], 'aR', `I8 violated on leg ${leg}: starter returned!`);
					assert.equal(resolved.isReserve[0], true);
				}
			}
		}

		// Substituting without a nominated reserve fails hard (I8).
		const noResLineup: TeamLineup = { starters: ['a1', 'a2', 'a3'], reserve: null, locked: true };
		const badSub = evaluateRelay(metaWithSub, [noResLineup, LINEUP_B], new Map());
		assert.equal(badSub.status, 'invalid');
		assert.ok(badSub.errors.some((e) => e.includes('no nominated reserve')));

		// Tactical sub recorded after leg 3 completed surfaces I10 advisory warning while remaining valid.
		const legs4 = quickFillRelayLegs([45, 30], 0);
		const tacticalWarn = evaluateRelay(metaWithSub, [LINEUP_A, LINEUP_B], legs4);
		assert.equal(tacticalWarn.status, 'complete');
		assert.ok(tacticalWarn.warnings.some((w) => w.includes('Tactical substitution')));

		// I9: FIE locked 4-person roster vs BUCS 3-weapon doubling-up.
		const match1: TeamLineup = { starters: ['f1', 'f2', 'f3'], reserve: 'f4', locked: true };
		const match2Ok: TeamLineup = { starters: ['f4', 'f2', 'f1'], reserve: 'f3', locked: true };
		const match2Fifth: TeamLineup = { starters: ['f1', 'f2', 'f5'], reserve: null, locked: true };
		const lockedSet = new Set(['f1', 'f2', 'f3', 'f4']);
		assert.deepEqual(
			checkTournamentRoster(
				{ kind: 'fie_locked', minStarters: 3, maxRoster: 4 },
				[match1, match2Ok],
				lockedSet
			),
			[]
		);
		assert.ok(
			checkTournamentRoster(
				{ kind: 'fie_locked', minStarters: 3, maxRoster: 4 },
				[match1, match2Fifth],
				lockedSet
			).length > 0
		);
		// BUCS allows the same 3 fencers to fence foil, epee, and sabre!
		const bucsDoubling: TeamLineup = { starters: ['u1', 'u2', 'u3'], reserve: null, locked: true };
		assert.deepEqual(
			checkTournamentRoster({ kind: 'bucs_squad', minSquad: 3, allowDoubling: true }, [
				bucsDoubling,
				bucsDoubling,
				bucsDoubling
			]),
			[]
		);
	});

	it('I11–I13: 2026-27 P-card progression (P-red -> P-black), 44-44/OT prohibition, advantage tie-break, and placement preservation', () => {
		// Valid 2026-27 sequence: P-red in leg 2, P-black in leg 4 on tied score -> pBlackAdvantage wins.
		const pBlackTied = new Map<LegNumber, RelayLegRecord>([
			[1, { cumulative: [0, 0], endedBy: 'time' }],
			[2, { cumulative: [1, 1], endedBy: 'time', pCard: 'p-red' }],
			[3, { cumulative: [4, 4], endedBy: 'time' }],
			[4, { cumulative: [4, 4], endedBy: 'p_black', pCard: 'p-black' }]
		]);
		const resAdv1 = evaluateRelay(
			{ slots123: 0, pBlackAdvantage: 1 },
			[LINEUP_A, LINEUP_B],
			pBlackTied
		);
		assert.equal(resAdv1.status, 'complete');
		assert.equal(resAdv1.winner, 1);
		assert.equal(resAdv1.decidedBy, 'p_black');
		assert.equal(
			resAdv1.loserKeepsPlacement,
			true,
			'I12: P-black loser keeps placement (t.124.3.b)'
		);

		// Unequal score on P-black: leading score beats pBlackAdvantage!
		const pBlackLead = new Map<LegNumber, RelayLegRecord>([
			[1, { cumulative: [3, 1], endedBy: 'time', pCard: 'p-red' }],
			[2, { cumulative: [3, 1], endedBy: 'p_black', pCard: 'p-black' }]
		]);
		const resLead = evaluateRelay(
			{ slots123: 0, pBlackAdvantage: 1 },
			[LINEUP_A, LINEUP_B],
			pBlackLead
		);
		assert.equal(resLead.status, 'complete');
		assert.equal(resLead.winner, 0);

		// Invalid: P-black without prior P-red; second P-red; P-card at 44-44; P-card in overtime.
		assert.ok(
			checkRelayLeg(
				1,
				{ cumulative: [0, 0], endedBy: 'p_black', pCard: 'p-black' },
				[0, 0],
				FIE_RELAY_SPEC,
				0
			).length > 0
		);
		assert.ok(
			checkRelayLeg(
				2,
				{ cumulative: [2, 2], endedBy: 'time', pCard: 'p-red' },
				[1, 1],
				FIE_RELAY_SPEC,
				1
			).length > 0
		);
		assert.ok(
			checkRelayLeg(
				9,
				{ cumulative: [44, 44], endedBy: 'p_black', pCard: 'p-black' },
				[40, 40],
				FIE_RELAY_SPEC,
				1
			).length > 0
		);
		assert.ok(
			checkRelayLeg(
				9,
				{ cumulative: [40, 40], endedBy: 'overtime_priority', priority: 0, pCard: 'p-red' },
				[38, 38],
				FIE_RELAY_SPEC,
				0
			).length > 0
		);

		// I13: Group 4 exclusion sets loserKeepsPlacement = false; incomplete/withdrawal keeps placement.
		const excl = evaluateRelay(
			{ slots123: 0, pBlackAdvantage: 0, terminated: { loser: 1, reason: 'excluded', atLeg: 3 } },
			[LINEUP_A, LINEUP_B],
			new Map()
		);
		assert.equal(excl.status, 'complete');
		assert.equal(excl.winner, 0);
		assert.equal(excl.loserKeepsPlacement, false);
	});

	it('I14–I15: 100 seeded BUCS 3-weapon 135-touch fixtures always produce a unique winner and honour 2-1 tie-break & FEN 19.3 isolation', () => {
		const rng = makeRng(1352026);
		for (let trial = 0; trial < 100; trial++) {
			const log = new Log('bucs');
			const fixtureId = `fix-${trial}`;
			const weaponMatches: Record<string, string> = {
				foil: `${fixtureId}-foil`,
				epee: `${fixtureId}-epee`,
				sabre: `${fixtureId}-sabre`
			};
			log.write(
				...put('fixture', EV, fixtureId, {
					home: 'cambridge',
					away: 'oxford',
					kind: 'bucs_135',
					weaponMatches
				})
			);
			let expectedA = 0;
			let expectedB = 0;
			let weaponsA = 0;
			for (const w of BUCS_WEAPONS) {
				const mid = weaponMatches[w]!;
				const { meta, legs } = randomValidRelay(rng);
				// BUCS double-RR default: home team = 1-2-3 (FEN 12.2).
				log.write(...put('matchMeta', EV, mid, { ...meta, slots123: 0 }));
				log.write(...put('lineup', EV, mid, 0, LINEUP_A));
				log.write(...put('lineup', EV, mid, 1, LINEUP_B));
				for (const [legNum, rec] of legs) {
					log.write(...put('leg', EV, mid, legNum, rec));
				}
				const ev = evaluateRelay({ ...meta, slots123: 0 }, [LINEUP_A, LINEUP_B], legs);
				expectedA += ev.score[0];
				expectedB += ev.score[1];
				if (ev.winner === 0) weaponsA += 1;
			}
			const evaluated = fixtureFromState(log.read(), EV, fixtureId)!;
			assert.equal(evaluated.status, 'complete');
			assert.equal(evaluated.isDraw, false, 'I14: completed BUCS fixture can NEVER draw');
			assert.ok(evaluated.winner === 0 || evaluated.winner === 1);
			assert.deepEqual(evaluated.total, [expectedA, expectedB]);
			assert.ok(evaluated.total[0] <= 135 && evaluated.total[1] <= 135);
			const expectedWinner: TeamSide =
				expectedA !== expectedB ? (expectedA > expectedB ? 0 : 1) : weaponsA >= 2 ? 0 : 1;
			assert.equal(evaluated.winner, expectedWinner);
		}

		// BUCS FEN 11.1 tie-break: 120-120 total hits, away wins 2 weapons (Epee + Sabre).
		const tieRes = evaluateMultiWeaponFixture(
			'bucs-tie',
			{
				home: 'cam',
				away: 'ox',
				kind: 'bucs_135',
				weaponMatches: { foil: 'm1', epee: 'm2', sabre: 'm3' }
			},
			[
				{
					key: 'foil',
					matchId: 'm1',
					status: 'complete',
					primary: [45, 30],
					hits: [45, 30],
					winner: 0
				},
				{
					key: 'epee',
					matchId: 'm2',
					status: 'complete',
					primary: [37, 45],
					hits: [37, 45],
					winner: 1
				},
				{
					key: 'sabre',
					matchId: 'm3',
					status: 'complete',
					primary: [38, 45],
					hits: [38, 45],
					winner: 1
				}
			]
		);
		assert.deepEqual(tieRes.total, [120, 120]);
		assert.deepEqual(tieRes.weaponsWon, [1, 2]);
		assert.equal(tieRes.decidedByWeaponCount, true);
		assert.equal(tieRes.winner, 1);

		// FEN 19.3: P-black in Foil does NOT invalidate or disqualify the same fencers in Épée/Sabre!
		const log = new Log('fen19');
		log.write(
			...put('fixture', EV, 'f1', {
				home: 'cam',
				away: 'ox',
				kind: 'bucs_135',
				weaponMatches: { foil: 'w-f', epee: 'w-e', sabre: 'w-s' }
			})
		);
		// Foil ends by P-black in leg 2 (home loses foil 1-1 on coin toss advantage=1).
		log.write(...put('matchMeta', EV, 'w-f', { slots123: 0, pBlackAdvantage: 1 }));
		log.write(...put('lineup', EV, 'w-f', 0, LINEUP_A));
		log.write(...put('lineup', EV, 'w-f', 1, LINEUP_B));
		log.write(...put('leg', EV, 'w-f', 1, { cumulative: [1, 1], endedBy: 'time', pCard: 'p-red' }));
		log.write(
			...put('leg', EV, 'w-f', 2, { cumulative: [1, 1], endedBy: 'p_black', pCard: 'p-black' })
		);
		// Same fencers (LINEUP_A) fence Épée and Sabre and win both 45-30!
		for (const mid of ['w-e', 'w-s']) {
			log.write(...put('matchMeta', EV, mid, { slots123: 0, pBlackAdvantage: 0 }));
			log.write(...put('lineup', EV, mid, 0, LINEUP_A));
			log.write(...put('lineup', EV, mid, 1, LINEUP_B));
			for (const [k, rec] of quickFillRelayLegs([45, 30], 0)) {
				log.write(...put('leg', EV, mid, k, rec));
			}
		}
		const fen19 = fixtureFromState(log.read(), EV, 'f1')!;
		assert.equal(fen19.status, 'complete');
		assert.deepEqual(fen19.total, [91, 61]);
		assert.deepEqual(fen19.weaponsWon, [2, 1]);
		assert.equal(fen19.winner, 0);
	});

	it('Winton Cup 6-weapon 5-of-9 & knockout 5-of-9 evaluate victories, hits, and 27-27 draws', () => {
		// Knockout 5-of-9 stops at 5 wins.
		const bo9 = new Map<LegNumber, { hits: [number, number]; winner: TeamSide }>([
			[1, { hits: [5, 2], winner: 0 }],
			[2, { hits: [5, 3], winner: 0 }],
			[3, { hits: [2, 5], winner: 1 }],
			[4, { hits: [5, 4], winner: 0 }],
			[5, { hits: [5, 1], winner: 0 }],
			[6, { hits: [5, 0], winner: 0 }]
		]);
		const ko = evaluateBestOfNine(
			{ slots123: 0, pBlackAdvantage: 0 },
			[LINEUP_A, LINEUP_B],
			bo9,
			KNOCKOUT_BEST_OF_9_SPEC
		);
		assert.equal(ko.status, 'complete');
		assert.deepEqual(ko.victories, [5, 1]);
		assert.equal(ko.winner, 0);

		// Winton 6-weapon 27-27 is a valid draw (0.5 pts each).
		const weaponMatches = Object.fromEntries(WINTON_SUBMATCHES.map((s) => [s.key, `wm-${s.key}`]));
		const wintonDraw = evaluateMultiWeaponFixture(
			'winton-1',
			{ home: 'east', away: 'west', kind: 'winton_6w', weaponMatches },
			WINTON_SUBMATCHES.map((s, idx) => ({
				key: s.key,
				matchId: `wm-${s.key}`,
				status: 'complete' as const,
				primary: idx < 3 ? ([5, 4] as [number, number]) : ([4, 5] as [number, number]),
				hits: idx < 3 ? ([38, 34] as [number, number]) : ([34, 38] as [number, number]),
				winner: (idx < 3 ? 0 : 1) as TeamSide
			}))
		);
		assert.equal(wintonDraw.status, 'complete');
		assert.deepEqual(wintonDraw.total, [27, 27]);
		assert.equal(wintonDraw.isDraw, true);
		assert.equal(wintonDraw.winner, null);

		// Winton full 9-bout weapon requires all 9 bouts (not stopping at 5).
		const partialWinton = evaluateBestOfNine(
			{ slots123: 0, pBlackAdvantage: 0 },
			[LINEUP_A, LINEUP_B],
			bo9,
			WINTON_BEST_OF_9_SPEC
		);
		assert.equal(partialWinton.status, 'live');
	});

	it('I15–I16: league scheduler & standings conserve pairings, home/away balance, +3/-3 walkover deductions, and tie-breaks', () => {
		for (let n = 2; n <= 10; n++) {
			const ids = Array.from({ length: n }, (_, i) => `t${i + 1}`);
			for (const meetings of [1, 2] as const) {
				const fixtures = scheduleLeague(ids, meetings);
				const home = ids.map((id) => fixtures.filter((f) => f.home === id).length);
				assert.ok(Math.max(...home) - Math.min(...home) <= 1);
				const expectedMatches = ((n * (n - 1)) / 2) * meetings;
				assert.equal(fixtures.length, expectedMatches, `n=${n}, meetings=${meetings}`);

				// Every unordered pair meets exact `meetings` times; in double RR every ordered (home, away) meets once!
				const unordered = new Map<string, number>();
				const ordered = new Set<string>();
				for (const f of fixtures) {
					assert.notEqual(f.home, f.away);
					const pair = f.home < f.away ? `${f.home}:${f.away}` : `${f.away}:${f.home}`;
					unordered.set(pair, (unordered.get(pair) ?? 0) + 1);
					ordered.add(`${f.home}->${f.away}`);
					assert.equal(f.defaultSlots123, meetings === 2 ? 0 : null, 'I15 BUCS home side rule');
				}
				for (const count of unordered.values()) assert.equal(count, meetings);
				if (meetings === 2) assert.equal(ordered.size, n * (n - 1));
			}
		}

		// BUCS walkover deduction (+3 / -3) and Winton draw (0.5 / 0.5).
		const bucsTable = rankLeague(
			['cam', 'ox', 'imp', 'dur'],
			[
				{
					home: 'cam',
					away: 'ox',
					status: 'complete',
					winner: 0,
					scored: [135, 90],
					weaponsWon: [3, 0]
				},
				{ home: 'imp', away: 'dur', status: 'walkover', winner: 0, scored: [0, 0] },
				{ home: 'ox', away: 'dur', status: 'void', winner: null, scored: [0, 0] }
			],
			BUCS_LEAGUE_CONFIG
		);
		const byId = new Map(bucsTable.map((r) => [r.id, r]));
		assert.equal(byId.get('cam')?.points, 3);
		assert.equal(byId.get('imp')?.points, 3);
		assert.equal(byId.get('ox')?.points, 0);
		assert.equal(byId.get('dur')?.points, -3, 'I16: BUCS walkover offending team loses 3 points');
		assert.equal(byId.get('cam')?.place, 1); // higher weaponsWon & indicator than walkover-only imp

		const wintonTable = rankLeague(
			['east', 'west'],
			[
				{
					home: 'east',
					away: 'west',
					status: 'complete',
					winner: null,
					isDraw: true,
					scored: [210, 210],
					weaponsWon: [3, 3]
				}
			],
			WINTON_LEAGUE_CONFIG
		);
		assert.equal(wintonTable[0]?.points, 0.5);
		assert.equal(wintonTable[1]?.points, 0.5);
		assert.equal(wintonTable[0]?.place, 1);
		assert.equal(wintonTable[1]?.place, 1);
	});

	it('I17: team pools -> DE -> all-places-fenced (L8 / L16) produces unique 1..K placements via existing engine', () => {
		const rng = makeRng(8816);
		for (const teamCount of [6, 8, 12, 16]) {
			const teamIds = Array.from({ length: teamCount }, (_, i) => `team-${i + 1}`);
			const sizes = splits(teamCount).find((s) => s.every((n) => n >= 3 && n <= 4))!;
			const drawn = compose(
				teamIds.map((id, idx) => ({ id, rank: idx + 1, groups: { club: [`club-${idx % 4}`] } })),
				sizes,
				['club']
			);
			const poolBouts = drawn.pools.flatMap((pool) => {
				const out: {
					left: string;
					right: string;
					score: [number, number];
					winner: 'left' | 'right';
				}[] = [];
				for (let i = 0; i < pool.length; i++) {
					for (let j = i + 1; j < pool.length; j++) {
						const winLeft = rng.int(0, 1) === 0;
						const loserScore = rng.int(15, 44);
						out.push({
							left: pool[i]!,
							right: pool[j]!,
							score: winLeft ? [45, loserScore] : [loserScore, 45],
							winner: winLeft ? 'left' : 'right'
						});
					}
				}
				return out;
			});
			const ranked = rank(teamIds, poolBouts);
			const seeds = ranked.map((r) => r.id);

			// Run DE + all-places-fenced (8 for <=8, 16 for >8).
			const startSize = teamCount <= 8 ? 8 : 16;
			const results: Record<string, string> = {};
			for (let pass = 0; pass < 8; pass++) {
				const main = play(seeds, results, 1);
				for (const round of main) {
					for (const b of round) {
						if (b.fencers[0] && b.fencers[1] && !b.winner) {
							results[b.key] = rng.pick([b.fencers[0], b.fencers[1]]);
						}
					}
				}
				const pl = playPlacements(main, results, startSize);
				for (const t of pl.tables) {
					for (const b of t.bouts) {
						if (!b.bye && b.fencers[0] && b.fencers[1] && !b.winner) {
							results[b.key] = rng.pick([b.fencers[0], b.fencers[1]]);
						}
					}
				}
			}
			const main = play(seeds, results, 1);
			const basePlaces = places(seeds, results, 1);
			const pl = playPlacements(main, results, startSize);
			const finalPlaces = new Map(basePlaces);
			for (const [id, p] of pl.placed) finalPlaces.set(id, p);

			const sortedPlaces = [...finalPlaces.values()].toSorted((a, b) => a - b);
			assert.deepEqual(
				sortedPlaces,
				Array.from({ length: teamCount }, (_, i) => i + 1),
				`I17: every team in field ${teamCount} must have a unique exact place 1..${teamCount}`
			);
		}
	});

	it('I18: CRDT non-interference & merge convergence across concurrent captains and 3 offline BUCS pistes', () => {
		const rng = makeRng(9918);
		const dt = new Log('dt.1');
		const capHome = new Log('cap-home.1');
		const capAway = new Log('cap-away.1');
		const pisteFoil = new Log('piste-foil.1');
		const pisteEpee = new Log('piste-epee.1');
		const pisteSabre = new Log('piste-sabre.1');

		const fixtureId = 'wed-1';
		const wm = { foil: 'm-f', epee: 'm-e', sabre: 'm-s' };
		dt.write(
			...put('team', EV, 'home', { name: 'Cambridge 1', club: 'CUFC', nation: 'GBR', rank: 1 })
		);
		dt.write(
			...put('team', EV, 'away', { name: 'Oxford 1', club: 'OUFC', nation: 'GBR', rank: 2 })
		);
		dt.write(...put('league', EV, BUCS_LEAGUE_CONFIG));
		dt.write(
			...put('fixture', EV, fixtureId, {
				home: 'home',
				away: 'away',
				kind: 'bucs_135',
				weaponMatches: wm
			})
		);

		// Both captains concurrently submit lineups & approvals offline (zero overlap!).
		for (const mid of Object.values(wm)) {
			capHome.write(...put('lineup', EV, mid, 0, LINEUP_A));
			capAway.write(...put('lineup', EV, mid, 1, LINEUP_B));
		}
		capHome.write(
			...put('approval', EV, fixtureId, 0, {
				approvedByName: 'Alice',
				approvedAt: '2026-10-21T13:00:00Z'
			})
		);
		capAway.write(
			...put('approval', EV, fixtureId, 1, {
				approvedByName: 'Bob',
				approvedAt: '2026-10-21T13:01:00Z'
			})
		);

		// Three referees concurrently score Foil, Épée, and Sabre offline on 3 separate pistes.
		const pistes = [
			[pisteFoil, wm.foil, [45, 31], 0],
			[pisteEpee, wm.epee, [39, 45], 1],
			[pisteSabre, wm.sabre, [45, 42], 0]
		] as const;
		for (const [device, mid, score, winner] of pistes) {
			device.write(...put('matchMeta', EV, mid, { slots123: 0, pBlackAdvantage: 0 }));
			for (const [leg, rec] of quickFillRelayLegs([score[0], score[1]], winner)) {
				device.write(...put('leg', EV, mid, leg, rec));
			}
		}

		const allEntries = [
			...dt.entries,
			...capHome.entries,
			...capAway.entries,
			...pisteFoil.entries,
			...pisteEpee.entries,
			...pisteSabre.entries
		];

		// Merge in 25 random permutations: ZERO conflicts on any key & identical derived fixture + league table!
		let baseline: string | null = null;
		for (let p = 0; p < 25; p++) {
			const merged = new Log(`node-${p}`);
			merged.merge(rng.shuffle(allEntries));
			const state = merged.read();
			for (const [key, entries] of state) {
				assert.equal(entries.length, 1, `I18: unexpected CRDT conflict on ${key}`);
			}
			const fix = fixtureFromState(state, EV, fixtureId)!;
			assert.equal(fix.status, 'complete');
			assert.deepEqual(fix.total, [129, 118]);
			assert.deepEqual(fix.weaponsWon, [2, 1]);
			assert.equal(fix.winner, 0);
			assert.equal(fix.approvals[0]?.approvedByName, 'Alice');
			assert.equal(fix.approvals[1]?.approvedByName, 'Bob');
			const table = leagueTableFromState(state, EV).table;
			const snapshot = JSON.stringify({ fix, table });
			if (baseline === null) baseline = snapshot;
			else assert.equal(snapshot, baseline, `permutation ${p} diverged!`);
		}
	});

	it('Team seeding, clubs helper, log readers, and Captain + Referee ACLs enforce exact boundaries', () => {
		// Top-3 member sum seeding (FIE o.97.2) + multi-club conflict list.
		const log = new Log('seed');
		log.write(
			...put('team', EV, 'tA', { name: 'Alpha', club: 'Club A', nation: 'GBR', rank: null })
		);
		log.write(
			...put('team', EV, 'tB', { name: 'Beta', club: 'Club B', nation: 'GBR', rank: null })
		);
		for (const [id, rankVal, club] of [
			['m1', 5, 'Club A'],
			['m2', 12, 'Guest Club'],
			['m3', 20, 'Club A']
		] as const) {
			log.write(
				...put('member', EV, 'tA', id, {
					given: id,
					family: 'Alpha',
					club,
					nation: 'GBR',
					licence: '',
					rank: rankVal
				})
			);
		}
		for (const [id, rankVal] of [
			['m4', 2],
			['m5', 4],
			['m6', 6]
		] as const) {
			log.write(
				...put('member', EV, 'tB', id, {
					given: id,
					family: 'Beta',
					club: 'Club B',
					nation: 'GBR',
					licence: '',
					rank: rankVal
				})
			);
		}
		const state0 = log.read();
		const teamList = teams(state0, EV);
		const byTeam = new Map(teamList.map((t) => [t.id, teamMembers(state0, EV, t.id)]));
		const computedRanks = seedTeamsByMembers(teamList, byTeam);
		assert.equal(computedRanks.get('tB'), 1); // sum 12 beats sum 37
		assert.equal(computedRanks.get('tA'), 2);
		assert.deepEqual(teamClubs(teamList[0]!, byTeam.get('tA')!), ['Club A', 'Guest Club']);

		// Captain ACL & Referee ACL on a BUCS fixture.
		log.write(
			...put('fixture', EV, 'fx1', {
				home: 'tA',
				away: 'tB',
				kind: 'bucs_135',
				weaponMatches: { foil: 'mf', epee: 'me', sabre: 'ms' }
			})
		);
		log.write(...put('where', EV, 'match/mf', { piste: '1', referee: 'Ref A', official: REF_A }));

		const s1 = log.read();
		const capA = captainAllowedKeys(s1, [EV], 'tA');
		const capB = captainAllowedKeys(s1, [EV], 'tB');
		assert.equal(captainMayWrite(capA, teamKeys.lineup(EV, 'mf', 0)), true);
		assert.equal(captainMayWrite(capA, teamKeys.approval(EV, 'fx1', 0)), true);
		assert.equal(captainMayWrite(capA, teamKeys.defaultLineup(EV, 'tA')), true);
		assert.equal(captainMayWrite(capA, teamKeys.memberPresent(EV, 'tA', 'm1')), true);
		assert.equal(
			captainMayWrite(capA, teamKeys.memberPresent(EV, 'tA', 'ghost')),
			false,
			'Captain A cannot toggle nonexistent member'
		);
		assert.equal(
			captainMayWrite(capA, teamKeys.defaultLineup(EV, 'tB')),
			false,
			'Captain A cannot edit B default lineup'
		);
		assert.equal(
			captainMayWrite(capA, teamKeys.memberPresent(EV, 'tB', 'm4')),
			false,
			'Captain A cannot toggle B member attendance'
		);
		assert.equal(
			captainMayWrite(capA, teamKeys.lineup(EV, 'mf', 1)),
			false,
			'Captain A cannot edit B lineup'
		);
		assert.equal(
			captainMayWrite(capA, teamKeys.leg(EV, 'mf', 1)),
			false,
			'Captain cannot write leg scores'
		);
		assert.equal(captainMayWrite(capB, teamKeys.lineup(EV, 'mf', 1)), true);

		// Captain codes avoid 0/O/1/I ambiguity, normalize spaces/case, and round-trip with defaultLineup.
		const generated = generateCaptainCode(new Set(['AAAA']));
		assert.match(generated, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
		assert.equal(normalizeCaptainCode(' k7-p2 '), 'K7P2');
		log.write(...put('defaultLineup', EV, 'tA', { ...LINEUP_A, locked: false }));
		assert.deepEqual(teamDefaultLineup(log.read(), EV, 'tA')?.starters, LINEUP_A.starters);

		// Once Captain A locks foil lineup (or leg 1 starts), Captain A loses write access to that lineup!
		log.write(...put('lineup', EV, 'mf', 0, { ...LINEUP_A, locked: true }));
		log.write(...put('leg', EV, 'me', 1, { cumulative: [5, 3], endedBy: 'target' }));
		const s2 = log.read();
		const capALocked = captainAllowedKeys(s2, [EV], 'tA');
		assert.equal(
			captainMayWrite(capALocked, teamKeys.lineup(EV, 'mf', 0)),
			false,
			'locked lineup immutable to captain'
		);
		assert.equal(
			captainMayWrite(capALocked, teamKeys.lineup(EV, 'me', 0)),
			false,
			'started match lineup immutable to captain'
		);
		assert.equal(
			captainMayWrite(capALocked, teamKeys.lineup(EV, 'ms', 0)),
			true,
			'unstarted sabre still editable'
		);

		// Assigned referee can write matchMeta/leg/lineup/card for Foil (`mf`), NOT Épée (`me`).
		const refAllowA = refereeAllowedKeys(s2, [EV], REF_A);
		const refAllowB = refereeAllowedKeys(s2, [EV], REF_B);
		assert.equal(refereeMayWrite(refAllowA, teamKeys.matchMeta(EV, 'mf')), true);
		assert.equal(refereeMayWrite(refAllowA, teamKeys.leg(EV, 'mf', 4)), true);
		assert.equal(refereeMayWrite(refAllowA, teamKeys.lineup(EV, 'mf', 0)), true);
		assert.equal(refereeMayWrite(refAllowA, teamKeys.leg(EV, 'me', 1)), false);
		assert.equal(refereeMayWrite(refAllowB, teamKeys.leg(EV, 'mf', 1)), false);

		// Invalid log shapes rejected cleanly by kept.ts readAs.
		assert.equal(
			readAs(keyOf('lineup', EV, 'mf', 0), {
				starters: ['only-two', 'b'],
				reserve: null,
				locked: false
			}),
			undefined
		);
		assert.equal(
			readAs(keyOf('leg', EV, 'mf', 1), { cumulative: [5, -1], endedBy: 'target' }),
			undefined
		);
		assert.ok(get(s2, 'fixture', EV, 'fx1'));
		assert.equal(relayMatchFromState(s2, EV, 'me').status, 'live');
	});

	it('FIE CompetitionParEquipes XML export & parseFieTeamXml round-trip preserves rosters, pools, DE, placements, and 9 Assaut legs', () => {
		const equipes: TeamXmlTeam[] = [
			{
				id: 'gbr',
				name: 'GREAT BRITAIN',
				club: '',
				nation: 'GBR',
				rank: 1,
				seed: 1,
				finalPlace: 1,
				members: [
					{
						id: 'g1',
						given: 'Marcus',
						family: 'MEPPSTEAD',
						club: 'Salle Paul',
						nation: 'GBR',
						licence: 'GBR1',
						rank: 10
					},
					{
						id: 'g2',
						given: 'Jamie',
						family: 'COOK',
						club: 'Salle Paul',
						nation: 'GBR',
						licence: 'GBR2',
						rank: 22
					},
					{
						id: 'g3',
						given: 'Kamal',
						family: 'MINOTT',
						club: 'Newham',
						nation: 'GBR',
						licence: 'GBR3',
						rank: 35
					},
					{
						id: 'g4',
						given: 'David',
						family: 'SOSNOV',
						club: 'ZFW',
						nation: 'GBR',
						licence: 'GBR4',
						rank: 40
					}
				]
			},
			{
				id: 'fra',
				name: 'FRANCE',
				club: '',
				nation: 'FRA',
				rank: 2,
				seed: 2,
				finalPlace: 2,
				members: [
					{
						id: 'f1',
						given: 'Enzo',
						family: 'LEFORT',
						club: 'Melun',
						nation: 'FRA',
						licence: 'FRA1',
						rank: 3
					},
					{
						id: 'f2',
						given: 'Maxime',
						family: 'PAUTY',
						club: 'Issy',
						nation: 'FRA',
						licence: 'FRA2',
						rank: 8
					},
					{
						id: 'f3',
						given: 'Julien',
						family: 'MERTINE',
						club: 'Rueil',
						nation: 'FRA',
						licence: 'FRA3',
						rank: 15
					}
				]
			},
			{
				id: 'ita',
				name: 'ITALY',
				club: '',
				nation: 'ITA',
				rank: 3,
				seed: 3,
				finalPlace: 3,
				members: [
					{
						id: 'i1',
						given: 'Tommaso',
						family: 'MARINI',
						club: 'Fiamme Oro',
						nation: 'ITA',
						licence: 'ITA1',
						rank: 2
					},
					{
						id: 'i2',
						given: 'Guillaume',
						family: 'BIANCHI',
						club: 'Fiamme Gialle',
						nation: 'ITA',
						licence: 'ITA2',
						rank: 5
					},
					{
						id: 'i3',
						given: 'Filippo',
						family: 'MACCHI',
						club: 'Fiamme Oro',
						nation: 'ITA',
						licence: 'ITA3',
						rank: 6
					}
				]
			},
			{
				id: 'jpn',
				name: 'JAPAN',
				club: '',
				nation: 'JPN',
				rank: 4,
				seed: 4,
				finalPlace: 4,
				members: [
					{
						id: 'j1',
						given: 'Kyosuke',
						family: 'MATSUYAMA',
						club: 'JTB',
						nation: 'JPN',
						licence: 'JPN1',
						rank: 4
					},
					{
						id: 'j2',
						given: 'Takahiro',
						family: 'SHIKINE',
						club: 'Nexus',
						nation: 'JPN',
						licence: 'JPN2',
						rank: 9
					},
					{
						id: 'j3',
						given: 'Kazuki',
						family: 'IIMURA',
						club: 'Keio',
						nation: 'JPN',
						licence: 'JPN3',
						rank: 11
					}
				]
			}
		];

		const finalLegs = [...quickFillRelayLegs([45, 41], 0).entries()].map(([leg, rec]) => ({
			leg,
			members: [
				equipes[0]!.members[(RELAY_ORDER[leg - 1]![0] - 1) % 3]!.id,
				equipes[1]!.members[(RELAY_ORDER[leg - 1]![1] - 4) % 3]!.id
			] as [string, string],
			cumulative: rec.cumulative
		}));

		const phases: TeamXmlPhase[] = [
			{
				kind: 'de',
				id: 'Tableau',
				rankings: equipes.map((e) => ({
					id: e.id,
					initialRank: e.seed,
					finalRank: e.finalPlace ?? undefined
				})),
				suites: [
					{
						id: 'A',
						letter: 'A',
						title: 'Direct elimination',
						tables: [
							{
								id: 'A4',
								title: 'Semi-finals',
								size: 4,
								matches: [
									{
										number: 1,
										piste: '1',
										referee: 'Jane SMITH',
										teams: ['gbr', 'jpn'],
										hits: [45, 38],
										winner: 0
									},
									{
										number: 2,
										piste: '2',
										referee: 'John DOE',
										teams: ['fra', 'ita'],
										hits: [45, 43],
										winner: 0
									}
								]
							},
							{
								id: 'A2',
								title: 'Final',
								size: 2,
								matches: [
									{
										number: 1,
										piste: 'Podium',
										referee: 'Jane SMITH',
										teams: ['gbr', 'fra'],
										hits: [45, 41],
										winner: 0,
										legs: finalLegs
									}
								]
							}
						]
					},
					{
						id: 'C',
						letter: 'C',
						title: 'Third place',
						tables: [
							{
								id: 'C2',
								title: 'Third place',
								size: 2,
								matches: [
									{
										number: 1,
										piste: '2',
										referee: 'John DOE',
										teams: ['ita', 'jpn'],
										hits: [45, 39],
										winner: 0
									}
								]
							}
						]
					}
				]
			}
		];

		const xml = fieTeamXml(
			{
				competition: { name: 'London Foil World Cup Team', venue: 'London', starts: '2026-11-15' },
				event: { id: EV, weapon: 'foil', gender: 'men', category: 'Senior' }
			},
			equipes,
			phases
		);
		assert.ok(xml.includes('<CompetitionParEquipes '));
		assert.ok(xml.includes('<Assaut ID="9">'));

		const parsed = parseFieTeamXml(xml);
		assert.equal(parsed.weapon, 'foil');
		assert.equal(parsed.gender, 'men');
		assert.equal(parsed.equipes.length, 4);
		assert.equal(parsed.equipes[0]?.members.length, 4);
		assert.equal(parsed.equipes[0]?.finalPlace, 1);
		assert.equal(parsed.equipes[3]?.finalPlace, 4);
		assert.equal(parsed.phases.length, 1);
		const de = parsed.phases[0]!;
		assert.equal(de.kind, 'de');
		const finalMatch = de.suites[0]?.tables[1]?.matches[0];
		assert.ok(finalMatch);
		assert.equal(finalMatch.assauts.length, 9);
		assert.deepEqual(
			finalMatch.assauts[8]?.sides.map((s) => s.hits),
			[45, 41]
		);

		// Replay exported CompetitionParEquipes XML through replayTeamFieXml and verify exact standings + 9 Assaut legs!
		const replay = replayTeamFieXml(xml);
		assert.equal(replay.ok, true, `team replay failed: ${JSON.stringify(replay.mismatches)}`);
		assert.equal(replay.teams, 4);
		assert.equal(replay.deMatches, 4);
		assert.equal(replay.assautsChecked, 9);

		// Conflict explanations read cleanly for team CRDT keys.
		const clog = new Log('c');
		const lineKey = teamKeys.lineup(EV, 'm1', 0);
		clog.write(...put('lineup', EV, 'm1', 0, LINEUP_A));
		const expLineup = explain(clog.read(), EV, lineKey);
		assert.equal(expLineup.what, 'the team lineup for side 1');
		assert.ok(expLineup.says(LINEUP_A).includes('a1, a2, a3'));

		const legKey = teamKeys.leg(EV, 'm1', 9);
		const expLeg = explain(clog.read(), EV, legKey);
		assert.equal(expLeg.what, 'relay leg 9');
		assert.equal(expLeg.says({ cumulative: [45, 41], endedBy: 'target' }), '45–41 (target)');

		// Rejects entry list or non-team XML cleanly.
		assert.throws(() => parseFieTeamXml('<BaseCompetitionParEquipes/>'), FieXmlError);
		assert.throws(() => parseFieTeamXml('<CompetitionIndividuelle/>'), FieXmlError);
	});

	it('Phase 2A bridge: fencers() projects team/ entries through stages, standings, teamName, and pods', () => {
		// teamName preserves club/university team names while normalizing international nation teams.
		assert.equal(teamName('Cambridge 1', 'GBR', 'CUFC'), 'Cambridge 1');
		assert.equal(teamName('GBR', 'GBR', ''), 'United Kingdom');
		assert.equal(teamName('FRA', 'FRA'), 'France');

		const log = new Log('dt');
		log.write(...put('rounds', EV, DEFAULT_TEAM_ROUNDS));
		log.write(
			...put('team', EV, 't1', { name: 'Cambridge 1', club: 'CUFC', nation: 'GBR', rank: 1 })
		);
		log.write(...put('team', EV, 't2', { name: 'Oxford 1', club: 'OUFC', nation: 'GBR', rank: 2 }));
		log.write(...put('present', EV, 't1', true));
		log.write(...put('present', EV, 't2', true));
		log.write(
			...put('member', EV, 't1', 'm1', {
				family: 'Smith',
				given: 'Alice',
				club: 'London Fencing Club',
				nation: 'GBR',
				licence: 'GBR1',
				rank: 5
			})
		);
		log.write(
			...put('member', EV, 't2', 'm2', {
				family: 'Jones',
				given: 'Bob',
				club: 'OUFC',
				nation: 'GBR',
				licence: 'GBR2',
				rank: 8
			})
		);

		const projected = fencers(log.read(), EV);
		assert.equal(projected.length, 2);
		assert.equal(projected[0]?.name, 'Cambridge 1');
		assert.equal(projected[0]?.present, true);

		log.write(...put('tableau', EV, 1, { id: 'tab-1', pools: '', seeds: ['t1', 't2'] }));
		const [deStage] = stages(log.read(), EV);
		assert.equal(deStage?.kind, 'de');
		assert.ok(deStage && deStage.kind === 'de' && deStage.table);

		// Autopilot avoids assigning a referee whose club matches a team MEMBER's club.
		const step = autopilotStep({
			state: log.read(),
			event: EV,
			table: deStage.table,
			venuePistes: ['1'],
			config: { active: true, pistes: ['1'], autoRef: true },
			workingRefs: [
				{ id: 'r1', label: 'Ref LFC', club: 'London Fencing Club' },
				{ id: 'r2', label: 'Ref Neutral', club: 'Edinburgh FC' }
			]
		});
		assert.equal(step.writes.length, 1);
		assert.equal(step.writes[0]?.where.official, 'r2');

		// Completing the final DE bout produces final team standings cleanly.
		log.write(
			...put('de', EV, deStage.table.id, '2/1', {
				fencers: ['t1', 't2'],
				hits: [45, 38],
				winner: 0
			})
		);
		const finalStandings = standings(log.read(), EV);
		assert.equal(finalStandings?.final, true);
		assert.deepEqual(
			finalStandings?.places.map((p) => [p.place, p.fencer.name]),
			[
				[1, 'Cambridge 1'],
				[2, 'Oxford 1']
			]
		);
	});

	it('seedTeamsFromIndividualPlaces seeds teams by top-3 individual finishing places', () => {
		const tList = [
			{ id: 't1', name: 'Cambridge 1', club: 'CUFC', nation: 'GBR', rank: null, present: true },
			{ id: 't2', name: 'Oxford 1', club: 'OUFC', nation: 'GBR', rank: null, present: true },
			{ id: 't3', name: 'Unplaced FC', club: 'UFC', nation: 'GBR', rank: null, present: true }
		];
		const members = new Map([
			[
				't1',
				[
					{
						id: 'm1',
						teamId: 't1',
						family: 'Smith',
						given: 'Alice',
						name: 'Alice Smith',
						club: 'CUFC',
						nation: 'GBR',
						licence: 'BF100',
						rank: null,
						present: true
					},
					{
						id: 'm2',
						teamId: 't1',
						family: 'Jones',
						given: 'Beth',
						name: 'Beth Jones',
						club: 'CUFC',
						nation: 'GBR',
						licence: 'BF101',
						rank: null,
						present: true
					},
					{
						id: 'm3',
						teamId: 't1',
						family: 'Wells',
						given: 'Cara',
						name: 'Cara Wells',
						club: 'CUFC',
						nation: 'GBR',
						licence: 'BF102',
						rank: null,
						present: true
					}
				]
			],
			[
				't2',
				[
					{
						id: 'o1',
						teamId: 't2',
						family: 'Brown',
						given: 'Eva',
						name: 'Eva Brown',
						club: 'OUFC',
						nation: 'GBR',
						licence: 'BF200',
						rank: null,
						present: true
					},
					{
						id: 'o2',
						teamId: 't2',
						family: 'Clark',
						given: 'Fay',
						name: 'Fay Clark',
						club: 'OUFC',
						nation: 'GBR',
						licence: '',
						rank: null,
						present: true
					},
					{
						id: 'o3',
						teamId: 't2',
						family: 'North',
						given: 'Gina',
						name: 'Gina North',
						club: 'OUFC',
						nation: 'GBR',
						licence: '',
						rank: null,
						present: true
					}
				]
			],
			['t3', []]
		]);
		// Match by licence (BF100), by name (Fay Clark / Gina North), and by id (m2).
		const individualPlaces = [
			{ place: 1, fencer: { id: 'ind1', name: 'Eva Brown', licence: 'BF200' } },
			{ place: 2, fencer: { id: 'ind2', name: 'Fay Clark', licence: '' } },
			{ place: 3, fencer: { id: 'ind3', name: 'Alice Smith', licence: 'bf100' } },
			{ place: 4, fencer: { id: 'm2', name: 'B. Jones', licence: '' } },
			{ place: 5, fencer: { id: 'ind5', name: 'Cara Wells', licence: 'BF102' } },
			{ place: 8, fencer: { id: 'ind8', name: 'Gina North', licence: '' } }
		];
		// Oxford sum = 1 + 2 + 8 = 11; Cambridge sum = 3 + 4 + 5 = 12 -> Oxford seeds 1st, Cambridge 2nd!
		const seeded = seedTeamsFromIndividualPlaces(tList, members, individualPlaces);
		assert.equal(seeded.get('t2'), 1);
		assert.equal(seeded.get('t1'), 2);
		assert.equal(seeded.has('t3'), false);
	});
});

describe('memberTakenSlot and relayLegErrors', () => {
	it('reports which other slot already holds a squad member and ignores the current slot', () => {
		const lineup = { starters: ['m1', 'm2', ''] as [string, string, string], reserve: 'm3' };
		const labels = ['4', '5', '6'];
		assert.equal(memberTakenSlot(lineup, 'm1', 0, labels, 'R'), null);
		assert.equal(memberTakenSlot(lineup, 'm1', 1, labels, 'R'), '4');
		assert.equal(memberTakenSlot(lineup, 'm2', 2, labels, 'R'), '5');
		assert.equal(memberTakenSlot(lineup, 'm3', 2, labels, 'R'), 'R');
		assert.equal(memberTakenSlot(lineup, 'm3', 'reserve', labels, 'R'), null);
		assert.equal(memberTakenSlot(lineup, 'm4', 2, labels, 'R'), null);
		assert.equal(memberTakenSlot(lineup, '', 2, labels, 'R'), null);
		// Teams of 2 only check starter slots 0..1.
		const twoLineup = { starters: ['m1', 'm2', 'm9'] as [string, string, string], reserve: null };
		assert.equal(memberTakenSlot(twoLineup, 'm9', 0, labels, 'R', 2), null);
	});

	it('groups relay leg target, monotonicity, and missing-leg errors by leg number', () => {
		const grouped = relayLegErrors([
			'Leg 1: score 7–2 exceeds leg target 5 (I2).',
			'Leg 2: cumulative score 4–5 cannot drop below previous leg 5–2 (I1).',
			'Missing leg 3 before leg 4 (I5).',
			'Assign the P-black advantage before deciding a tied match (t.124.2.b).'
		]);
		assert.deepEqual(grouped.get(1), ['score 7–2 exceeds leg target 5 (I2).']);
		assert.deepEqual(grouped.get(2), [
			'cumulative score 4–5 cannot drop below previous leg 5–2 (I1).'
		]);
		assert.deepEqual(grouped.get(4), ['Missing leg 3 before leg 4 (I5).']);
		assert.equal(grouped.has(3), false);
		assert.equal(grouped.size, 3);
	});
});
