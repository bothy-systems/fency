// FIE Technical Rules August 2026 t.41. Use the real OPP2 and team rules
// for the same leg. Check the exact transaction emitted on ACK.
import { model } from './model.mjs';
import { checkRelayLeg } from '@fency/rules/team';
import { setup } from './relay.mjs';
import { Opp2Session } from '@fency/openpiste/level2';
import assert from 'node:assert/strict';
const data = [];
for (const leg of [1, 2, 8, 9]) {
	const bouts = setup(leg),
		target = leg * 5;
	for (const r of [target - 1, target, target + 1])
		for (const l of [target - 1, target, target + 1])
			for (const red of [0, 1])
				for (const priority of ['N', 'R', 'L']) {
					const session = new Opp2Session({ makeSlotId: () => 'slot' });
					function send(type, seq, body) {
						const ts = 1715540000000 + seq;
						return session.onMessage(
							'openpiste/1/apparatus/' + type,
							JSON.stringify({ protocol: 'OPP2', version: '1.0', ts, seq, ...body }),
							bouts,
							ts
						);
					}
					send('connection', 1, { online: true });
					send('control', 2, { command: 'NEXT' });
					send('score', 3, {
						right: { score: r, status: 'U', red_cards: red, yellow_card: false, black_card: false },
						left: { score: l, status: 'U', red_cards: 0, yellow_card: false, black_card: false },
						priority
					});
					const out = send('control', 4, { command: 'END' });
					const reply = JSON.parse(
						out.publish.find((m) => m.topic.endsWith('/control')).payload
					).command;
					const rec = out.record.find(([k]) => k.includes('/leg/'))?.[1];
					assert.equal(reply === 'ACK', !!rec);
					const errors = rec ? checkRelayLeg(leg, rec, bouts.at(-1).team.priorHits) : [];
					data.push([leg, r, l, red, priority, reply, errors.length]);
				}
}
model(
	'relay',
	data.map((out) => ({ out })),
	(x) => x[5] !== 'ACK' || x[6] === 0,
	'ackImpliesValid'
);
