import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, keyOf, kindOf, put, readAs } from './kept.ts';
import { Log } from './log.ts';

test('a key says its kind, and one that isn’t an event’s says none', () => {
	assert.equal(keyOf('bout', 'e', 'd1', 'b', 'a'), 'event/e/bout/d1/a:b');
	assert.equal(keyOf('pools', 'e', 1), 'event/e/pools');
	assert.equal(keyOf('pools', 'e', 2), 'event/e/pools/2');
	assert.deepEqual(kindOf('event/e/where/pool/d1/2'), {
		event: 'e',
		kind: 'where',
		rest: ['pool', 'd1', '2']
	});
	assert.equal(kindOf('event/e/nothing/1'), undefined);
	assert.equal(kindOf('competition/name'), undefined);
});

test('a value is read as its key’s kind, or not at all', () => {
	const bout = keyOf('bout', 'e', 'd', 'a', 'b');
	assert.deepEqual(readAs(bout, { hits: [5, 3], winner: 0 }), { hits: [5, 3], winner: 0 });
	// Taken back.
	assert.equal(readAs(bout, null), null);
	for (const wrong of [
		{ hits: [5, 3], winner: 2 },
		{ hits: [5], winner: 0 },
		{ hits: [5, -1], winner: 0 },
		{ hits: ['5', '3'], winner: 0 },
		{ winner: 0 },
		'5-3',
		[5, 3]
	])
		assert.equal(readAs(bout, wrong), undefined, JSON.stringify(wrong));
	assert.equal(readAs(keyOf('out', 'e', 'd', 'a'), 'excluded'), 'excluded');
	assert.equal(readAs(keyOf('out', 'e', 'd', 'a'), 'expelled'), undefined);
	assert.equal(readAs(keyOf('present', 'e', 'a'), 'yes'), undefined);
	assert.equal(
		readAs(keyOf('rounds', 'e'), [{ kind: 'pools', hits: 5 }, { kind: 'final' }]),
		undefined
	);
	assert.equal(readAs('event/e/nothing', { any: 'thing' }), undefined);
	// What a kind doesn't keep is left behind.
	assert.deepEqual(readAs(keyOf('late', 'e', 'd', 'a'), { pool: 1, by: 'someone' }), { pool: 1 });
});

test('a fencer keeps every detail that reads, and an old one’s name is split', () => {
	const key = keyOf('fencer', 'e', 'a');
	assert.deepEqual(readAs(key, { name: 'OKAFOR Ada', club: 'Salle Paul', rank: 3 }), {
		given: 'Ada',
		family: 'OKAFOR',
		club: 'Salle Paul',
		nation: '',
		licence: '',
		rank: 3
	});
	assert.deepEqual(readAs(key, { given: 'Ada', family: 'Okafor', rank: '3', hidden: true }), {
		given: 'Ada',
		family: 'Okafor',
		club: '',
		nation: '',
		licence: '',
		rank: null,
		hidden: true
	});
	assert.equal(readAs(key, 'Ada Okafor'), undefined);
});

test('what’s put is what’s kept, and a value of the wrong shape is nothing kept', () => {
	const log = new Log('a');
	log.write(...put('late', 'e', 'd', 'f', { pool: 2 }));
	log.write(keyOf('late', 'e', 'd', 'g'), { pool: 'two' });
	log.write(...put('late', 'e', 'd', 'h', null));
	const state = log.read();
	assert.deepEqual(get(state, 'late', 'e', 'd', 'f'), { pool: 2 });
	assert.equal(get(state, 'late', 'e', 'd', 'g'), undefined);
	assert.equal(get(state, 'late', 'e', 'd', 'h'), undefined);
	assert.equal(get(state, 'late', 'e', 'd', 'nobody'), undefined);
});

test('a fencer is known across competitions by their licence, however it was typed', async () => {
	const { fencerKey } = await import('./events.ts');
	assert.equal(fencerKey({ licence: '104 233', nation: 'gbr' }), 'GBR104233');
	assert.equal(fencerKey({ licence: 'gbr-104233', nation: '' }), 'GBR104233');
	assert.equal(fencerKey({ licence: '', nation: 'GBR' }), '');
});

test('a nation’s three letters give its flag, where it has one', async () => {
	const { flag } = await import('./nations.ts');
	assert.equal(flag('GBR'), '🇬🇧');
	assert.equal(flag('ger'), '🇩🇪');
	assert.equal(flag(' SUI '), '🇨🇭');
	assert.equal(flag('AIN'), '');
	assert.equal(flag(''), '');
});
