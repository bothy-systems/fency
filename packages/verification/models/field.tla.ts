// FIE o.67 and club pool partitions. All admissible pool counts, balanced and largest first.
import { splits } from '../../rules/src/pools.ts';
let entrants = 0;
let valid = true;
export function enter(
	n: 3 | 5 | 6 | 9 | 12 | 15 | 16 | 17 | 23 | 24 | 31 | 32 | 33 | 47 | 48 | 49 | 64
) {
	if (entrants !== 0) return;
	entrants = n;
}
export function check() {
	if (entrants === 0 || entrants === -1) return;
	const options = splits(entrants);
	let index = 0;
	for (let k = 1; k <= entrants; k++) {
		if (3 * k > entrants || 16 * k < entrants) continue;
		const option = options[index++];
		if (!option || option.length !== k) {
			valid = false;
			return;
		}
		for (let i = 0; i < k; i++) {
			if (option[i] !== Math.floor((entrants + k - i - 1) / k)) valid = false;
		}
	}
	valid = valid && index === options.length;
	entrants = -1;
}
export const allAndOnlyBalancedPartitions = () => valid;
