// OPP2 §§15–17,25. This machine never publishes, writes the log or calls a
// bout's record callbacks. A decision describes the effects for the adapter.
import {
	boutGroup,
	boutKey,
	isBoutDone,
	matchesFencerId,
	validateEnding,
	type Bout,
	type EndingInput,
	type EndingSide,
	type PCardColour,
	type ValidatedEnding
} from '@fency/piste/bout';
import type {
	Opp2FencersPayload,
	Opp2ScorePayload,
	Opp2ScoreSide,
	Opp2Uw2fPayload
} from './level2.ts';

type Side = 'left' | 'right';
export type Delivery = Readonly<{ sentAt: number; failed: boolean }>;
type Assignment =
	| { kind: 'idle'; bout: null }
	| { kind: 'offered'; bout: Bout; delivery: Delivery }
	| { kind: 'assigned' | 'review'; bout: Bout }
	| { kind: 'completed'; bout: Bout; receipt: string };

export type Scoring = {
	assignment: Assignment;
	score?: Opp2ScorePayload;
	swapped: boolean;
	fencerMismatch: boolean;
	lastEndedSeq: number | null;
};
export const idle = (): Scoring => ({
	assignment: { kind: 'idle', bout: null },
	swapped: false,
	fencerMismatch: false,
	lastEndedSeq: null
});

export function shown({ assignment: a }: Scoring) {
	return a.kind === 'idle' || a.kind === 'completed' ? null : boutKey(a.bout);
}
function sameAssignment(a: Bout, b: Bout) {
	return (
		boutKey(a) === boutKey(b) &&
		a.eventId === b.eventId &&
		a.drawId === b.drawId &&
		b.assignmentRevision !== null &&
		a.assignmentRevision === b.assignmentRevision
	);
}
/** Cached bouts are for display. Writes require the current draw and revision. */
export function assigned(state: Scoring, bouts: readonly Bout[]) {
	const a = state.assignment;
	if (a.kind === 'idle' || a.kind === 'completed') return;
	const active = a.bout;
	return bouts.find(
		(b) =>
			sameAssignment(active, b) &&
			b.right.id === active.right.id &&
			b.left.id === active.left.id &&
			b.resultRevision !== null &&
			b.resultRevision === active.resultRevision &&
			isBoutDone(b) === isBoutDone(active)
	);
}

type Navigation = { kind: 'load' | 'retry'; bout: Bout } | { kind: 'none' };
/** NEXT while delivery is pending resends identity only. PREV can reopen a result. */
export function navigate(
	state: Scoring,
	bouts: readonly Bout[],
	command: 'NEXT' | 'PREV' | 'RESEND',
	waiting: boolean
): Navigation {
	if (!waiting) return { kind: 'none' };
	const offered = state.assignment.kind === 'offered';
	if (command !== 'PREV' && offered) {
		const bout = assigned(state, bouts);
		if (bout) return { kind: 'retry', bout };
	}
	if (command === 'RESEND') return { kind: 'none' };
	const key = shown(state);
	const at = key ? bouts.findIndex((b) => boutKey(b) === key) : -1;
	const active = state.assignment.bout;
	let target: Bout | undefined;
	if (command === 'PREV') target = at < 0 ? bouts.findLast(isBoutDone) : bouts[at - 1];
	else if (at < 0 || offered || bouts[at]?.assignmentRevision !== active?.assignmentRevision) {
		const group = active && boutGroup(active);
		target =
			(group ? bouts.find((b) => !isBoutDone(b) && boutGroup(b) === group) : undefined) ??
			bouts.find((b) => !isBoutDone(b));
	} else target = bouts[at + 1];
	return target ? { kind: 'load', bout: target } : { kind: 'none' };
}
export const pCardFromOrdinal = (count: number | undefined): PCardColour | null => {
	if (!count || count <= 0) return null;
	// §19 carries ordinals. Under FIE t.124 (2026–27) the first sanction is red.
	if (count === 1) return 'p-red';
	return 'p-black';
};

