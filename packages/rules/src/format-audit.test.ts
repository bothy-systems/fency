import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutAfter, FORMAT_PRESETS, keys, matchingPreset, pools, tableau } from './competition.ts';
import { Log } from './log.ts';
import { drawPoolReferees, drawTableReferees } from './referee-draw.ts';
import { schedulePools, scheduleTableau } from './schedule.ts';

function roster(count: number) {
	const desk = new Log('desk');
	const ids = Array.from({ length: count }, (_, i) => String(i + 1));
	for (const id of ids) {
		desk.write(keys.fencer('ev', id), {
			given: 'Ada',
			family: id,
			nation: 'FRA',
			club: 'West',
			rank: Number(id)
		});
		desk.write(keys.present('ev', id), true);
	}
	return { desk, ids };
}
function bracket() {
	const { desk, ids } = roster(4);
	desk.write(keys.rounds('ev'), [{ kind: 'de', hits: 15, third: false }]);
	desk.write(keys.tableau('ev', 1), { id: 't', pools: '', seeds: ids, third: false });
	return tableau(desk.read(), 'ev', 1)!;
}
function poolDraw() {
	const { desk, ids } = roster(6);
	desk.write(keys.pools('ev', 1), { id: 'p', sizes: [3, 3], order: ids });
	return pools(desk.read(), 'ev', 1)!;
}
const refs = [
	{ id: 'a', label: 'A', nation: 'FRA', club: 'East' },
	{ id: 'b', label: 'B', nation: 'ITA', club: 'West' }
];

test('Pool waves share duplicate piste labels and carry dates through midnight', () => {
	const writes = schedulePools(poolDraw(), ['1', ' 1 '], {
		startTime: '23:30',
		waveMinutes: 60,
		date: '2026-12-31'
	});
	assert.deepEqual(
		writes.map(({ where }) => [where.date, where.time]),
		[
			['2026-12-31', '23:30'],
			['2027-01-01', '00:30']
		]
	);
});
test('o.80.3 rest runs from the later semi-final finish, even across midnight', () => {
	const writes = scheduleTableau(bracket(), ['1'], {
		startTime: '23:20',
		date: '2028-02-28',
		boutMinutes: 20
	});
	assert.equal(writes.length, 3);
	assert.equal(writes[2]?.where.time, '00:10');
	assert.equal(writes[2]?.where.date, '2028-02-29');
});
test('A club conflict is reported rather than selecting a compatriot by workload or lot', () => {
	const drawn = drawPoolReferees(poolDraw(), refs, { existingLoad: { b: 15 } });
	assert.deepEqual(
		drawn.writes.map((w) => w.where.official),
		['b', 'b']
	);
	assert.equal(drawn.conflicts.length, 2);
	const de = drawTableReferees(bracket(), refs, { through: 4, random: () => 0 });
	assert.deepEqual(
		de.writes.map((w) => w.where.official),
		['b', 'b']
	);
	assert.equal(de.conflicts.length, 2);
});
test('Partial redraw keeps a later round booking even if its time overlaps the draw', () => {
	const table = bracket();
	const assigned = new Map(
		table.tables.flatMap((round) =>
			round.bouts.map(
				(bout) =>
					[
						bout.place,
						{
							...bout.where,
							time: '10:00',
							...(round.size === 2 ? { referee: 'A', official: 'a' } : {})
						}
					] as const
			)
		)
	);
	const draw = drawTableReferees(table, refs.slice(0, 1), { through: 4, assigned });
	assert.equal(draw.writes.length, 0);
	assert.equal(draw.unfilled.length, 2);
});

test('A split pool requires two different pistes before writing either slot', () => {
	const { desk, ids } = roster(4);
	desk.write(keys.pools('ev', 1), { id: 'split', wheelchair: true, sizes: [4], order: ids });
	const draw = pools(desk.read(), 'ev', 1)!;
	assert.equal(schedulePools(draw, ['1', ' 1 '], { startTime: '09:00' }).length, 0);
	assert.deepEqual(
		schedulePools(draw, ['1', '2'], { startTime: '09:00' }).map((w) => w.where.piste),
		['1', '2']
	);
});

test('t.48.5 and t.49 reject known nationality clashes across crew roles in either draw order', () => {
	const table = bracket();
	const officials = [
		...refs,
		{ id: 'c', label: 'C', club: 'North', nation: 'ITA' },
		{ id: 'd', label: 'D', club: 'South', nation: 'USA' },
		{ id: 'e', label: 'E', club: 'Club', nation: 'USA' }
	];
	const principal = { official: 'b', referee: 'B', piste: '1' };
	const first = table.tables[0]!.bouts[0]!;
	for (const role of ['A', 'V'] as const) {
		const other = role === 'V' ? ('A' as const) : ('V' as const);
		const assigned = new Map([[first.place, principal]]);
		const picked = drawTableReferees(table, officials.slice(0, 4), {
			assigned,
			role,
			assistantCount: 1,
			through: 4
		});
		const next = picked.writes.find((w) => w.place === first.place)!.where;
		assert.equal(next.assistants?.[0]?.official, 'd');
		const held = new Map([[first.place, next]]);
		const blocked = drawTableReferees(table, officials, {
			assigned: held,
			role: other,
			assistantCount: 1,
			through: 4
		});
		assert.ok(blocked.unfilled.includes(first.place));
		const redraw = drawTableReferees(table, officials.slice(3), {
			assigned: held,
			role: 'P',
			through: 4
		});
		assert.equal(
			redraw.writes.some((w) => w.place === first.place),
			false
		);
	}
});

test('o.86.1 Grand Prix eliminates 30% and keeps existing World Cup plans at 25%', () => {
	const grandPrix = FORMAT_PRESETS.find((p) => p.id === 'fie_grand_prix')!.rounds;
	const worldCup = FORMAT_PRESETS.find((p) => p.id === 'fie_world_cup')!.rounds;
	assert.equal(cutAfter(grandPrix, 1, 100), 70);
	assert.equal(cutAfter(worldCup, 1, 100), 75);
	assert.equal(matchingPreset(grandPrix), 'fie_grand_prix');
	assert.equal(matchingPreset(worldCup), 'fie_world_cup');
	assert.deepEqual(grandPrix.slice(2), [
		{
			kind: 'de',
			hits: 15,
			third: false,
			to: 32,
			bypass: 16,
			minimumRest: 10,
			quarterNeutral: true
		},
		{
			kind: 'de',
			hits: 15,
			third: false,
			exempt: 16,
			fieBands: true,
			minimumRest: 10,
			quarterNeutral: true,
			judgesFrom: 4,
			videoFrom: 64
		}
	]);
	assert.deepEqual(grandPrix.slice(2), worldCup.slice(2));
});
