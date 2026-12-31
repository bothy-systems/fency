import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	FORMAT_PRESETS,
	arrange,
	canMoveRound,
	clubKey,
	compareRank,
	cutAfter,
	cutLine,
	separateByNation,
	deriveFromStage,
	detectColumns,
	drawFieBands,
	drawOrder,
	entriesFromTable,
	exemptCount,
	format,
	initialSeeds,
	insertRoundAt,
	inspectEntries,
	LOCAL_RULES,
	matchingPreset,
	moveRound,
	plan,
	preSeeds,
	put,
	runnable,
	conflicts,
	explain,
	fencers,
	fileCompetition,
	keys,
	names as twoNames,
	mergeEntries,
	updatedEntry,
	mirrored,
	parseEntries,
	pools,
	score,
	seed,
	seedTableau,
	sourceStatus,
	stageCandidates,
	stages,
	stageSeeds,
	standings,
	tableau,
	tableauBouts,
	tableauRounds,
	tableScore,
	targets,
	unread,
	written
} from './competition.ts';
import { fieXml } from './export.ts';
import { differences, rankingFor, rankingOf, type BfLine } from './bf.ts';
import { meant, slug } from './events.ts';
import { Log } from './log.ts';

const event = 'e1';
const who = (fencer: { given: string; family: string }) => `${fencer.given} ${fencer.family}`;
const sync = (a: Log, b: Log) => {
	a.merge(b.entries);
	b.merge(a.entries);
};
const enter = (log: Log, id: string, name: string, club = '', rank: number | null = null) =>
	log.write(keys.fencer(event, id), { name, club, rank });

test('pasted lines become fencers, with or without a club and a ranking', () => {
	assert.deepEqual(
		parseEntries('Name,Club,Rank\nAda Okafor, Salle Paul, 3\nBo Lindqvist\n\nCy Harris\tBath\t'),
		[
			{ given: 'Ada', family: 'Okafor', club: 'Salle Paul', nation: '', licence: '', rank: 3 },
			{ given: 'Bo', family: 'Lindqvist', club: '', nation: '', licence: '', rank: null },
			{ given: 'Cy', family: 'Harris', club: 'Bath', nation: '', licence: '', rank: null }
		]
	);
	// A first line naming the columns says what they are, in any order.
	assert.deepEqual(
		parseEntries('Surname\tFirst name\tLicense\tCountry\tRanking\nde la Cruz\tMaria\t1234\tesp\t7'),
		[{ given: 'Maria', family: 'de la Cruz', club: '', nation: 'ESP', licence: '1234', rank: 7 }]
	);
	// The columns as a federation's spreadsheet heads them: the word anywhere in the name.
	const headed =
		'Surname,Forename,Club Name,BF Licence,Country,BF Rank,DOB,Notes\nOkafor,Ada,Salle Paul,104233,gbr,3,14/05/2001,Paid';
	assert.deepEqual(parseEntries(headed), [
		{
			given: 'Ada',
			family: 'Okafor',
			club: 'Salle Paul',
			nation: 'GBR',
			licence: '104233',
			dob: '14/05/2001',
			rank: 3
		}
	]);
	// Sport:80's BFA and DOB headers are recognised too.
	assert.deepEqual(parseEntries('BFA,First Name,Last Name,DOB\n104233,Ada,Okafor,14/05/2001'), [
		{
			given: 'Ada',
			family: 'Okafor',
			club: '',
			nation: '',
			licence: '104233',
			dob: '14/05/2001',
			rank: null
		}
	]);
	// And one that isn't kept anywhere is named, so the page can say so.
	assert.deepEqual(unread(headed), ['Notes']);
	assert.deepEqual(unread('Ada Okafor, Salle Paul, 3'), []);
	// With no column names, capitals are the family name; otherwise the last word is.
	assert.deepEqual(twoNames('DE LA CRUZ Maria Jose'), {
		given: 'Maria Jose',
		family: 'DE LA CRUZ'
	});
	assert.deepEqual(twoNames('Bo'), { given: '', family: 'Bo' });
});

test('ranked fencers are seeded by ranking, and the rest by lot', () => {
	const present = ['c', 'a', 'x', 'y'].map((id) => ({
		id,
		name: id,
		club: '',
		present: true,
		rank: { a: 1, c: 3 }[id] ?? null
	}));
	const lots = [0.9, 0.9, 0.7, 0.2];
	assert.deepEqual(
		seed(present, () => lots.shift()!),
		['a', 'c', 'y', 'x']
	);
});

test('a second ranking seeds those the first leaves unranked, ahead of the lot', () => {
	// BF's ranking first; the Irish ranking only for those BF doesn't rank.
	const present = [
		{ id: 'lot', rank: null },
		{ id: 'irish2', rank: null, second: 2 },
		{ id: 'bf2', rank: 2, second: 1 },
		{ id: 'irish1', rank: null, second: 1 },
		{ id: 'bf1', rank: 1, second: 9 }
	];
	assert.deepEqual(
		seed(present, () => 0.5),
		['bf1', 'bf2', 'irish1', 'irish2', 'lot']
	);
	// Pasted with two columns of rankings, the second is the second ranking.
	assert.deepEqual(parseEntries('Name,BF Rank,Irish Rank\nAda Okafor,,4\nBo Berg,3,'), [
		{ given: 'Ada', family: 'Okafor', club: '', nation: '', licence: '', rank: null, second: 4 },
		{ given: 'Bo', family: 'Berg', club: '', nation: '', licence: '', rank: 3 }
	]);
	assert.deepEqual(parseEntries('Name,Second ranking,Rank\nAda Okafor,4,1')[0]?.second, 4);
});

test('later rankings break ties in the ones before, as well as ranking the unranked', () => {
	const present = [
		{ id: 'lot', rank: null },
		{ id: 'tied-b', rank: 3, second: 8 },
		{ id: 'tied-a', rank: 3, second: 2 },
		{ id: 'third', rank: null, third: 1 },
		{ id: 'second', rank: null, second: 40 }
	];
	assert.deepEqual(
		seed(present, () => 0.5),
		['tied-a', 'tied-b', 'second', 'third', 'lot']
	);
	assert.deepEqual(parseEntries('Name,BF Rank,FIE Rank,ELO Rank\nAda Okafor,,4,2')[0], {
		given: 'Ada',
		family: 'Okafor',
		club: '',
		nation: '',
		licence: '',
		rank: null,
		second: 4,
		third: 2
	});
});

test('two laptops enter and check in fencers apart, and draw the same pools', () => {
	const desk = new Log('desk');
	const door = new Log('door');
	const clubs = [
		'SAL',
		'BAT',
		'CAM',
		'CAM',
		'SAL',
		'HAV',
		'EDN',
		'BAT',
		'LEI',
		'HAV',
		'EDN',
		'CAM'
	];
	clubs.forEach((club, i) =>
		enter(i % 2 ? desk : door, `f${i + 1}`, `Fencer ${String(i + 1).padStart(2, '0')}`, club, i + 1)
	);
	sync(desk, door);
	for (const fencer of fencers(door.read(), event))
		door.write(keys.present(event, fencer.id), true);
	sync(desk, door);

	const present = fencers(desk.read(), event).filter((fencer) => fencer.present);
	assert.equal(present.length, 12);
	desk.write(keys.pools(event), { sizes: [4, 4, 4], order: seed(present) });
	sync(desk, door);

	const drawn = pools(door.read(), event)!;
	assert.deepEqual(drawn, pools(desk.read(), event));
	// Worked 12-fencer, 3-pool club-separation example (FIE o.68).
	assert.deepEqual(
		drawn.pools.map((pool) => pool.fencers.map((fencer) => fencer.seed).toSorted((a, b) => a - b)),
		[
			[1, 6, 7, 12],
			[2, 4, 9, 11],
			[3, 5, 8, 10]
		]
	);
	assert.deepEqual(
		drawn.moves.map((move) => move.fencer.seed),
		[4, 5, 8, 9]
	);
	assert.equal(drawn.pools[0]!.bouts.length, 6);
});

test('a fencer removed after the draw makes it stale, and one renamed apart shows as a clash to settle', () => {
	const desk = new Log('desk');
	const door = new Log('door');
	for (const id of ['a', 'b', 'c']) enter(desk, id, id.toUpperCase());
	for (const id of ['a', 'b', 'c']) desk.write(keys.present(event, id), true);
	desk.write(keys.pools(event), { sizes: [3], order: ['a', 'b', 'c'] });
	assert.equal(pools(desk.read(), event)!.pools[0]!.fencers.length, 3);
	sync(desk, door);

	enter(desk, 'a', 'Ada');
	enter(door, 'a', 'Adah');
	sync(desk, door);
	assert.deepEqual(
		conflicts(desk.read(), event).map(([key]) => key),
		[keys.fencer(event, 'a')]
	);

	desk.write(keys.fencer(event, 'c'), null);
	assert.equal(pools(desk.read(), event), null);
	assert.equal(fencers(desk.read(), event).length, 2);
});

test('scores typed on two laptops fill the pool sheet and rank the pool', () => {
	const desk = new Log('desk');
	const piste = new Log('piste');
	// The pool on the landing page: Okafor, Lindqvist, Harris and Moreau.
	for (const [id, name] of [
		['o', 'Okafor'],
		['l', 'Lindqvist'],
		['h', 'Harris'],
		['m', 'Moreau']
	] as const) {
		enter(desk, id, name);
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.pools(event), { id: 'd1', sizes: [4], order: ['o', 'l', 'h', 'm'] });
	sync(desk, piste);

	const typed: [string, string, [number, number], 'right' | 'left'][] = [
		['o', 'l', [5, 2], 'right'],
		['o', 'h', [5, 4], 'right'],
		['m', 'o', [5, 3], 'right'],
		['l', 'h', [5, 1], 'right'],
		['m', 'l', [3, 5], 'left'],
		['h', 'm', [2, 5], 'left']
	];
	typed.forEach(([right, left, hits, winner], i) =>
		(i % 2 ? desk : piste).write(...score(event, 'd1', right, left, hits, winner))
	);
	sync(desk, piste);

	const drawn = pools(desk.read(), event)!;
	assert.deepEqual(drawn, pools(piste.read(), event));
	assert.deepEqual([drawn.fenced, drawn.bouts], [6, 6]);
	// Lindqvist and Moreau are level on victories and indicator: Moreau scored more.
	assert.deepEqual(
		drawn.ranking.map((line) => [
			line.fencer.name,
			line.victories,
			line.indicator,
			line.scored,
			line.place
		]),
		[
			['Moreau', 2, 3, 13, 1],
			['Lindqvist', 2, 3, 12, 2],
			['Okafor', 2, 2, 13, 3],
			['Harris', 0, -8, 7, 4]
		]
	);
	// However the sheet seats them, a bout reads from its own right and left.
	const bout = drawn.pools[0]!.bouts.find(
		(b) => [b.right.id, b.left.id].toSorted().join() === 'm,o'
	)!;
	const moreau = bout.right.id === 'm' ? 0 : 1;
	assert.equal(bout.result!.hits[moreau], 5);
	assert.equal(bout.result!.winner, moreau === 0 ? 'right' : 'left');

	// Harris withdraws: his bouts count for nobody, and he's listed with no place. Put back, they count again.
	piste.write(keys.out(event, 'd1', 'h'), 'withdrew');
	sync(desk, piste);
	const without = pools(desk.read(), event)!;
	assert.deepEqual([without.fenced, without.bouts], [3, 3]);
	assert.deepEqual(
		without.ranking.map((line) => [
			line.fencer.name,
			`${line.victories}/${line.bouts}`,
			line.indicator
		]),
		[
			['Okafor', '1/2', 1],
			['Moreau', '1/2', 0],
			['Lindqvist', '1/2', -1]
		]
	);
	assert.deepEqual(
		without.out.map((gone) => [gone.fencer.name, gone.status, gone.started]),
		[['Harris', 'withdrew', true]]
	);
	assert.equal(without.pools[0]!.bouts.filter((b) => b.annulled).length, 3);
	desk.write(keys.out(event, 'd1', 'h'), null);
	assert.equal(pools(desk.read(), event)!.fenced, 6);

	// A score cleared, and one from an earlier draw, count for nothing.
	desk.write(bout.key, null);
	assert.equal(pools(desk.read(), event)!.fenced, 5);
	desk.write(keys.pools(event), { id: 'd2', sizes: [4], order: ['o', 'l', 'h', 'm'] });
	assert.equal(pools(desk.read(), event)!.fenced, 0);
});

test('a fencer is moved to another pool by hand, with a reason, and can be put back', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
	for (const id of ids) {
		enter(desk, id, id.toUpperCase());
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.pools(event), { id: 'd1', sizes: [4, 4], order: ids });
	const where = () =>
		pools(desk.read(), event)!.pools.map((pool) =>
			pool.fencers.map((fencer) => fencer.id).toSorted()
		);
	const [first, second] = where();
	const mover = first![0]!;

	desk.write(keys.move(event, 'd1', mover), { pool: 1, reason: 'Shares a coach with B' });
	assert.deepEqual(where(), [first!.slice(1), [...second!, mover].toSorted()]);
	const drawn = pools(desk.read(), event)!;
	assert.deepEqual(
		drawn.byHand.map(({ fencer, from, to, reason }) => [fencer.id, from, to, reason]),
		[[mover, 0, 1, 'Shares a coach with B']]
	);
	// Five fencers now fence ten bouts in that pool, and three fence three in the other.
	assert.deepEqual(
		drawn.pools.map((pool) => pool.bouts.length),
		[3, 10]
	);

	// A second move would leave the first pool with two: it isn't made.
	desk.write(keys.move(event, 'd1', first![1]!), { pool: 1, reason: 'Late' });
	assert.equal(pools(desk.read(), event)!.byHand.length, 1);

	desk.write(keys.move(event, 'd1', mover), null);
	desk.write(keys.move(event, 'd1', first![1]!), null);
	assert.deepEqual(where(), [first, second]);

	// In pools of three nobody can be spared, but two can change places: a swap is both moves.
	const small = new Log('small');
	const six = ['a', 'b', 'c', 'd', 'e', 'f'];
	for (const id of six) {
		enter(small, id, id.toUpperCase(), id === 'a' || id === 'b' ? 'Salle Paul' : '');
		small.write(keys.present(event, id), true);
	}
	small.write(keys.pools(event), { id: 'd1', sizes: [3, 3], order: six });
	const before = pools(small.read(), event)!;
	const at = (id: string, round = pools(small.read(), event)!) =>
		round.pools.findIndex((pool) => pool.fencers.some((fencer) => fencer.id === id));
	// The draw parted the clubmates. One move alone isn't made; with its other half, both are.
	assert.notEqual(at('a', before), at('b', before));
	const partner = before.pools[at('a', before)]!.fencers.find((fencer) => fencer.id !== 'a')!.id;
	small.write(keys.move(event, 'd1', 'b'), { pool: at('a', before), reason: 'Sharing kit' });
	assert.equal(pools(small.read(), event)!.byHand.length, 0);
	small.write(keys.move(event, 'd1', partner), { pool: at('b', before), reason: 'Sharing kit' });
	const swapped = pools(small.read(), event)!;
	assert.equal(swapped.byHand.length, 2);
	assert.equal(at('a', swapped), at('b', swapped));
	// And the pool now has both clubmates, which the page says.
	assert.deepEqual(
		swapped.clashes.map((clash) => [clash.pool, clash.value, clash.ids.toSorted(), clash.byHand]),
		[[at('a', swapped), 'Salle Paul', ['a', 'b'], true]]
	);
});

