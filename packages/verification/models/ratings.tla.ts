// USA Fencing Athlete Handbook 2026-27 §2.1.4. One four-season lapse at the August boundary.
import { classificationAt } from '../../rules/src/classification.ts';
let rating = '';
let ok = true;
export function enter(letter: 'A' | 'B' | 'C' | 'D' | 'E') {
	if (rating === '') rating = letter + '22';
}
export function lapse(august: boolean) {
	if (rating === '' || rating === 'done') return;
	const expected = 'BCDEU'['ABCDE'.indexOf(rating.charAt(0))];
	ok =
		classificationAt(rating, august ? '2026-08-01' : '2026-07-31') ===
		(august ? (expected === 'U' ? 'U' : expected + '26') : rating);
	rating = 'done';
}
export const lapseOnce = () => ok;
