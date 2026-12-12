import assert from 'node:assert/strict';
import { test } from 'node:test';
import { put } from './competition.ts';
import { Log } from './log.ts';
import { sparringBouts, sparringRoundLabel, sparringStandings, sparringWrite } from './sparring.ts';

const EV = '11111111-1111-4111-8111-111111111111';

const apply = (log: Log, writes: [string, unknown][]) => {
	for (const [key, value] of writes) log.write(key, value);
};

const addFencer = (log: Log, id: string, given: string, family: string, club = 'Club A') => {
	apply(log, [
		put('fencer', EV, id, {
			given,
			family,
			club,
			nation: 'GBR',
			licence: id.toUpperCase(),
			rank: null
		}),
		put('present', EV, id, true)
	]);
};

test('sparringBouts records unlimited rematches, orders newest first, and supports deletion', () => {
	const desk = new Log('desk');
	addFencer(desk, 'f1', 'Ada', 'Alpha');
	addFencer(desk, 'f2', 'Bo', 'Beta');

	apply(desk, [
		sparringWrite(EV, 'b1', {
			a: 'f1',
			b: 'f2',
			hits: [5, 3],
			winner: 0,
			at: '2026-12-07T19:00:00.000Z',
			target: 5
		}),
		sparringWrite(EV, 'b2', {
			a: 'f1',
			b: 'f2',
			hits: [12, 15],
			winner: 1,
			at: '2026-12-07T19:20:00.000Z',
			target: 15,
			piste: 'Piste 2'
		})
	]);

	const list = sparringBouts(desk.read(), EV);
	assert.equal(list.length, 2);
	assert.equal(list[0]?.id, 'b2');
	assert.equal(list[0]?.round, '15-touch sparring');
	assert.equal(list[0]?.piste, 'Piste 2');
	assert.equal(list[1]?.id, 'b1');
	assert.equal(list[1]?.round, '5-touch sparring');

	// Deleting a bout removes only that bout while keeping the rematch intact.
	apply(desk, [sparringWrite(EV, 'b1', null)]);
	const after = sparringBouts(desk.read(), EV);
	assert.equal(after.length, 1);
	assert.equal(after[0]?.id, 'b2');
});

test('sparringStandings ranks by V/M, indicator, hits scored, and ties share place', () => {
	const desk = new Log('desk');
	addFencer(desk, 'f1', 'Ada', 'Alpha');
	addFencer(desk, 'f2', 'Bo', 'Beta');
	addFencer(desk, 'f3', 'Cy', 'Gamma');
	addFencer(desk, 'f4', 'Di', 'Delta');

	apply(desk, [
		// f1 beats f2 5-2, beats f3 5-4 -> 2/2 (1.0), +4 ind
		sparringWrite(EV, 'b1', {
			a: 'f1',
			b: 'f2',
			hits: [5, 2],
			winner: 0,
			at: '2026-12-07T19:00:00.000Z',
			target: 5
		}),
		sparringWrite(EV, 'b2', {
			a: 'f1',
			b: 'f3',
			hits: [5, 4],
			winner: 0,
			at: '2026-12-07T19:05:00.000Z',
			target: 5
		}),
		// f2 beats f3 4-4 on priority -> f2 is 1/2 (-3 ind, 6 HS), f3 is 0/2 (-1 ind, 8 HS)
		sparringWrite(EV, 'b3', {
			a: 'f2',
			b: 'f3',
			hits: [4, 4],
			winner: 0,
			at: '2026-12-07T19:10:00.000Z',
			target: 5,
			round: 'Club Night 1'
		})
	]);

	const stand = sparringStandings(desk.read(), EV);
	assert.equal(stand.final, false);
	assert.equal(stand.boutCount, 3);
	assert.deepEqual(
		stand.rows.map((r) => [r.fencer.id, r.place, r.victories, r.bouts, r.indicator]),
		[
			['f1', 1, 2, 2, 4],
			['f2', 2, 1, 2, -3],
			['f3', 3, 0, 2, -1]
		]
	);
	assert.deepEqual(
		stand.unplaced.map((u) => u.fencer.id),
		['f4']
	);
	assert.equal(sparringRoundLabel({ round: 'Club Night 1', target: 5 }), 'Club Night 1');
	assert.equal(sparringRoundLabel({ target: 15 }), '15-touch sparring');
	assert.equal(sparringRoundLabel({}), 'Sparring');
});

test('sparring CRDT entries converge across concurrent offline devices without conflict', () => {
	const a = new Log('coach-a');
	const b = new Log('coach-b');
	addFencer(a, 'f1', 'Ada', 'Alpha');
	addFencer(a, 'f2', 'Bo', 'Beta');
	addFencer(a, 'f3', 'Cy', 'Gamma');
	b.merge(a.entries);

	apply(a, [
		sparringWrite(EV, 'bout-a1', {
			a: 'f1',
			b: 'f2',
			hits: [5, 1],
			winner: 0,
			at: '2026-12-07T20:00:00.000Z'
		})
	]);
	apply(b, [
		sparringWrite(EV, 'bout-b1', {
			a: 'f2',
			b: 'f3',
			hits: [5, 4],
			winner: 0,
			at: '2026-12-07T20:00:00.000Z'
		})
	]);

	a.merge(b.entries);
	b.merge(a.entries);

	assert.deepEqual(
		sparringBouts(a.read(), EV).map((x) => x.id),
		sparringBouts(b.read(), EV).map((x) => x.id)
	);
	assert.equal(sparringBouts(a.read(), EV).length, 2);
});
