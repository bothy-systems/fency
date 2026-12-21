import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completion } from './checker.mjs';
const sample = `Model checking completed. No error has been found.
9 states generated, 2 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 2.`;
test('only accept complete searches that meet all reachability bounds', () => {
	const bounds = [9, 2, 2];
	assert.equal(completion(sample, bounds).distinct, 2);
	for (const invalid of [
		'',
		sample.split('\n').slice(1).join('\n'),
		sample.replace('0 states', '1 states'),
		sample.split('\n').slice(0, 2).join('\n')
	])
		assert.throws(() => completion(invalid, bounds));
	for (const missing of [
		[10, 2, 2],
		[9, 3, 2],
		[9, 2, 3]
	])
		assert.throws(() => completion(sample, missing));
});
