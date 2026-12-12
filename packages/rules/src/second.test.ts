import assert from 'node:assert/strict';
import test from 'node:test';
import type { Fencer } from './competition.ts';
import { fillRanking, indexStandings } from './second.ts';

const fencer = (id: string, given: string, family: string, club = '', second?: number): Fencer => ({
	id,
	name: `${given} ${family}`,
	present: true,
	given,
	family,
	club,
	nation: '',
	licence: '',
	rank: null,
	...(second && { second })
});

test('a ranking from elsewhere finds fencers by name, and by club where two share one', () => {
	const entered = [
		fencer('aine', 'Áine', 'Ó Súilleabháin'),
		fencer('sean', 'Sean', 'Murphy', 'Pembroke'),
		fencer('kept', 'Ciara', 'Byrne', '', 7),
		fencer('twice', 'Conor', 'Kelly', 'Salle Duncan'),
		fencer('nobody', 'Ada', 'Okafor')
	];
	const { found, changed, unsure } = fillRanking(
		entered,
		[
			{ name: 'O SUILLEABHAIN Aine', club: 'Dublin', rank: 3 },
			{ name: 'MURPHY Sean', club: 'Pembroke', rank: 5 },
			{ name: 'MURPHY Sean', club: 'Cork', rank: 9 },
			{ name: 'BYRNE Ciara', club: '', rank: 7 },
			{ name: 'KELLY Conor', club: 'Galway', rank: 1 },
			{ name: 'KELLY Conor', club: 'Limerick', rank: 2 }
		],
		'second'
	);
	assert.equal(found, 3);
	assert.deepEqual(
		changed.map(([id, details]) => [id, details.second]),
		[
			['aine', 3],
			['sean', 5]
		]
	);
	assert.deepEqual(unsure, ['Conor Kelly']);
});

test('a ranking that is all there is to it takes away a place it has no line for', () => {
	const entered = [
		{ ...fencer('senior', 'Ada', 'Okafor'), rank: 40 },
		{ ...fencer('junior', 'Bo', 'Byrne'), rank: 12 }
	];
	const lines = [{ name: 'BYRNE Bo', club: '', rank: 2 }];
	const kept = fillRanking(entered, lines, 'rank');
	assert.deepEqual(kept.missing, ['Ada Okafor']);
	assert.deepEqual(
		kept.changed.map(([id, details]) => [id, details.rank]),
		[['junior', 2]]
	);
	const cleared = fillRanking(entered, lines, 'rank', true);
	assert.deepEqual(
		cleared.changed.map(([id, details]) => [id, details.rank]),
		[
			['senior', null],
			['junior', 2]
		]
	);
	assert.equal(cleared.replaced, 2);
});

test('indexStandings preserves extra fields and disambiguates homonyms by club', () => {
	const find = indexStandings([
		{ name: 'BELOT Antoine', club: 'Cambridge University', rank: 14, href: '/fencers/GBR100019' },
		{ name: 'SMITH Alex', club: 'London Fencing Club', rank: 22, href: '/fencers/GBR1' },
		{ name: 'SMITH Alex', club: 'Brixton Fencing Club', rank: 45, href: '/fencers/GBR2' }
	]);
	assert.deepEqual(find('Antoine Belot', 'Different Club'), {
		match: {
			name: 'BELOT Antoine',
			club: 'Cambridge University',
			rank: 14,
			href: '/fencers/GBR100019'
		},
		ambiguous: false,
		named: 1
	});
	assert.deepEqual(find('Alex Smith', 'London Fencing Club').match?.href, '/fencers/GBR1');
	assert.deepEqual(find('Alex Smith', 'Unaffiliated'), {
		match: null,
		ambiguous: true,
		named: 2
	});
	assert.deepEqual(find('Nobody Known', ''), { match: null, ambiguous: false, named: 0 });
});
