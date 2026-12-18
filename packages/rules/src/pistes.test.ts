import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys } from './competition.ts';
import { Log } from './log.ts';
import {
	freePistes,
	onFreePistes,
	pistesGiven,
	readPistes,
	readScreen,
	screenQuery,
	writePistes
} from './pistes.ts';

test('pistes are read as typed, runs of numbers and names, each once', () => {
	assert.deepEqual(readPistes('1-4, Final'), ['1', '2', '3', '4', 'Final']);
	assert.deepEqual(readPistes('Red\nBlue\n red, 2–3'), ['Red', 'Blue', '2', '3']);
	assert.deepEqual(readPistes(''), []);
	const named = ['07', '08', '09', '10', '7', '8', '9', '1000', '1001', '1002'];
	assert.deepEqual(readPistes(writePistes(named)), named);
	assert.deepEqual(readPistes('07-10'), named.slice(0, 4));
	assert.equal(readPistes('1-1000').length, 1);
	assert.equal(writePistes(readPistes('1-12, Final')), '1-12, Final');
	assert.equal(writePistes(['1', '2', 'Red', '4', '5', '6']), '1, 2, Red, 4-6');
});

/** Two events: a pool of three on piste 2 in one, nothing drawn in the other. */
function competition() {
	const desk = new Log('desk');
	for (const [id, given] of [
		['a', 'Ada'],
		['b', 'Bo'],
		['c', 'Cy']
	] as const) {
		desk.write(keys.fencer('e1', id), { given, family: 'X', nation: '', club: '', rank: null });
		desk.write(keys.present('e1', id), true);
	}
	desk.write(keys.pools('e1'), { id: 'd1', sizes: [3], order: ['a', 'b', 'c'] });
	desk.write(keys.where('e1', 'pool/d1/1'), { piste: '2', referee: '' });
	desk.write(keys.fencer('e2', 'z'), {
		given: 'Zoe',
		family: 'Y',
		nation: '',
		club: '',
		rank: null
	});
	return desk;
}

test('a piste is free once nothing on it is still to be fenced, in any event', () => {
	const desk = competition();
	assert.deepEqual(pistesGiven(desk.read()), ['2']);
	assert.deepEqual(freePistes(desk.read(), ['1', '2', '3']), ['1', '3']);
	const placed = onFreePistes(
		desk.read(),
		['1', '2', '3'],
		[
			{ place: 'pool/x/1', where: { piste: '', referee: 'Rae' } },
			{ place: 'pool/x/2', where: { piste: 'Red', referee: '' } },
			{ place: 'pool/x/3', where: { piste: '', referee: '' } },
			{ place: 'pool/x/4', where: { piste: '', referee: '' } }
		]
	);
	// Only those with no piste, as many as there are free, the rest of where they are kept.
	assert.deepEqual(placed, [
		{ place: 'pool/x/1', where: { piste: '1', referee: 'Rae' } },
		{ place: 'pool/x/3', where: { piste: '3', referee: '' } }
	]);
});

test('a two-piste wheelchair pool tracks both pistes independently', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd'];
	for (const id of ids) {
		desk.write(keys.fencer('w1', id), { given: id, family: 'W', nation: '', club: '', rank: null });
		desk.write(keys.present('w1', id), true);
	}
	desk.write(keys.pools('w1'), { id: 'd1', sizes: [4], order: ids, wheelchair: true });
	desk.write(keys.where('w1', 'pool/d1/1'), { piste: '1', referee: 'Ref 1' });
	desk.write(keys.where('w1', 'pool/d1/1/2'), { piste: '2', referee: 'Ref 2' });
	assert.deepEqual(pistesGiven(desk.read()), ['1', '2']);
	assert.deepEqual(freePistes(desk.read(), ['1', '2', '3']), ['3']);

	// Finish all 3 bouts on Piste 1 (1-2, 4-2, 4-1 -> a-b, d-b, d-a): Piste 1 frees up while Piste 2 stays busy.
	for (const [x, y] of [
		['a', 'b'],
		['d', 'b'],
		['d', 'a']
	] as const) {
		desk.write(keys.bout('w1', 'd1', x, y), { hits: [5, 2], winner: 0 });
	}
	assert.deepEqual(freePistes(desk.read(), ['1', '2', '3']), ['1', '3']);
});

test('hall screen presets validate names, parse piste runs, and format TV query strings', () => {
	assert.equal(readScreen('   ', '1-4'), null);
	const wall = readScreen('  Wall TV 1 ', '1-4', true, 's1');
	assert.deepEqual(wall, {
		id: 's1',
		name: 'Wall TV 1',
		pistes: ['1', '2', '3', '4'],
		mirror: true
	});
	assert.equal(screenQuery(wall!), '?pistes=1%2C2%2C3%2C4&mirror=1');
	assert.equal(screenQuery(wall!, true), '?pistes=1%2C2%2C3%2C4&mirror=1&kiosk=1');
	assert.equal(screenQuery({ pistes: [] }), '');
});

test('editing the displayed piste list preserves padded and long identifiers', () => {
	for (const ids of [
		['01', '02', '03'],
		['998', '999', '1000'],
		['1', '2', '03']
	]) {
		assert.deepEqual(readPistes(writePistes(ids)), ids);
	}
});
