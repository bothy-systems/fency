// A pool feeds a preliminary DE and a final DE. The log can receive scores
// from other laptops before their feeders, or retract them after the final.
import { advanceStage, drawGate } from '../../rules/src/progression.ts';
let pool = 0;
let prelim = 0;
let final = 0;
export function updatePool(value: 0 | 1 | 2 | 3 | 4 | 5 | 6) {
	pool = value;
}
export function updatePrelim(value: 0 | 1 | 2 | 3) {
	prelim = value;
}
export function updateFinal(value: 0 | 1 | 2 | 3 | 4) {
	final = value;
}
export const onlyQualifiedStagesAdvance = () => {
	const first = advanceStage(
		'start',
		pool === 0
			? { kind: 'planned' }
			: pool === 6
				? { kind: 'conflict' }
				: {
						kind: 'pools',
						stale: false,
						disputed: pool === 4,
						bouts: 3,
						fenced: pool === 1 ? 0 : pool === 2 ? 2 : 3,
						barragePending: pool === 5
					}
	);
	const second = advanceStage(
		first,
		prelim === 0
			? { kind: 'planned' }
			: {
					kind: 'de',
					stale: prelim === 3,
					started: true,
					finished: prelim !== 1,
					reviewPending: false
				}
	);
	const last = advanceStage(
		second,
		final === 0
			? { kind: 'planned' }
			: final === 4
				? { kind: 'conflict' }
				: {
						kind: 'de',
						stale: false,
						started: true,
						finished: final !== 1,
						reviewPending: final === 3
					}
	);
	const qualified = pool === 3 && prelim === 2;
	const draw = drawGate('de', last, second === 'complete' ? 'qualified' : 'blocked', 2, 0);
	return (
		(draw === 'ready') === (qualified && final !== 4) &&
		(first === 'complete') === (pool === 3) &&
		(second === 'ready') === (pool === 3 && prelim === 0) &&
		(second === 'complete') === qualified &&
		(last === 'ready') === (qualified && final === 0) &&
		(last === 'complete') === (qualified && final === 2) &&
		(last === 'review') === (qualified && final === 3) &&
		(qualified || last === (final === 0 ? 'waiting' : 'stale'))
	);
};
