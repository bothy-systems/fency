import { get, put } from '@fency/rules/competition';
import type { MatchMeta, RelayLegRecord, State, TeamLineup } from '@fency/rules/kept';
import {
	relaySpecForMatch,
	relayMetaForMatch,
	starterHasFenced,
	canReturn,
	checkSubstitution,
	legFencers,
	relayMatchFromState,
	teamMembers,
	type LegNumber,
	slotToStarterIndex,
	type Substitution
} from '@fency/rules/team';
import { createCountdownClock } from './clock.svelte.ts';

export type TeamTap = { side: 0 | 1 } | { both: true } | { pRed: true };

export const TEAM_LEGS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** FIE Technical Rules (August 2026), t.41.1–5. One relay and the deciding minute. */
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
	onTimeUp?: () => void;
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
		relayMetaForMatch(options.log(), options.eventId(), options.matchId(), options.sides())
	);
	const lineup0 = $derived<TeamLineup | null>(
		get(options.log(), 'lineup', options.eventId(), options.matchId(), 0) ?? null
	);
	const lineup1 = $derived<TeamLineup | null>(
		get(options.log(), 'lineup', options.eventId(), options.matchId(), 1) ?? null
	);
	const spec = $derived(relaySpecForMatch(options.log(), options.eventId(), options.matchId()));
	const evaluation = $derived(
		relayMatchFromState(options.log(), options.eventId(), options.matchId(), spec, meta)
	);

	const members0 = $derived(teamMembers(options.log(), options.eventId(), options.sides()[0].id));
	const members1 = $derived(teamMembers(options.log(), options.eventId(), options.sides()[1].id));
	const memberName = $derived(
		new Map([...members0, ...members1].map((m) => [m.id, m.name] as const))
	);

	const completedLegs = $derived(evaluation.legs.length);
	const currentLeg = $derived<LegNumber>(
		TEAM_LEGS[Math.min(spec.legs - 1, completedLegs)] ?? spec.legs
	);
	const target = $derived(currentLeg * spec.step);
	const baseScore = $derived<[number, number]>(evaluation.legs.at(-1)?.cumulative ?? [0, 0]);

	const active = $derived(legFencers(meta, [lineup0, lineup1], currentLeg, spec));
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
	let regulationTaps = $state(0);
	let subAlert = $state('');

	const clock = createCountdownClock({
		periodMs: TEAM_LEG_MS,
		onZero: () => options.onTimeUp?.()
	});

	function scoreAfter(sequence: TeamTap[]): [number, number] {
		const [a, b] = baseScore;
		const result: [number, number] = [a, b];
		for (const tap of sequence) {
			if ('side' in tap) result[tap.side]++;
			else {
				result[0]++;
				result[1]++;
			}
		}
		return result;
	}
	const score = $derived(scoreAfter(taps));
	const redIndex = $derived(taps.findIndex((item) => 'pRed' in item));
	const hadPRedInLeg = $derived(redIndex >= 0);
	const pCardsSoFar = $derived(evaluation.pCards + (hadPRedInLeg ? 1 : 0));
	const atTarget = $derived(Math.max(score[0], score[1]) >= target);

	// FIE t.41.2–5. Doubles can end intermediate legs level, but cannot give
	// both teams the match or change the score during the deciding minute.
	const matchPoint = $derived(
		currentLeg === spec.legs && score.every((hits) => hits === target - 1)
	);
	const canScore = $derived(!atTarget && (!overtime || score[0] === score[1]));
	const canDouble = $derived(canScore && !matchPoint && !overtime);
	const canUndo = $derived(taps.length > (overtime ? regulationTaps : 0));
	// FIE t.124.3.a and f apply to the match, not intermediate relay targets.
	const needsAdvantage = $derived(
		pCardsSoFar > 0 && score[0] === score[1] && meta.pBlackAdvantage === null
	);
	const canPCard = $derived(!atTarget && !matchPoint && !overtime && !needsAdvantage);
	let lastTap = { kind: '', at: 0 };
	function recordTap(made: TeamTap) {
		if (
			!canScore ||
			('both' in made && !canDouble) ||
			('pRed' in made && (!canPCard || pCardsSoFar > 0))
		)
			return;
		const current = { kind: JSON.stringify(made), at: now() };
		if (current.kind === lastTap.kind && current.at - lastTap.at < 300) return;
		lastTap = current;
		pendingSub = null;
		clock.halt();
		taps = [...taps, made];
	}

	function undoTap() {
		if (!canUndo) return;
		lastTap = { kind: '', at: 0 };
		taps = taps.slice(0, -1);
	}

	function commitLeg(endedBy: RelayLegRecord['endedBy']) {
		if (endedBy === 'p_black' && !canPCard) return;
		clock.halt();
		pendingSub = null;
		const finalScore: [number, number] = [score[0], score[1]];
		const leg = currentLeg;
		// t.124.3.c,e. A P-red does not end the relay. Its score context must
		// survive a later P-black or a deciding minute in this same relay.
		const rec: RelayLegRecord = {
			cumulative: finalScore,
			endedBy,
			...(hadPRedInLeg
				? { pCard: 'p-red' as const, pRedAt: scoreAfter(taps.slice(0, redIndex)) }
				: {}),
			...(endedBy === 'p_black' ? { pCard: 'p-black' as const } : {}),
			...(endedBy === 'overtime_hit' || endedBy === 'overtime_priority'
				? { priority: prioritySide }
				: {})
		};
		const finished =
			endedBy === 'p_black' ||
			(leg === spec.legs &&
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
			let winner: 0 | 1 | null;
			// t.124.2.b.i–ii. Initial team order is relevant only at equal scores.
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
			if (winner !== null) options.onresult(finalScore, winner);
		}
	}

	function applyPCard() {
		if (!canPCard) return;
		// A thumb bounce on the P-red button must not immediately end the match.
		const last = taps.at(-1);
		if (last && 'pRed' in last && now() - lastTap.at < 300) return;
		if (pCardsSoFar === 0) {
			recordTap({ pRed: true });
		} else {
			commitLeg('p_black');
		}
	}

	function startOvertime() {
		if (overtime || currentLeg !== spec.legs || score[0] !== score[1] || atTarget) return;
		regulationTaps = taps.length;
		prioritySide = random() < 0.5 ? 0 : 1;
		overtime = true;
		clock.reset(TEAM_OT_MS);
	}

	const activeIndex = (side: 0 | 1) => slotToStarterIndex(active.slots[side]);
	function maySub(side: 0 | 1) {
		const existing = side === 0 ? meta.sub0 : meta.sub1;
		const lineup = side === 0 ? lineup0 : lineup1;
		return (
			!!lineup?.reserve &&
			!taps.length &&
			!overtime &&
			!clock.running &&
			clock.remainingMs === TEAM_LEG_MS &&
			evaluation.status !== 'complete' &&
			evaluation.status !== 'invalid' &&
			(existing
				? canReturn(existing, meta.slots123, currentLeg, spec)
				: starterHasFenced(meta.slots123, side, activeIndex(side), completedLegs, spec))
		);
	}
	function doSub(side: 0 | 1) {
		if (!maySub(side)) return;
		if (pendingSub !== side) {
			pendingSub = side;
			return;
		}
		pendingSub = null;
		subAlert = '';
		const currentLineup = side === 0 ? lineup0 : lineup1;
		const replacedIndex = activeIndex(side);
		const existing = side === 0 ? meta.sub0 : meta.sub1;
		const sub: Substitution = existing
			? { ...existing, returnLeg: currentLeg }
			: {
					side,
					replacedIndex,
					fromLeg: currentLeg,
					reason: 'tactical'
				};
		const check = checkSubstitution(sub, currentLineup, completedLegs, spec, meta.slots123);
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
		maySub,
		get legs() {
			return spec.legs;
		},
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
		get canScore() {
			return canScore;
		},
		get canDouble() {
			return canDouble;
		},
		get canUndo() {
			return canUndo;
		},
		get needsAdvantage() {
			return needsAdvantage;
		},
		get canPCard() {
			return canPCard;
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
