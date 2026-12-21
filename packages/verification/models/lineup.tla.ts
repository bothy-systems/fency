import { deliver } from './telemetry.ts';
const pair = (swap: boolean) => ({
	right: { fencer: { id: swap ? 'b' : 'a' } },
	left: { fencer: { id: swap ? 'a' : 'b' } }
});
let done = false;
let ok = true;
export function exchange(flipped: boolean, mode: 'ordered' | 'duplicate' | 'late' | 'retained') {
	if (done) return;
	const actual = deliver('fencers', pair(!flipped), pair(flipped), mode)?.apparatusFencers;
	ok =
		actual?.right?.fencer?.id === (flipped ? 'b' : 'a') &&
		actual?.left?.fencer?.id === (flipped ? 'a' : 'b');
	done = true;
}
export const currentLineupSurvivesRetry = () => ok;
