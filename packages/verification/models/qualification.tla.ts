// o.73.3. Keep the original lot between equals. A cut must admit everyone
// tied at the boundary and an incomplete feeder must block the draw.
import { drawStatus } from '../../rules/src/corrections.ts';
let place = 0;
let ok = true;
export function correct(first: 1 | 2 | 3) {
	if (place === 0) place = first;
}
export function project(second: 1 | 2 | 3, third: 1 | 2 | 3, complete: boolean) {
	if (!place) return;
	const ranking = [
		{ id: 'a', place },
		{ id: 'b', place: second },
		{ id: 'c', place: third }
	].toSorted((a, b) => a.place - b.place);
	const outcome = drawStatus({ ranking, complete }, ['a', 'b'], 2);
	ok = complete
		? (outcome === 'current') === (place <= second && second < third)
		: outcome === 'blocked';
	place = 0;
}
export const onlyValidSeedsRemainCurrent = () => ok;
