import { Log } from '@fency/rules/log';
import { model } from './model.mjs';
// The Delivery relation, replayed from scratch for every prefix, including duplicates.
const n = Number(process.argv[2]);
const entries = Array.from({ length: n }, (_, i) => ({
	id: 'writer' + i + '/000001',
	key: 'score',
	value: i + 1,
	replaces: i === 1 ? ['writer0/000001'] : [],
	at: '2026-01-01'
}));
const rows = [];
function visit(prefix) {
	for (const entry of entries) {
		const trace = [...prefix, entry];
		const desk = new Log('desk');
		for (const message of trace) desk.merge([message]);
		const seen = new Set(trace.map((x) => x.value));
		if (seen.has(2)) seen.delete(1);
		const actual = desk
			.read()
			.get('score')
			.map((x) => x.value)
			.toSorted();
		rows.push({ trace: trace.map((x) => x.value), out: [actual, [...seen].toSorted()] });
		if (trace.length < n) visit(trace);
	}
}
visit([]);
model(
	'delivery',
	rows,
	([actual, expected]) => JSON.stringify(actual) === JSON.stringify(expected),
	'liveConflictsPreserved'
);
