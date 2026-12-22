// OPP2 §§15–17, 25. Compare the transition effects to the assignment held by the desk.
import type { Bout } from '../../piste/src/bout.ts';
import { idle, navigate, transition } from '../../openpiste/src/scoring.ts';
let target = 0;
let echoed = false;
let ok = true;
export function offer(hits: 5 | 15, echo: boolean) {
	if (target !== 0) return;
	target = hits;
	echoed = echo;
}
export function finish(
	change: 'none' | 'draw' | 'assignment' | 'result' | 'pair',
	swapped: boolean,
	retryChanged: boolean
) {
	if (target <= 0) return;
	const bout = {
		compe: 'c',
		phase: '1',
		poultab: target === 5 ? '1' : 'A2',
		match: '1',
		type: 'I',
		target,
		isPool: target === 5,
		right: { id: 'a' },
		left: { id: 'b' },
		hits: null,
		winner: null,
		drawId: 'd',
		assignmentRevision: '1',
		resultRevision: '0'
	} as Bout;
	const current = { ...bout };
	if (change === 'draw') current.drawId = 'other';
	if (change === 'assignment') current.assignmentRevision = '2';
	if (change === 'result') current.resultRevision = '1';
	if (change === 'pair') current.left = { ...bout.left, id: 'c' };
	const loaded = transition(idle(), { type: 'load', bout, now: 1, swapped });
	const ready = echoed ? transition(loaded.state, { type: 'echo' }) : loaded;
	const resend = navigate(ready.state, [current], 'RESEND', true);
	const canRetry = !echoed && change === 'none';
	const side = { status: 'U', yellow_card: false, red_cards: 0, black_card: false };
	const score = { priority: 'N', right: { ...side, score: target }, left: { ...side, score: 1 } };
	const scored = transition(ready.state, { type: 'score', score });
	const end = transition(scored.state, { type: 'end', seq: 3, bouts: [current] });
	const again = retryChanged
		? transition(end.state, { type: 'score', score: { ...score, left: { ...side, score: 2 } } })
		: end;
	const retry = transition(again.state, { type: 'end', seq: 4, bouts: [current] });
	ok =
		resend.kind === (canRetry ? 'retry' : 'none') &&
		(change === 'none'
			? end.effect.kind === 'commit' &&
				end.effect.result.winner === (swapped ? 'left' : 'right') &&
				retry.effect.kind === (retryChanged ? 'NAK' : 'ACK')
			: end.effect.kind === 'NAK' && retry.effect.kind === 'NAK');
	target = -1;
}
export const commitOnceForCurrentAssignment = () => ok;
