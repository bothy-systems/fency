// OpenPiste Level 2 §§25.4, 25.8 and 27.3–4, https://github.com/OpenPiste/protocols/blob/main/docs/level2.md
// FIE Technical Rules (August 2026) t.40, t.41. One assigned bout, no broker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bout } from '@fency/piste/bout';
import { Opp2Session } from './opp2.ts';

const fencer = (id: string) => ({ id, given: id, family: 'Test', name: id, nation: 'GBR' });

function piste(leg?: 1 | 9) {
	const session = new Opp2Session({ makeSlotId: () => 'slot' });
	const bout: Bout = {
		compe: 'open',
		phase: '1',
		poultab: 'A2',
		match: '1',
		weapon: 'E',
		referee: 'Ref',
		right: fencer('Alice'),
		left: fencer('Bob'),
		hits: null,
		winner: null,
		target: leg ? leg * 5 : 15,
		type: leg ? 'E' : 'I',
		...(leg && {
			round: String(leg),
			team: {
				leg,
				totalLegs: 9,
				step: 5,
				priorHits: leg === 1 ? [0, 0] : [40, 38],
				rightTeam: 'A',
				leftTeam: 'B',
				pBlackAdvantage: null,
				recordReserve: () => []
			}
		}),
		record: (hits, winner) => [['result', { hits, winner }]]
	};
	const send = (type: string, seq: number, body: Record<string, unknown>, retained = false) => {
		const ts = 1715540000000 + seq;
		return session.onMessage(
			'openpiste/1/apparatus/' + type,
			JSON.stringify({ protocol: 'OPP2', version: '1.0', ts, seq, ...body }),
			[bout],
			ts,
			{ retained }
		);
	};
	const online = (retained = false) => send('connection', 1, { online: true }, retained);
	const end = (seq: number) => {
		const out = send('control', seq, { command: 'END' });
		return {
			replies: out.publish
				.filter((m) => m.topic.endsWith('/control'))
				.map((m) => JSON.parse(m.payload).command),
			record: out.record
		};
	};
	online();
	send('control', 2, { command: 'NEXT' });
	return { send, online, end };
}

test('a tied END needs priority consistent with the declared winner', () => {
	for (const leg of [undefined, 9] as const) {
		const { send, end } = piste(leg);
		const score = leg ? 44 : 14;
		for (const [i, priority] of ['N', 'L', 'R'].entries()) {
			send('score', 3 + i * 2, {
				right: { score, status: 'V' },
				left: { score, status: 'D' },
				priority
			});
			const result = end(4 + i * 2);
			if (priority === 'R')
				assert.deepEqual(result, {
					replies: ['ACK'],
					record: [['result', { hits: [score, score], winner: 'right' }]]
				});
			else assert.deepEqual(result, { replies: ['NAK'], record: [] });
		}
	}
});

test('a red card cannot take both teams above the relay target', () => {
	const { send, end } = piste(1);
	send('score', 3, { right: { score: 6, red_cards: 1 }, left: { score: 6 } });
	assert.deepEqual(end(4), { replies: ['NAK'], record: [] });
	send('score', 5, { right: { score: 5, red_cards: 1 }, left: { score: 6 } });
	assert.deepEqual(end(6).replies, ['ACK']);
});

for (const retained of [false, true]) {
	test(`a new session can reuse the refused END sequence (retained online: ${retained})`, () => {
		const { send, online, end } = piste();
		send('score', 3, { right: { score: 14 }, left: { score: 14 }, priority: 'N' });
		assert.deepEqual(end(4), { replies: ['NAK'], record: [] });
		send('connection', 5, { online: false });
		online(retained);
		send('score', 3, { right: { score: 15 }, left: { score: 14 }, priority: 'N' });
		assert.deepEqual(end(4), {
			replies: ['ACK'],
			record: [['result', { hits: [15, 14], winner: 'right' }]]
		});
		assert.deepEqual(end(4), { replies: [], record: [] });
		online(true);
		assert.deepEqual(end(4), { replies: [], record: [] });
	});
}
