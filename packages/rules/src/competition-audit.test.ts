import assert from 'node:assert/strict';
import test from 'node:test';
import { liveBarrageView, liveWinner } from './live-view.ts';
import { boutsFor } from './bouts-for.ts';
import {
	FORMAT_PRESETS,
	suggestedCard,
	OFF_PISTE,
	offPisteCard,
	reportDue,
	type Card,
	cards,
	pools,
	classification,
	standings,
	tableScore,
	LOCAL_RULES,
	put,
	drawBasis,
	competitionRegulations,
	formatWrite,
	get,
	matchingPreset,
	plan,
	separateByNation,
	type Round,
	fencers,
	keys,
	score,
	tableau,
	stages,
	stageCandidates,
	stageSeeds
} from './competition.ts';
import { dtAuditReport, fieXml } from './export.ts';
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

test('one format supports different policies, independently of class, ranking source or preset', () => {
	const { desk, pool } = exemptionPools('fie_grand_prix', 5);
	const list = plan(desk.read(), event);
	const gp = FORMAT_PRESETS.find((p) => p.id === 'fie_grand_prix')!;
	assert.ok(gp.regulations);
	desk.write(...formatWrite(event, list, gp.regulations));
	assert.equal(
		matchingPreset(plan(desk.read(), event), competitionRegulations(desk.read(), event)),
		gp.id
	);
	assert.equal(separateByNation(desk.read(), event), true);
	assert.equal(pool().barrage?.spots, 1);
	desk.write(...put('rankings', event, ['fie']));
	desk.write(
		...formatWrite(event, list, { ...gp.regulations, poolSeparation: 'club', bypassTie: 'lot' })
	);
	assert.deepEqual(plan(desk.read(), event), list);
	assert.equal(separateByNation(desk.read(), event), false);
	assert.equal(pool().barrage, null);
	assert.equal(matchingPreset(list, competitionRegulations(desk.read(), event)), null);
	// A local preliminary round can use the same decision at an arbitrary boundary.
	const custom: Round[] = [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 10, third: false, to: 8, bypass: 3 },
		{ kind: 'de', hits: 10, third: false }
	];
	desk.write(...formatWrite(event, custom, { ...LOCAL_RULES, bypassTie: 'barrage' }));
	assert.equal(pool().barrage?.spots, 3);
	desk.write(...formatWrite(event, custom));
	assert.equal(pool().barrage, null);
});

test('o.82.4.b: saved pre-lot places, attendance and policy survive log replay and later changes', () => {
	const { desk } = exemptionPools('fie_world_cup', 5);
	const field = fencers(desk.read(), event);
	field[0]!.rank = 1;
	field[1]!.rank = 1;
	field[2]!.present = false;
	const sources = ['fie'];
	const rounds: Round[] = [{ kind: 'de', hits: 15, third: false }];
	desk.write(...formatWrite(event, rounds));
	const basis = drawBasis(desk.read(), event, 'Senior', field, sources, []);
	const entry = desk.write(keys.tableau(event, 1), {
		id: 't',
		pools: '',
		seeds: [field[1]!.id, field[0]!.id],
		basis
	});
	sources[0] = 'local';
	field[0]!.rank = 42;
	const restored = new Log('second', [JSON.parse(JSON.stringify(entry))]);
	const original = get(restored.read(), 'tableau', event, 1)!.basis!;
	assert.deepEqual(
		original.field.slice(0, 3).map((f) => f.place),
		[1, 1, null]
	);
	assert.equal(original.field[2]?.present, false);
	assert.equal(original.field[0]?.ranks[0], 1);
	assert.deepEqual(original.rankingSources, ['fie']);
	assert.equal(original.byNation, true);
	assert.equal(original.category, 'Senior');
	assert.equal(original.regulations.edition, '1');
	assert.equal('dob' in original.field[0]!, false);
});

