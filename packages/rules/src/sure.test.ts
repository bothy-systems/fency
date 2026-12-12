import assert from 'node:assert/strict';
import { test } from 'node:test';
import { at, sure } from './sure.ts';

test('what the code is sure of is checked when it runs', () => {
	assert.equal(at(['a', 'b'], 1), 'b');
	assert.equal(at([null, 'b'], 0), null);
	assert.throws(() => at(['a'], 1), RangeError);
	assert.throws(() => at(['a'], -1), RangeError);
	assert.throws(() => at(['a'], 0.5), RangeError);
	assert.equal(sure(0), 0);
	assert.equal(sure(''), '');
	assert.throws(() => sure(null));
	assert.throws(() => sure(undefined));
});
