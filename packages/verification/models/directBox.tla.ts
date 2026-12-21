import { resolveBoxes } from '../../rules/src/ranking.ts';
let step = 0,
	a = 0,
	b = 0;
let valid = true;
export function input(r: 0 | 1 | 2 | 3 | 4 | 5, l: 0 | 1 | 2 | 3 | 4 | 5) {
	if (step !== 0) return;
	a = r;
	b = l;
	step = 1;
}
export function mark(r: boolean, l: boolean) {
	if (step !== 1) return;
	const answer = resolveBoxes({ hits: a, won: r }, { hits: b, won: l });
	const canWin = r !== l && (r ? a >= b : b >= a) && (a < 5 || b < 5);
	valid = canWin ? !answer.problem && answer.winner === (r ? 'right' : 'left') : !!answer.problem;
	step = 2;
}
export const consistentSheet = () => valid;