test('a frozen pool policy decides a bye after a conflicting live format edit', () => {
	const { desk, pool } = exemptionPools('fie_world_cup', 5);
	const before = desk.read();
	const rules = competitionRegulations(before, event);
	assert.equal(rules.bypassTie, 'barrage');
	const basis = drawBasis(before, event, 'Senior', fencers(before, event), [], []);
	desk.write(keys.pools(event, 1), { ...get(before, 'pools', event, 1), basis });
	desk.write(...formatWrite(event, plan(before, event)));
	assert.equal(competitionRegulations(desk.read(), event).bypassTie, 'lot');
	assert.equal(pool().barrage?.spots, 1);
});

function finish(desk: Log, out?: 'excluded' | 'withdrew') {
	for (let i = 0; i < 10; i++) {
		const table = tableau(desk.read(), event)!;
		if (table.finished) return table;
		const b = table.ready[0]!;
		const status = b.key === '2/1' ? out : undefined;
		const top = b.top!.fencer.id < b.bottom!.fencer.id;
		desk.write(
			...tableScore(
				event,
				table.id,
				b.key,
				[b.top!.fencer.id, b.bottom!.fencer.id],
				status ? null : top ? [15, 2] : [2, 15],
				top ? 'top' : 'bottom',
				status
			)
		);
	}
	throw new Error('incomplete');
}
test('t.149.2: post-event exclusion separates bronze by pool order and changes XML without rewriting a result', () => {
	const desk = draw();
	const table = finish(desk);
	const [winner, second, ...thirds] = table.places.map((row) => row.fencer.id);
	assert.deepEqual(thirds, ['c', 'd']);
	const decision = {
		basis: table.review!.basis,
		excluded: [winner!],
		points: [second!, ...thirds]
	};
	const entry = desk.write(...put('classification', event, table.id, decision));
	const results = standings(desk.read(), event)!;
	assert.deepEqual(
		results.places.map((row) => [row.fencer.id, row.place]),
		[
			[second, 1],
			['c', 2],
			['d', 3]
		]
	);
	assert.equal(results.unplaced[0]?.fencer.id, winner);
	const after = tableau(desk.read(), event)!;
	assert.deepEqual(after.tables, table.tables);
	const xml = fieXml(
		{
			competition: { name: 'Open', venue: 'West', starts: '2027-01-16' },
			event: { id: event, weapon: 'epee', gender: 'women', category: 'Senior' }
		},
		[],
		after,
		results,
		stages(desk.read(), event)
	);
	assert.match(xml, /Statut="E"/);
	assert.match(xml, /RangFinal="2"/);
	desk.write(entry.key, { ...decision, basis: 'stale' });
	assert.equal(standings(desk.read(), event)?.final, false);
	desk.write(entry.key, null);
	assert.deepEqual(tableau(desk.read(), event)?.places, table.places);
});
test('o.79, t.150: a withdrawal keeps its place, an exclusion requires evidence under a points policy', () => {
	for (const out of ['withdrew', 'excluded'] as const) {
		const desk = draw();
		desk.write(
			...formatWrite(event, plan(desk.read(), event), { ...LOCAL_RULES, exclusionPolicy: 'points' })
		);
		const basis = drawBasis(desk.read(), event, 'Senior', fencers(desk.read(), event), [], []);
		desk.write(keys.tableau(event), { ...get(desk.read(), 'tableau', event, 1), basis });
		const final = finish(desk, out);
		assert.equal(final.review?.pending, out === 'excluded');
		if (out === 'withdrew') assert.equal(final.places[1]?.note, 'Did not finish');
		else {
			assert.equal(standings(desk.read(), event)?.final, false);
			desk.write(
				...put('classification', event, final.id, {
					basis: final.review!.basis,
					excluded: [],
					points: []
				})
			);
			assert.equal(standings(desk.read(), event)?.final, true);
			assert.deepEqual(
				standings(desk.read(), event)?.places.map((row) => row.place),
				[1, 3, 3]
			);
		}
	}
});
test('t.149.2: no points, no promotion. Equal pre-draw ranks require a recorded ruling', () => {
	const rows = [1, 2, 3, 3, 5].map((place, i) => ({ place, fencer: { id: String(i) }, note: '' }));
	const removed = new Set(['1']);
	const { review } = classification(rows, removed, new Map(), true);
	const decision = { basis: review.basis, points: ['2', '3'], excluded: [] };
	assert.equal(classification(rows, removed, new Map(), true, decision).review.pending, true);
	const outcome = classification(rows, removed, new Map(), true, { ...decision, bronze: '3' });
	assert.deepEqual(
		outcome.places.map((r) => [r.fencer.id, r.place]),
		[
			['0', 1],
			['3', 2],
			['2', 3],
			['4', 5]
		]
	);
});
test('o.82.4.b: the same no-pools tableau can rank by pre-lot place or drawn seed', () => {
	for (const order of ['preLot', 'draw'] as const) {
		const desk = new Log('draw');
		const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
		desk.write(
			...formatWrite(event, [{ kind: 'de', hits: 15, third: false }], {
				...LOCAL_RULES,
				eliminationOrder: order
			})
		);
		for (const [i, id] of ids.entries()) {
			desk.write(keys.fencer(event, id), {
				family: id,
				given: '',
				nation: '',
				club: '',
				rank: i >= 4 ? 5 : i + 1
			});
			desk.write(keys.present(event, id), true);
		}
		const basis = drawBasis(desk.read(), event, 'Open', fencers(desk.read(), event), [], []);
		desk.write(keys.tableau(event), { id: 'draw', seeds: ids, pools: '', basis });
		for (const id of ids)
			desk.write(keys.fencer(event, id), {
				family: id,
				given: '',
				nation: '',
				club: '',
				rank: ids.indexOf(id) + 1
			});
		const results = finish(desk);
		const block = results.places.slice(4).map((row) => row.place);
		assert.deepEqual(block, order === 'draw' ? [5, 6, 7, 8] : [5, 5, 5, 5]);
	}
});
test('committee ruling applies only to the unresolved group and its exact scores', () => {
	const { desk, pool } = exemptionPools('fie_grand_prix', 5);
	const pending = pool().barrage!;
	const ids = pending.fencers.map((f) => f.id);
	for (const { right, left } of pending.bouts) {
		const win = (ids.indexOf(left.id) - ids.indexOf(right.id) + 5) % 5 <= 2;
		desk.write(
			...score(
				event,
				pending.draw,
				right.id,
				left.id,
				win ? [5, 1] : [1, 5],
				win ? 'right' : 'left'
			)
		);
	}
	const ruling = pool().barrage!.ruling!;
	assert.equal(ruling.spots, 1);
	const choice = { basis: ruling.basis, selected: ['invalid'], reason: 'Committee decision' };
	desk.write(...put('ruling', event, pending.draw, choice));
	assert.equal(pool().barrage!.complete, false);
	desk.write(...put('ruling', event, pending.draw, { ...choice, selected: [ids[4]!] }));
	assert.equal(pool().barrage!.resolvedRanking[15]?.id, ids[4]);
	assert.equal(pool().barrage!.complete, true);
	const b = pending.bouts[0]!;
	desk.write(b.key, null);
	assert.equal(pool().barrage!.complete, false);
});

