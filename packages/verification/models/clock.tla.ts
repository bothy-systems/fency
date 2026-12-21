// OPP2 §26.1. Check changes of display precision and rollover.
import { formatOpp2Time } from '../../openpiste/src/level2.ts';
const expected = ['0:00.00', '0:00.00', '0:00.01', '0:09.99', '0:10', '0:59', '1:00', '3:00'];
const inputs = [0, 9, 10, 9999, 10000, 59999, 60000, 180000];
let done = false;
let ok = true;
export function show(i: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7) {
	if (done) return;
	ok = formatOpp2Time(inputs[i]) === expected[i];
	done = true;
}
export const precision = () => ok;
