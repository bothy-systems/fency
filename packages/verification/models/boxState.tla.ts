import { deliver } from './telemetry.ts';
let done = false;
let ok = true;
export function start(state: 'F' | 'H' | 'P', mode: 'ordered' | 'duplicate' | 'late' | 'retained') {
	if (done) return;
	ok = deliver('state', { state: 'W' }, { state }, mode)?.state === state;
	done = true;
}
export const previousWaitingCannotReopenAssignment = () => ok;
