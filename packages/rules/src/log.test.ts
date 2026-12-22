import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanEntry, Log, type Entry } from './log.ts';

const values = (log: Log, key: string) => (log.read().get(key) ?? []).map((entry) => entry.value);
const sync = (a: Log, b: Log) => {
	a.merge(b.entries);
	b.merge(a.entries);
};

test('text cleanup preserves log identity, scores, conflicts and valid Unicode', () => {
	const entry = {
		id: 'a/000001',
		key: 'fencer/1',
		replaces: ['a/000000'],
		at: '2026-10-30',
		value: {
			name: 'Zoë\0 😀 \ud800X\udfff \\u0000',
			scores: [5, 3],
			extra: [null, true, { club: 'A\0B' }]
		}
	};
	const cleaned = cleanEntry(entry);
	assert.deepEqual(cleaned, {
		...entry,
		value: { name: 'Zoë 😀 �X� \\u0000', scores: [5, 3], extra: [null, true, { club: 'AB' }] }
	});
	assert.equal(cleaned.replaces, entry.replaces);
	assert.equal(cleaned.value.scores, entry.value.scores);
	assert.equal(cleanEntry(cleaned), cleaned);
	assert.deepEqual(entry.value.extra, [null, true, { club: 'A\0B' }]);
	const structural = { value: { ['bad\0key']: 'keep' } };
	assert.equal(cleanEntry(structural), structural);
});

test('an entry replaces only its own key: a score can’t take away the pools', () => {
	const organiser = new Log('organiser');
	const pools = organiser.write('event/1/pools/1', ['layout']);
	const referee = new Log('referee', organiser.entries);
	referee.merge([
		{ id: 'referee/000001', key: 'bout/1-2', value: [5, 3], replaces: [pools.id], at: '' }
	]);
	assert.deepEqual(values(referee, 'event/1/pools/1'), [['layout']]);
	assert.deepEqual(values(referee, 'bout/1-2'), [[5, 3]]);
});

test('a later score replaces an earlier one', () => {
	const log = new Log('a');
	log.write('bout/1-2', [5, 3]);
	log.write('bout/1-2', [5, 4]);
	assert.deepEqual(values(log, 'bout/1-2'), [[5, 4]]);
});

test('scores typed apart both survive, until someone picks', () => {
	const a = new Log('a');
	const b = new Log('b');
	a.write('bout/1-2', [5, 3]);
	b.write('bout/1-2', [3, 5]);
	sync(a, b);
	assert.deepEqual(values(a, 'bout/1-2'), [
		[5, 3],
		[3, 5]
	]);
	assert.deepEqual(a.read(), b.read());

	b.write('bout/1-2', [5, 3]);
	sync(a, b);
	assert.deepEqual(values(a, 'bout/1-2'), [[5, 3]]);
});

test('a correction made after seeing the other laptop wins outright', () => {
	const a = new Log('a');
	const b = new Log('b');
	a.write('bout/1-2', [5, 3]);
	sync(a, b);
	b.write('bout/1-2', [5, 4]);
	sync(a, b);
	assert.deepEqual(values(a, 'bout/1-2'), [[5, 4]]);
});

test('a laptop restarted from its store carries on counting', () => {
	const before = new Log('a');
	before.write('bout/1-2', [5, 3]);
	const after = new Log('a', before.entries);
	assert.equal(after.write('bout/3-4', [5, 0]).id, 'a/000002');
});

// A small seeded generator, so a failure can be run again.
const random = (seed: number) => () => {
	seed = (seed * 1664525 + 1013904223) % 2 ** 32;
	return seed / 2 ** 32;
};

test('laptops that write and meet in any order end up the same, and lose nothing', () => {
	for (let seed = 1; seed <= 50; seed++) {
		const next = random(seed);
		const pick = <T>(from: T[]) => from[Math.floor(next() * from.length)]!;
		const logs = ['a', 'b', 'c'].map((device) => new Log(device));
		const keys = ['bout/1-2', 'bout/3-4', 'bout/1-3', 'checked-in/okafor'];
		const written: Entry[] = [];

		for (let step = 0; step < 300; step++) {
			if (next() < 0.7) written.push(pick(logs).write(pick(keys), step));
			else sync(pick(logs), pick(logs));
		}
		// They meet in a ring, each entry arriving twice and out of order.
		for (const log of logs) for (const other of logs) other.merge(log.entries.toReversed());

		for (const log of logs) {
			assert.deepEqual(log.read(), logs[0]!.read(), `seed ${seed}`);
			assert.equal(log.entries.length, written.length, `seed ${seed}`);
		}
		// Every key's value is something a laptop wrote and nobody wrote over.
		const replaced = new Set(written.flatMap((entry) => entry.replaces));
		for (const [key, heads] of logs[0]!.read()) {
			const expected = written.filter((entry) => entry.key === key && !replaced.has(entry.id));
			assert.deepEqual(new Set(heads), new Set(expected), `seed ${seed} ${key}`);
		}
	}
});

test('a long competition reads quickly', () => {
	const log = new Log('a');
	for (let i = 0; i < 50_000; i++)
		log.merge([
			{
				id: `b/${i}`,
				key: `bout/${i % 5000}`,
				value: i,
				replaces: i >= 5000 ? [`b/${i - 5000}`] : [],
				at: ''
			}
		]);
	const start = process.cpuUsage();
	assert.equal(log.read().size, 5000);
	const used = process.cpuUsage(start);
	assert.ok((used.user + used.system) / 1000 < 500);
});

test('a repeated entry in one sync batch produces one live value and one addition', () => {
	const entry = new Log('A').write('score', 5);
	const peer = new Log('B');
	assert.deepEqual(peer.merge([entry, entry]), [entry]);
	assert.deepEqual(values(peer, 'score'), [5]);
	assert.deepEqual(peer.write('score', 4).replaces, [entry.id]);
});

test('conflicting device IDs use the same ordering across locales and arrival orders', () => {
	const entries = ['z', 'Z', 'a', 'A'].map((name) => new Log(name).write('score', name));
	for (const incoming of [entries, entries.toReversed()]) {
		const desk = new Log('review', incoming);
		assert.deepEqual(values(desk, 'score'), ['A', 'Z', 'a', 'z']);
		assert.deepEqual(desk.write('score', 'A').replaces, entries.map((e) => e.id).toSorted());
	}
});

test('a superseded intermediate edit still retires its parent after a delayed delivery', () => {
	const a = new Log('a');
	const first = a.write('score', 1);
	const second = a.write('score', 2);
	const last = a.write('score', 3);
	const desk = new Log('desk', [last, first]);
	assert.equal(desk.read().get('score')?.length, 2);
	desk.merge([second, second]);
	assert.deepEqual(values(desk, 'score'), [3]);
});
