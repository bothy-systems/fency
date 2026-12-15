/** FIE Technical Rules (August 2026), t.124.1.b and t.124.2.b. At equal scores the
 * original draw decides, even when the pool results reversed the tableau order.
 * https://static.fie.org/uploads/40/204126-Technical%20rules%20August%202026%20ang.pdf
 */
export function initialPair(
	seeds: ReadonlyMap<string, number>,
	first: string,
	second: string
): [number, number] | null {
	const a = seeds.get(first);
	const b = seeds.get(second);
	return a !== undefined && b !== undefined && a !== b ? [a, b] : null;
}

export function pBlackSide(pair: [number, number] | null) {
	return pair === null ? null : pair[0] < pair[1] ? 0 : 1;
}
