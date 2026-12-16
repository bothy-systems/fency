import assert from 'node:assert/strict';
import test from 'node:test';
import { liveBarrageView } from './live-view.ts';
import { boutsFor } from './bouts-for.ts';
import {
	FORMAT_PRESETS,
	fencers,
	keys,
	score,
	tableau,
	stages,
	stageCandidates,
	stageSeeds
} from './competition.ts';
import { fieXml } from './export.ts';
import { Log } from './log.ts';
import { fillRanking } from './second.ts';

const event = 'open';
function draw() {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd'];
	ids.forEach((id, index) => {
		desk.write(keys.fencer(event, id), {
			given: 'Alex',
			family: 'Lee',
			club: id,
			nation: 'GBR',
			rank: index + 1
		});
		desk.write(keys.present(event, id), true);
		for (const other of ids.slice(index + 1))
			desk.write(...score(event, 'pool', id, other, [5, 1], 'right'));
	});
	desk.write(keys.pools(event), { id: 'pool', sizes: [4], order: ids });
	desk.write(keys.tableau(event), { id: 'de', pools: 'pool', seeds: ids });
	return desk;
}

test('a manual tableau swap is not a change in the upstream pool ranking', () => {
	const desk = draw();
	desk.write(keys.swap(event, 'de'), [{ pair: ['b', 'c'], reason: 'Correction' }]);
	const table = tableau(desk.read(), event)!;
	assert.deepEqual(
		table.seeds.map((s) => s.fencer.id),
		['a', 'c', 'b', 'd']
	);
	assert.equal(table.stale, false);
	desk.write(...score(event, 'pool', 'b', 'c', [1, 5], 'left'));
	assert.equal(tableau(desk.read(), event)?.stale, true);
});

test('o.74 removing the last qualifier after the draw invalidates even an otherwise unchanged tableau', () => {
	const desk = draw();
	assert.equal(tableau(desk.read(), event)?.stale, false);
	desk.write(keys.out(event, 'pool', 'd'), 'withdrew');
	assert.equal(tableau(desk.read(), event)?.stale, true);
});

test('a single ranking line cannot silently seed several namesakes', () => {
	const entered = fencers(draw().read(), event);
	const result = fillRanking(entered, [{ name: 'Lee Alex', club: '', rank: 9 }], 'rank', true);
	assert.equal(result.found, 0);
	assert.equal(result.unsure.length, 4);
	assert.deepEqual(result.changed, []);
});

test('an empty club cannot disambiguate identical names in a ranking', () => {
	const entered = fencers(draw().read(), event)
		.slice(0, 1)
		.map((person) => ({ ...person, club: '' }));
	const result = fillRanking(
		entered,
		[
			{ name: 'Lee Alex', club: '', rank: 9 },
			{ name: 'Lee Alex', club: 'West', rank: 4 }
		],
		'rank'
	);
	assert.equal(result.unsure.length, 1);
	assert.deepEqual(result.changed, []);
});

test('unnamed sides and names ambiguous after trimming cannot identify a recorded bout', () => {
	const find = boutsFor(
		[{ name: '' }, { name: 'Kai' }, { name: ' Kai ' }],
		[{ sides: [{ name: '' }, { name: 'Kai' }] }]
	);
	assert.deepEqual(find(''), []);
	assert.deepEqual(find('Kai'), []);
});

