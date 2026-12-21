import { model } from './model.mjs';
import { fixture } from './session.mjs';
import assert from 'node:assert/strict';
const samples = {};
const who = (x) => (x === 'Alice' ? 1 : x === 'Bob' ? 2 : 0);
function observation(x) {
	const result = x.result;
	return [
		x.controls.length,
		x.controls[0] === 'ACK' ? 1 : x.controls[0] === 'NAK' ? 2 : 0,
		x.writes,
		who(x.champion),
		result ? who(result.right_status === 'V' ? x.right : x.right === 'Alice' ? 'Bob' : 'Alice') : 0,
		result && x.active === null ? 1 : 0
	];
}
const cases = [];
for (const r of [0, 1, 13, 14, 15, 16])
	for (const l of [0, 1, 13, 14, 15, 16])
		for (const priority of ['N', 'R', 'L'])
			for (const mode of [0, 1, 2, 3]) {
				const f = fixture();
				f.connect(1);
				f.control(2, 'NEXT');
				if (mode >= 2) assert.ok(f.pair(3, 'Alice', 'Carol').warning);
				if (mode !== 2) f.pair(4, ...(mode === 1 ? ['Bob', 'Alice'] : ['Alice', 'Bob']));
				f.score(5, r, l, priority);
				const x = f.control(6, 'END');
				const dup = f.control(6, 'END');
				const wins = r > l ? 1 : l > r ? 2 : ['N', 'R', 'L'].indexOf(priority);
				const accepted = mode !== 2 && r <= 15 && l <= 15 && !(r === 15 && l === 15) && wins !== 0;
				const champion = mode === 1 ? 3 - wins : wins;
				cases.push({
					r,
					l,
					priority,
					mode,
					out: [...observation(x), dup.writes, dup.controls.length, accepted, champion]
				});
			}
for (const status of ['VD', 'DV'])
	for (const priority of ['N', 'L', 'R']) {
		const f = fixture();
		f.connect(1);
		f.control(2, 'NEXT');
		f.score(3, 14, 14, priority, status);
		const x = f.control(4, 'END');
		(samples.ties ??= []).push({
			priority,
			status,
			out: [...observation(x), ['N', 'R', 'L'].indexOf(priority)]
		});
	}
// A real restart, including offline, Waiting, Halt and Ending. Use either
// the previous numeric END seq or the following one in the new session.
for (const retained of [false, true])
	for (const repeated of [true, false]) {
		const f = fixture();
		f.connect(1);
		f.control(2, 'NEXT');
		f.send('state', 3, { state: 'H' });
		f.score(4, 14, 14);
		f.send('state', 5, { state: 'E' });
		assert.deepEqual(f.control(6, 'END').controls, ['NAK']);
		f.send('state', 7, { state: 'H' });
		f.send('connection', 8, { online: false });
		f.connect(1, retained);
		f.send('state', 2, { state: 'W' });
		f.send('state', 3, { state: 'H' });
		f.score(4, 15, 14);
		f.send('state', 5, { state: 'E' });
		if (!repeated) f.score(6, 15, 14);
		const x = f.control(repeated ? 6 : 7, 'END');
		(samples.restart ??= []).push({ retained, repeated, out: observation(x) });
	}

model(
	'ending',
	cases,
	([controls, answer, writes, winner, record, closed, dup, replies, accepted, champion]) =>
		controls === 1 &&
		!dup &&
		!replies &&
		(accepted
			? answer === 1 && writes === 1 && winner === champion && record === champion && closed === 1
			: answer === 2 && !writes && !winner),
	'resultAndIdentity'
);
model(
	'conflict',
	samples.ties,
	([count, answer, writes, winner, , , priority]) =>
		count === 1 &&
		((answer === 2 && !writes) || (priority !== 0 && answer === 1 && winner === priority)),
	'cannotOverridePriority'
);
model(
	'restart',
	samples.restart,
	(x) => x.slice(0, 4).every((v) => v === 1),
	'freshResultProcessed'
);
