// OPP2 §§15, 25–27. The same apparatus supplies UTC timestamps, sequence
// numbers and two different snapshots. Delivery time is independent of send time.
import { Opp2Session } from '../../openpiste/src/level2.ts';
export function deliver(topic: string, older: object, newer: object, mode: string) {
	const session = new Opp2Session({ makeSlotId: () => 'test' });
	const start = 1715540000000;
	function send(value: object, seq: number, arrival: number, retained: boolean) {
		session.onMessage(
			'openpiste/1/apparatus/' + topic,
			JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, ts: start + seq * 100, ...value }),
			[],
			start + arrival * 100,
			{ retained }
		);
	}
	if (mode !== 'late') send(older, 1, 1, false);
	send(newer, 2, 2, false);
	if (mode !== 'ordered') send(older, 1, 3, mode === 'retained');
	return session.getPiste('1');
}
