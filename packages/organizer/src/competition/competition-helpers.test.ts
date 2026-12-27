import { describe, expect, it } from 'vitest';
import { splitPoolSizes } from './competition-helpers.ts';

describe('splitPoolSizes', () => {
	it('suggests one pool for a veteran field under ten (o.118.4)', () => {
		expect(splitPoolSizes(9, 1, {}, 10).sizes).toEqual([9]);
		expect(splitPoolSizes(9, 1, {}).sizes).toEqual([5, 4]);
		expect(splitPoolSizes(10, 1, {}, 10).sizes).toEqual(splitPoolSizes(10, 1, {}).sizes);
		// The organiser can still choose, and the suggestion stays marked.
		expect(splitPoolSizes(9, 1, { 1: '5,4' }, 10)).toMatchObject({
			sizes: [5, 4],
			recommended: '9'
		});
	});
});
