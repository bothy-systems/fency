// FIE Technical August 2026 t.41.5. Score tied on time, then hits or priority.
import { checkRelayLeg } from '../../rules/src/team.ts';
let state = 0;
let score = 40;
let valid = true;
export function level(n: 40 | 41 | 42 | 43 | 44 | 45) {
	if (state !== 0) return;
	score = n;
	valid = checkRelayLeg(9, { cumulative: [n, n], endedBy: 'time' }, [40, 38]).length > 0;
	state = 1;
}
export function decide(hit: boolean, first: boolean) {
	if (state !== 1) return;
	const a = score + Number(hit && first);
	const b = score + Number(hit && !first);
	const leg = {
		cumulative: [a, b],
		endedBy: hit ? 'overtime_hit' : 'overtime_priority',
		priority: 0
	};
	valid = (checkRelayLeg(9, leg, [40, 38]).length === 0) === score < 45;
	state = 2;
}
export const noUnresolvedFinalTie = () => valid;
