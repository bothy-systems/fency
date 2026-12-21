// An overtime hit must come from a tie reachable from the preceding leg.
import { checkRelayLeg } from '../../rules/src/team.ts';
let stage = 0,
	a = 0,
	b = 0;
let legal = true;
export function previous(reverse: boolean) {
	if (stage !== 0) return;
	a = reverse ? 38 : 40;
	b = reverse ? 40 : 38;
	stage = 1;
}
export function finish(left: 38 | 39 | 40 | 41, right: 38 | 39 | 40 | 41) {
	if (stage !== 1) return;
	const errors = checkRelayLeg(
		9,
		{ cumulative: [left, right], endedBy: 'overtime_hit', priority: 0 },
		[a, b]
	);
	legal =
		errors.length > 0 || (Math.min(left, right) >= Math.max(a, b) && Math.abs(left - right) === 1);
	stage = 2;
}
export const tieWasReachable = () => legal;
