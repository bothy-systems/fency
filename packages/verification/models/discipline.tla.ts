// FIE t.149.2 and t.150.2. A saved award cannot transfer across a changed draw.
import { classification } from '../../rules/src/reclassify.ts';
let winner = '';
let ok = true;
export function exclude(id: 'a' | 'b') {
	if (!winner) winner = id;
}
export function reconsider(redraw: boolean, rerank: boolean) {
	if (!winner || winner === 'done') return;
	const second = winner === 'a' ? 'b' : 'a';
	const rows = [winner, second, 'c', 'd'].map((id, i) => ({
		fencer: { id },
		place: Math.min(i + 1, 3),
		note: ''
	}));
	const order = new Map([
		['c', 1],
		['d', 2]
	]);
	const removed = new Set([winner]);
	const basis = classification(rows, removed, order, true).review.basis;
	if (redraw) rows[1].fencer.id = 'e';
	if (rerank) order.set('c', 3);
	const result = classification(rows, removed, order, true, {
		basis,
		excluded: [],
		points: [second, 'c', 'd']
	});
	ok =
		result.review.pending === (redraw || rerank) &&
		result.places.length === 3 &&
		result.places[0].place === (redraw || rerank ? 2 : 1) &&
		result.places.every((row) => row.fencer.id !== winner);
	winner = 'done';
}
export const changedDrawRequiresReview = () => ok;
