// FIE t.38, t.40. A machine result has the same whole-hit domain as manual scoring.
import { validateEnding, type Bout } from '../../piste/src/bout.ts';
let done = false;
let ok = true;
export function finish(target: 5 | 15, n: -2 | -1 | 0 | 1 | 2 | 3, half: boolean) {
	if (done) return;
	const score = half ? n / 2 : n;
	const side = { yellow: false, red: 0, black: false, pCard: null, reserve: false, status: 'U' };
	const result = validateEnding(
		{
			right: { ...side, id: 'a', score: target },
			left: { ...side, id: 'b', score },
			priority: null
		},
		{ type: 'I', target, right: { id: 'a' }, left: { id: 'b' } } as Bout
	);
	ok = Number.isInteger(score) && score >= 0 ? result?.hits[1] === score : result === null;
	done = true;
}
export const machineHitsAreWhole = () => ok;
