// FIE Organisation Rules August 2026 o.76, Annex A. Check seeded halves and complements.
import { bracket } from '../../rules/src/tableau.ts';
let done = false;
let ok = true;
export function draw(n: 2 | 4 | 8 | 16 | 32 | 64 | 128 | 256) {
	if (done) return;
	const s = bracket(n);
	ok = s.length === n && s[0] === 1 && s[n - 1] === 2;
	for (let i = 0; i < n; i += 2) {
		if (
			s[i] + s[i + 1] !== n + 1 ||
			s[i] < 1 ||
			s[i] > n ||
			s.indexOf(s[i]) !== i ||
			s.indexOf(s[i + 1]) !== i + 1
		)
			ok = false;
	}
	done = true;
}
export const validBracket = () => ok;
