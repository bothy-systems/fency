// OPP2 §§15, 27. Re-delivery of a previously seen score must not undo a correction.
import { Opp2Session } from '../../openpiste/src/level2.ts';
let seq = 0;
let ok = true;
export function publish(n: 6 | 25) {
	if (seq === 0) seq = n;
}
export function correct(retained: boolean, reset: boolean) {
	if (seq <= 0) return;
	const desk = new Opp2Session({ makeSlotId: () => 's' });
	function score(n: number, value: number, snapshot: boolean, now: number) {
		const body = {
			protocol: 'OPP2',
			version: '1.0',
			seq: n,
			ts: 1715540000000 + value * 2000,
			right: { score: value },
			left: { score: 0 },
			priority: 'N'
		};
		desk.onMessage('openpiste/1/apparatus/score', JSON.stringify(body), [], now, {
			retained: snapshot
		});
	}
	score(seq, 1, false, 1715540002000);
	score(reset ? 1 : seq + 1, 2, false, 1715540004000);
	const fresh = desk.getPiste('1')?.score?.right.score;
	score(seq, 1, retained, 1715540005000);
	ok = fresh === 2 && desk.getPiste('1')?.score?.right.score === 2;
	seq = -1;
}
export const correctedScoreSurvivesRedelivery = () => ok;