test('a missing points award cannot create an accidental tie', () => {
	const rows = [1, 2, 3].map((place) => ({ place, fencer: { id: String(place) }, note: '' }));
	const removed = new Set(['1']);
	const { review } = classification(rows, removed, new Map(), true);
	const result = classification(rows, removed, new Map(), true, {
		basis: review.basis,
		excluded: [],
		points: ['3']
	});
	assert.ok(result.review.pending && result.review.conflict);
	assert.deepEqual(
		result.places.map((row) => row.place),
		[2, 3]
	);
});

test('t.165–169: escalate only the same fencer and bout, independently of P-cards and appeals', () => {
	const card: Card = {
		at: 'Final',
		by: 'DT',
		fencer: 'a',
		boutId: 'x',
		offence: '3',
		colour: 'red'
	};
	const ask = (prior: Card[], offence: Card['offence']) =>
		suggestedCard(prior, card.fencer, 'x', offence);
	assert.equal(ask([], '1'), 'yellow');
	assert.equal(ask([{ ...card, offence: '1', colour: 'yellow' }], '1'), 'red');
	assert.equal(ask([{ ...card, offence: '2' }], '1'), 'red');
	assert.equal(ask([card], '1'), 'red');
	assert.equal(ask([card], '2'), 'red');
	assert.equal(ask([card], '3'), 'black');
	assert.equal(ask([], '4'), 'black');
	assert.equal(suggestedCard([card], 'a', 'x', '3', []), undefined);
	assert.equal(
		suggestedCard([card], 'a', 'x', '3', [{ offence: '3', first: 'yellow', repeat: 'red' }]),
		'red'
	);
	assert.equal(ask([card], '119a'), 'yellow');
	assert.equal(ask([], '119b'), 'red');
	assert.equal(ask([], undefined), undefined);
	const others: Card[] = [
		{ ...card, offence: '2' },
		{ ...card, boutId: 'y' },
		{ ...card, fencer: 'b' },
		{ ...card, colour: 'p-red' },
		{ ...card, appeal: 'overturned' },
		{ at: 'Final', by: 'DT', fencer: 'a', colour: 'red' }
	];
	assert.equal(ask(others, '3'), 'red');
	// A card noted without its bout is no evidence for this one.
	assert.equal(ask(others.slice(1), '1'), 'yellow');
	// t.162.2 and t.170 (December 2026): after a red for whatever reason, another red.
	assert.equal(
		ask([{ at: 'Final', by: 'DT', fencer: 'a', boutId: 'x', colour: 'red' }], '1'),
		'red'
	);
	assert.equal(ask([{ ...card, offence: '119b' }], '1'), 'red');
});
test('t.168: a warning off the piste lasts the whole competition, then a black', () => {
	const coach: Card = {
		at: 'Pool 1, bout 3',
		by: 'DT',
		fencer: OFF_PISTE,
		person: 'Pat  Coach',
		colour: 'yellow',
		offence: '3',
		offPiste: true
	};
	const again = { fencer: OFF_PISTE, person: ' pat coach' };
	assert.equal(offPisteCard([], again), 'yellow');
	assert.equal(offPisteCard([coach], again), 'black');
	assert.equal(offPisteCard([coach], { ...again, person: 'Jo Coach' }), 'yellow');
	assert.equal(offPisteCard([{ ...coach, appeal: 'overturned' }], again), 'yellow');
	assert.equal(offPisteCard([{ ...coach, appeal: 'pending' }], again), 'black');
	// A fencer's cards on the piste and off it are counted apart.
	const off: Card = {
		at: '',
		by: 'DT',
		fencer: 'a',
		colour: 'yellow',
		offence: '3',
		offPiste: true
	};
	assert.equal(offPisteCard([off], { fencer: 'a' }), 'black');
	assert.equal(offPisteCard([{ ...off, offPiste: false }], { fencer: 'a' }), 'yellow');
	assert.equal(suggestedCard([{ ...off, boutId: 'x' }], 'a', 'x', '3'), 'red');
	assert.equal(offPisteCard([{ ...off, member: 'm1' }], { fencer: 'a', member: 'm2' }), 'yellow');

	const desk = draw();
	desk.write(...put('card', event, 'c1', coach));
	const [kept] = cards(desk.read(), event);
	assert.equal(kept?.name, 'Pat  Coach');
	const report = dtAuditReport({
		competitionName: 'Open',
		eventTitle: 'Senior',
		stages: stages(desk.read(), event),
		results: standings(desk.read(), event)!,
		cards: cards(desk.read(), event)
	});
	assert.match(report, /Pat\s+Coach \| Pool 1, bout 3/);
	assert.match(report, /Offence group: 3 · off the piste \(t\.168\)/);
});
const askTeam = (prior: Card[], member?: string, bout = 'x', offence: Card['offence'] = '1') =>
	suggestedCard(prior, 'team', bout, offence, undefined, member);