test('entries come from the FIE’s XML, and from a CSV file with quoted cells', () => {
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<CompetitionIndividuelle Arme="E" Sexe="F">
	<Tireurs>
		<Tireur ID="12" Nom="OKAFOR" Prenom="Ada" Nation="gbr" Club="Salle Paul &amp; Co" Licence="104233" Classement="3"/>
		<Tireur ID="13" Nom="D&apos;ARCY" Prenom="Zo&#233;" Sexe="F"></Tireur>
		<Tireur ID="14"	Nom ="BERG"	Prenom ="Bo"	Club="PARIS\u00a0USM"	Ranking="1010"/>
	</Tireurs>
	<Phases><TourDePoules><Tireur REF="12" RangInitial="1"/></TourDePoules></Phases>
</CompetitionIndividuelle>`;
	const listed = parseEntries(xml);
	assert.deepEqual(listed, [
		{
			given: 'Ada',
			family: 'OKAFOR',
			club: 'Salle Paul & Co',
			nation: 'GBR',
			licence: '104233',
			rank: 3
		},
		{
			given: 'Zoé',
			family: "D'ARCY",
			club: '',
			nation: '',
			licence: '',
			rank: null,
			gender: 'women'
		},
		// As other software writes it: tabs, a space before the =, Ranking, and a space that doesn't break.
		{ given: 'Bo', family: 'BERG', club: 'PARIS USM', nation: '', licence: '', rank: 1010 }
	]);
	assert.deepEqual(
		parseEntries('Name,Club,Ranking\r\n"Bo ""Bolt"" Berg","Salle Paul, Cambridge",2\r\n'),
		[
			{
				given: 'Bo "Bolt"',
				family: 'Berg',
				club: 'Salle Paul, Cambridge',
				nation: '',
				licence: '',
				rank: 2
			}
		]
	);

	assert.deepEqual(fileCompetition(xml), { weapon: 'epee', gender: 'women' });
	assert.deepEqual(fileCompetition('<BaseCompetitionIndividuelle Arme ="S" Sexe="H">'), {
		weapon: 'sabre',
		gender: 'men'
	});
	// Brought in again: the one who's new is added once, a changed club is taken, the rest are the same.
	const entered = listed.map((fencer, index) => ({
		...fencer,
		id: `f${index}`,
		name: '',
		present: true
	}));
	const more = { ...listed[1]!, given: 'Yas', licence: '9' };
	const moved = { ...listed[0]!, club: 'Moved', rank: 1 };
	assert.deepEqual(mergeEntries(entered, [moved, listed[1]!, more, more], false), {
		added: [more],
		changed: [['f0', moved]],
		doubtful: [],
		same: [who(listed[1]!), who(more)]
	});
	// With the pools drawn their club and ranking stay, so there's nothing to change.
	assert.deepEqual(mergeEntries(entered, [moved], true), {
		added: [],
		changed: [],
		doubtful: [],
		same: [who(moved)]
	});
	// The same names with another club and no licence to tell by: not added, and not assumed the
	// same, but asked about. Taken as the same, what the list leaves empty stays.
	const again = { ...listed[1]!, club: 'Ely FC', nation: '' };
	const { added, doubtful } = mergeEntries(entered, [again], false);
	assert.deepEqual(added, []);
	assert.deepEqual(
		doubtful.map(({ id, merged }) => [id, merged.club, merged.given]),
		[['f1', 'Ely FC', 'Zoé']]
	);
});

test('two rounds of pools: the second is seeded from the first, and ranks on both', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
	for (const id of ids) {
		enter(desk, id, id.toUpperCase());
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.format(event), { pools: 2 });
	assert.deepEqual(format(desk.read(), event), { pools: 2, de: true });
	desk.write(keys.pools(event), { id: 'd1', sizes: [6], order: ids });
	// Each beats everyone after them, by less the further down: a strict ranking, a to f.
	const fence = (draw: string, order: string[]) =>
		order.forEach((winner, i) =>
			order
				.slice(i + 1)
				.forEach((loser) => desk.write(...score(event, draw, winner, loser, [5, i], 'right')))
		);
	fence('d1', ids);
	const first = pools(desk.read(), event)!;
	assert.equal(pools(desk.read(), event, 2), null);

	// Four go through; e and f are cut. In round two the order turns over: d beats everyone.
	const through = seedTableau(first.ranking, 4);
	assert.deepEqual(through, ['a', 'b', 'c', 'd']);
	desk.write(keys.pools(event, 2), { id: 'd2', sizes: [4], order: through, after: 'd1' });
	fence('d2', ['d', 'c', 'b', 'a']);
	const second = pools(desk.read(), event, 2)!;
	assert.equal(second.stale, false);
	assert.deepEqual(
		second.cut.map((fencer) => fencer.id),
		['e', 'f']
	);
	// Bouts of both rounds count, those against the two cut as well: eight each.
	const line = (id: string) => second.ranking.find((found) => found.id === id)!;
	assert.deepEqual(
		ids.slice(0, 4).map((id) => [line(id).victories, line(id).bouts]),
		[
			[5, 8],
			[5, 8],
			[5, 8],
			[5, 8]
		]
	);

	// Set to stand alone, round two ranks on its own three bouts each, and d leads it.
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'pools', hits: 5, alone: true },
		{ kind: 'de', hits: 15, third: false }
	]);
	const apart = pools(desk.read(), event, 2)!;
	assert.deepEqual(
		apart.ranking.map((found) => [found.id, found.victories, found.bouts]),
		[
			['d', 3, 3],
			['c', 2, 3],
			['b', 1, 3],
			['a', 0, 3]
		]
	);
	desk.write(keys.rounds(event), null);

	// The tableau is seeded from round two, and those cut after round one place below it.
	desk.write(keys.tableau(event), { id: 't1', pools: 'd2', seeds: seedTableau(second.ranking, 4) });
	assert.equal(tableau(desk.read(), event)!.seeds.length, 4);

	// A round-one score changes who would have gone through: round two says so.
	desk.write(...score(event, 'd1', 'd', 'f', [0, 5], 'left'));
	desk.write(...score(event, 'd1', 'd', 'e', [0, 5], 'left'));
	assert.equal(pools(desk.read(), event, 2)!.stale, true);
	// And round one drawn again leaves no round two, and no tableau.
	desk.write(keys.pools(event), { id: 'd3', sizes: [6], order: ids });
	assert.equal(pools(desk.read(), event, 2), null);
	assert.equal(tableau(desk.read(), event), null);
});

test('direct elimination only: the tableau is seeded from the entries', () => {
	const desk = new Log('desk');
	for (const [id, rank] of [
		['a', 1],
		['b', 2],
		['c', 3]
	] as const) {
		enter(desk, id, id.toUpperCase(), '', rank);
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.format(event), { pools: 0 });
	desk.write(keys.tableau(event), { id: 't1', pools: '', seeds: ['a', 'b', 'c'] });
	let table = tableau(desk.read(), event)!;
	assert.equal(table.stale, false);
	assert.deepEqual(names(table, 0), ['A v -', 'C v B']);
	desk.write(...tableScore(event, 't1', '4/2', ['c', 'b'], [15, 12], 'top'));
	desk.write(...tableScore(event, 't1', '2/1', ['a', 'c'], [15, 10], 'top'));
	table = tableau(desk.read(), event)!;
	assert.equal(table.finished, true);
	assert.deepEqual(
		table.places.map(({ place, fencer }) => [place, fencer.name]),
		[
			[1, 'A'],
			[2, 'C'],
			[3, 'B']
		]
	);
});

test('pools only: the ranking after the last round is the result', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd'];
	for (const id of ids) {
		enter(desk, id, id.toUpperCase());
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.format(event), { pools: 1, de: false });
	desk.write(keys.pools(event), { id: 'd1', sizes: [4], order: ids });
	assert.equal(standings(desk.read(), event), null);
	desk.write(...score(event, 'd1', 'a', 'b', [5, 2], 'right'));
	assert.equal(standings(desk.read(), event)!.final, false);
	ids.forEach((winner, i) =>
		ids
			.slice(i + 1)
			.forEach((loser) => desk.write(...score(event, 'd1', winner, loser, [5, i], 'right')))
	);
	desk.write(keys.out(event, 'd1', 'd'), 'withdrew');
	const results = standings(desk.read(), event)!;
	assert.equal(results.final, true);
	enter(desk, 'late', 'Late');
	desk.write(keys.present(event, 'late'), true);
	assert.equal(standings(desk.read(), event)?.final, false);
	desk.write(keys.present(event, 'late'), false);
	assert.equal(standings(desk.read(), event)?.final, true);
	assert.deepEqual(
		results.places.map(({ place, fencer }) => [place, fencer.name]),
		[
			[1, 'A'],
			[2, 'B'],
			[3, 'C']
		]
	);
	assert.deepEqual(
		results.unplaced.map(({ fencer, note }) => [fencer.name, note]),
		[['D', 'Did not finish']]
	);
	// A tableau left from another format isn't part of it.
	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds: ids });
	assert.equal(tableau(desk.read(), event), null);
});

test('a fencer who arrives after the draw is added to a pool, and ranked with the rest', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
	for (const id of [...ids, 'z']) enter(desk, id, id.toUpperCase());
	for (const id of ids) desk.write(keys.present(event, id), true);
	desk.write(keys.pools(event), { id: 'd1', sizes: [3, 3], order: ids });
	const [one, two] = pools(desk.read(), event)!.pools[0]!.fencers;
	desk.write(...score(event, 'd1', one!.id, two!.id, [5, 2], 'right'));
	const before = pools(desk.read(), event)!;

	// Z turns up and is put in the second pool: it has four now, and six bouts; the first is as it was.
	desk.write(keys.present(event, 'z'), true);
	desk.write(keys.late(event, 'd1', 'z'), { pool: 1 });
	const after = pools(desk.read(), event)!;
	assert.deepEqual(
		after.pools.map((pool) => [pool.fencers.length, pool.bouts.length]),
		[
			[3, 3],
			[4, 6]
		]
	);
	assert.deepEqual(
		after.pools[0]!.fencers.map((fencer) => fencer.id),
		before.pools[0]!.fencers.map((fencer) => fencer.id)
	);
	assert.deepEqual(
		after.late.map(({ fencer, pool }) => [fencer.id, fencer.seed, pool]),
		[['z', 7, 1]]
	);
	// The score already in still counts, and Z has a line in the ranking.
	assert.equal(after.fenced, 1);
	assert.ok(after.ranking.some((line) => line.id === 'z'));
	// Taken out again, the pools are as drawn.
	desk.write(keys.late(event, 'd1', 'z'), null);
	assert.equal(pools(desk.read(), event)!.pools[1]!.fencers.length, 3);
});

test('a club is the same club however its capitals and spaces are typed', () => {
	assert.equal(clubKey('  salle  paul '), clubKey('Salle Paul'));
	assert.notEqual(clubKey('Salle Paul'), clubKey('Salle Pauline'));
});

test('a key set apart is asked about in words', () => {
	const desk = new Log('desk');
	enter(desk, 'a', 'Ada Okafor', 'Salle Paul');
	enter(desk, 'b', 'Bo Berg');
	const state = desk.read();
	const bout = explain(state, event, keys.bout(event, 'd1', 'a', 'b'));
	assert.equal(bout.what, 'the pool bout between Ada OKAFOR and Bo BERG');
	// The winner is said even when it's the first of the two, whose number is nought.
	assert.equal(bout.says({ hits: [5, 3], winner: 0 }), 'Ada OKAFOR 5–3 Bo BERG, won by Ada OKAFOR');
	assert.equal(bout.says({ hits: [4, 4], winner: 1 }), 'Ada OKAFOR 4–4 Bo BERG, won by Bo BERG');
	const details = explain(state, event, keys.fencer(event, 'a'));
	assert.equal(details.what, 'the details of Ada OKAFOR');
	assert.equal(
		details.says({
			given: 'Ada',
			family: 'Okafor',
			club: 'Ely FC',
			nation: 'KEN',
			licence: '',
			rank: 3
		}),
		'Ada Okafor, Ely FC, KEN, ranked 3'
	);
	assert.equal(details.says(null), 'removed');
	assert.equal(explain(state, event, keys.present(event, 'b')).what, 'whether Bo BERG is here');
});

/** A table's bouts, by the names in them. */
const names = (table: NonNullable<ReturnType<typeof tableau>>, round: number) =>
	table.tables[round]!.bouts.map((bout) =>
		[bout.top?.fencer.name ?? '-', bout.bottom?.fencer.name ?? '-'].join(' v ')
	);

test('the tableau is seeded from the pools, fills in as bouts are scored, and places everyone', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e'];
	for (const id of ids) {
		enter(desk, id, id.toUpperCase());
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.pools(event), { id: 'd1', sizes: [5], order: ids });
	// Each beats everyone below them, by less the further down: a strict ranking, a to e.
	ids.forEach((winner, i) =>
		ids
			.slice(i + 1)
			.forEach((loser) => desk.write(...score(event, 'd1', winner, loser, [5, i], 'right')))
	);
	const ranking = pools(desk.read(), event)!.ranking;
	assert.deepEqual(
		ranking.map((line) => line.id),
		ids
	);
	assert.equal(tableau(desk.read(), event), null);

	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds: seedTableau(ranking, 5) });
	let table = tableau(desk.read(), event)!;
	assert.deepEqual(
		table.tables.map((round) => round.name),
		['Table of 8', 'Semi-finals', 'Final']
	);
	// The top three have byes, and wait in the semi-finals.
	assert.deepEqual(names(table, 0), ['A v -', 'E v D', 'C v -', '- v B']);
	assert.deepEqual(names(table, 1), ['A v -', 'C v B']);
	assert.equal(table.stale, false);

	const play = (
		bout: string,
		pair: [string, string],
		hits: [number, number],
		winner: 'top' | 'bottom'
	) => desk.write(...tableScore(event, 't1', bout, pair, hits, winner));
	play('8/2', ['e', 'd'], [10, 15], 'bottom');
	play('4/1', ['a', 'd'], [15, 8], 'top');
	play('4/2', ['c', 'b'], [14, 15], 'bottom');
	table = tableau(desk.read(), event)!;
	assert.deepEqual(names(table, 2), ['A v B']);
	assert.deepEqual(
		table.places.map(({ place, fencer }) => [place, fencer.name]),
		[
			[3, 'C'],
			[3, 'D'],
			[5, 'E']
		]
	);
	// Level at fourteen all: priority decides.
	play('2/1', ['a', 'b'], [14, 14], 'bottom');
	table = tableau(desk.read(), event)!;
	assert.equal(table.finished, true);
	assert.deepEqual(
		table.places.map(({ place, fencer }) => [place, fencer.name]),
		[
			[1, 'B'],
			[2, 'A'],
			[3, 'C'],
			[3, 'D'],
			[5, 'E']
		]
	);

	// Superseded seeding keeps the scores for review but cannot produce final results.
	assert.equal(standings(desk.read(), event)?.final, true);
	desk.write(...score(event, 'd1', 'a', 'b', [0, 5], 'left'));
	assert.equal(standings(desk.read(), event)?.final, false);
	assert.equal(standings(desk.read(), event)?.places.length, 5);
	desk.write(...score(event, 'd1', 'a', 'b', [5, 0], 'right'));
	assert.equal(standings(desk.read(), event)?.final, true);

	// The first bout is corrected: the semi-final typed for A and D no longer counts, nor the final.
	play('8/2', ['e', 'd'], [15, 10], 'top');
	table = tableau(desk.read(), event)!;
	assert.deepEqual(names(table, 1), ['A v E', 'C v B']);
	assert.deepEqual(
		[table.tables[1]!.bouts[0]!.winner, table.tables[2]!.bouts[0]!.top],
		[null, null]
	);

	// A pool score changed so that the seeding would differ: the tableau says so.
	desk.write(...score(event, 'd1', 'a', 'b', [0, 5], 'left'));
	assert.equal(tableau(desk.read(), event)!.stale, true);
	// And one seeded from other pools is gone.
	desk.write(keys.pools(event), { id: 'd2', sizes: [5], order: ids });
	assert.equal(tableau(desk.read(), event), null);
});

test('a tableau with a bout for third place, a withdrawal and an exclusion', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e'];
	for (const id of ids) {
		enter(desk, id, id.toUpperCase());
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.pools(event), { id: 'd1', sizes: [5], order: ids });
	ids.forEach((winner, i) =>
		ids
			.slice(i + 1)
			.forEach((loser) => desk.write(...score(event, 'd1', winner, loser, [5, i], 'right')))
	);
	// E is excluded in the pool, so four go through: A v D and B v C.
	desk.write(keys.out(event, 'd1', 'e'), 'excluded');
	const seeds = seedTableau(pools(desk.read(), event)!.ranking, 4);
	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds, third: true });
	desk.write(keys.targets(event), { de: 10 });
	assert.deepEqual(targets(desk.read(), event), { pool: 5, de: 10, rounds: [5] });
	desk.write(keys.where(event, 'de/t1/4/1'), { piste: '3', referee: 'R. Ng' });

	let table = tableau(desk.read(), event)!;
	assert.deepEqual(table.tables[0]!.bouts[0]!.where, { piste: '3', referee: 'R. Ng' });
	assert.deepEqual(
		table.ready.map((bout) => bout.key),
		['4/1', '4/2']
	);
	assert.equal(table.third!.top, null);

	// D withdraws before the semi-final, and A goes on with no bout; B beats C.
	desk.write(...tableScore(event, 't1', '4/1', ['a', 'd'], null, 'top', 'withdrew'));
	desk.write(...tableScore(event, 't1', '4/2', ['c', 'b'], [7, 10], 'bottom'));
	table = tableau(desk.read(), event)!;
	assert.deepEqual([table.third!.top!.fencer.name, table.third!.bottom!.fencer.name], ['D', 'C']);
	// Nobody is third until that bout is settled.
	assert.deepEqual(table.places, []);
	assert.deepEqual(
		table.ready.map((bout) => bout.key),
		['2/1', '3/1']
	);

	desk.write(...tableScore(event, 't1', '3/1', ['d', 'c'], null, 'bottom', 'withdrew'));
	// B is excluded in the final: A wins it, and B has no place at all.
	desk.write(...tableScore(event, 't1', '2/1', ['a', 'b'], null, 'top', 'excluded'));
	table = tableau(desk.read(), event)!;
	assert.equal(table.finished, true);
	assert.deepEqual(
		table.places.map(({ place, fencer, note }) => [place, fencer.name, note]),
		[
			[1, 'A', ''],
			[3, 'C', ''],
			[4, 'D', 'Did not finish']
		]
	);
	assert.deepEqual(
		table.unplaced.map(({ fencer, note }) => [fencer.name, note]),
		[
			['B', 'Excluded'],
			['E', 'Excluded']
		]
	);
});

test('the cut takes everyone level at it, and lots separate those level on everything', () => {
	const ranking = [
		{ id: 'p', place: 1 },
		{ id: 'q', place: 2 },
		{ id: 'r', place: 2 },
		{ id: 's', place: 4 }
	];
	const lots = [0.5, 0.9, 0.1, 0.5];
	assert.deepEqual(
		seedTableau(ranking, 2, () => lots.shift()!),
		['p', 'r', 'q']
	);
});

test('fencers are listed by family name, whatever capitals it was typed in', () => {
	const log = new Log('desk');
	enter(log, 'a', 'Cy Harris');
	enter(log, 'b', 'Ada OKAFOR');
	enter(log, 'c', 'Bo Lindqvist');
	enter(log, 'd', 'Al harris');
	assert.deepEqual(
		fencers(log.read(), event).map((fencer) => fencer.name),
		['Al HARRIS', 'Cy HARRIS', 'Bo LINDQVIST', 'Ada OKAFOR']
	);
});

test('an event’s rounds are a list: pools, cuts and a direct elimination, as it can be run', () => {
	const desk = new Log('desk');
	// With nothing said: pools to five, then a direct elimination to fifteen.
	assert.deepEqual(plan(desk.read(), event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: false }
	]);
	// As events kept it before: so many rounds of pools, and the hits of each.
	desk.write(keys.format(event), { pools: 2, de: false });
	desk.write(keys.targets(event), { pool: 4, rounds: [4, 10] });
	assert.deepEqual(plan(desk.read(), event), [
		{ kind: 'pools', hits: 4 },
		{ kind: 'pools', hits: 10 }
	]);
	// The list, once there is one, is what counts.
	const list = runnable([
		{ kind: 'cut', keep: 8 },
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 12 },
		{ kind: 'cut', keep: 6 },
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: true },
		{ kind: 'pools', hits: 5 }
	]);
	// A cut follows pools; nothing follows the direct elimination.
	assert.deepEqual(
		list.map((round) => round.kind),
		['pools', 'cut', 'pools', 'de']
	);
	desk.write(keys.rounds(event), list);
	assert.deepEqual(format(desk.read(), event), { pools: 2, de: true });
	// The cut after round one keeps twelve, or everyone there is; there's none after round two.
	assert.equal(cutAfter(list, 1, 20), 12);
	assert.equal(cutAfter(list, 1, 9), 9);
	assert.equal(cutAfter(list, 2, 20), 20);
	// A cut by share keeps that part of the field, rounded up.
	const share = runnable([
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 80, percent: true },
		{ kind: 'de', hits: 15, third: false }
	]);
	assert.equal(cutAfter(share, 1, 37), 30);
	// Six rounds of pools at most; a seventh is left off.
	assert.equal(
		runnable(Array.from({ length: 8 }, () => ({ kind: 'pools' as const, hits: 5 }))).length,
		6
	);
	// A cut with nothing after it cuts nothing.
	assert.deepEqual(
		runnable([
			{ kind: 'pools', hits: 5 },
			{ kind: 'cut', keep: 4 }
		]),
		[{ kind: 'pools', hits: 5 }]
	);
});

/** How many of a club each of two pools of four has, for eight fencers ranked in order. */
const spread = (clubs: string[]) => {
	const desk = new Log('desk');
	clubs.forEach((club, index) => enter(desk, `f${index}`, `Fencer ${index}`, club, index + 1));
	const order = seed(fencers(desk.read(), event));
	desk.write(keys.pools(event), { id: 'd', sizes: [4, 4], order });
	const drawn = pools(desk.read(), event)!;
	return {
		pools: drawn.pools.map((pool) => pool.fencers.filter((fencer) => fencer.club).length),
		moved: drawn.moves.length,
		clashes: drawn.clashes.map((clash) => clash.value)
	};
};

test('two spellings of one club are one club in the draw', () => {
	// Four from one club, seeded 1, 4, 5 and 8 of eight: by seeding alone all four would be in
	// the first of two pools. Typed four ways, they're parted just as when typed one way.
	const one = spread(['Salle Paul', '', '', 'Salle Paul', 'Salle Paul', '', '', 'Salle Paul']);
	assert.ok(one.moved > 0);
	assert.deepEqual(
		spread(['Salle Paul', '', '', 'salle paul', ' Salle  Paul', '', '', 'SALLE PAUL']),
		one
	);
});

test('a draw keeps its pools, whatever is said of a fencer afterwards', () => {
	const desk = new Log('desk');
	['A', 'A', '', '', '', '', '', ''].forEach((club, index) =>
		enter(desk, `f${index}`, `Fencer ${index}`, club, index + 1)
	);
	const order = seed(fencers(desk.read(), event));
	// Kept with the draw: both clubmates in the first pool, as no rule here would put them.
	const made = {
		pools: [order.slice(0, 4), order.slice(4)],
		moves: [],
		clashes: []
	};
	desk.write(keys.pools(event), { id: 'd', sizes: [4, 4], order, made });
	assert.deepEqual(
		pools(desk.read(), event)!.pools.map((pool) =>
			pool.fencers.map((fencer) => fencer.id).toSorted()
		),
		[order.slice(0, 4).toSorted(), order.slice(4).toSorted()]
	);
	// A draw from before pools were kept is composed as it's read: the clubmates are parted.
	desk.write(keys.pools(event), { id: 'd', sizes: [4, 4], order });
	assert.notDeepEqual(
		pools(desk.read(), event)!
			.pools[0]!.fencers.map((fencer) => fencer.id)
			.toSorted(),
		order.slice(0, 4).toSorted()
	);
});

test('a name becomes an address: accents and apostrophes dropped, everything else a dash', () => {
	assert.equal(slug('Senior Mixed Épée'), 'senior-mixed-epee');
	assert.equal(slug(' Cambridge Winter Open 2026! '), 'cambridge-winter-open-2026');
	assert.equal(slug('Under 14 Men’s Foil'), 'under-14-mens-foil');
});

test('an address one slip from a common domain is guessed at, and others are left alone', () => {
	assert.equal(meant('rae@exmaple.com'), 'rae@example.com');
	assert.equal(meant('rae@gmial.com'), 'rae@gmail.com');
	assert.equal(meant('rae@gmail.co'), 'rae@gmail.com');
	assert.equal(meant('rae@hotmai.com'), 'rae@hotmail.com');
	assert.equal(meant('rae@gmail.com'), null);
	assert.equal(meant('rae@sallepaul.org.uk'), null);
	assert.equal(meant('rae@mail.com'), null);
});

/** A member's line in one of BF's rankings, as its API gives it. */
const bfLine = (subCategory: string, rank: number): BfLine => ({
	firstName: 'Ada',
	lastName: 'OKAFOR',
	licenceNumber: 104233,
	licenceExpiryDate: '2027-01-11T00:00:00+00:00',
	FIENation: 'GBR',
	club: 'Salle Paul',
	rank,
	storedRank: { subCategory: { name: subCategory } }
});

test('a British Fencing member is read from their ranking lines, and compared with an entry', () => {
	const foil = { weapon: 'foil', gender: 'women', category: 'Senior' };
	assert.equal(rankingFor(foil), "Senior Women's Foil");
	assert.equal(
		rankingFor({ weapon: 'epee', gender: 'men', category: 'under 23' }),
		"U23 Men's Epee"
	);
	// BF has no ranking for a mixed event, or for veterans.
	assert.equal(rankingFor({ ...foil, gender: 'mixed' }), null);
	assert.equal(rankingFor({ ...foil, category: 'Veteran' }), null);

	const lines = [bfLine("Junior Women's Foil", 3), bfLine("Senior Women's Foil", 12)];
	const bf = rankingOf(lines, foil)!;
	assert.deepEqual(bf, {
		given: 'Ada',
		family: 'OKAFOR',
		club: 'Salle Paul',
		nation: 'GBR',
		licence: '104233',
		rank: 12,
		expires: '2027-01-11'
	});
	assert.equal(rankingOf([], foil), null);
	assert.equal(rankingOf(lines, { ...foil, weapon: 'sabre' })!.rank, null);

	// As entered, in other capitals: the same. Then with another club, an old ranking, and late.
	const entered = { given: 'ada', family: 'Okafor', club: 'salle  paul', rank: 12 };
	assert.deepEqual(differences(entered, bf, '2026-10-05'), []);
	assert.deepEqual(differences({ ...entered, club: 'Bath', rank: 9 }, bf, '2027-02-01'), [
		'BF has their club as Salle Paul',
		'BF ranks them 12',
		'their membership ran out on 2027-01-11'
	]);
	assert.deepEqual(differences({ ...entered, given: 'Bo' }, bf, '2026-10-05'), [
		'BF has this licence as Ada OKAFOR'
	]);
});

test('the exempt skip the pools and are seeded first in the tableau', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
	ids.forEach((id, index) => enter(desk, id, id.toUpperCase(), '', index + 1));
	for (const id of ids) desk.write(keys.present(event, id), true);
	// The best two are left out of the pool of four, and kept with its draw.
	desk.write(keys.pools(event), {
		id: 'd1',
		sizes: [4],
		order: ['c', 'd', 'e', 'f'],
		exempt: ['a', 'b']
	});
	const pool = ['f', 'e', 'd', 'c'];
	pool.forEach((winner, i) =>
		pool
			.slice(i + 1)
			.forEach((loser) => desk.write(...score(event, 'd1', winner, loser, [5, i], 'right')))
	);
	const drawn = pools(desk.read(), event)!;
	assert.deepEqual(drawn.exempt, ['a', 'b']);
	assert.deepEqual(
		drawn.ranking.map((line) => line.id),
		pool
	);
	// They head the tableau, ahead of whoever won the pool, and it isn't called out of date.
	const seeds = ['a', 'b', ...seedTableau(drawn.ranking, 4)];
	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds, exempt: ['a', 'b'] });
	const table = tableau(desk.read(), event)!;
	assert.deepEqual(
		table.seeds.map((seeded) => [seeded.seed, seeded.fencer.id]),
		[
			[1, 'a'],
			[2, 'b'],
			[3, 'f'],
			[4, 'e'],
			[5, 'd'],
			[6, 'c']
		]
	);
	assert.equal(table.stale, false);
});

test('a score reads the same whichever of its two fencers is named first', () => {
	assert.deepEqual(mirrored({ hits: [5, 3], winner: 0 }), { hits: [3, 5], winner: 1 });
	assert.deepEqual(mirrored({ hits: null, winner: 1 }), { hits: null, winner: 0 });
	assert.deepEqual(mirrored(mirrored({ hits: [4, 4], winner: 1 })), { hits: [4, 4], winner: 1 });
	// Kept by id order, whichever way round the sheet names them.
	const [key, kept] = score('e', 'd', 'b', 'a', [5, 3], 'right');
	assert.equal(key, keys.bout('e', 'd', 'a', 'b'));
	assert.deepEqual(kept, { hits: [3, 5], winner: 1 });
	assert.deepEqual(score('e', 'd', 'a', 'b', [3, 5], 'left'), [key, kept]);
});

const xmlOf = (root: string, tireurs: string) =>
	`<?xml version="1.0"?><${root} Arme="F" Sexe="M"><Tireurs>${tireurs}</Tireurs></${root}>`;

test('a finished event’s file from other software gives its places, and an entry list gives none', async () => {
	const { fileResults } = await import('./competition.ts');
	const three =
		'<Tireur ID="1" Nom="OKAFOR" Prenom="ada" Club="Salle Paul" Nation="GBR" Licence="104233" Classement="4" RangFinal="1"/>' +
		'<Tireur ID="2" Nom="Berg" Prenom="Bo" Classement="1" RangFinal="2" Statut="A"/>' +
		'<Tireur ID="3" Nom="Harris" Prenom="Cy" Classement="2" RangFinal="3" Statut="E"/>';
	assert.deepEqual(
		fileResults(xmlOf('CompetitionIndividuelle', three))?.map((row) => [
			row.name,
			row.place,
			row.note,
			row.licence
		]),
		[
			['Ada OKAFOR', 1, '', '104233'],
			['Bo BERG', 2, 'Did not finish', ''],
			['Cy HARRIS', null, 'Excluded', '']
		]
	);
	// An older file has the final place in Classement.
	assert.equal(
		fileResults(
			xmlOf('CompetitionIndividuelle', '<Tireur Nom="A" Prenom="B" Classement="7"/>')
		)?.[0]?.place,
		7
	);
	assert.equal(fileResults(xmlOf('BaseCompetitionIndividuelle', three)), null);
	assert.equal(fileResults(xmlOf('CompetitionIndividuelle', '<Tireur Nom="A" Prenom="B"/>')), null);
});

const sideOf = (ref: number, hits: string, status: string) =>
	`<Tireur REF="${ref}" Score="${hits}" Statut="${status}"/>`;

test('a finished event’s file gives its bouts, from its pools and its tables', async () => {
	const { fileBouts } = await import('./competition.ts');
	const file = `<CompetitionIndividuelle><Tireurs><Tireur ID="1" Nom="A" Prenom="B"/></Tireurs><Phases>
		<TourDePoules ID="1"><Tireur REF="1"/><Poule ID="2"><Tireur REF="1" NoDansLaPoule="1"/>
			<Match ID="1">${sideOf(1, '5', 'V')}${sideOf(2, '3', 'D')}</Match>
			<Match ID="2">${sideOf(2, '4', 'D')}${sideOf(3, '4', 'V')}</Match>
			<Match ID="3"><Tireur REF="1"/><Tireur REF="3"/></Match>
		</Poule></TourDePoules>
		<PhaseDeTableaux><SuiteDeTableaux ID="A"><Tableau ID="A4" Taille="4">
			<Match ID="1">${sideOf(1, '15', 'V')}${sideOf(3, '9', 'D')}</Match>
			<Match ID="2"><Tireur REF="2" Statut="V"/></Match>
		</Tableau><Tableau ID="A2" Taille="2"><Match ID="1">${sideOf(1, '14', '')}${sideOf(2, '15', '')}</Match></Tableau>
		</SuiteDeTableaux></PhaseDeTableaux></Phases></CompetitionIndividuelle>`;
	assert.deepEqual(fileBouts(file), [
		{ round: 'Pool 2', a: '1', b: '2', aHits: 5, bHits: 3, aWon: true },
		// Level on hits: the file says who took it.
		{ round: 'Pool 2', a: '2', b: '3', aHits: 4, bHits: 4, aWon: false },
		// One not fenced, and a bye, are left out; with no V the higher score won.
		{ round: 'Semi-finals', a: '1', b: '3', aHits: 15, bHits: 9, aWon: true },
		{ round: 'Final', a: '1', b: '2', aHits: 14, bHits: 15, aWon: false }
	]);
});

test('a name is written with its given name in title case and its family name in capitals', () => {
	// As the FIE sends some: the given name in capitals too.
	assert.equal(written({ given: 'AHMED', family: 'ELKADY' }), 'Ahmed ELKADY');
	assert.equal(written({ given: 'JAVIER', family: 'Martos Mena' }), 'Javier MARTOS MENA');
	assert.equal(written({ given: 'JEAN-PIERRE', family: "D'ARTAGNAN" }), "Jean-Pierre D'ARTAGNAN");
	// Mixed case is someone's own, and an initial stays an initial.
	assert.equal(written({ given: 'DeAndre', family: 'McDonald' }), 'DeAndre MCDONALD');
	assert.equal(written({ given: 'O.', family: 'Noureldin' }), 'O. NOURELDIN');
	// A source's stray punctuation is left out.
	assert.equal(
		written({ given: 'Mouncef Alaeddine :', family: 'Bentahar' }),
		'Mouncef Alaeddine BENTAHAR'
	);
	assert.equal(written({ given: '', family: 'name withheld' }), 'Name withheld');
});

test('national ranking names follow the source order and preserve compound surnames', () => {
	for (const [input, familyFirst, expected] of [
		['NGOKA Solu', true, 'Solu NGOKA'],
		['GRIFFITHS RHYS', true, 'Rhys GRIFFITHS'],
		['Andy Zheng', false, 'Andy ZHENG'],
		['INCHON CHEN', false, 'Inchon CHEN'],
		['Leo van Jaarsveld', false, 'Leo VAN JAARSVELD'],
		['diego del barrio', false, 'Diego DEL BARRIO'],
		['Ana de Sousa', false, 'Ana DE SOUSA'],
		['KNIPPENBERG Mala', true, 'Mala KNIPPENBERG'],
		['REZI Luisa', true, 'Luisa REZI'],
		['MURRAY Claire', true, 'Claire MURRAY'],
		['Ó HANLUAIN FAY Eoghan', true, 'Eoghan Ó HANLUAIN FAY'],
		['FAVARETTO MARTINA', true, 'Martina FAVARETTO'],
		['DI RUSSO GUIA', true, 'Guia DI RUSSO'],
		['LORENZI MARGHERITA TITINA', true, 'Margherita Titina LORENZI'],
		['KANO Koki', true, 'Koki KANO'],
		['Dániel Márk DÓSA', true, 'Dániel Márk DÓSA'],
		['DR. DÓSA Dániel', true, 'Dr. Dániel DÓSA'],
		['Filipe Frazão', false, 'Filipe FRAZÃO'],
		['Sam Sam', false, 'Sam SAM']
	] as const)
		assert.equal(written(twoNames(input, familyFirst)), expected);
	assert.equal(written({ given: 'ENIKŐ', family: 'OLÁH' }), 'Enikő OLÁH');
});

test('the best ranked skip the first round of pools and are seeded first in the second', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
	ids.forEach((id, index) => enter(desk, id, id.toUpperCase(), '', index + 1));
	for (const id of ids) desk.write(keys.present(event, id), true);
	// London International's format, small: the top two skip round one, which four of the eight
	// leave; the six fence round two, ranked on its own bouts; then the tableau.
	const list = runnable([
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 4 },
		{ kind: 'pools', hits: 5, alone: true, exempt: 2 },
		{ kind: 'de', hits: 15, third: false }
	]);
	desk.write(keys.rounds(event), list);
	assert.equal(exemptCount(list), 2);
	const exempt = ['a', 'b'];
	const first = drawOrder(list, 1, ids, exempt, null);
	assert.deepEqual(first, ['c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
	desk.write(keys.pools(event), { id: 'd1', sizes: [4, 4], order: first, exempt });
	const fence = (draw: string, order: string[]) =>
		order.forEach((winner, i) =>
			order
				.slice(i + 1)
				.forEach((loser) => desk.write(...score(event, draw, winner, loser, [5, i], 'right')))
		);
	const one = pools(desk.read(), event)!;
	for (const pool of one.pools) fence('d1', pool.fencers.map((fencer) => fencer.id).toSorted());
	const ranked = pools(desk.read(), event)!;
	assert.deepEqual(ranked.exempt, exempt);
	assert.equal(ranked.ranking.length, 8);

	// The four the cut lets through, behind the two exempt: six in round two, which is up to date.
	const through = seedTableau(ranked.ranking, cutAfter(list, 1, ranked.ranking.length), () => 0);
	assert.equal(through.length, 4);
	const second = drawOrder(list, 2, through, [], ranked);
	assert.deepEqual(second.slice(0, 2), exempt);
	desk.write(keys.pools(event, 2), { id: 'd2', sizes: [6], order: second, after: 'd1' });
	fence('d2', second);
	const two = pools(desk.read(), event, 2)!;
	assert.equal(two.stale, false);
	assert.deepEqual(two.exempt, []);
	assert.equal(two.ranking.length, 6);
	assert.deepEqual(
		two.cut.map((fencer) => fencer.id).toSorted(),
		ids.filter((id) => !second.includes(id)).toSorted()
	);

	// The tableau from round two; everyone is placed, those cut in round one below the rest.
	desk.write(keys.tableau(event), {
		id: 't1',
		pools: 'd2',
		seeds: seedTableau(two.ranking, 6, () => 0)
	});
	const table = tableau(desk.read(), event)!;
	assert.equal(table.seeds.length, 6);
	for (let round = 0; round < table.tables.length; round++)
		for (const bout of tableau(desk.read(), event)!.tables[round]!.bouts)
			if (bout.top && bout.bottom && !bout.winner)
				desk.write(
					...tableScore(
						event,
						't1',
						bout.key,
						[bout.top.fencer.id, bout.bottom.fencer.id],
						[15, 3],
						'top'
					)
				);
	const results = standings(desk.read(), event)!;
	assert.equal(results.final, true);
	assert.equal(results.places.length, 10);
	const placeOf = (id: string) => results.places.find((line) => line.fencer.id === id)!.place;
	for (const cut of two.cut) assert.ok(placeOf(cut.id) > 6);
});

test('cutLine marks where the cut falls, keeping everyone level at the line', () => {
	const list = runnable([
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 3 },
		{ kind: 'de', hits: 15, third: false }
	]);
	// Five fencers with distinct places: top 3 go through, cut falls after index 2.
	assert.equal(
		cutLine(list, 1, [{ place: 1 }, { place: 2 }, { place: 3 }, { place: 4 }, { place: 5 }]),
		3
	);
	// Two tied for 3rd: both go through (o.73.3), so the cut falls after 4.
	assert.equal(
		cutLine(list, 1, [{ place: 1 }, { place: 2 }, { place: 3 }, { place: 3 }, { place: 5 }]),
		4
	);
	// Everyone tied at or above the cut, or no cut: nobody is cut.
	assert.equal(
		cutLine(list, 1, [{ place: 1 }, { place: 2 }, { place: 3 }, { place: 3 }, { place: 3 }]),
		null
	);
	assert.equal(
		cutLine(
			runnable([
				{ kind: 'pools', hits: 5 },
				{ kind: 'de', hits: 15, third: false }
			]),
			1,
			[{ place: 1 }, { place: 2 }, { place: 3 }, { place: 4 }]
		),
		null
	);
});

test('initialSeeds shows expected pre-pool seeds before the draw and exact drawn seeds after', () => {
	const desk = new Log('desk');
	enter(desk, 'a', 'Ada', '', 10);
	enter(desk, 'b', 'Bo', '', 25);
	enter(desk, 'c', 'Cy', '', 25);
	enter(desk, 'd', 'Di', '', null);
	assert.ok(compareRank({ rank: 10 }, { rank: 25 }) < 0);
	assert.equal(compareRank({ rank: 25 }, { rank: 25 }), 0);
	assert.ok(compareRank({ rank: 25 }, { rank: null }) < 0);

	// Before draw: ties share a seed, unranked have none.
	assert.deepEqual(
		[...preSeeds(fencers(desk.read(), event))],
		[
			['a', 1],
			['b', 2],
			['c', 2]
		]
	);
	assert.deepEqual(
		[...initialSeeds(desk.read(), event)],
		[
			['a', 1],
			['b', 2],
			['c', 2]
		]
	);

	// After round 1 is drawn with one exempt and one late arrival: exact 1..N seeds.
	enter(desk, 'e', 'Ed', '', 1);
	for (const id of ['a', 'b', 'c', 'd', 'e']) desk.write(keys.present(event, id), true);
	desk.write(keys.pools(event), { id: 'd1', sizes: [3], order: ['a', 'c', 'b'], exempt: ['e'] });
	desk.write(keys.late(event, 'd1', 'd'), { pool: 0 });
	assert.deepEqual(
		[...initialSeeds(desk.read(), event)],
		[
			['e', 1],
			['a', 2],
			['c', 3],
			['b', 4],
			['d', 5]
		]
	);
});

test('runnable allows incomplete DE stages before pools or another DE, and enforces invariants', () => {
	// Miller-Hallett: pools -> incomplete DE (to 64) -> pools (exempt 20) -> cut -> final DE.
	const miller = runnable([
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: true, to: 64 },
		{ kind: 'pools', hits: 5, exempt: 20 },
		{ kind: 'cut', keep: 76, percent: true },
		{ kind: 'de', hits: 15, third: false, exempt: 8 },
		// Nothing may follow a complete DE (to omitted).
		{ kind: 'pools', hits: 5 }
	]);
	assert.deepEqual(miller, [
		{ kind: 'pools', hits: 5 },
		// Incomplete DE drops third: true.
		{ kind: 'de', hits: 15, third: false, to: 64 },
		{ kind: 'pools', hits: 5, exempt: 20 },
		{ kind: 'cut', keep: 76, percent: true },
		// Second exempt stage is stripped; trailing pools after final DE is dropped.
		{ kind: 'de', hits: 15, third: false }
	]);

	// Non-power-of-two `to` is treated as a complete DE (and ends the event).
	assert.deepEqual(
		runnable([
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false, to: 5 },
			{ kind: 'pools', hits: 5 }
		]),
		[
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false }
		]
	);
});

test('Miller-Hallett: pools -> incomplete DE to 4 -> pools (with exempt) -> cut -> final DE', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
	ids.forEach((id, index) => enter(desk, id, id.toUpperCase(), '', index + 1));
	for (const id of ids) desk.write(keys.present(event, id), true);

	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: false, to: 4 },
		{ kind: 'pools', hits: 5, exempt: 2 },
		{ kind: 'cut', keep: 4 },
		{ kind: 'de', hits: 15, third: false }
	]);

	// Stage 1: top 2 (a, b) exempt; c..h fence round 1 pool.
	let current = stages(desk.read(), event);
	assert.equal(current.length, 4);
	const s1 = stageSeeds(current[0]!, fencers(desk.read(), event), ['a', 'b'], () => 0);
	assert.deepEqual(s1.order, ['c', 'd', 'e', 'f', 'g', 'h']);
	desk.write(keys.pools(event, 1), {
		id: 'p1',
		sizes: [6],
		order: s1.order,
		exempt: s1.exempt
	});
	// Score round 1 pool so c > d > e > f > g > h.
	const p1 = pools(desk.read(), event, 1)!;
	for (const bout of p1.pools[0]!.bouts) {
		const rightBetter = ids.indexOf(bout.right.id) < ids.indexOf(bout.left.id);
		const [key, value] = score(
			event,
			'p1',
			bout.right.id,
			bout.left.id,
			rightBetter ? [5, 1] : [1, 5],
			rightBetter ? 'right' : 'left'
		);
		desk.write(key, value);
	}

	// Stage 2: incomplete DE to 4 qualifiers from c..h (exempt a, b stay waiting for stage 3).
	current = stages(desk.read(), event);
	const s2 = stageSeeds(current[1]!, fencers(desk.read(), event), ['a', 'b'], () => 0);
	assert.deepEqual(s2.order, ['c', 'd', 'e', 'f', 'g', 'h']);
	assert.deepEqual(s2.joining, []);
	assert.deepEqual(s2.exempt, ['a', 'b']);
	desk.write(keys.tableau(event, 1), {
		id: 't1',
		pools: 'p1',
		seeds: s2.order,
		third: false,
		exempt: s2.exempt,
		to: 4
	});
	const de1 = tableau(desk.read(), event, 1)!;
	assert.equal(de1.to, 4);
	assert.equal(de1.tables.length, 1);
	assert.equal(de1.tables[0]!.size, 8);
	// In T8 of 6: seeds 1 (c) and 2 (d) have byes; bouts are 5v4 (g v f) and 3v6 (e v h).
	// Score an upset: h (seed 6) beats e (seed 3), and f (seed 4) beats g (seed 5).
	for (const bout of de1.ready) {
		const topId = bout.top!.fencer.id;
		const bottomId = bout.bottom!.fencer.id;
		const winner =
			topId === 'h' || bottomId === 'h'
				? topId === 'h'
					? 'top'
					: 'bottom'
				: topId === 'f'
					? 'top'
					: 'bottom';
		const [key, value] = tableScore(
			event,
			't1',
			bout.key,
			[topId, bottomId],
			winner === 'top' ? [15, 10] : [10, 15],
			winner
		);
		desk.write(key, value);
	}

	// Qualifiers advance in incoming seed order (c, d, f, h; NOT h taking e's slot #3).
	const de1Done = tableau(desk.read(), event, 1)!;
	assert.equal(de1Done.finished, true);
	assert.deepEqual(
		de1Done.advancing.map((one) => one.fencer.id),
		['c', 'd', 'f', 'h']
	);
	assert.deepEqual(de1Done.exempt, ['a', 'b']);

	// Stage 3: round 2 pools (exempt a, b join ahead of the 4 DE qualifiers c, d, f, h).
	current = stages(desk.read(), event);
	const s3 = stageSeeds(current[2]!, fencers(desk.read(), event), ['a', 'b'], () => 0);
	assert.deepEqual(s3.joining, ['a', 'b']);
	assert.deepEqual(s3.order, ['a', 'b', 'c', 'd', 'f', 'h']);
	desk.write(keys.pools(event, 2), {
		id: 'p2',
		sizes: [6],
		order: s3.order,
		after: 't1'
	});
	// Round 2 pools start with fresh stats (not combined with round 1 pools across the DE).
	const p2Initial = pools(desk.read(), event, 2)!;
	assert.equal(p2Initial.counted.length, 0);
	assert.equal(p2Initial.stale, false);
	// Score round 2 pools so a > b > c > d > f > h (f and h are cut by keep: 4).
	for (const bout of p2Initial.pools[0]!.bouts) {
		const rightBetter = ids.indexOf(bout.right.id) < ids.indexOf(bout.left.id);
		const [key, value] = score(
			event,
			'p2',
			bout.right.id,
			bout.left.id,
			rightBetter ? [5, 2] : [2, 5],
			rightBetter ? 'right' : 'left'
		);
		desk.write(key, value);
	}

	// Stage 4: final DE with top 4 from round 2 pools (a, b, c, d).
	current = stages(desk.read(), event);
	const s4 = stageSeeds(current[3]!, fencers(desk.read(), event), ['a', 'b'], () => 0);
	assert.deepEqual(s4.order, ['a', 'b', 'c', 'd']);
	desk.write(keys.tableau(event, 2), {
		id: 't2',
		pools: 'p2',
		seeds: s4.order,
		third: false
	});
	// Fence semis + final (higher letter wins every bout: a beats d, b beats c, a beats b).
	for (let pass = 0; pass < 2; pass++) {
		const de2 = tableau(desk.read(), event, 2)!;
		for (const bout of de2.ready) {
			const topId = bout.top!.fencer.id;
			const bottomId = bout.bottom!.fencer.id;
			const winner = ids.indexOf(topId) < ids.indexOf(bottomId) ? 'top' : 'bottom';
			const [key, value] = tableScore(
				event,
				't2',
				bout.key,
				[topId, bottomId],
				winner === 'top' ? [15, 8] : [8, 15],
				winner
			);
			desk.write(key, value);
		}
	}

	// Final standings place all 8 fencers across all 4 stages.
	const final = standings(desk.read(), event)!;
	assert.equal(final.final, true);
	assert.deepEqual(
		final.places.map(({ place, fencer }) => [place, fencer.id]),
		[
			[1, 'a'],
			[2, 'b'],
			[3, 'c'],
			[3, 'd'],
			// Cut after round 2 pools:
			[5, 'f'],
			[6, 'h'],
			// Eliminated in stage 2 incomplete DE (ordered by incoming seed: e was #3, g was #5):
			[7, 'e'],
			[8, 'g']
		]
	);

	// FIE XML exports all 4 phases in stage order.
	const xml = fieXml(
		{
			competition: { name: 'Miller-Hallett', venue: 'London', starts: '2026-10-25' },
			event: { id: event, weapon: 'epee', gender: 'men', category: 'Senior' }
		},
		[],
		null,
		final,
		stages(desk.read(), event)
	);
	assert.match(xml, /PhaseID="Poules 1"[^>]*PhaseSuivanteDesQualifies="Tableau 1"/);
	assert.match(xml, /PhaseID="Tableau 1"[^>]*PhaseSuivanteDesQualifies="Poules 2"/);
	assert.match(xml, /PhaseID="Poules 2"[^>]*PhaseSuivanteDesQualifies="Tableau 2"/);
	assert.match(xml, /PhaseID="Tableau 2"/);

	// Flipping a stage 2 DE score marks stage 3 pools stale.
	const flipBout = de1.ready.find(
		(bout) => bout.top!.fencer.id === 'e' || bout.bottom!.fencer.id === 'e'
	)!;
	const [flipKey, flipVal] = tableScore(
		event,
		't1',
		flipBout.key,
		[flipBout.top!.fencer.id, flipBout.bottom!.fencer.id],
		[15, 10],
		flipBout.top!.fencer.id === 'e' ? 'top' : 'bottom'
	);
	const original = desk.read().get(flipKey)![0]!.value;
	desk.write(flipKey, flipVal);
	assert.equal(pools(desk.read(), event, 2)!.stale, true);
	assert.equal(tableau(desk.read(), event, 2)!.stale, true);
	assert.equal(standings(desk.read(), event)?.final, false);
	desk.write(flipKey, original);
	assert.equal(tableau(desk.read(), event, 2)!.stale, false);
	assert.deepEqual(standings(desk.read(), event), final);
});

test('parseEntries reads optional gender from CSV and FIE XML', () => {
	const csv = parseEntries(
		'Name,Club,Gender,Rank\nAda Alpha,Club A,F,1\nBo Beta,Club B,Male,2\nCy Gamma,Club C,Girl,3\nDi Delta,Club D,,4'
	);
	assert.deepEqual(
		csv.map((row) => [row.given, row.gender]),
		[
			['Ada', 'women'],
			['Bo', 'men'],
			['Cy', 'women'],
			['Di', undefined]
		]
	);

	const xml = parseEntries(
		'<Tireurs><Tireur Nom="ALPHA" Prenom="Ada" Sexe="F" Classement="1"/><Tireur Nom="BETA" Prenom="Bo" Sexe="M" Classement="2"/></Tireurs>'
	);
	assert.deepEqual(
		xml.map((row) => [row.given, row.gender]),
		[
			['Ada', 'women'],
			['Bo', 'men']
		]
	);
});

test('derived events: split mixed pools into women DE and plate from cut, with source seeding and staleness', () => {
	const desk = new Log('desk');
	const mixed = 'mixed';
	const women = 'women';
	const plate = 'plate';

	// 6 fencers in mixed pools (3 women, 3 men); cut keeps top 4.
	const entries: [string, string, 'men' | 'women', number][] = [
		['a', 'Ada', 'women', 10],
		['b', 'Bea', 'women', 2],
		['c', 'Cleo', 'women', 1],
		['d', 'Dan', 'men', 3],
		['e', 'Eli', 'men', 4],
		['f', 'Finn', 'men', 5]
	];
	for (const [fid, given, gender, rank] of entries) {
		desk.write(
			...put('fencer', mixed, fid, {
				given,
				family: given,
				club: '',
				nation: '',
				licence: '',
				rank,
				gender
			})
		);
		desk.write(...put('present', mixed, fid, true));
	}
	desk.write(
		...put('rounds', mixed, [
			{ kind: 'pools', hits: 5 },
			{ kind: 'cut', keep: 4 },
			{ kind: 'de', hits: 15, third: false }
		])
	);
	desk.write(
		...put('pools', mixed, 1, {
			id: 'p1',
			sizes: [6],
			order: entries.map(([fid]) => fid)
		})
	);
	// Fence mixed pool so order is a > d > b > e > c > f (Ada beats everyone despite rank 10!).
	const winOrder = ['a', 'd', 'b', 'e', 'c', 'f'];
	const pool1 = pools(desk.read(), mixed, 1)!.pools[0]!;
	for (const bout of pool1.bouts) {
		const rWins = winOrder.indexOf(bout.right.id) < winOrder.indexOf(bout.left.id);
		const [k, v] = score(
			mixed,
			'p1',
			bout.right.id,
			bout.left.id,
			rWins ? [5, 2] : [2, 5],
			rWins ? 'right' : 'left'
		);
		desk.write(k, v);
	}

	const mixedStage1 = stages(desk.read(), mixed)[0]!;
	const candidates = stageCandidates(mixedStage1)!;
	assert.equal(candidates.complete, true);
	assert.deepEqual(
		candidates.candidates.map((c) => [c.fencer.id, c.group]),
		[
			['a', 'advanced'],
			['d', 'advanced'],
			['b', 'advanced'],
			['e', 'advanced'],
			['c', 'eliminated'],
			['f', 'eliminated']
		]
	);

	// 1. Derive Women's DE from mixed pools.
	const womenDerived = deriveFromStage(mixedStage1, 'women')!;
	assert.deepEqual(womenDerived.order, ['a', 'b', 'c']);
	for (const item of womenDerived.fencers) {
		desk.write(...put('fencer', women, item.id, item.details));
		desk.write(...put('present', women, item.id, true));
	}
	desk.write(...put('rounds', women, [{ kind: 'de', hits: 15, third: false }]));
	desk.write(
		...put('source', women, {
			event: mixed,
			stage: 1,
			draw: womenDerived.draw,
			slice: 'women',
			order: womenDerived.order
		})
	);

	// Child event seeds in mixed-pool order (a=1, b=2, c=3), NOT national rank order (c=1, b=2, a=10)!
	assert.deepEqual(
		[...initialSeeds(desk.read(), women).entries()],
		[
			['a', 1],
			['b', 2],
			['c', 3]
		]
	);
	const womenStage1 = stages(desk.read(), women)[0]!;
	const womenPresent = fencers(desk.read(), women).filter((f) => f.present);
	assert.deepEqual(stageSeeds(womenStage1, womenPresent, [], () => 0, womenDerived.order).order, [
		'a',
		'b',
		'c'
	]);
	assert.equal(sourceStatus(desk.read(), women)!.stale, false);

	// 2. Derive Plate event from the 2 eliminated fencers (c, f).
	const plateDerived = deriveFromStage(mixedStage1, 'eliminated')!;
	assert.deepEqual(plateDerived.order, ['c', 'f']);
	for (const item of plateDerived.fencers) {
		desk.write(...put('fencer', plate, item.id, item.details));
		desk.write(...put('present', plate, item.id, true));
	}
	desk.write(...put('rounds', plate, [{ kind: 'de', hits: 15, third: false }]));
	desk.write(
		...put('source', plate, {
			event: mixed,
			stage: 1,
			draw: plateDerived.draw,
			slice: 'eliminated',
			order: plateDerived.order
		})
	);
	assert.equal(sourceStatus(desk.read(), plate)!.stale, false);

	// 3. Flip a mixed pool score (c beats a and b and d and e): women's seeding & plate become stale!
	for (const opp of ['a', 'b', 'd', 'e']) {
		const [k, v] = score(mixed, 'p1', 'c', opp, [5, 0], 'right');
		desk.write(k, v);
	}
	const womenStatus = sourceStatus(desk.read(), women)!;
	assert.equal(womenStatus.stale, true);
	assert.equal(womenStatus.currentOrder[0], 'c');
	assert.equal(sourceStatus(desk.read(), plate)!.stale, true);

	// 4. Cyclic source links are rejected safely.
	desk.write(
		...put('source', mixed, {
			event: women,
			stage: 1,
			draw: 'x',
			slice: 'all',
			order: ['a']
		})
	);
	assert.equal(sourceStatus(desk.read(), women), null);
});

test('wheelchair two-piste pools assign a second piste, split bouts by piste, and explain second-piste keys', () => {
	const desk = new Log('desk');
	const ev = 'wc-foil';
	const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
	for (const id of ids) {
		desk.write(
			...put('fencer', ev, id, {
				given: id,
				family: 'Para',
				nation: 'GBR',
				club: '',
				licence: '',
				rank: null
			})
		);
		desk.write(...put('present', ev, id, true));
	}
	desk.write(
		...put(
			'rounds',
			ev,
			runnable([
				{ kind: 'pools', hits: 5, wheelchair: true },
				{ kind: 'de', hits: 15, third: false }
			])
		)
	);
	assert.equal(plan(desk.read(), ev)[0]?.kind, 'pools');
	assert.equal((plan(desk.read(), ev)[0] as { wheelchair?: boolean }).wheelchair, true);

	desk.write(keys.pools(ev), { id: 'd1', sizes: [6], order: ids, wheelchair: true });
	desk.write(keys.where(ev, 'pool/d1/1'), { piste: '1', referee: 'Ref 1', official: 'u1' });
	desk.write(keys.where(ev, 'pool/d1/1/2'), { piste: '2', referee: 'Ref 2', official: 'u2' });

	const drawn = pools(desk.read(), ev)!;
	const pool = drawn.pools[0]!;
	assert.equal(pool.where.piste, '1');
	assert.equal(pool.second?.place, 'pool/d1/1/2');
	assert.equal(pool.second?.where.piste, '2');
	assert.equal(pool.second?.where.official, 'u2');
	assert.equal(pool.bouts.filter((b) => b.piste === 1).length, 8);
	assert.equal(pool.bouts.filter((b) => b.piste === 2).length, 7);

	const explained = explain(desk.read(), ev, keys.where(ev, 'pool/d1/1/2'));
	assert.equal(explained.what, 'the piste and referee of a pool (pool 1, piste 2)');
});

test('inspectEntries reads Engarde .fff files, semicolon CSV, UTF-8 BOM, and supports remapping', () => {
	// Luke's exact .fff shape: Surname;Given;DOB;Nation;Club;;Licence;;Rank;
	const fff = [
		'SMITH;Ada;1998;GBR;Norwich Fencing Club;;104233;;5;',
		'KOWALSKI;Jan;1995;POL;Cromer Fencing Club;;209811;;12;',
		'JONES;Bo;2001;GBR;Suffolk Blades;;311004;;;'
	].join('\n');
	const inspected = inspectEntries(fff);
	assert.equal(inspected.format, 'fff');
	if (inspected.format !== 'fff') return;
	assert.equal(inspected.headed, false);
	assert.equal(inspected.unsplit, false);
	assert.deepEqual(entriesFromTable(inspected.rows, inspected.columns, inspected.headed), [
		{
			given: 'Ada',
			family: 'SMITH',
			club: 'Norwich Fencing Club',
			nation: 'GBR',
			licence: '104233',
			dob: '1998',
			rank: 5
		},
		{
			given: 'Jan',
			family: 'KOWALSKI',
			club: 'Cromer Fencing Club',
			nation: 'POL',
			licence: '209811',
			dob: '1995',
			rank: 12
		},
		{
			given: 'Bo',
			family: 'JONES',
			club: 'Suffolk Blades',
			nation: 'GBR',
			licence: '311004',
			dob: '2001',
			rank: null
		}
	]);

	// Explicit leading FFF; header line is stripped cleanly.
	const withHeader = `FFF;FIE;2026;\n${fff}`;
	assert.equal(parseEntries(withHeader).length, 3);

	// European semicolon CSV with BOM and Sport80-style headers.
	const semiCsv =
		'\uFEFFLast Name;First Name;Primary Club;NAT;Membership No;Sex;Seed\n' +
		'Dupont;Claire;Paris UC;FRA;998877;F;2';
	const semi = inspectEntries(semiCsv);
	assert.equal(semi.format, 'csv');
	if (semi.format !== 'csv') return;
	assert.equal(semi.delimiter, ';');
	assert.equal(semi.headed, true);
	assert.deepEqual(parseEntries(semiCsv), [
		{
			given: 'Claire',
			family: 'Dupont',
			club: 'Paris UC',
			nation: 'FRA',
			licence: '998877',
			rank: 2,
			gender: 'women'
		}
	]);

	// User can remap an unrecognized column live before importing.
	const custom = inspectEntries('Name,Club,Reg Ref\nAda Okafor,Salle Paul,55123');
	assert.equal(custom.format, 'csv');
	if (custom.format !== 'csv') return;
	assert.deepEqual(custom.columns, ['name', 'club', '']);
	const remapped = entriesFromTable(custom.rows, ['name', 'club', 'licence'], custom.headed);
	assert.equal(remapped[0]?.licence, '55123');
	assert.deepEqual(detectColumns(custom.rows, false), ['name', 'club', 'rank']);

	// Pipe-delimited lines that fail to split trigger the unsplit sanity warning.
	const piped = inspectEntries('SMITH|Ada|GBR|Norwich FC|104233\nJONES|Bo|GBR|Cromer FC|209811');
	assert.equal(piped.format, 'csv');
	if (piped.format !== 'csv') return;
	assert.equal(piped.unsplit, true);
});

test('inspectEntries and parseEntries strip leading list bullets, checkboxes, and numbers', () => {
	const bulleted = [
		'* Макс Мухутдинов',
		'* Айдос',
		'- Ada Okafor, Salle Paul, 3',
		'- [x] Bo Lindqvist',
		'- [ ] Cy Harris',
		'\u2013 Dan Patel',
		'\u2014 Eva Novak',
		'• Frank Weber',
		'•Grace Li',
		'1. Hannah Kim, Bath FC',
		'2) Ivan Petrov',
		'* ',
		'3.'
	].join('\n');

	assert.deepEqual(parseEntries(bulleted), [
		{ given: 'Макс', family: 'Мухутдинов', club: '', nation: '', licence: '', rank: null },
		{ given: '', family: 'Айдос', club: '', nation: '', licence: '', rank: null },
		{ given: 'Ada', family: 'Okafor', club: 'Salle Paul', nation: '', licence: '', rank: 3 },
		{ given: 'Bo', family: 'Lindqvist', club: '', nation: '', licence: '', rank: null },
		{ given: 'Cy', family: 'Harris', club: '', nation: '', licence: '', rank: null },
		{ given: 'Dan', family: 'Patel', club: '', nation: '', licence: '', rank: null },
		{ given: 'Eva', family: 'Novak', club: '', nation: '', licence: '', rank: null },
		{ given: 'Frank', family: 'Weber', club: '', nation: '', licence: '', rank: null },
		{ given: 'Grace', family: 'Li', club: '', nation: '', licence: '', rank: null },
		{ given: 'Hannah', family: 'Kim', club: 'Bath FC', nation: '', licence: '', rank: null },
		{ given: 'Ivan', family: 'Petrov', club: '', nation: '', licence: '', rank: null }
	]);

	// Preview rows themselves are clean too.
	const inspected = inspectEntries('* Макс Мухутдинов\n* Айдос');
	assert.equal(inspected.format, 'csv');
	if (inspected.format === 'csv') {
		assert.deepEqual(inspected.rows, [['Макс Мухутдинов'], ['Айдос']]);
	}

	// Only stray bullets become empty rather than creating bogus fencers.
	assert.deepEqual(inspectEntries('*\n-\n1.'), { format: 'empty' });

	// Non-name first columns (e.g. German club names starting with "1. ") are untouched.
	assert.deepEqual(parseEntries('Club,Name\n1. FC Nürnberg,Max Mustermann'), [
		{
			given: 'Max',
			family: 'Mustermann',
			club: '1. FC Nürnberg',
			nation: '',
			licence: '',
			rank: null
		}
	]);
});

test('drawnDeStage runs placement matches from L8 and cascades score corrections cleanly', () => {
	const desk = new Log('desk');
	const ids = Array.from({ length: 8 }, (_, i) => `f${i + 1}`);
	ids.forEach((id, i) => {
		enter(desk, id, `Fencer ${i + 1}`, '', i + 1);
		desk.write(keys.present(event, id), true);
	});
	const spec = runnable([{ kind: 'de', hits: 15, third: true, placement: 8 }]);
	assert.equal(spec[0]?.kind, 'de');
	if (spec[0]?.kind === 'de') assert.equal(spec[0].placement, 8);
	desk.write(keys.rounds(event), spec);
	desk.write(keys.tableau(event), {
		id: 't1',
		pools: '',
		seeds: ids,
		third: true,
		placement: 8
	});

	// Fence every bout with top winning so every place 1..8 is decided.
	for (let guard = 0; guard < 20; guard++) {
		const tab = tableau(desk.read(), event)!;
		if (!tab.ready.length) break;
		for (const bout of tab.ready) {
			desk.write(
				...tableScore(
					event,
					tab.id,
					bout.key,
					[bout.top!.fencer.id, bout.bottom!.fencer.id],
					[15, 10],
					'top'
				)
			);
		}
	}
	const done = tableau(desk.read(), event)!;
	assert.equal(done.finished, true);
	assert.equal(done.remaining, 0);
	assert.equal(done.placements.length, 4); // 3rd, 5th-8th SF, 5th-6th, 7th-8th
	assert.ok(done.third);
	assert.deepEqual(
		done.places.map((row) => row.place),
		[1, 2, 3, 4, 5, 6, 7, 8]
	);

	// Flipping a quarter-final score invalidates dependent placement bouts immediately.
	const qf1 = done.tables[0]!.bouts[0]!;
	desk.write(
		...tableScore(
			event,
			done.id,
			qf1.key,
			[qf1.top!.fencer.id, qf1.bottom!.fencer.id],
			[10, 15],
			'bottom'
		)
	);
	const afterFlip = tableau(desk.read(), event)!;
	assert.equal(afterFlip.finished, false);
	assert.ok(afterFlip.remaining > 0);
	const affected = new Set([qf1.top!.fencer.id, qf1.bottom!.fencer.id]);
	const changed = tableauBouts(afterFlip);
	for (const old of tableauBouts(done)) {
		if (old.key === qf1.key) continue;
		const next = changed.find((b) => b.key === old.key)!;
		const same =
			next.top?.fencer.id === old.top?.fencer.id &&
			next.bottom?.fencer.id === old.bottom?.fencer.id;
		assert.deepEqual(next.hits, same ? old.hits : null, old.key);
		if (affected.has(old.top!.fencer.id) || affected.has(old.bottom!.fencer.id)) {
			assert.equal(next.winner, null, old.key);
		}
	}
	// Both laptops edit the same feeder. Neither branch may settle a place
	// until a review supersedes the conflicting entries.
	const peer = new Log('peer', desk.entries);
	const pair: [string, string] = [qf1.top!.fencer.id, qf1.bottom!.fencer.id];
	desk.write(...tableScore(event, done.id, qf1.key, pair, [15, 9], 'top'));
	peer.write(...tableScore(event, done.id, qf1.key, pair, [9, 15], 'bottom'));
	sync(desk, peer);
	for (const log of [desk, peer]) {
		const pending = tableau(log.read(), event)!;
		assert.equal(pending.tables[0]!.bouts[0]!.winner, null);
		assert.equal(standings(log.read(), event)?.final, false);
	}
	desk.write(...tableScore(event, done.id, qf1.key, pair, [15, 8], 'top'));
	sync(peer, desk);
	assert.deepEqual(tableau(peer.read(), event)?.places, done.places);
	assert.equal(standings(peer.read(), event)?.final, true);
});

test('drawnDeStage runs repêchage (16->8 with placements) and BF Format 5 (64->32 repêchage -> L32 placement)', () => {
	// 1. 16->8 repêchage with placement matches from L8 in the Final of 8.
	const desk = new Log('desk');
	const ids16 = Array.from({ length: 16 }, (_, i) => `p${i + 1}`);
	ids16.forEach((id, i) => {
		enter(desk, id, `Rep ${i + 1}`, '', i + 1);
		desk.write(keys.present(event, id), true);
	});
	// Runnable clamps placement > 8 down to 8 when repêchage is enabled.
	const clamped = runnable([{ kind: 'de', hits: 15, third: true, placement: 16, repechage: 16 }]);
	assert.equal(clamped[0]?.kind === 'de' && clamped[0].placement, 8);
	desk.write(keys.rounds(event), clamped);
	desk.write(keys.tableau(event), {
		id: 'r1',
		pools: '',
		seeds: ids16,
		third: true,
		placement: 8,
		repechage: 16
	});

	for (let guard = 0; guard < 30; guard++) {
		const tab = tableau(desk.read(), event)!;
		if (!tab.ready.length) break;
		for (const bout of tab.ready) {
			desk.write(
				...tableScore(
					event,
					tab.id,
					bout.key,
					[bout.top!.fencer.id, bout.bottom!.fencer.id],
					[15, 11],
					'top'
				)
			);
		}
	}
	const tab16 = tableau(desk.read(), event)!;
	assert.equal(tab16.finished, true);
	assert.equal(tab16.repechageFrom, 16);
	assert.equal(tab16.repechage.length, 2);
	assert.equal(tab16.final.length, 3);
	assert.ok(tableauRounds(tab16).length >= 10);
	assert.ok(tableauBouts(tab16).length >= 30);
	assert.deepEqual(
		standings(desk.read(), event)!.places.map((row) => row.place),
		Array.from({ length: 16 }, (_, i) => i + 1)
	);

	// 2. BF Format 5: 64 -> 32 repêchage stage feeding a complete L32 with full placement matches.
	const bf = new Log('bf');
	const ids64 = Array.from({ length: 64 }, (_, i) => `b${i + 1}`);
	ids64.forEach((id, i) => {
		enter(bf, id, `BF ${i + 1}`, '', i + 1);
		bf.write(keys.present(event, id), true);
	});
	bf.write(
		keys.rounds(event),
		runnable([
			{ kind: 'de', hits: 15, third: false, to: 32, repechage: 64 },
			{ kind: 'de', hits: 15, third: true, placement: 32 }
		])
	);
	bf.write(keys.tableau(event, 1), {
		id: 'bf1',
		pools: '',
		seeds: ids64,
		third: false,
		to: 32,
		repechage: 64
	});
	for (let guard = 0; guard < 20; guard++) {
		const tab = tableau(bf.read(), event, 1)!;
		if (!tab.ready.length) break;
		for (const bout of tab.ready) {
			bf.write(
				...tableScore(
					event,
					tab.id,
					bout.key,
					[bout.top!.fencer.id, bout.bottom!.fencer.id],
					[15, 12],
					'top'
				)
			);
		}
	}
	const s1 = tableau(bf.read(), event, 1)!;
	assert.equal(s1.finished, true);
	assert.equal(s1.advancing.length, 32);

	const st = stages(bf.read(), event);
	const s2Seeds = stageSeeds(st[1]!, fencers(bf.read(), event), [], () => 0);
	assert.equal(s2Seeds.order.length, 32);
	bf.write(keys.tableau(event, 2), {
		id: 'bf2',
		pools: s1.id,
		seeds: s2Seeds.order,
		third: true,
		placement: 32
	});
	for (let guard = 0; guard < 30; guard++) {
		const tab = tableau(bf.read(), event, 2)!;
		if (!tab.ready.length) break;
		for (const bout of tab.ready) {
			bf.write(
				...tableScore(
					event,
					tab.id,
					bout.key,
					[bout.top!.fencer.id, bout.bottom!.fencer.id],
					[15, 9],
					'top'
				)
			);
		}
	}
	const finalStandings = standings(bf.read(), event)!;
	assert.equal(finalStandings.final, true);
	assert.equal(finalStandings.places.length, 64);
	assert.deepEqual(
		finalStandings.places.map((row) => row.place),
		Array.from({ length: 64 }, (_, i) => i + 1)
	);
});

test('format presets stay runnable, match uniquely, and support exact-position insert and reorder', () => {
	// Every preset is already runnable and matches itself uniquely.
	for (const preset of FORMAT_PRESETS) {
		assert.deepEqual(runnable(preset.rounds), preset.rounds, `${preset.id} should be runnable`);
		// The junior zonal and World Cup formats differ only in their regulations.
		assert.equal(matchingPreset(preset.rounds, preset.regulations ?? LOCAL_RULES), preset.id);
	}
	assert.equal(
		matchingPreset([
			{ kind: 'pools', hits: 7 },
			{ kind: 'de', hits: 15, third: false }
		]),
		null
	);

	// Exact-position insertion: inserting a DE before another stage defaults to qualifying (to: 16).
	const base = FORMAT_PRESETS.find((p) => p.id === 'standard')!.rounds;
	const withMidDe = insertRoundAt(base, 1, 'de');
	assert.deepEqual(withMidDe, [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: false, to: 16 },
		{ kind: 'de', hits: 15, third: false }
	]);
	// Inserting at the end of pools-only adds a complete DE.
	const appendedDe = insertRoundAt([{ kind: 'pools', hits: 5 }], 1, 'de');
	assert.equal(matchingPreset(appendedDe), 'standard');

	// Reordering moves a pool round together with its trailing cut, and refuses moving across a complete DE.
	const custom = runnable([
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 80, percent: true },
		{ kind: 'pools', hits: 10 },
		{ kind: 'de', hits: 15, third: false }
	]);
	assert.equal(canMoveRound(custom, 0, -1), false);
	assert.equal(canMoveRound(custom, 0, 1), true);
	assert.equal(canMoveRound(custom, 2, -1), true);
	assert.equal(canMoveRound(custom, 2, 1), false); // cannot cross complete DE
	assert.equal(canMoveRound(custom, 3, -1), false); // complete DE stays last
	assert.equal(
		canMoveRound(custom, 2, -1, (i) => i === 0),
		false
	); // respects locked stages
	assert.deepEqual(moveRound(custom, 2, -1), [
		{ kind: 'pools', hits: 10 },
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 80, percent: true },
		{ kind: 'de', hits: 15, third: false }
	]);
});

test('two-wave exempt check-in: unchecked exempt fencers skip round 1 and only checked-in ones join round 2', () => {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
	ids.forEach((id, index) => {
		desk.write(keys.fencer(event, id), {
			given: id.toUpperCase(),
			family: 'Fencer',
			nation: 'GBR',
			club: `Club ${index}`,
			rank: index + 1
		});
		// At 09:00 check-in 1, only non-exempt fencers (c..h) check in; exempt (a, b) have not arrived yet.
		if (index >= 2) desk.write(keys.present(event, id), true);
	});
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 4 },
		{ kind: 'pools', hits: 5, exempt: 2 },
		{ kind: 'de', hits: 15, third: false }
	]);

	// Exempt list comes from entered top-2 (a, b) even though they are not checked in at 09:00.
	const presentWave1 = fencers(desk.read(), event).filter((f) => f.present);
	let current = stages(desk.read(), event);
	const s1 = stageSeeds(current[0]!, presentWave1, ['a', 'b'], () => 0);
	assert.deepEqual(s1.order, ['c', 'd', 'e', 'f', 'g', 'h']);
	assert.deepEqual(s1.exempt, ['a', 'b']);

	desk.write(keys.pools(event, 1), {
		id: 'p1',
		sizes: [6],
		order: s1.order,
		exempt: s1.exempt
	});
	const p1 = pools(desk.read(), event, 1)!;
	for (const bout of p1.pools[0]!.bouts) {
		const rightBetter = ids.indexOf(bout.right.id) < ids.indexOf(bout.left.id);
		const [key, value] = score(
			event,
			'p1',
			bout.right.id,
			bout.left.id,
			rightBetter ? [5, 1] : [1, 5],
			rightBetter ? 'right' : 'left'
		);
		desk.write(key, value);
	}

	// Wave 2 check-in: 'a' checks in before round 2, while 'b' is a no-show.
	desk.write(keys.present(event, 'a'), true);
	const presentWave2 = fencers(desk.read(), event).filter((f) => f.present);
	current = stages(desk.read(), event);
	const s2 = stageSeeds(current[1]!, presentWave2, ['a', 'b'], () => 0);
	assert.deepEqual(s2.joining, ['a']);
	assert.deepEqual(s2.absentExempt, ['b']);
	assert.deepEqual(s2.order, ['a', 'c', 'd', 'e', 'f']);

	// Once round 2 (which accepts exempt) is drawn, no exempt fencers linger for later stages.
	desk.write(keys.pools(event, 2), {
		id: 'p2',
		sizes: [5],
		order: s2.order,
		after: 'p1'
	});
	const p2 = pools(desk.read(), event, 2)!;
	assert.deepEqual(p2.exempt, []);
});

test('FIE-seeded events separate pools by nation ahead of club (o.68.2) and fence compatriots first (o.70.3)', () => {
	const desk = new Log('desk');
	// 8 fencers across 2 pools of 4: two pairs of compatriots from distinct clubs (FRA and ITA),
	// plus 4 other nations. Serpentine alone puts seeds 1 & 4 (both FRA) in Pool 1 and 2 & 3 (both ITA) in Pool 2.
	const roster: [string, string, string, number][] = [
		['f1', 'FRA', 'Paris A', 1],
		['f2', 'ITA', 'Rome A', 2],
		['f3', 'ITA', 'Milan B', 3],
		['f4', 'FRA', 'Lyon B', 4],
		['f5', 'GBR', 'Salle Paul', 5],
		['f6', 'USA', 'NYAC', 6],
		['f7', 'GER', 'Tauber', 7],
		['f8', 'JPN', 'Tokyo', 8]
	];
	for (const [id, nation, club, rank] of roster) {
		desk.write(keys.fencer(event, id), { given: id, family: 'X', nation, club, rank });
		desk.write(keys.present(event, id), true);
	}
	desk.write(...put('rankings', event, ['fie']));
	assert.equal(separateByNation(desk.read(), event), true);

	const seeded = fencers(desk.read(), event).map((fencer, index) => ({
		...fencer,
		seed: index + 1
	}));
	const composed = arrange(seeded, [4, 4], false, true);
	// Every pool should have at most 1 FRA and at most 1 ITA (no nation clashes).
	assert.equal(composed.clashes.length, 0);
	for (const poolIds of composed.pools) {
		const nations = poolIds.map((id) => roster.find(([r]) => r === id)![1]);
		assert.equal(new Set(nations).size, nations.length);
	}

	// Verify drawnRound flags byNation and orders same-nation fencers to fence each other first (o.70.3).
	const desk2 = new Log('desk2');
	const clashRoster: [string, string, string, number][] = [
		['g1', 'GBR', 'Club Alpha', 1],
		['g2', 'FRA', 'Club Beta', 2],
		['g3', 'ITA', 'Club Gamma', 3],
		['g4', 'GBR', 'Club Delta', 4]
	];
	for (const [id, nation, club, rank] of clashRoster) {
		desk2.write(keys.fencer(event, id), { given: id, family: 'Y', nation, club, rank });
		desk2.write(keys.present(event, id), true);
	}
	desk2.write(...put('rankings', event, ['fie']));
	desk2.write(keys.pools(event, 1), {
		id: 'fie1',
		sizes: [4],
		order: clashRoster.map(([id]) => id)
	});
	const drawn = pools(desk2.read(), event, 1)!;
	assert.equal(drawn.byNation, true);
	const firstBout = drawn.pools[0]!.bouts[0]!;
	assert.deepEqual([firstBout.right.nation, firstBout.left.nation], ['GBR', 'GBR']);

	// Domestic GBR ranking keeps byNation = false.
	desk2.write(...put('rankings', event, ['GBR']));
	assert.equal(separateByNation(desk2.read(), event), false);
	assert.equal(pools(desk2.read(), event, 1)!.byNation, false);
});

test('Fency presets: fie_cut eliminates 25% and drawFieBands draws adjacent pairs (o.87.2)', () => {
	const cutPreset = FORMAT_PRESETS.find((p) => p.id === 'fie_cut')!;
	assert.deepEqual(cutPreset.rounds[1], { kind: 'cut', keep: 75, percent: true });

	const ids = Array.from({ length: 16 }, (_, i) => `e${i + 1}`);
	// Deterministic reversing RNG flips every band cleanly without leaking across bands.
	let step = 16;
	const reverseRng = () => --step / 16;
	const banded = drawFieBands(ids, reverseRng);
	assert.deepEqual(banded.slice(0, 2).toSorted(), ['e1', 'e2']);
	assert.deepEqual(banded.slice(2, 4).toSorted(), ['e3', 'e4']);
	assert.deepEqual(banded.slice(4, 8).toSorted(), ['e5', 'e6', 'e7', 'e8']);
	assert.deepEqual(banded.slice(8, 16).toSorted(), [
		'e10',
		'e11',
		'e12',
		'e13',
		'e14',
		'e15',
		'e16',
		'e9'
	]);
	for (let i = 0; i < ids.length; i += 2)
		assert.deepEqual(banded.slice(i, i + 2), ids.slice(i, i + 2).toReversed());
	assert.deepEqual(banded.slice(0, 2), ['e2', 'e1']);
	assert.deepEqual(banded.slice(2, 4), ['e4', 'e3']);
});

test('FIE Senior World Cup (o.85-o.87): top 16 exempt + top 16 pool bypass + prelim DE to 32 + absent exempt empty slot', () => {
	const desk = new Log('desk');
	// 100 entered fencers: ranks 1..16 exempt from pools & prelim DE; ranks 17..100 fence pools (84 fencers = 12 pools of 7).
	const ids = Array.from({ length: 100 }, (_, i) => `f${String(i + 1).padStart(3, '0')}`);
	const nations = [
		'FRA',
		'ITA',
		'USA',
		'JPN',
		'KOR',
		'HUN',
		'GER',
		'GBR',
		'ESP',
		'POL',
		'CHN',
		'EGY'
	];
	ids.forEach((id, index) => {
		desk.write(keys.fencer(event, id), {
			given: `Fencer${index + 1}`,
			family: `N${index + 1}`,
			nation: nations[index % nations.length]!,
			club: `Club ${index % 20}`,
			rank: index + 1
		});
		// Everyone checks in EXCEPT exempt seed 3 (f003), testing o.87.3 empty-slot walkover!
		if (id !== 'f003') desk.write(keys.present(event, id), true);
	});
	const wcPreset = FORMAT_PRESETS.find((p) => p.id === 'fie_world_cup')!;
	desk.write(keys.rounds(event), wcPreset.rounds);
	desk.write(...put('rankings', event, ['fie']));

	const exemptNow = ids.slice(0, 16);
	const present = fencers(desk.read(), event).filter((f) => f.present);

	// Stage 1: Pools (84 fencers -> 12 pools of 7).
	let current = stages(desk.read(), event);
	assert.equal(current.length, 3);
	const s1 = stageSeeds(current[0]!, present, exemptNow, () => 0);
	assert.equal(s1.order.length, 84);
	assert.deepEqual(s1.exempt, exemptNow);
	desk.write(keys.pools(event, 1), {
		id: 'p1',
		sizes: Array.from({ length: 12 }, () => 7),
		order: s1.order,
		exempt: s1.exempt
	});

	// Score all pool bouts: lower numeric id wins 5-k with slightly varied hits across pools so no
	// unintended tie lands on the 25% cut line (ceil(84 * 0.75) = 63 advance: 16 bypass + 47 prelim).
	const p1 = pools(desk.read(), event, 1)!;
	p1.pools.forEach((pool, poolIdx) => {
		for (const bout of pool.bouts) {
			const rightWins = bout.right.id < bout.left.id;
			const loserHits = (poolIdx % 4) + (bout.right.id.endsWith('0') ? 0 : 1);
			const clamped = Math.min(4, loserHits);
			const [k, v] = score(
				event,
				'p1',
				bout.right.id,
				bout.left.id,
				rightWins ? [5, clamped] : [clamped, 5],
				rightWins ? 'right' : 'left'
			);
			desk.write(k, v);
		}
	});

	// Stage 2: Prelim DE (25% cut keeps >= 63; top 16 bypass -> remaining fence Prelim DE to 32).
	current = stages(desk.read(), event);
	const s2 = stageSeeds(current[1]!, present, exemptNow, () => 0);
	assert.equal(s2.bypassed.length, 16);
	assert.ok(s2.order.length >= 47 && s2.order.length <= 63);
	assert.deepEqual(s2.exempt, exemptNow);

	desk.write(keys.tableau(event, 1), {
		id: 'prelim',
		pools: 'p1',
		seeds: s2.order,
		to: 32,
		bypass: s2.bypassed,
		exempt: s2.exempt
	});
	// Complete all Prelim DE bouts (higher seed wins 15-8).
	for (let pass = 0; pass < 4; pass++) {
		const prelim = tableau(desk.read(), event, 1)!;
		if (prelim.finished) break;
		for (const bout of prelim.ready) {
			const [k, v] = tableScore(
				event,
				prelim.id,
				bout.key,
				[bout.top!.fencer.id, bout.bottom!.fencer.id],
				[15, 8],
				'top'
			);
			desk.write(k, v);
		}
	}
	const prelimDone = tableau(desk.read(), event, 1)!;
	assert.equal(prelimDone.finished, true);
	assert.equal(prelimDone.advancing.length, 32);
	assert.equal(prelimDone.bypassed.length, 16);
	assert.equal(prelimDone.stale, false);

	// Stage 3: Main T64 (16 exempt slots with f003 absent as "", 16 bypassed as seeds 17..32, 32 prelim winners as 33..64).
	current = stages(desk.read(), event);
	const s3 = stageSeeds(current[2]!, present, exemptNow, () => 0);
	assert.equal(s3.order.length, 64);
	assert.equal(s3.order[2], ''); // Seed 3 (f003) absent -> empty slot preserved under o.87.3!
	assert.deepEqual(s3.order.slice(16, 32), s2.bypassed);
	assert.equal(s3.order.slice(32, 64).length, 32);
	assert.deepEqual(s3.absentExempt, ['f003']);

	desk.write(keys.tableau(event, 2), {
		id: 'main64',
		pools: prelimDone.id,
		seeds: s3.order,
		exempt: s3.joining,
		fieBands: true
	});
	let main = tableau(desk.read(), event, 2)!;
	assert.equal(main.stale, false);
	// 63 active fencers (seed 3 is empty), and seed 62 gets a round-1 walkover!
	assert.equal(main.seeds.length, 63);
	const seed17 = main.seeds.find((s) => s.fencer.id === s2.bypassed[0]);
	assert.equal(seed17?.seed, 17); // Seed 17 did NOT shift to 16!
	const seed62Bout = main.tables[0]!.bouts.find(
		(b) => b.top?.seed === 62 || b.bottom?.seed === 62
	)!;
	assert.equal(seed62Bout.bye, true);
	assert.ok(seed62Bout.winner);

	// Fence Main T64 down to champion and check final standings cover all 99 active fencers (no duplicate places).
	for (let round = 0; round < 6; round++) {
		main = tableau(desk.read(), event, 2)!;
		if (main.finished) break;
		for (const bout of main.ready) {
			const [k, v] = tableScore(
				event,
				main.id,
				bout.key,
				[bout.top!.fencer.id, bout.bottom!.fencer.id],
				[15, 10],
				'top'
			);
			desk.write(k, v);
		}
	}
	const finalStandings = standings(desk.read(), event)!;
	assert.equal(finalStandings.places.length, 99);
	assert.equal(finalStandings.places[0]!.place, 1);
	assert.equal(finalStandings.places.at(-1)!.place, 99);
});

test('a late entrant added to round 1 after round 2 is drawn always flags round 2 stale, even when placing last', () => {
	const desk = new Log('dt');
	const ev = 'ev-combined-late';
	const ids = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
	for (const [i, id] of ids.entries()) {
		desk.write(
			...put('fencer', ev, id, {
				given: id,
				family: '',
				club: '',
				nation: 'GBR',
				licence: '',
				rank: i + 1
			})
		);
		desk.write(...put('present', ev, id, true));
	}
	desk.write(
		...put('rounds', ev, [
			{ kind: 'pools', hits: 5 },
			{ kind: 'pools', hits: 5 }
		])
	);
	desk.write(...put('pools', ev, 1, { id: 'p1', sizes: [6], order: ids, exempt: [] }));
	const r1 = pools(desk.read(), ev, 1)!;
	for (const bout of r1.pools[0]!.bouts) {
		const rightWins = bout.right.id < bout.left.id;
		desk.write(
			...score(
				ev,
				r1.draw,
				bout.right.id,
				bout.left.id,
				rightWins ? [5, 2] : [2, 5],
				rightWins ? 'right' : 'left'
			)
		);
	}
	// Draw round 2 from the 6-fencer round 1 ranking (no cut).
	const r1Done = pools(desk.read(), ev, 1)!;
	desk.write(
		...put('pools', ev, 2, {
			id: 'p2',
			sizes: [6],
			order: r1Done.ranking.map((line) => line.id),
			after: 'p1',
			exempt: []
		})
	);
	assert.equal(pools(desk.read(), ev, 2)!.stale, false);

	// Concurrent offline laptop adds late fencer f7 to round 1 and scores all their bouts as losses (last place).
	desk.write(
		...put('fencer', ev, 'f7', {
			given: 'Late',
			family: 'Entrant',
			club: '',
			nation: 'GBR',
			licence: '',
			rank: null
		})
	);
	desk.write(...put('present', ev, 'f7', true));
	desk.write(...put('late', ev, 'p1', 'f7', { pool: 0 }));
	const r1WithLate = pools(desk.read(), ev, 1)!;
	for (const bout of r1WithLate.pools[0]!.bouts) {
		if (bout.result) continue;
		const f7Right = bout.right.id === 'f7';
		desk.write(
			...score(
				ev,
				r1WithLate.draw,
				bout.right.id,
				bout.left.id,
				f7Right ? [1, 5] : [5, 1],
				f7Right ? 'left' : 'right'
			)
		);
	}

	// Round 1 is complete again and f7 finished 7th (last), yet round 2 MUST be stale and overall standings must not lose f7.
	const r2 = pools(desk.read(), ev, 2)!;
	assert.equal(r2.stale, true);
	assert.ok(r2.eliminated.some((row) => row.fencer.id === 'f7'));
});

test('headerless split-name lists retain the first row even when the surname looks like a heading', () => {
	const csv = 'Fencer1,Alex,Alpha,1\nFencer2,Bo,Beta,2';
	const table = inspectEntries(csv);
	assert.ok(table.format === 'csv');
	assert.equal(table.headed, false);
	assert.deepEqual(table.columns, ['family', 'given', 'club', 'rank']);
	assert.equal(parseEntries(csv)[0]?.family, 'Fencer1');
});

test('entry sheets preserve empty leading fields, quoted delimiters and split multilingual names', () => {
	const sheet = inspectEntries(
		'Nom;Prénom;Club;BF Ref;National Ranking\n;;"Salle; West";0042;9\nLune;Zoé;City;0043;2'
	);
	assert.ok(sheet.format === 'csv');
	assert.deepEqual(sheet.columns, ['family', 'given', 'club', 'licence', 'rank']);
	assert.deepEqual(sheet.rows[1], ['', '', 'Salle; West', '0042', '9']);
	assert.deepEqual(
		entriesFromTable(sheet.rows, sheet.columns, true).map((row) => row.given),
		['Zoé']
	);
	assert.deepEqual(
		detectColumns(
			[['Last_Name', 'First-name', 'Home Nation', 'FIE ID', 'Membership status']],
			true
		),
		['family', 'given', 'homeNation', 'licence', '']
	);
});

test('partial updates preserve omitted roster fields and honour privacy even on unchanged entries', () => {
	const prior = {
		id: 'f',
		name: 'Ada Bell',
		present: false,
		given: 'Ada',
		family: 'Bell',
		rank: 9,
		second: 4,
		club: 'City',
		nation: 'GBR',
		licence: '123',
		gender: 'women' as const
	};
	const sparse = { given: 'Ada', family: 'Bell', rank: null, club: '', nation: '', licence: '123' };
	const hide = mergeEntries([prior], [{ ...sparse, hidden: true }], false);
	assert.deepEqual(hide.changed[0]?.[1], {
		...sparse,
		club: 'City',
		nation: 'GBR',
		gender: 'women',
		rank: 9,
		second: 4,
		hidden: true
	});
	assert.equal(
		mergeEntries([prior], [{ ...sparse, licence: '', club: 'New', hidden: true }], false)
			.doubtful[0]?.merged.hidden,
		true
	);
	assert.equal(
		mergeEntries([prior], [{ ...sparse, licence: '', club: 'City' }], false).same.length,
		1
	);
	assert.equal(
		mergeEntries([{ ...prior, hidden: true }], [{ ...sparse, club: 'New' }], false).changed[0]?.[1]
			.hidden,
		true
	);
});

test('resolving a namesake uses the latest ranking and privacy after earlier updates', () => {
	const prior = {
		id: 'f',
		name: 'Ada Bell',
		present: false,
		given: 'Ada',
		family: 'Bell',
		rank: 7,
		club: 'City',
		licence: 'A',
		nation: 'GBR'
	};
	const next = { ...prior, club: 'West', rank: null, licence: '' };
	const merged = mergeEntries([prior], [{ ...prior, rank: 2, hidden: true }, next], false);
	const live = { ...prior, ...merged.changed[0]?.[1] };
	const result = updatedEntry(live, merged.doubtful[0]!.adds, false);
	assert.equal(result.rank, 2);
	assert.equal(result.hidden, true);
	assert.equal(result.club, 'West');
});

test('roster imports distinguish issuers and flag conflicts before changing a licence holder', () => {
	const a = {
		id: 'a',
		name: 'Ada ONE',
		given: 'Ada',
		family: 'ONE',
		nation: 'GBR',
		club: 'City',
		licence: '123456',
		rank: 4,
		present: true
	};
	const b = { ...a, given: 'Ben', nation: 'CAN' };
	assert.deepEqual(mergeEntries([a], [b], false).added, [b]);
	assert.equal(mergeEntries([], [a, b], false).added.length, 2);
	assert.equal(mergeEntries([a], [{ ...b, licence: 'GBR 123456' }], false).doubtful.length, 1);
	assert.equal(
		mergeEntries([a], [{ ...a, licence: 'GBR123456', rank: 1 }], true).changed[0]?.[1].rank,
		4
	);
	const bare = { ...a, club: '', licence: '' };
	assert.equal(mergeEntries([bare], [{ ...bare, rank: 1 }], false).doubtful.length, 1);
});

test('a reopened pool retracts qualification and a restored result revalidates the saved DE', () => {
	const desk = new Log('director');
	const ids = ['a', 'b', 'c'];
	for (const id of ids) {
		enter(desk, id, id.toUpperCase());
		desk.write(keys.present(event, id), true);
	}
	const phases = () => stages(desk.read(), event).map((stage) => stage.phase);
	assert.deepEqual(phases(), ['ready', 'waiting']);
	desk.write(keys.pools(event), { id: 'p', order: ids, sizes: [3] });
	assert.deepEqual(phases(), ['drawn', 'waiting']);
	const first = score(event, 'p', 'a', 'b', [5, 1], 'right');
	desk.write(...first);
	assert.deepEqual(phases(), ['fencing', 'waiting']);
	desk.write(...score(event, 'p', 'a', 'c', [5, 2], 'right'));
	desk.write(...score(event, 'p', 'b', 'c', [5, 3], 'right'));
	assert.deepEqual(phases(), ['complete', 'ready']);
	const other = new Log('second', desk.entries);
	desk.write(keys.tableau(event), { id: 't', pools: 'p', seeds: ids });
	desk.write(...tableScore(event, 't', '4/2', ['c', 'b'], [15, 12], 'top'));
	assert.deepEqual(phases(), ['complete', 'fencing']);
	desk.write(...tableScore(event, 't', '2/1', ['a', 'c'], [15, 10], 'top'));
	assert.equal(standings(desk.read(), event)?.final, true);
	desk.write(first[0], null);
	assert.deepEqual(phases(), ['fencing', 'stale']);
	assert.equal(standings(desk.read(), event)?.final, false);
	desk.write(...first);
	assert.deepEqual(phases(), ['complete', 'complete']);
	other.write(...score(event, 'p', 'a', 'b', [1, 5], 'left'));
	sync(desk, other);
	assert.deepEqual(phases(), ['disputed', 'stale']);
	assert.equal(standings(other.read(), event)?.final, false);
	desk.write(...first);
	sync(desk, other);
	assert.equal(standings(other.read(), event)?.final, true);
	other.write(keys.tableau(event), { id: 'second', pools: 'p', seeds: ids });
	desk.write(keys.tableau(event), { id: 'replacement', pools: 'p', seeds: ids });
	sync(desk, other);
	assert.deepEqual(phases(), ['complete', 'contested']);
	assert.equal(stages(other.read(), event)[1]?.phase, 'contested');
});

test('second round of pools separates earlier-round poolmates (3 pools of 5)', () => {
	const desk = new Log('director');
	const ev = 'two-round-3x5';
	desk.write(
		...put('rounds', ev, [
			{ kind: 'pools', hits: 5 },
			{ kind: 'pools', hits: 5 }
		])
	);
	const clubs = [
		'Leo',
		'Leo',
		'Leo',
		'Leo',
		'Leo',
		'Leo',
		'Alpha',
		'Alpha',
		'Beta',
		'Beta',
		'Gamma',
		'Delta',
		'Epsilon',
		'Zeta',
		'Eta'
	];
	const ids = clubs.map((_, i) => `f${String(i + 1).padStart(2, '0')}`);
	ids.forEach((id, i) => {
		desk.write(
			...put('fencer', ev, id, {
				given: `Fencer${i + 1}`,
				family: `Test${i + 1}`,
				club: clubs[i]!,
				nation: 'USA',
				licence: '',
				rank: i + 1
			})
		);
		desk.write(...put('present', ev, id, true));
	});
	const r1Seeded = ids.map((id, i) => ({ id, rank: i + 1, club: clubs[i]!, seed: i + 1 }));
	const r1Made = arrange(r1Seeded, [5, 5, 5], false, false, false);
	desk.write(
		...put('pools', ev, 1, { id: 'r1', sizes: [5, 5, 5], order: ids, made: r1Made, exempt: [] })
	);

	// Score every Round 1 bout strictly in seed order (worst case for Round 2 rematches).
	const r1Stage = stages(desk.read(), ev)[0]!;
	assert.equal(r1Stage.kind, 'pools');
	const r1Drawn = r1Stage.drawn!;
	for (const pool of r1Drawn.pools) {
		for (const bout of pool.bouts) {
			const rightHigher = bout.right.seed < bout.left.seed;
			desk.write(
				...score(
					ev,
					r1Drawn.draw,
					bout.right.id,
					bout.left.id,
					rightHigher ? [5, 2] : [2, 5],
					rightHigher ? 'right' : 'left'
				)
			);
		}
	}

	const r2Stage = stages(desk.read(), ev)[1]!;
	assert.equal(r2Stage.kind, 'pools');
	assert.ok(r2Stage.before?.priorPools, 'Round 1 handoff carries priorPools');
	const r2Order = r2Stage.before.ranking.map((line) => line.id);
	const byId = new Map(r2Stage.before.ranking.map((line) => [line.id, line.fencer]));
	const r2Made = arrange(
		r2Order.map((id, i) => ({ ...byId.get(id)!, seed: i + 1 })),
		[5, 5, 5],
		true,
		false,
		false,
		r2Stage.before.priorPools
	);
	desk.write(
		...put('pools', ev, 2, {
			id: 'r2',
			sizes: [5, 5, 5],
			order: r2Order,
			after: r1Drawn.draw,
			made: r2Made,
			exempt: []
		})
	);

	const r2Drawn = pools(desk.read(), ev, 2)!;
	const r1Pools = r1Drawn.pools.map((p) => p.fencers.map((f) => f.id));
	const r2Pools = r2Drawn.pools.map((p) => p.fencers.map((f) => f.id));
	const maxOverlap = Math.max(
		...r2Pools.map((p2) =>
			Math.max(...r1Pools.map((p1) => p2.filter((id) => p1.includes(id)).length))
		)
	);
	assert.ok(maxOverlap <= 2, `expected max Round 1/2 pool overlap <= 2, got ${maxOverlap}`);
	assert.equal(
		r2Drawn.clashes.length,
		0,
		'internal priorPool criterion never surfaces as club clash'
	);
});

test('arrange strips internal priorPool clashes even on tight club splits and prioritises the most recent round', () => {
	// 2 pools of 6 with tight club counts (4A, 4B, 2C, 1D, 1E) and prior pools that force overlap.
	const clubs = ['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B', 'C', 'C', 'D', 'E'];
	const seeded = clubs.map((club, i) => ({
		id: `f${i + 1}`,
		rank: i + 1,
		club,
		seed: i + 1
	}));
	const prior: Record<string, string[]> = Object.fromEntries(
		seeded.map((f, i) => [f.id, [i < 6 ? 'r1:0' : 'r1:1']])
	);
	const made = arrange(seeded, [6, 6], true, false, false, prior);
	assert.equal(
		made.clashes.filter((c) => c.criterion.startsWith('priorPool')).length,
		0,
		'arrange() must never leak internal priorPool clashes into persisted draw.made.clashes'
	);

	// 3-round pools: verify recency ordering (Round 2 poolmates separated ahead of Round 1)
	// and exempt fencers entering Round 2 cleanly without a Round 1 priorPools entry.
	const desk = new Log('director');
	const ev = 'three-round-exempt';
	desk.write(
		...put('rounds', ev, [
			{ kind: 'pools', hits: 5 },
			{ kind: 'pools', hits: 5 },
			{ kind: 'pools', hits: 5 }
		])
	);
	const allIds = Array.from({ length: 12 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
	allIds.forEach((id, i) => {
		desk.write(
			...put('fencer', ev, id, {
				given: `F${i + 1}`,
				family: `L${i + 1}`,
				club: `Club${i + 1}`,
				nation: 'USA',
				licence: '',
				rank: i + 1
			})
		);
		desk.write(...put('present', ev, id, true));
	});
	// First 2 fencers are exempt from Round 1; remaining 10 fence in 2 pools of 5.
	const exempt = allIds.slice(0, 2);
	const r1Ids = allIds.slice(2);
	const r1Made = arrange(
		r1Ids.map((id, i) => ({ id, rank: i + 3, club: `Club${i + 3}`, seed: i + 1 })),
		[5, 5],
		false,
		false,
		false
	);
	desk.write(
		...put('pools', ev, 1, { id: 'r1', sizes: [5, 5], order: r1Ids, made: r1Made, exempt })
	);
	const scoreAll = (round: number) => {
		const drawn = pools(desk.read(), ev, round)!;
		for (const pool of drawn.pools) {
			for (const bout of pool.bouts) {
				const rightHigher = bout.right.seed < bout.left.seed;
				desk.write(
					...score(
						ev,
						drawn.draw,
						bout.right.id,
						bout.left.id,
						rightHigher ? [5, 1] : [1, 5],
						rightHigher ? 'right' : 'left'
					)
				);
			}
		}
		return drawn;
	};
	const r1Drawn = scoreAll(1);

	const r2Stage = stages(desk.read(), ev)[1]!;
	assert.equal(r2Stage.kind, 'pools');
	assert.ok(r2Stage.before?.priorPools);
	// Exempt fencers have no Round 1 prior pool entry, while Round 1 fencers have 1.
	for (const id of exempt) assert.equal(r2Stage.before.priorPools[id], undefined);
	for (const id of r1Ids) assert.equal(r2Stage.before.priorPools[id]?.length, 1);

	const r2Order = [...exempt, ...r2Stage.before.ranking.map((line) => line.id)];
	const r2Made = arrange(
		r2Order.map((id, i) => ({ id, rank: i + 1, club: `Club${i + 1}`, seed: i + 1 })),
		[6, 6],
		true,
		false,
		false,
		r2Stage.before.priorPools
	);
	assert.equal(r2Made.clashes.filter((c) => c.criterion.startsWith('priorPool')).length, 0);
	desk.write(
		...put('pools', ev, 2, {
			id: 'r2',
			sizes: [6, 6],
			order: r2Order,
			after: r1Drawn.draw,
			made: r2Made,
			exempt: []
		})
	);
	const r2Drawn = scoreAll(2);

	const r3Stage = stages(desk.read(), ev)[2]!;
	assert.equal(r3Stage.kind, 'pools');
	const r3Prior: Record<string, string[]> = r3Stage.before?.priorPools ?? {};
	// Round 2 pool IDs come BEFORE Round 1 in priorPools (most recent first).
	for (const id of r1Ids) {
		const priorRounds = r3Prior[id] ?? [];
		assert.equal(priorRounds.length, 2);
		assert.ok(priorRounds[0]?.startsWith('r2:'));
		assert.ok(priorRounds[1]?.startsWith('r1:'));
	}
	for (const id of exempt) {
		const priorRounds = r3Prior[id] ?? [];
		assert.equal(priorRounds.length, 1);
		assert.ok(priorRounds[0]?.startsWith('r2:'));
	}

	assert.ok(r3Stage.before);
	const r3Order = r3Stage.before.ranking.map((line) => line.id);
	const r3Made = arrange(
		r3Order.map((id, i) => ({ id, rank: i + 1, club: `Club${i + 1}`, seed: i + 1 })),
		[6, 6],
		true,
		false,
		false,
		r3Stage.before.priorPools
	);
	assert.equal(r3Made.clashes.filter((c) => c.criterion.startsWith('priorPool')).length, 0);

	// Direct recency priority check: 4 fencers in 2 pools of 2 where Round 2 pairs {a,b}/{c,d}
	// conflict with Round 1 pairs {a,c}/{b,d}; Round 2 (index 0, most recent) must be separated.
	const recencyPrior: Record<string, string[]> = {
		a: ['r2:0', 'r1:0'],
		b: ['r2:0', 'r1:1'],
		c: ['r2:1', 'r1:0'],
		d: ['r2:1', 'r1:1']
	};
	const recencyMade = arrange(
		[
			{ id: 'a', rank: 1, club: '', seed: 1 },
			{ id: 'b', rank: 2, club: '', seed: 2 },
			{ id: 'c', rank: 3, club: '', seed: 3 },
			{ id: 'd', rank: 4, club: '', seed: 4 }
		],
		[2, 2],
		true,
		false,
		false,
		recencyPrior
	);
	for (const pool of recencyMade.pools) {
		assert.equal(
			pool.includes('a') && pool.includes('b'),
			false,
			'most recent round pair {a, b} must be separated ahead of older round pair'
		);
		assert.equal(
			pool.includes('c') && pool.includes('d'),
			false,
			'most recent round pair {c, d} must be separated ahead of older round pair'
		);
	}
	assert.equal(r2Drawn.pools.length, 2);
});
