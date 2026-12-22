// Three laptops write the same key while offline. A fourth entry reviews
// only A and B. The server may deliver the choice before either parent.
import { Log, reviewedChoice } from '../../rules/src/log.ts';
let a = 1;
let b = 2;
let c = 4;
let safe = true;
function records() {
	const left = new Log('A'),
		right = new Log('B'),
		third = new Log('C');
	const one = left.write('bout', 1, 'late');
	const two = right.write('bout', 2, 'early');
	const three = third.write('bout', 4, 'early');
	left.merge([two]);
	const choice = left.write('bout', 8, 'early');
	return [one, two, three, choice];
}
export function deliver(desk: 1 | 2 | 3, bit: 1 | 2 | 4 | 8) {
	const prior = desk === 1 ? a : desk === 2 ? b : c;
	// Deliver twice below, then skip redundant retries of the same revision.
	if ((prior & bit) !== 0) return;
	const rows = records();
	const log = new Log(
		'reader',
		rows.filter((row) => (prior & Number(row.value)) !== 0)
	);
	const incoming = rows.filter((row) => row.value === bit);
	log.merge(incoming);
	log.merge(incoming);
	const seen = prior | bit;
	const heads = log.read().get('bout') ?? [];
	// The review retires both parents, but can never retire C's unseen write.
	const expected = seen & 8 ? seen & 12 : seen;
	const mask = heads.reduce((sum, head) => sum + Number(head.value), 0);
	const shown = rows.slice(0, 2).map((row) => row.id);
	const selectable = reviewedChoice(heads, shown, shown[0] ?? '');
	if (mask !== expected || Boolean(selectable) !== (expected === 3)) safe = false;
	if (desk === 1) a = seen;
	if (desk === 2) b = seen;
	if (desk === 3) c = seen;
}
export const exactlyUnresolvedWritesSurvive = () => safe;