const endingSideOf = (
	id: string,
	sideScore: Opp2ScoreSide | undefined,
	pCardCount: number | undefined
): EndingSide => ({
	id,
	score: sideScore?.score ?? 0,
	status: sideScore?.status ?? 'U',
	yellow: sideScore?.yellow_card ?? false,
	red: sideScore?.red_cards ?? 0,
	black: sideScore?.black_card ?? false,
	pCard: pCardFromOrdinal(pCardCount),
	reserve: false
});

/** Build a typed EndingInput directly from accumulated OPP2 state (no Cyrano conversion). */
function toEndingInput(
	pisteState: Scoring & { apparatusFencers?: Opp2FencersPayload; uw2f?: Opp2Uw2fPayload },
	bout: Bout
): EndingInput {
	const expectedRight = pisteState.swapped ? bout.left : bout.right;
	const expectedLeft = pisteState.swapped ? bout.right : bout.left;
	const rightId = pisteState.apparatusFencers?.right?.fencer?.id || expectedRight.id;
	const leftId = pisteState.apparatusFencers?.left?.fencer?.id || expectedLeft.id;
	// A team retains its P-red on the machine between legs. Only log a new sanction.
	const sanction = (count?: number) => (count === 1 && bout.team?.priorPCards ? 0 : count);
	const rawPriority = pisteState.score?.priority;
	const priority = rawPriority === 'R' ? 'right' : rawPriority === 'L' ? 'left' : null;
	return {
		right: endingSideOf(rightId, pisteState.score?.right, sanction(pisteState.uw2f?.right.p_card)),
		left: endingSideOf(leftId, pisteState.score?.left, sanction(pisteState.uw2f?.left.p_card)),
		priority
	};
}

type Event =
	| { type: 'load'; bout: Bout; now: number; swapped: boolean }
	| { type: 'retry'; now: number }
	| { type: 'failed'; delivery: Delivery }
	| { type: 'echo' | 'disconnect' | 'restart' }
	| { type: 'revalidate'; bouts: readonly Bout[] }
	| { type: 'lineup'; left: string; right: string; bouts: readonly Bout[] }
	| { type: 'score'; score?: Opp2ScorePayload }
	| { type: 'reserve'; side: Side; bouts: readonly Bout[] }
	| {
			type: 'end';
			seq: number | null;
			bouts: readonly Bout[];
			apparatusFencers?: Opp2FencersPayload;
			uw2f?: Opp2Uw2fPayload;
	  };

type Effect =
	| { kind: 'none' | 'ACK' | 'NAK' }
	| { kind: 'warning'; reason: string }
	| { kind: 'swap'; bout: Bout }
	| { kind: 'reserve'; team: NonNullable<Bout['team']>; updated: Bout; side: Side }
	| { kind: 'commit'; bout: Bout; updated: Bout; result: ValidatedEnding };
type Decision = { state: Scoring; effect: Effect };
const stay = (state: Scoring): Decision => ({ state, effect: { kind: 'none' } });

const matches = (b: Bout, l: string, r: string) =>
	matchesFencerId(l, b.left, b.team?.leftReserve) &&
	matchesFencerId(r, b.right, b.team?.rightReserve);

function orient(state: Scoring, event: Extract<Event, { type: 'lineup' }>): Decision {
	if (state.assignment.kind === 'completed') return stay(state);
	const { left, right, bouts } = event;
	const warn = (reason: string): Decision => ({
		state: { ...state, fencerMismatch: true },
		effect: { kind: 'warning', reason }
	});
	let active = assigned(state, bouts);
	if (state.assignment.kind === 'idle' && left && right) {
		const candidates = bouts.filter(
			(b) => !isBoutDone(b) && (matches(b, left, right) || matches(b, right, left))
		);
		if (candidates.length === 1) active = candidates[0];
	}
	if (!active) return warn('unexpected fencer assignment from apparatus');
	const direct = matches(active, left, right),
		swapped = matches(active, right, left);
	if (direct && swapped) return warn('ambiguous apparatus fencer IDs (' + left + '/' + right + ')');
	if (!direct && !swapped)
		return warn('apparatus fencers (' + left + '/' + right + ') do not match assigned bout');
	return {
		state: {
			...state,
			assignment:
				state.assignment.kind === 'idle' ? { kind: 'assigned', bout: active } : state.assignment,
			swapped,
			fencerMismatch: false
		},
		effect: state.swapped === swapped ? { kind: 'none' } : { kind: 'swap', bout: active }
	};
}

