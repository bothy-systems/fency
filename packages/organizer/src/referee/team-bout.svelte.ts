import { get, put } from '@fency/rules/competition';
import type { MatchMeta, RelayLegRecord, State, TeamLineup } from '@fency/rules/kept';
import {
	FIE_RELAY_SPEC,
	checkSubstitution,
	legFencers,
	relayMatchFromState,
	teamMembers,
	type LegNumber,
	type StarterIndex,
	type Substitution
} from '@fency/rules/team';
import { createCountdownClock } from './clock.svelte.ts';

export type TeamTap = { side: 0 | 1 } | { both: true } | { pRed: true };

export const TEAM_LEGS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const TEAM_LEG_MS = 180_000;
export const TEAM_OT_MS = 60_000;

export type TeamBoutControllerOptions = {
	eventId: () => string;
	matchId: () => string;
	sides: () => [{ id: string; name: string }, { id: string; name: string }];
	log: () => State;
	onwrites: (writes: [string, unknown][]) => unknown;
	onresult: (hits: [number, number], winner: 0 | 1) => void;
	reserveShortLabel: () => string;
	subInvalidLabel: () => string;
	now?: () => number;
	random?: () => number;
};

/**
 * Controller for the referee phone 9-leg FIE 45-touch team relay scorer.
 * Owns relay leg derivation, countdown clock, debounced taps, 2026-27 P-cards,
 * priority overtime, substitution checks, and atomic CRDT leg/match writes.
 */
