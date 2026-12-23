import { untrack } from 'svelte';
import { get, put } from '@fency/rules/competition';
import type { BestOfNineLegRecord, MatchMeta, State, TeamLineup } from '@fency/rules/kept';
import {
	canReturnInBestOfNine,
	canSubInBestOfNine,
	evaluateBestOfNine,
	legFencers,
	relayMetaForMatch,
	slotToStarterIndex,
	teamMatchFromState,
	teamMembers,
	type LegNumber,
	type Substitution
} from '@fency/rules/team';
import { createCountdownClock } from './clock.svelte.ts';

export const BOUTS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Each bout is fenced like a pool bout: 3 minutes, then one for priority (FIE t.38). */
export const BOUT_MS = 180_000;
export const PRIORITY_MS = 60_000;

type Tap = { side: 0 | 1 } | { both: true };

export type BestOfNineBoutOptions = {
	eventId: () => string;
	matchId: () => string;
	stageHits: () => number;
	sides: () => [{ id: string; name: string }, { id: string; name: string }];
	log: () => State;
	onwrites: (writes: [string, unknown][]) => unknown;
	/** Called with bouts won each time a saved bout leaves the match decided. */
	onresult: (victories: [number, number], winner: 0 | 1) => void;
	now?: () => number;
	random?: () => number;
};

/**
 * Controller for the referee phone best-of-9 scorer. The referee picks any of the nine bouts, as
 * several may run at once, and each is scored from 0–0 and kept under its own key.
 */
