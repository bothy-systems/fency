/** Replay the ordered plan from the current log on every projection. Reopening
 * a feeder therefore retracts its qualification without deleting later scores. */
export type StagePhase =
	| 'waiting'
	| 'ready'
	| 'drawn'
	| 'fencing'
	| 'contested'
	| 'disputed'
	| 'barrage'
	| 'review'
	| 'stale'
	| 'complete';

type StageEvidence =
	| { kind: 'planned' }
	| { kind: 'conflict' }
	| {
			kind: 'pools';
			stale: boolean;
			disputed: boolean;
			bouts: number;
			fenced: number;
			barragePending: boolean;
	  }
	| { kind: 'de'; stale: boolean; started: boolean; finished: boolean; reviewPending: boolean };

/** Each transition consumes one playable round. Only a complete predecessor
 * unlocks its successor. A saved draw remains visible for correction. */
export function advanceStage(previous: StagePhase | 'start', round: StageEvidence): StagePhase {
	if (previous !== 'start' && previous !== 'complete')
		return round.kind === 'planned' ? 'waiting' : 'stale';
	if (round.kind === 'conflict') return 'contested';
	if (round.kind === 'planned') return 'ready';
	if (round.stale) return 'stale';
	if (round.kind === 'pools') {
		if (round.disputed) return 'disputed';
		if (!round.fenced) return 'drawn';
		if (round.fenced !== round.bouts) return 'fencing';
		return round.barragePending ? 'barrage' : 'complete';
	}
	if (!round.finished) return round.started ? 'fencing' : 'drawn';
	return round.reviewPending ? 'review' : 'complete';
}

export const minimumFor = (kind: 'pools' | 'de') => (kind === 'pools' ? 3 : 2);
/** The first stage can recruit or check in more entrants. Later stages
 * must go back to qualification if the field is too small. */
export function drawGate(
	kind: 'pools' | 'de',
	phase: StagePhase,
	feeder: 'first' | 'qualified' | 'blocked',
	eligible: number,
	absent: number
) {
	if (phase === 'contested' || phase === 'waiting' || feeder === 'blocked') return 'blocked';
	const minimum = minimumFor(kind);
	if (eligible >= minimum) return 'ready';
	if (feeder !== 'first') return 'blocked';
	return eligible + absent >= minimum ? 'check-in' : 'registration';
}
