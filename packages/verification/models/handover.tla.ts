// FIE t.41. Non-final relays may end level. Neither cumulative score may fall.
import { checkRelayLeg } from '../../rules/src/team.ts';
let leg: -1 | 0 | 2 | 4 | 8 = 0;
let ok = true;
export function start(n: 2 | 4 | 8) {
	if (leg === 0) leg = n;
}
type Delta = -1 | 0 | 4 | 5 | 6;
export function finish(a: Delta, b: Delta, timed: boolean) {
	if (leg === 0 || leg === -1) return;
	const previous = (leg - 1) * 5;
	const actual = checkRelayLeg(
		leg,
		{ cumulative: [previous + a, previous + b], endedBy: timed ? 'time' : 'target' },
		[previous, previous]
	);
	const expected = a >= 0 && b >= 0 && (timed ? Math.max(a, b) < 5 : Math.max(a, b) === 5);
	ok = (actual.length === 0) === expected;
	leg = -1;
}
export const legalHandover = () => ok;
