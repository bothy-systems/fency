// All orders of transfer and repeated END from either piste, including late old requests.
import { Opp2Session } from '@fency/openpiste/level2';
import { onPiste } from '@fency/piste/bout';
import { keys, standings } from '@fency/rules/competition';
import { fixture } from './session.mjs';
import { model } from './model.mjs';
const rows = [];
function replay(trace) {
	const { desk, events } = fixture();
	let seq = 0,
		slot = 0,
		owner = 1,
		accepted = 0;
	const session = new Opp2Session({ makeSlotId: () => String(++slot) });
	function send(p, type, body) {
		const ts = 1715540000000 + ++seq;
		const output = session.onMessage(
			'openpiste/' + p + '/apparatus/' + type,
			JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, ts, ...body }),
			onPiste(desk.read(), events, String(p)),
			ts
		);
		for (const [key, value] of output.record) desk.write(key, value);
		return output.record.length;
	}
	function load(p) {
		send(p, 'connection', { online: true });
		send(p, 'control', { command: 'NEXT' });
		send(p, 'score', {
			right: { score: p === 1 ? 15 : 3, status: 'U' },
			left: { score: p === 2 ? 15 : 3, status: 'U' },
			priority: 'N'
		});
	}
	load(1);
	for (const action of trace) {
		if (action === 'move') {
			if (owner === 1) {
				owner = 2;
				desk.write(keys.where('final', 'de/t1/2/1'), { piste: '2', referee: 'Ref' });
				if (!accepted) load(2);
			}
			continue;
		}
		const shouldWrite = action === owner && !accepted;
		const writes = send(action, 'control', { command: 'END' });
		if (shouldWrite) accepted = action;
		const winner = standings(desk.read(), 'final')?.places[0]?.fencer.id;
		if (writes !== Number(shouldWrite) || (accepted && winner !== ['', 'Alice', 'Bob'][accepted]))
			return { action, accepted, winner, writes, shouldWrite };
	}
	return null;
}
function visit(prefix) {
	for (const action of [1, 2, 'move']) {
		const trace = [...prefix, action];
		rows.push({ trace, out: replay(trace) });
		if (trace.length < Number(process.argv[2])) visit(trace);
	}
}
visit([]);
model('orders', rows, (error) => error === null, 'onlyCurrentPisteCommitsOnce');
