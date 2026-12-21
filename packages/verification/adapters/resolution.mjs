// Resolution.tla with actual writes and merges. Replay every prefix of the
// six choices (two desks times three messages), including duplicate deliveries.
import { Log } from '@fency/rules/log';
import { model } from './model.mjs';
const a = new Log('a'),
	b = new Log('b');
const at = '2026-01-01';
const own = a.write('score', 1, at);
const other = b.write('score', 2, at);
a.merge([other]);
const review = a.write('score', 3, at);
const entries = [own, other, review];
const rows = [];
function visit(prefix) {
	for (let choice = 0; choice < 6; choice++) {
		const trace = [...prefix, choice];
		const desks = [new Log('left'), new Log('right')];
		const seen = [new Set(), new Set()];
		for (const action of trace) {
			const d = Math.floor(action / 3),
				entry = entries[action % 3];
			desks[d].merge([entry]);
			seen[d].add(entry.value);
		}
		const actual = desks.map((desk) =>
			(desk.read().get('score') ?? []).map((e) => e.value).toSorted()
		);
		const expected = seen.map((ids) => (ids.has(3) ? [3] : [...ids].toSorted()));
		rows.push({ trace, out: [actual, expected] });
		if (trace.length < Number(process.argv[2])) visit(trace);
	}
}
visit([]);
model(
	'resolution',
	rows,
	([actual, expected]) => JSON.stringify(actual) === JSON.stringify(expected),
	'reviewRetiresBothTips'
);