test('t.132.2, t.170: a warning to the whole team counts against each member for that match', () => {
	const team: Card = {
		at: 'Final',
		by: 'DT',
		fencer: 'team',
		boutId: 'x',
		offence: '1',
		colour: 'yellow'
	};
	const own: Card = { ...team, member: 'm1' };
	assert.equal(askTeam([team], 'm1'), 'red');
	assert.equal(askTeam([team], 'm2'), 'red');
	assert.equal(askTeam([team]), 'red');
	assert.equal(askTeam([team], 'm1', 'y'), 'yellow');
	// One member's own card is theirs alone.
	assert.equal(askTeam([own], 'm1'), 'red');
	assert.equal(askTeam([own], 'm2'), 'yellow');
	assert.equal(askTeam([own]), 'yellow');
	assert.equal(askTeam([{ ...own, offence: '3', colour: 'red' }], 'm2', 'x', '3'), 'red');
	assert.equal(askTeam([{ ...own, offence: '3', colour: 'red' }], 'm1', 'x', '3'), 'black');
});
test('t.169.2: retain decisions in the log and calculate a deadline from an explicit issue date only', () => {
	const desk = draw();
	const card: Card = {
		at: 'Final',
		by: 'DT',
		fencer: 'a',
		boutId: 'd',
		offence: '4',
		colour: 'black',
		issued: '2028-02-20',
		reported: '2028-02-27',
		appeal: 'upheld'
	};
	desk.write(...put('card', event, 'c1', card));
	const [saved] = cards(desk.read(), event);
	assert.ok(saved);
	assert.equal(saved.appeal, 'upheld');
	assert.equal(saved.offence, '4');
	assert.equal(saved.reported, '2028-02-27');
	assert.equal(reportDue(saved, 10), '2028-03-01');
	assert.equal(reportDue({ ...card, issued: '2027-02-29' }, 10), undefined);
	assert.equal(reportDue({ ...card, colour: 'p-black' }, 10), undefined);
	assert.equal(reportDue(card, undefined), undefined);
	assert.equal(reportDue({ at: '', by: '', fencer: 'a', colour: 'black' }, 10), undefined);
});
test('t.124: the pool option follows the draw even if the current format differs', () => {
	for (const id of ['fie_world_cup', 'fie_grand_prix'] as const) {
		const preset = FORMAT_PRESETS.find((p) => p.id === id);
		assert.equal(preset?.regulations?.edition, '2026-12');
		assert.equal(preset?.regulations?.poolPCards, true);
	}
	const desk = draw();
	const enabled = () => pools(desk.read(), event)?.pools[0]?.bouts[0]?.poolPCards;
	assert.equal(enabled(), true);
	const list = plan(desk.read(), event);
	desk.write(...formatWrite(event, list, { ...LOCAL_RULES, poolPCards: false }));
	const state = desk.read();
	const basis = drawBasis(state, event, 'Open', fencers(state, event), [], []);
	desk.write(keys.pools(event), { ...get(state, 'pools', event, 1), basis });
	desk.write(...formatWrite(event, list, LOCAL_RULES));
	assert.equal(enabled(), false);
});

