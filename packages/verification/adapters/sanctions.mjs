import { setup } from './relay.mjs';
import { model } from './model.mjs';
import { Opp2Session } from '@fency/openpiste/level2';
import { onPiste } from '@fency/piste/bout';
import { checkRelayLeg, relaySpecForHits } from '@fency/rules/team';
const side = (score) => ({
	score,
	status: 'U',
	yellow_card: false,
	black_card: false,
	red_cards: 0
});
const first = [],
	second = [],
	impossible = [];
for (const hits of [20, 30, 40, 45])
	for (const reverse of [false, true]) {
		const spec = relaySpecForHits(hits);
		const { desk, events } = setup(1, hits, true);
		const s = new Opp2Session({ makeSlotId: () => 'fixture' });
		const history = [];
		let counter = 0;
		function send(type, body) {
			const ts = 1715540000000 + ++counter;
			const bouts = onPiste(desk.read(), events, '1');
			const x = s.onMessage(
				'openpiste/1/apparatus/' + type,
				JSON.stringify({ protocol: 'OPP2', version: '1.0', ts, seq: counter, ...body }),
				bouts,
				ts
			);
			for (const [k, v] of x.record) desk.write(k, v);
			const answer = x.publish.map((m) => JSON.parse(m.payload)).find((m) => m.command)?.command;
			history.push({ type, body, answer, writes: x.record });
			return x.record.find(([k]) => k.includes('/leg/'))?.[1];
		}
		send('connection', { online: true });
		function leg(n, r, l) {
			if (n === 2) send('state', { state: 'W' });
			send('control', { command: 'NEXT' });

			send('score', { right: side(reverse ? l : r), left: side(reverse ? r : l), priority: 'N' });
			send('uw2f', { time_ms: 0, left: { p_card: n }, right: { p_card: n } });
			send('state', { state: 'H' });
			return send('control', { command: 'END' });
		}
		const one = leg(1, 5, 3);
		const two = leg(2, 7, 5);
		const expected1 = { cumulative: one.cumulative, endedBy: 'target', pCard: 'p-red' };
		const expected2 = { cumulative: two.cumulative, endedBy: 'p_black', pCard: 'p-black' };
		const errors1 = checkRelayLeg(1, expected1, [0, 0], spec, 0);
		const errors2 = checkRelayLeg(2, expected2, one.cumulative, spec, 1);
		const after = onPiste(desk.read(), events, '1');
		first.push({
			hits,
			reverse,
			one,
			expected1,
			errors1,
			out: [errors1.length, +(one.pCard === 'p-red')]
		});
		second.push({
			hits,
			reverse,
			history,
			two,
			expected2,
			errors2,
			next: after.at(-1)?.team.leg,
			out: [
				errors2.length,
				+(two.pCard === 'p-black'),
				+(two.endedBy === 'p_black'),
				+after.some((b) => !b.finished)
			]
		});
		const last = setup(spec.legs, hits);
		const session = new Opp2Session({ makeSlotId: () => 'fixture' });
		function dispatch(type, seq, body) {
			const ts = 1715540000000 + seq;
			return session.onMessage(
				'openpiste/1/apparatus/' + type,
				JSON.stringify({ protocol: 'OPP2', version: '1.0', ts, seq, ...body }),
				last,
				ts
			);
		}
		dispatch('connection', 1, { online: true });
		dispatch('control', 2, { command: 'NEXT' });
		dispatch('score', 3, {
			right: { score: hits - 5, status: 'U' },
			left: { score: hits - 6, status: 'U' },
			priority: reverse ? 'L' : 'R'
		});
		const end = dispatch('control', 4, { command: 'END' });
		const rec = end.record.find(([k]) => k.includes('/leg/'))?.[1];
		const prev = last.at(-1).team.priorHits;
		const reply = JSON.parse(end.publish.find((m) => m.topic.endsWith('/control')).payload).command;
		if (!rec && (reply !== 'NAK' || end.record.length))
			throw Error('Expected rejected impossible overtime to have no writes');
		impossible.push({
			hits,
			reverse,
			prev,
			rec,
			reply,
			out: [
				+(rec?.endedBy === 'overtime_hit'),
				Math.max(...prev),
				rec ? Math.min(...rec.cumulative) : 0
			]
		});
	}
model('firstCard', first, (x) => x[0] === 0 && x[1] === 1, 'firstPCardIsRed');
model(
	'secondCard',
	second,
	(x) => x[0] === 0 && x[1] === 1 && x[2] === 1 && x[3] === 0,
	'secondPCardEndsRelay'
);
model(
	'machineOvertime',
	impossible,
	(x) => x[0] === 0 || x[2] >= x[1],
	'machineRecordsReachableOvertime'
);