function exemptionPools(format: string, size: number) {
	const desk = new Log('desk');
	const ids = Array.from({ length: size * 5 }, (_, i) => String(i + 1).padStart(2, '0'));
	for (const id of ids) {
		desk.write(keys.fencer(event, id), {
			given: 'A',
			family: id,
			club: '',
			nation: '',
			rank: Number(id)
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.rounds(event), FORMAT_PRESETS.find((p) => p.id === format)!.rounds);
	desk.write(keys.pools(event, 1), {
		id: 'main',
		sizes: [size, size, size, size, size],
		order: ids
	});
	const pool = () => {
		const stage = stages(desk.read(), event)[0];
		assert.ok(stage?.kind === 'pools');
		return stage;
	};
	for (const group of pool().drawn!.pools)
		for (const bout of group.bouts) {
			const { right, left } = bout;
			const wins = right.id < left.id;
			desk.write(
				...score(event, 'main', right.id, left.id, wins ? [5, 1] : [1, 5], wins ? 'right' : 'left')
			);
		}
	return { desk, pool };
}
test('o.86.2 settles the last preliminary exemption separately from the qualification cut', () => {
	const { desk, pool } = exemptionPools('fie_world_cup', 6);
	const pending = pool().barrage!;
	assert.equal(pending.exemption, true);
	const live = liveBarrageView(pending, () => 'Withheld');
	assert.equal(live?.exemption, true);
	assert.ok(live.ranking.every((line) => line.name === 'Withheld'));
	assert.equal(pending.place, 16);
	assert.equal(pending.spots, 1);
	assert.equal(stages(desk.read(), event)[1]?.before?.complete, false);
	for (const { right, left } of pending.bouts)
		desk.write(...score(event, pending.draw, right.id, left.id, [1, 5], 'left'));
	const stage = stages(desk.read(), event)[1]!;
	assert.ok(stage.before?.complete);
	const seeds = stageSeeds(stage, fencers(desk.read(), event), [], () => 0);
	assert.equal(seeds.bypassed[15], pending.fencers.at(-1)?.id);
	assert.equal(seeds.bypassed.length + seeds.order.length, 25);
	desk.write(keys.tableau(event, 1), {
		id: 'pre',
		pools: 'main',
		seeds: seeds.order,
		bypass: seeds.bypassed,
		to: 32
	});
	assert.equal(pool().barrage?.complete, true);
	assert.equal(tableau(desk.read(), event, 1)?.stale, false);
});

test('the legacy exemption guard only recognises a preliminary table drawn from these pools', () => {
	const { desk, pool } = exemptionPools('fie_world_cup', 6);
	const legacy = { id: 'pre', seeds: ['17', '18'], to: 32 };
	desk.write(keys.tableau(event), { ...legacy, pools: 'old' });
	assert.equal(pool().barrage?.exemption, true);
	desk.write(keys.tableau(event), { ...legacy, pools: 'main' });
	assert.equal(pool().barrage, null);
});

test('o.73.3: a Grand Prix tie spanning places 16–20 survives both cuts and exports the resolved order', () => {
	const { desk, pool } = exemptionPools('fie_grand_prix', 5);
	const pending = pool().barrage!;
	assert.equal(stageCandidates(pool())?.complete, false);
	for (const { right, left } of pending.bouts)
		desk.write(...score(event, pending.draw, right.id, left.id, [1, 5], 'left'));
	const candidates = stageCandidates(pool())!;
	assert.equal(candidates.complete, true);
	const qualified = candidates.candidates.filter((line) => line.group === 'advanced');
	assert.equal(qualified.length, 20);
	assert.equal(qualified[15]?.fencer.id, '20');
	const stage = stages(desk.read(), event)[1]!;
	const seeds = stageSeeds(stage, fencers(desk.read(), event), [], () => 0);
	assert.equal(seeds.bypassed[15], '20');
	assert.deepEqual(seeds.order, ['19', '18', '17', '16']);
	desk.write(keys.tableau(event), {
		id: 'pre',
		pools: 'main',
		seeds: seeds.order,
		bypass: seeds.bypassed,
		to: 32
	});
	assert.equal(tableau(desk.read(), event, 1)?.stale, false);
	const xml = fieXml(
		{
			competition: { name: 'Open', venue: 'West', starts: '2027-01-16' },
			event: { id: event, weapon: 'epee', gender: 'women', category: 'Senior' }
		},
		[pool().drawn!],
		tableau(desk.read(), event, 1)!,
		{ places: [], unplaced: [], final: false },
		stages(desk.read(), event)
	);
	assert.match(xml, /NbQualifiesParIndice="20"/);
	assert.match(xml, /RangInitial="20" RangFinal="16" Statut="Q"/);
	assert.match(xml, /RangInitial="16" RangFinal="20" Statut="Q"/);
});
