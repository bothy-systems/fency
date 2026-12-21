// Global rating engine: equivalent names must sort in the same DE table.
import { boutRoundOrder, isDeRound } from '../../rules/src/rating.ts';
let done = false;
let ok = true;
export function read(
	label:
		| 'Quarter-final'
		| 'Quarter-finals'
		| 'Quarterfinal'
		| 'Quarterfinals'
		| 'Semi-final'
		| 'Semi-finals'
		| 'Semifinal'
		| 'Semifinals'
) {
	if (done) return;
	const table = label.startsWith('Quarter') ? 'Table of 8' : 'Table of 4';
	ok =
		isDeRound(label) &&
		boutRoundOrder(label) === boutRoundOrder(table) &&
		boutRoundOrder(label) < boutRoundOrder('Final');
	done = true;
}
export const equivalentTablesSortTogether = () => ok;
