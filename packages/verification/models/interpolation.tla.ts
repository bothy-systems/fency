// OpenPiste Level 2 §26.1. A running clock cannot gain time or count below zero.
import { remainingClockMs } from '../../openpiste/src/feed.ts';
let original = -1;
let ok = true;
export function receive(ms: 0 | 1 | 999 | 9999 | 10000 | 180000) {
	if (original === -1) original = ms;
}
export function read(elapsed: 0 | 1 | 9999 | 10000 | 180000 | 180001, running: boolean) {
	if (original < 0) return;
	const actual = remainingClockMs({ time_ms: original, time: '', running }, 200, 200 + elapsed);
	ok = actual === (running ? Math.max(0, original - elapsed) : original);
	original = -2;
}
export const monotoneClock = () => ok;
