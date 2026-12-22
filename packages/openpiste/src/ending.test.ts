// OpenPiste Level 2 §§25.4, 25.8 and 27.3–4, https://github.com/OpenPiste/protocols/blob/main/docs/level2.md
// FIE Technical Rules (August 2026) t.40, t.41. One assigned bout, no broker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bout } from '@fency/piste/bout';
import { Opp2Session, softwareMatch, softwareRecord, softwareScore } from './level2.ts';

const fencer = (id: string) => ({ id, given: id, family: 'Test', name: id, nation: 'GBR' });

function piste(leg?: 1 | 9, assign = true) {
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
	if (assign) send('control', 2, { command: 'NEXT' });
	return { send, online, end, bout, session };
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
	send('score', 5, { right: { score: 5 }, left: { score: 6 } });
	assert.deepEqual(end(6), { replies: ['NAK'], record: [] });
	send('score', 7, { right: { score: 5, red_cards: 1 }, left: { score: 6 } });
	assert.deepEqual(end(8).replies, ['ACK']);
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

test('§17 transfer keeps the slot and removes the old piste’s authority to score', () => {
	const { bout } = piste();
	let slots = 0;
	const session = new Opp2Session({ makeSlotId: () => String(++slots) });
	const control = (id: string, seq: number, command: string, bouts: Bout[]) =>
		session.onMessage(
			'openpiste/' + id + '/apparatus/control',
			JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, command }),
			bouts
		);
	control('1', 1, 'NEXT', [bout]);
	session.onMessage(
		'openpiste/1/apparatus/score',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			seq: 2,
			right: { score: 15 },
			left: { score: 11 }
		}),
		[bout]
	);
	control('2', 1, 'NEXT', [bout]);
	assert.equal(session.getPiste('2')?.slotId, '1');
	const stale = control('1', 3, 'END', []);
	assert.deepEqual(stale.record, []);
	assert.equal(JSON.parse(stale.publish[0]!.payload).command, 'NAK');
	session.resetCompetition();
	control('2', 2, 'NEXT', [bout]);
	assert.equal(session.getPiste('2')?.slotId, '2');
});

test('§25.8 fresh END retries get ACK without another write and cannot change the result', () => {
	const { send, end } = piste();
	send('score', 3, { right: { score: 15 }, left: { score: 11 } });
	assert.equal(end(4).record.length, 1);
	assert.deepEqual(end(5), { replies: ['ACK'], record: [] });
	send('fencers', 6, { right: { fencer: fencer('Alice') }, left: { fencer: fencer('Bob') } });
	send('score', 7, { right: { score: 11 }, left: { score: 15 } });
	assert.deepEqual(end(8), { replies: ['NAK'], record: [] });
});

test('§§13, 15 and 17 preserve priority and sides on PREV even without an apparatus echo', () => {
	for (const hits of [
		[14, 14],
		[15, 12]
	] as const) {
		const { send, bout, session } = piste();
		send('fencers', 3, { right: { fencer: fencer('Bob') }, left: { fencer: fencer('Alice') } });
		send('score', 4, { right: { score: hits[0] }, left: { score: hits[1] }, priority: 'R' });
		const result = send('control', 5, { command: 'END' });
		const record = JSON.parse(result.publish.find((m) => m.topic.endsWith('/record'))!.payload);
		assert.equal(record.bouts[0].right.id, 'Bob');
		const finished: Bout = { ...bout, hits: [hits[1], hits[0]], winner: 'left' };
		assert.equal(
			JSON.parse(softwareScore('1', finished, 1, 1).payload).priority,
			hits[0] === hits[1] ? 'L' : 'N'
		);
		const hear = (type: string, seq: number, body: object) =>
			session.onMessage(
				'openpiste/1/apparatus/' + type,
				JSON.stringify({ ...body, protocol: 'OPP2', version: '1.0', seq }),
				[finished]
			);
		const prev = hear('control', 6, { command: 'PREV' });
		const seed = JSON.parse(prev.publish.find((m) => m.topic.endsWith('/score'))!.payload);
		hear('score', 7, seed);
		assert.deepEqual(hear('control', 8, { command: 'END' }).record, [
			['result', { hits: finished.hits, winner: 'left' }]
		]);
	}
});

test('§§16–17 distinguish pool 3 from bronze and identify every relay leg', () => {
	const { bout } = piste();
	for (const isPool of [true, false]) {
		const third = { ...bout, poultab: '3', isPool };
		const match = JSON.parse(softwareMatch('1', third, 1, 1).payload);
		const record = JSON.parse(softwareRecord('1', 'slot', [third], 1, 2, 2).payload);
		assert.equal(match.phase_type, isPool ? 'pool' : 'DE');
		assert.equal(record.label, isPool ? 'Pool 3' : '3rd Place');
	}
	const first = piste(1).bout;
	for (const totalLegs of [4, 6, 8, 9] as const) {
		const legs = ([1, 2] as const).map((leg) => ({
			...first,
			round: String(leg),
			team: { ...first.team!, leg, totalLegs }
		}));
		const match = JSON.parse(softwareMatch('1', legs[1]!, 1, 1).payload);
		const record = JSON.parse(softwareRecord('1', 'slot', legs, match.match, 2, 2).payload);
		assert.equal(match.periods, totalLegs);
		assert.equal(record.active_bout, record.bouts[1].id);
		assert.notEqual(record.bouts[0].id, record.bouts[1].id);
	}
});

