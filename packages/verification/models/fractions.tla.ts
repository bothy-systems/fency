// FIE o.73. Equal V/M and indicator, equal hits scored: one shared place.
// All victories and losses are 0–0 priority decisions.
import { rank, type Bout } from '../../rules/src/ranking.ts';
let size = 0;
let ok = true;
export function fence(n: 2 | 3 | 4 | 5 | 6 | 7) {
	if (!size) size = n;
}
export function compare(wins: 0 | 1 | 2, extra: -1 | 0 | 1) {
	if (size <= 0) return;
	const other = wins * 2 + extra;
	if (other >= 0 && other <= 2 * size) {
		const records: Bout[] = [];
		for (let i = 0; i < 2 * size; i++) {
			if (i < size)
				records.push({
					left: 'a',
					right: 'x' + i,
					score: [0, 0],
					winner: i < wins ? 'left' : 'right'
				});
			records.push({
				left: 'b',
				right: 'y' + i,
				score: [0, 0],
				winner: i < other ? 'left' : 'right'
			});
		}
		const rows = rank(['a', 'b'], records);
		ok =
			rows[0].place === 1 &&
			(extra === 0
				? rows[1].place === 1
				: rows[1].place === 2 && rows[0].id === (extra === 1 ? 'b' : 'a'));
	}
	size = -1;
}
export const exactVictoriesPerBout = () => ok;
