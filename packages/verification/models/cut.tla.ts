// o.73.3. All adjacent tie patterns for four ranked fencers.
import { promoted, barrageNeeded } from '../../rules/src/ranking.ts';
let done = false;
let ok = true;
export function cut(a: boolean, b: boolean, c: boolean, k: 0 | 1 | 2 | 3 | 4) {
	if (done) return;
	const p2 = a ? 1 : 2,
		p3 = b ? p2 : 3,
		p4 = c ? p3 : 4;
	const rows = [
		{ id: 'A', place: 1 },
		{ id: 'B', place: p2 },
		{ id: 'C', place: p3 },
		{ id: 'D', place: p4 }
	];
	const pass = promoted(rows, k);
	const barrage = barrageNeeded(rows, k);
	const split = k === 1 ? a : k === 2 ? b : k === 3 ? c : false;
	ok =
		pass.length === (k === 0 ? 0 : 1 + Number(p2 <= k) + Number(p3 <= k) + Number(p4 <= k)) &&
		(barrage !== null) === split;
	if (
		barrage &&
		(barrage.above.length + barrage.spots !== k || barrage.spots >= barrage.tied.length)
	)
		ok = false;
	done = true;
}
export const tiesPreserved = () => ok;