test('FIE t.41.5 a final leg starting 40–38 cannot go to overtime at 39–39', () => {
	const { send, end } = piste(9);
	send('score', 3, { right: { score: 40 }, left: { score: 39 }, priority: 'L' });
	assert.deepEqual(end(4), { replies: ['NAK'], record: [] });
	send('score', 5, { right: { score: 40 }, left: { score: 39 }, priority: 'N' });
	assert.deepEqual(end(6).replies, ['ACK']);
});

test('replayed commands and older retained scores cannot commit or replace live results', () => {
	const { send, end } = piste();
	send('score', 4, { right: { score: 15 }, left: { score: 9 } });
	send('score', 3, { right: { score: 8 }, left: { score: 9 } }, true);
	const replay = send('control', 5, { command: 'END' }, true);
	assert.deepEqual(replay.record, []);
	assert.deepEqual(replay.publish, []);
	assert.deepEqual(end(5).record, [['result', { hits: [15, 9], winner: 'right' }]]);
});

test('restart binds a repeated pair to its match in either message order', () => {
	for (const order of [['fencers'], ['match', 'fencers'], ['fencers', 'match']]) {
		const { session, bout } = piste(undefined, false);
		const other = { ...bout, eventId: 'second', compe: 'second' };
		const send = (type: string, seq: number, body: Record<string, unknown>) =>
			session.onMessage(
				'openpiste/1/apparatus/' + type,
				JSON.stringify({ protocol: 'OPP2', version: '1.0', ...body, seq, ts: 1715540000000 + seq }),
				[bout, other],
				1715540000000 + seq
			);
		for (const [i, type] of order.entries())
			send(
				type,
				2 + i,
				type === 'match'
					? JSON.parse(softwareMatch('1', other, 2, 0).payload)
					: { right: { fencer: { id: 'Alice' } }, left: { fencer: { id: 'Bob' } } }
			);
		assert.equal(session.getPiste('1')?.activeBout, order.length === 1 ? null : other);
		send('score', 4, { right: { score: 15 }, left: { score: 9 } });
		assert.equal(send('control', 5, { command: 'END' }).record.length, order.length === 1 ? 0 : 1);
	}
});

test('redelivering the online announcement does not reopen a confirmed NEXT', () => {
	const { session, bout, send, online } = piste();
	send('match', 3, JSON.parse(softwareMatch('1', bout, 3, 1715540000003).payload));
	assert.equal(session.getPiste('1')?.delivery, undefined);
	online();
	const next = session.onMessage(
		'openpiste/1/apparatus/control',
		JSON.stringify({
			protocol: 'OPP2',
			version: '1.0',
			command: 'NEXT',
			seq: 2,
			ts: 1715540000002
		}),
		[bout, { ...bout, match: '2' }],
		1715540000004
	);
	assert.deepEqual(next.publish, []);
	assert.equal(session.getPiste('1')?.activeBout, bout);
});

test('a late publish failure belongs only to its own delivery, even in the same millisecond', () => {
	const { session, bout, send } = piste();
	const first = session.getPiste('1')?.delivery;
	assert.ok(first);
	send('score', 3, { right: { score: 8 }, left: { score: 5 } });
	const retry = session.resendBout('1', [bout], first.sentAt);
	assert.deepEqual(
		retry.map((m) => m.topic),
		['openpiste/1/software/fencers', 'openpiste/1/software/match']
	);
	session.deliveryFailed('1', first);
	const current = session.getPiste('1')?.delivery;
	assert.ok(current);
	assert.equal(current.failed, false);
	session.deliveryFailed('1', current);
	assert.equal(session.getPiste('1')?.delivery?.failed, true);
	assert.equal(session.getPiste('1')?.score?.right.score, 8);
	send('match', 4, JSON.parse(softwareMatch('1', bout, 4, 1715540000004).payload));
	session.deliveryFailed('1', current);
	assert.equal(session.getPiste('1')?.delivery, undefined);
	assert.equal(session.getPiste('1')?.activeBout, bout);
});

test('withdrawing a pending assignment prevents a late END from recording a replacement', () => {
	const { session, bout, send, end } = piste();
	send('score', 3, { right: { score: 15 }, left: { score: 5 } });
	session.revalidateDelivery('1', [{ ...bout, drawId: 'redrawn' }]);
	assert.equal(session.getPiste('1')?.shown, null);
	assert.deepEqual(session.resendBout('1', [bout], 5), []);
	assert.deepEqual(end(4), { replies: ['NAK'], record: [] });
});

test('the live duplicate window evicts only after 256 distinct deliveries', () => {
	const { send } = piste();
	assert.equal(send('lights', 10, {}).piste, '1');
	for (let i = 11; i <= 265; i++) send('lights', i, {});
	assert.equal(send('lights', 10, {}).piste, null);
	send('lights', 266, {});
	assert.equal(send('lights', 10, {}).piste, '1');
});