export function createTeamBoutController(options: TeamBoutControllerOptions) {
	const now = options.now ?? Date.now;
	const random = options.random ?? Math.random;

	const meta = $derived<MatchMeta>(
		get(options.log(), 'matchMeta', options.eventId(), options.matchId()) ?? {
			slots123: 0,
			pBlackAdvantage: 0
		}
	);
	const lineup0 = $derived<TeamLineup | null>(
		get(options.log(), 'lineup', options.eventId(), options.matchId(), 0) ?? null
	);
	const lineup1 = $derived<TeamLineup | null>(
		get(options.log(), 'lineup', options.eventId(), options.matchId(), 1) ?? null
	);
	const evaluation = $derived(
		relayMatchFromState(options.log(), options.eventId(), options.matchId())
	);

	const members0 = $derived(teamMembers(options.log(), options.eventId(), options.sides()[0].id));
	const members1 = $derived(teamMembers(options.log(), options.eventId(), options.sides()[1].id));
	const memberName = $derived(
		new Map([...members0, ...members1].map((m) => [m.id, m.name] as const))
	);

	const completedLegs = $derived(evaluation.legs.length);
	const currentLeg = $derived<LegNumber>(
		TEAM_LEGS[Math.min(TEAM_LEGS.length - 1, completedLegs)] ?? 9
	);
	const target = $derived(currentLeg * FIE_RELAY_SPEC.step);
	const baseScore = $derived<[number, number]>(evaluation.legs.at(-1)?.cumulative ?? [0, 0]);

	const active = $derived(legFencers(meta, [lineup0, lineup1], currentLeg));
	const activeNames = $derived<[string, string]>([
		active.members[0]
			? (memberName.get(active.members[0]) ?? `#${active.slots[0]}`)
			: `#${active.slots[0]}`,
		active.members[1]
			? (memberName.get(active.members[1]) ?? `#${active.slots[1]}`)
			: `#${active.slots[1]}`
	]);
	const reserveNames = $derived<[string, string]>([
		lineup0?.reserve ? (memberName.get(lineup0.reserve) ?? options.reserveShortLabel()) : '',
		lineup1?.reserve ? (memberName.get(lineup1.reserve) ?? options.reserveShortLabel()) : ''
	]);

	let pendingSub = $state<0 | 1 | null>(null);
	let taps = $state<TeamTap[]>([]);
	let prioritySide = $state<0 | 1>(0);
	let overtime = $state(false);
	let subAlert = $state('');

	const clock = createCountdownClock({ periodMs: TEAM_LEG_MS });

	const score = $derived<[number, number]>([
		baseScore[0] +
			taps.filter((item) => 'both' in item || 'pRed' in item || ('side' in item && item.side === 0))
				.length,
		baseScore[1] +
			taps.filter((item) => 'both' in item || 'pRed' in item || ('side' in item && item.side === 1))
				.length
	]);

	const hadPRedInLeg = $derived(taps.some((item) => 'pRed' in item));
	const pCardsSoFar = $derived(evaluation.pCards + (hadPRedInLeg ? 1 : 0));
	const atTarget = $derived(Math.max(score[0], score[1]) >= target);

	let lastTap = { kind: '', at: 0 };
	function recordTap(made: TeamTap) {
		const current = { kind: JSON.stringify(made), at: now() };
		if (current.kind === lastTap.kind && current.at - lastTap.at < 300) return;
		lastTap = current;
		pendingSub = null;
		clock.halt();
		taps = [...taps, made];
	}

	function undoTap() {
		if (taps.length) taps = taps.slice(0, -1);
	}

	function commitLeg(endedBy: RelayLegRecord['endedBy']) {
		clock.halt();
		pendingSub = null;
		const finalScore: [number, number] = [score[0], score[1]];
		const leg = currentLeg;
		const rec: RelayLegRecord = {
			cumulative: finalScore,
			endedBy,
			...(hadPRedInLeg ? { pCard: 'p-red' as const } : {}),
			...(endedBy === 'p_black' ? { pCard: 'p-black' as const } : {}),
			...(endedBy === 'overtime_hit' || endedBy === 'overtime_priority'
				? { priority: prioritySide }
				: {})
		};
		const finished =
			endedBy === 'p_black' ||
			(leg === 9 &&
				(endedBy === 'target' ||
					endedBy === 'time' ||
					endedBy === 'overtime_hit' ||
					endedBy === 'overtime_priority'));
		taps = [];
		overtime = false;
		clock.reset(TEAM_LEG_MS);

		const writes: [string, unknown][] = [
			put('leg', options.eventId(), options.matchId(), leg, rec)
		];
		void options.onwrites(writes);

		if (finished) {
			let winner: 0 | 1;
			if (endedBy === 'p_black') {
				winner =
					finalScore[0] === finalScore[1]
						? meta.pBlackAdvantage
						: finalScore[0] > finalScore[1]
							? 0
							: 1;
			} else if (finalScore[0] === finalScore[1]) {
				winner = prioritySide;
			} else {
				winner = finalScore[0] > finalScore[1] ? 0 : 1;
			}
			options.onresult(finalScore, winner);
		}
	}

	function applyPCard() {
		if (score[0] === 44 && score[1] === 44) return;
		if (pCardsSoFar === 0) {
			recordTap({ pRed: true });
		} else {
			commitLeg('p_black');
		}
	}

	function startOvertime() {
		prioritySide = random() < 0.5 ? 0 : 1;
		overtime = true;
		clock.reset(TEAM_OT_MS);
	}

	function doSub(side: 0 | 1) {
		if (pendingSub !== side) {
			pendingSub = side;
			return;
		}
		pendingSub = null;
		subAlert = '';
		const currentLineup = side === 0 ? lineup0 : lineup1;
		const starterIndices: readonly StarterIndex[] = [0, 1, 2];
		const replacedIndex = starterIndices[(active.slots[side] - 1) % 3] ?? 0;
		const sub: Substitution = {
			side,
			replacedIndex,
			fromLeg: currentLeg,
			reason: 'tactical'
		};
		const check = checkSubstitution(sub, currentLineup, completedLegs);
		if (check.errors.length) {
			subAlert = check.errors[0] ?? options.subInvalidLabel();
			return;
		}
		void options.onwrites([
			put(
				'matchMeta',
				options.eventId(),
				options.matchId(),
				side === 0 ? { ...meta, sub0: sub } : { ...meta, sub1: sub }
			)
		]);
	}

	return {
		clock,
		get meta() {
			return meta;
		},
		get lineup0() {
			return lineup0;
		},
		get lineup1() {
			return lineup1;
		},
		get evaluation() {
			return evaluation;
		},
		get completedLegs() {
			return completedLegs;
		},
		get currentLeg() {
			return currentLeg;
		},
		get target() {
			return target;
		},
		get baseScore() {
			return baseScore;
		},
		get active() {
			return active;
		},
		get activeNames() {
			return activeNames;
		},
		get reserveNames() {
			return reserveNames;
		},
		get pendingSub() {
			return pendingSub;
		},
		get taps() {
			return taps;
		},
		get prioritySide() {
			return prioritySide;
		},
		get overtime() {
			return overtime;
		},
		get subAlert() {
			return subAlert;
		},
		get score() {
			return score;
		},
		get pCardsSoFar() {
			return pCardsSoFar;
		},
		get atTarget() {
			return atTarget;
		},
		recordTap,
		undoTap,
		commitLeg,
		applyPCard,
		startOvertime,
		doSub
	};
}
