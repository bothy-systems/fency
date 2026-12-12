import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boutsFor } from './bouts-for.ts';

test('indexed bouts preserve order and never assign ambiguous names', () => {
	const people = ['Zoë', 'Other', 'Same', 'Sáme'].map((name) => ({ name }));
	const first = { sides: [{ name: 'ZOË' }, { name: 'Other' }] };
	const second = { sides: [{ name: 'Zoë' }, { name: 'Zoë' }] };
	const ambiguous = { sides: [{ name: 'Same' }, { name: 'Other' }] };
	const find = boutsFor(people, [first, second, ambiguous]);
	assert.deepEqual(find('Zoë'), [first, second]);
	assert.deepEqual(find('Other'), [first, ambiguous]);
	assert.deepEqual(find('Same'), []);
	assert.deepEqual(find('Missing'), []);
});

test('all entrant details read names a linear number of times', () => {
	let reads = 0;
	const named = (value: string) => ({
		get name() {
			reads++;
			return value;
		}
	});
	const people = Array.from({ length: 200 }, (_, i) => named(`Fencer ${i}`));
	const recorded = people.map((_, i) => ({
		sides: [named(`Fencer ${i}`), named(`Fencer ${(i + 1) % people.length}`)]
	}));
	const find = boutsFor(people, recorded);
	for (const person of people) assert.equal(find(person.name).length, 2);
	assert.equal(reads, people.length * 4);
});