export function createBestOfNineBoutController(options: BestOfNineBoutOptions) {
	const now = options.now ?? Date.now;
	const random = options.random ?? Math.random;

	const meta = $derived<MatchMeta>(
		relayMetaForMatch(options.log(), options.eventId(), options.matchId(), options.sides())
	);
	const lineups = $derived<[TeamLineup | null, TeamLineup | null]>([
		get(options.log(), 'lineup', options.eventId(), options.matchId(), 0) ?? null,
		get(options.log(), 'lineup', options.eventId(), options.matchId(), 1) ?? null
	]);
	const match = $derived.by(() => {
		const found = teamMatchFromState(
			options.log(),
			options.eventId(),
			options.matchId(),
			'best_of_9',
			options.stageHits()
		);
		if (found.kind !== 'best_of_9') throw new Error('Expected a best-of-9 match.');
		return found;
	});
	const evaluation = $derived(match.bestOfNine);
	const target = $derived(match.spec.boutHits);
	const kept = $derived(new Map(evaluation.bouts.map((bout) => [bout.leg, bout] as const)));

	const memberName = $derived(
		new Map(
			options
				.sides()
				.flatMap((side) => teamMembers(options.log(), options.eventId(), side.id))
				.map((member) => [member.id, member.name] as const)
		)
	);

	// Set once, not derived: another phone saving a bout must not move this one mid-bout.
	let current = $state<LegNumber | null>(
		untrack(() =>
			evaluation.status === 'complete' ? null : (BOUTS.find((bout) => !kept.has(bout)) ?? null)
		)
	);
	let taps = $state<Tap[]>([]);
	let overtime = $state(false);
	let prioritySide = $state<0 | 1>(0);
	let regulationTaps = $state(0);
	let pendingPick = $state<LegNumber | null>(null);
	let pendingSub = $state<0 | 1 | null>(null);
	let reopens = $state(false);

	const clock = createCountdownClock({ periodMs: BOUT_MS });

	const score = $derived.by<[number, number]>(() => {
		const total: [number, number] = [0, 0];
		for (const tap of taps) {
			if ('side' in tap) total[tap.side]++;
			else {
				total[0]++;
				total[1]++;
			}
		}
		return total;
	});
	const atTarget = $derived(Math.max(score[0], score[1]) >= target);
	// At 4–4 a double hit doesn't count, so neither side can be given both last hits.
	const matchPoint = $derived(score.every((hits) => hits === target - 1));
	const canScore = $derived(!atTarget && (!overtime || score[0] === score[1]));
	const canDouble = $derived(canScore && !matchPoint && !overtime);
	const canUndo = $derived(taps.length > (overtime ? regulationTaps : 0));
	const begun = $derived(
		taps.length > 0 || overtime || clock.running || clock.remainingMs !== BOUT_MS
	);

	const active = $derived(current === null ? null : legFencers(meta, lineups, current));
	const nameFor = (side: 0 | 1) => {
		if (!active) return '';
		const id = active.members[side];
		return (id && memberName.get(id)) || `#${active.slots[side]}`;
	};

	let lastTap = { kind: '', at: 0 };
	function recordTap(made: Tap) {
		if (!canScore || ('both' in made && !canDouble)) return;
		// A thumb bounce isn't a second hit.
		const tap = { kind: JSON.stringify(made), at: now() };
		if (tap.kind === lastTap.kind && tap.at - lastTap.at < 300) return;
		lastTap = tap;
		pendingPick = pendingSub = null;
		reopens = false;
		clock.halt();
		taps = [...taps, made];
	}

	function undoTap() {
		if (!canUndo) return;
		lastTap = { kind: '', at: 0 };
		reopens = false;
		taps = taps.slice(0, -1);
	}

	function open(bout: LegNumber | null) {
		taps = [];
		overtime = false;
		pendingPick = pendingSub = null;
		reopens = false;
		lastTap = { kind: '', at: 0 };
		clock.reset(BOUT_MS);
		current = bout;
	}

	/** Opens a bout. One that has been started is only left behind when the same bout is picked twice. */
	function pick(bout: LegNumber) {
		if (bout === current) {
			pendingPick = null;
			return;
		}
		if (evaluation.status === 'complete' && !kept.has(bout)) return;
		if (begun && pendingPick !== bout) {
			pendingPick = bout;
			return;
		}
		open(bout);
	}

	function startOvertime() {
		if (overtime || score[0] !== score[1] || atTarget) return;
		regulationTaps = taps.length;
		prioritySide = random() < 0.5 ? 0 : 1;
		overtime = true;
		clock.reset(PRIORITY_MS);
	}

	/** Keeps the bout as it stands. Level scores need the priority minute first. */
	function commit() {
		if (current === null || (score[0] === score[1] && !overtime)) return;
		const bout = current;
		const record: BestOfNineLegRecord = {
			hits: [score[0], score[1]],
			winner: score[0] === score[1] ? prioritySide : score[0] > score[1] ? 0 : 1
		};
		const after = evaluateBestOfNine(
			meta,
			lineups,
			new Map<LegNumber, BestOfNineLegRecord>([...kept, [bout, record]]),
			match.spec
		);
		// The result the desk already holds can't be taken back from here.
		if (evaluation.status === 'complete' && after.status !== 'complete') {
			reopens = true;
			return;
		}
		const left = BOUTS.filter((one) => one !== bout && !kept.has(one));
		clock.halt();
		void options.onwrites([put('boutLeg', options.eventId(), options.matchId(), bout, record)]);
		const done = after.status === 'complete' && after.winner !== null;
		open(done ? null : (left.find((one) => one > bout) ?? left[0] ?? null));
		if (done && after.winner !== null) options.onresult(after.victories, after.winner);
	}

	const subFor = (side: 0 | 1) => (side === 0 ? meta.sub0 : meta.sub1);
	/** Whether this bout can take the reserve or, once they are in, the starter they replaced. */
	function maySub(side: 0 | 1) {
		if (current === null || !active || begun || kept.has(current)) return false;
		if (evaluation.status === 'complete' || !lineups[side]?.reserve) return false;
		const recorded = new Set(kept.keys());
		const existing = subFor(side);
		return existing
			? canReturnInBestOfNine(existing, meta.slots123, current, recorded, match.spec)
			: canSubInBestOfNine(
					meta.slots123,
					side,
					slotToStarterIndex(active.slots[side]),
					current,
					recorded
				);
	}
	function doSub(side: 0 | 1) {
		if (!maySub(side) || current === null || !active) return;
		if (pendingSub !== side) {
			pendingSub = side;
			return;
		}
		pendingSub = null;
		const existing = subFor(side);
		const sub: Substitution = existing
			? { ...existing, returnLeg: current }
			: {
					side,
					replacedIndex: slotToStarterIndex(active.slots[side]),
					fromLeg: current,
					reason: 'tactical'
				};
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
		pick,
		recordTap,
		undoTap,
		startOvertime,
		commit,
		maySub,
		doSub,
		returning: (side: 0 | 1) => !!subFor(side),
		get evaluation() {
			return evaluation;
		},
		get kept() {
			return kept;
		},
		get current() {
			return current;
		},
		get target() {
			return target;
		},
		get slots() {
			return active?.slots ?? null;
		},
		get names(): [string, string] {
			return [nameFor(0), nameFor(1)];
		},
		get reserveNames(): [string, string] {
			return [
				memberName.get(lineups[0]?.reserve ?? '') ?? '',
				memberName.get(lineups[1]?.reserve ?? '') ?? ''
			];
		},
		get score() {
			return score;
		},
		get atTarget() {
			return atTarget;
		},
		get overtime() {
			return overtime;
		},
		get prioritySide() {
			return prioritySide;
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
		get pendingPick() {
			return pendingPick;
		},
		get pendingSub() {
			return pendingSub;
		},
		get reopens() {
			return reopens;
		}
	};
}
