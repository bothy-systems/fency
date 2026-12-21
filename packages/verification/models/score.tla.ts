// FIE Technical Rules August 2026 t.38. A priority winner can tie below target.
import { checkScore } from '../../rules/src/ranking.ts';
type Hit = -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6;
let checked = false;
let valid = true;
export function submit(a: Hit, b: Hit, left: boolean) {
	if (checked) return;
	const expected = a >= 0 && b >= 0 && a <= 5 && b <= 5 && (a !== b ? a > b === left : a < 5);
	valid = (checkScore([a, b], left ? 'left' : 'right', 5) === null) === expected;
	checked = true;
}
export const legalScore = () => valid;
