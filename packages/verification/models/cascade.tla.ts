// FIE o.76–82. Four seeds, two semi-finals and a final. Allow any number
// of corrections, erasures and restorations, including changing only the loser.
import { advanceCorrections, initialCorrections } from '../../rules/src/corrections.ts';
import { play } from '../../rules/src/tableau.ts';
import type { Kept } from '../../rules/src/kept.ts';
let first = '';
let second = '';
let pair = '';
let champion = '';

export function correct(left: boolean, side: 0 | 1 | 2) {
	if (left) first = side === 0 ? '' : side === 1 ? 'a' : 'd';
	else second = side === 0 ? '' : side === 1 ? 'b' : 'c';
}
export function fenceFinal(top: boolean) {
	if (!first || !second) return;
	pair = first + second;
	champion = top ? first : second;
}
export function clearFinal() {
	pair = '';
	champion = '';
}
function score(a: string, b: string, winner: string): Kept<'de'> | undefined {
	if (!winner) return;
	return { fencers: [a, b], winner: winner === a ? 0 : 1, hits: winner === a ? [15, 9] : [9, 15] };
}
export const onlyTheFencedPairCanWin = () => {
	const records: Record<string, Kept<'de'> | undefined> = {
		'4/1': score('a', 'd', first),
		'4/2': score('c', 'b', second),
		'2/1': score(pair.charAt(0), pair.charAt(1), champion)
	};
	let state = initialCorrections();
	for (let i = 0; i < 3; i++) {
		const bouts = play(['a', 'b', 'c', 'd'], state.winners).flat();
		state = advanceCorrections(state, bouts, (key) => records[key]);
		if (state.kind === 'settled') break;
	}
	const expected = first && second && first + second === pair ? champion : '';
	return (
		state.kind === 'settled' &&
		(state.winners['4/1'] ?? '') === first &&
		(state.winners['4/2'] ?? '') === second &&
		(state.winners['2/1'] ?? '') === expected
	);
};