test('a preliminary DE exclusion leaves a vacancy until the final points review', () => {
	const desk = new Log('desk');
	const ids = [...'abcdefgh'];
	for (const [index, id] of ids.entries()) {
		desk.write(keys.fencer(event, id), {
			given: id,
			family: 'Test',
			nation: '',
			club: '',
			rank: index + 1
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(
		...formatWrite(
			event,
			[
				{ kind: 'de', third: false, hits: 15, to: 4 },
				{ kind: 'de', third: false, hits: 15 }
			],
			{ ...LOCAL_RULES, exclusionPolicy: 'points' }
		)
	);
	const basis = drawBasis(desk.read(), event, 'Senior', fencers(desk.read(), event), [], []);
	desk.write(keys.tableau(event, 1), { id: 'pre', seeds: ids, pools: '', basis, to: 4 });
	for (const bout of tableau(desk.read(), event, 1)!.ready) {
		const pair: [string, string] = [bout.top!.fencer.id, bout.bottom!.fencer.id];
		const top = pair[0] < pair[1];
		const out = pair.includes('e') ? 'excluded' : undefined;
		desk.write(
			...tableScore(
				event,
				'pre',
				bout.key,
				pair,
				out ? null : top ? [15, 1] : [1, 15],
				top ? 'top' : 'bottom',
				out
			)
		);
	}
	desk.write(keys.tableau(event, 2), {
		id: 'final',
		seeds: ids.slice(0, 4),
		pools: 'pre',
		basis
	});
	for (let i = 0; i < 3; i++) {
		const bout = tableau(desk.read(), event, 2)!.ready[0]!;
		const pair: [string, string] = [bout.top!.fencer.id, bout.bottom!.fencer.id];
		desk.write(...tableScore(event, 'final', bout.key, pair, [15, 1], 'top'));
	}
	const review = tableau(desk.read(), event, 2)!.review!;
	assert.deepEqual(review.removed, ['e']);
	assert.ok(review.pending);
	const results = () => standings(desk.read(), event)!;
	const tail = () =>
		results()
			.places.slice(-3)
			.map((row) => row.place);
	assert.equal(results().final, false);
	assert.deepEqual(tail(), [6, 7, 8]);
	for (const points of [[], ['f', 'g', 'h']]) {
		desk.write(
			...put('classification', event, 'final', { basis: review.basis, excluded: [], points })
		);
		assert.equal(results().final, true);
		assert.deepEqual(
			results().unplaced.map((row) => row.fencer.id),
			['e']
		);
		assert.deepEqual(tail(), points.length ? [5, 6, 7] : [6, 7, 8]);
	}
});

const identify = (fencer: { id: string }) => fencer.id;

test('live winner follows the reviewed first place, including a vacancy', () => {
	const desk = draw();
	const table = finish(desk);
	const stored = { name: 'Original winner', nation: 'GBR' };
	assert.deepEqual(liveWinner(null, stored, identify), stored);
	const winner = () => liveWinner(standings(desk.read(), event), stored, identify);
	assert.equal(winner()?.name, 'a');
	const ruling = { basis: table.review!.basis, excluded: ['a'], points: [] };
	desk.write(...put('classification', event, table.id, ruling));
	assert.equal(standings(desk.read(), event)?.places[0]?.place, 2);
	assert.equal(winner(), undefined);
	desk.write(...put('classification', event, table.id, { ...ruling, points: ['b'] }));
	assert.equal(winner()?.name, 'b');
});

test('a revised points award removes the unused bronze ruling from the official audit', () => {
	const desk = draw();
	for (const id of 'abcd')
		desk.write(keys.fencer(event, id), {
			given: id,
			family: 'Test',
			nation: '',
			club: '',
			rank: 1
		});
	desk.write(
		...formatWrite(event, [{ kind: 'de', third: false, hits: 15 }], {
			...LOCAL_RULES,
			eliminationOrder: 'preLot',
			exclusionPolicy: 'points'
		})
	);
	const basis = drawBasis(desk.read(), event, 'Senior', fencers(desk.read(), event), [], []);
	desk.write(keys.tableau(event), { id: 'de', seeds: [...'abcd'], pools: '', basis });
	const table = finish(desk);
	const decision = { basis: table.review!.basis, excluded: ['b'], points: ['c', 'd'], bronze: 'd' };
	const report = () =>
		dtAuditReport({
			competitionName: 'Open',
			eventTitle: 'Senior',
			stages: stages(desk.read(), event),
			results: standings(desk.read(), event)!
		});
	desk.write(...put('classification', event, table.id, decision));
	assert.match(report(), /Higher ranked third: D TEST/);
	desk.write(...put('classification', event, table.id, { ...decision, points: ['c'] }));
	assert.equal(tableau(desk.read(), event)!.review!.decision?.bronze, undefined);
	assert.match(report(), /2\. C TEST/);
	assert.doesNotMatch(report(), /Higher ranked third/);
});
