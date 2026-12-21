// Real tournament state for pod allocation, sparring edits and ranking imports.
import { keys, tableau } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { autopilotStep, podOptions, assignPods } from '@fency/rules/pods';
import { readPistes } from '@fency/rules/pistes';
import { sparringWrite, sparringStandings } from '@fency/rules/sparring';
import { fillRanking } from '@fency/rules/second';
import { model } from './model.mjs';

const event = 'open';
function draw(n) {
	const desk = new Log('desk');
	const seeds = Array.from({ length: n }, (_, i) => 'f' + i);
	for (const [i, id] of seeds.entries()) {
		desk.write(keys.fencer(event, id), { given: id, family: 'Test', nation: 'GBR', rank: i + 1 });
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau(event, 1), { id: 't', pools: '', seeds, third: false });
	return desk;
}
const partitions = [];
for (let n = 4; n <= 32; n++) {
	const desk = draw(n);
	const table = tableau(desk.read(), event);
	for (const option of podOptions(table)) {
		const assignments = option.pods.map((p) => ({ piste: String(p.index) }));
		const bouts = table.tables
			.filter((t) => t.size >= option.through)
			.flatMap((t) => t.bouts)
			.filter((b) => !b.bye);
		const writes = assignPods(table, option.through, assignments);
		const replica = new Log('replica', desk.entries);
		for (const w of writes) replica.write(keys.where(event, w.place), w.where);
		const after = tableau(replica.read(), event);
		const repeat = assignPods(after, option.through, assignments);
		const placed = new Map(writes.map((w) => [w.place, w.where.piste]));
		const correct = bouts.every((b) => {
			const [size, pos] = b.key.split('/').map(Number);
			return placed.get(b.place) === String(Math.ceil((pos * option.through) / size));
		});
		partitions.push({
			n,
			through: option.through,
			out: [correct, writes.length, bouts.length, repeat.length]
		});
	}
}
model(
	'partitions',
	partitions,
	([correct, written, total, repeat]) => correct && written === total && repeat === 0,
	'eachSubtreeAssignedOnce'
);

const dispatch = [];
for (const explicit of [false, true])
	for (const held of ['Red 1', 'red 1', 'Blue', 'Red  1']) {
		const desk = draw(4);
		desk.write(keys.where(event, 'de/t/4/1'), { piste: held, referee: 'Ref' });
		const state = desk.read(),
			table = tableau(state, event);
		const venuePistes = ['Red 1'];
		const { writes } = autopilotStep({
			state,
			event,
			table,
			venuePistes,
			config: { pistes: explicit ? venuePistes : [], active: true, autoRef: false },
			nowMs: 1767268800000
		});
		// The venue parser decides which names represent one physical resource.
		dispatch.push({
			held,
			explicit,
			writes,
			out: [table.ready.length, writes.length, readPistes(held + ',Red 1').length - 1]
		});
	}
model(
	'dispatch',
	dispatch,
	([ready, written, free]) => ready === 2 && written === free,
	'oneBoutPerPhysicalPiste'
);

const edits = [];
// Three rematches can each be won by either side or deleted.
for (let mask = 0; mask < 27; mask++)
	for (const reverse of [true, false]) {
		const desk = draw(3);
		const expected = [0, 0];
		for (let i = 0; i < 3; i++) {
			const id = String(i),
				result = Math.floor(mask / 3 ** i) % 3;
			const record = {
				a: 'f0',
				b: 'f1',
				hits: [5, 3],
				winner: 0,
				at: '2026-01-01T10:00:00Z',
				target: 5
			};
			desk.write(...sparringWrite(event, id, record));
			desk.write(
				...sparringWrite(
					event,
					id,
					result === 2 ? null : { ...record, hits: result ? [3, 5] : [5, 3], winner: result }
				)
			);
			if (result < 2) expected[result]++;
		}
		const replica = new Log('replica', reverse ? desk.entries.toReversed() : desk.entries);
		const { rows, boutCount, unplaced } = sparringStandings(replica.read(), event);
		const correct = rows.every((row) => {
			const i = Number(row.fencer.id.slice(1));
			return (
				row.victories === expected[i] &&
				row.indicator === 2 * (expected[i] - expected[1 - i]) &&
				row.bouts === boutCount
			);
		});
		edits.push({
			mask,
			reverse,
			out: [correct, boutCount, expected[0] + expected[1], rows.length, unplaced.length]
		});
	}
model(
	'rematches',
	edits,
	([correct, count, total, active, idle]) =>
		correct && count === total && active === (total ? 2 : 0) && active + idle === 3,
	'latestSparringResultOnly'
);

const imports = [];
for (const left of ['A', 'B', ''])
	for (const right of ['A', 'B', ''])
		for (const duplicate of [false, true])
			for (const clear of [false, true]) {
				const entrants = [left, right].map((club, i) => ({
					id: String(i),
					name: 'Áda Lee',
					given: 'Áda',
					family: 'Lee',
					club,
					second: 8,
					rank: null,
					present: true
				}));
				const lines = [{ name: 'LEE Ada', club: 'A', rank: 1 }];
				if (duplicate) lines.push({ name: 'Ada Lee', club: 'B', rank: 2 });
				const result = fillRanking(entrants, lines, 'second', clear);
				const ranks = result.changed.map(([, f]) => f.second);
				const expected = duplicate
					? Number(left !== right) * (Number(!!left) + Number(!!right))
					: 0;
				imports.push({
					left,
					right,
					duplicate,
					clear,
					out: [result.found, expected, ranks.length, new Set(ranks).size]
				});
			}
model(
	'homonyms',
	imports,
	([found, expected, changes, distinct]) =>
		found === expected && found === changes && distinct === changes,
	'noSharedRankingClaim'
);