function finish(state: Scoring, event: Extract<Event, { type: 'end' }>): Decision {
	if (event.seq !== null && event.seq === state.lastEndedSeq) return stay(state);
	const next = { ...state, lastEndedSeq: event.seq };
	const reject: Decision = { state: next, effect: { kind: 'NAK' } };
	const a = state.assignment;
	if (a.kind === 'idle' || !state.score || state.fencerMismatch) return reject;
	const bout = a.kind === 'completed' ? a.bout : assigned(state, event.bouts);
	if (!bout) return reject;
	const input = toEndingInput(
		{ ...state, apparatusFencers: event.apparatusFencers, uw2f: event.uw2f },
		bout
	);
	const receipt = JSON.stringify(input);
	if (a.kind === 'completed') {
		return a.receipt === receipt && event.bouts.some((b) => sameAssignment(a.bout, b))
			? { state: next, effect: { kind: 'ACK' } }
			: reject;
	}

	const result = validateEnding(input, bout);
	if (!result) return reject;
	const updated = { ...bout, hits: result.hits, winner: result.winner, finished: true };
	return {
		state: { ...next, assignment: { kind: 'completed', bout: updated, receipt } },
		effect: { kind: 'commit', bout, updated, result }
	};
}

export function transition(state: Scoring, event: Event): Decision {
	const a = state.assignment;
	switch (event.type) {
		case 'revalidate':
			if (a.kind !== 'offered' || assigned(state, event.bouts)) return stay(state);
			return stay(idle());
		case 'load':
			return stay({
				...idle(),
				swapped: event.swapped,
				assignment: isBoutDone(event.bout)
					? { kind: 'review', bout: event.bout }
					: { kind: 'offered', bout: event.bout, delivery: { sentAt: event.now, failed: false } }
			});
		case 'echo':
			return a.kind === 'offered'
				? stay({ ...state, assignment: { kind: 'assigned', bout: a.bout } })
				: stay(state);
		case 'retry':
			return a.kind === 'offered'
				? stay({ ...state, assignment: { ...a, delivery: { sentAt: event.now, failed: false } } })
				: stay(state);
		case 'failed':
			return a.kind === 'offered' && a.delivery === event.delivery
				? stay({ ...state, assignment: { ...a, delivery: { ...a.delivery, failed: true } } })
				: stay(state);
		case 'restart':
			return stay({ ...state, lastEndedSeq: null });
		case 'disconnect':
			return stay({ ...state, fencerMismatch: false });
		case 'score':
			return stay({ ...state, score: event.score });
		case 'lineup':
			return orient(state, event);
		case 'end':
			return finish(state, event);
		case 'reserve': {
			if (a.kind !== 'assigned' && a.kind !== 'offered') return stay(state);
			const bout = assigned(state, event.bouts);
			if (!bout?.team || isBoutDone(bout)) return stay(state);
			const side = (event.side === 'right') !== state.swapped ? 'right' : 'left';
			const reserve = side === 'right' ? bout.team.rightReserve : bout.team.leftReserve;
			if (!reserve) return stay(state);
			const updated = { ...bout, [side]: reserve };
			return {
				state: { ...state, assignment: { ...a, bout: updated } },
				effect: { kind: 'reserve', team: bout.team, updated, side }
			};
		}
	}
}
