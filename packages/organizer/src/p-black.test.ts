import { expect, test } from 'vitest';
import { initialPair, pBlackSide } from './p-black.ts';

test('t.124 follows initial draw order even after the pools or a referee side swap', () => {
	const draw = new Map([
		['a', 7],
		['b', 3]
	]);
	expect(pBlackSide(initialPair(draw, 'a', 'b'))).toBe(1);
	expect(pBlackSide(initialPair(draw, 'b', 'a'))).toBe(0);
	expect(pBlackSide(initialPair(draw, 'a', 'unknown'))).toBeNull();
	expect(pBlackSide(initialPair(draw, 'a', 'a'))).toBeNull();
});
