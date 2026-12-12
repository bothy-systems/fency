import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	keys,
	parseEntries,
	pools,
	score,
	seedTableau,
	standings,
	tableau,
	tableScore
} from './competition.ts';
import { fieXml, poolLayoutReport, resultsCsv, sport80Csv, usfaResultsCsv } from './export.ts';
import { Log } from './log.ts';

const event = 'e1';

test('an event’s results leave as a CSV, Sport:80 CSV, and as the FIE’s XML', () => {
	const desk = new Log('desk');
	const people = { a: 'Ada Okafor', b: 'Bo "Bolt" Berg', c: 'Cy Harris', d: 'Di <Dee> Moreau' };
	const ids = Object.keys(people) as (keyof typeof people)[];
	for (const id of ids) {
		// Ada has every field; the rest were entered when a fencer had one name.
		desk.write(
			keys.fencer(event, id),
			id === 'a'
				? {
						given: 'Ada',
						family: 'Okafor',
						club: 'Salle Paul, Cambridge',
						nation: 'GBR',
						licence: '12345',
						dob: '14/05/2001',
						rank: 7
					}
				: { name: people[id], club: '', rank: null }
		);
		desk.write(keys.present(event, id), true);
	}
	// A fifth is drawn into the pool and withdraws before fencing: not started, not excluded.
	desk.write(keys.fencer(event, 'e'), { name: 'Ed Evans', club: '', rank: null });
	desk.write(keys.present(event, 'e'), true);
	desk.write(keys.pools(event), { id: 'd1', sizes: [5], order: [...ids, 'e'] });
	desk.write(keys.out(event, 'd1', 'e'), 'withdrew');
	desk.write(keys.where(event, 'pool/d1/1'), { piste: '3', referee: 'Rae Ng' });
	// A tableau bout's referee hasn't signed in, and is known only by an address: not written.
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '', referee: 'late@example.com' });
	ids.forEach((winner, i) =>
		ids
			.slice(i + 1)
			.forEach((loser) => desk.write(...score(event, 'd1', winner, loser, [5, i], 'right')))
	);
	const drawn = pools(desk.read(), event)!;
	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds: seedTableau(drawn.ranking, 4) });
	desk.write(...tableScore(event, 't1', '4/1', ['a', 'd'], [15, 9], 'top'));
	desk.write(...tableScore(event, 't1', '4/2', ['c', 'b'], null, 'bottom', 'withdrew'));
	desk.write(...tableScore(event, 't1', '2/1', ['a', 'b'], [12, 15], 'bottom'));
	const table = tableau(desk.read(), event)!;
	assert.equal(table.finished, true);

	assert.equal(
		resultsCsv(standings(desk.read(), event)!),
		[
			'Place,Family name,Given name,Club,Nation,Licence,Note',
			'1,Berg,"Bo ""Bolt""",,,,',
			'2,Okafor,Ada,"Salle Paul, Cambridge",GBR,12345,',
			'3,Harris,Cy,,,,Withdrew',
			'3,Moreau,Di <Dee>,,,,',
			',Evans,Ed,,,,Did not start',
			''
		].join('\r\n')
	);

	// British Fencing's Sport:80 CSV template: placed finishers only, preserving ties, BFA licence and DOB.
	assert.equal(
		sport80Csv(standings(desk.read(), event)!),
		[
			'Rank,BFA,First Name,Last Name,DOB',
			'1,,"Bo ""Bolt""",Berg,',
			'2,12345,Ada,Okafor,14/05/2001',
			'3,,Cy,Harris,',
			'3,,Di <Dee>,Moreau,',
			''
		].join('\r\n')
	);

	const xml = fieXml(
		{
			competition: { name: 'Winter Open', venue: 'Kelsey Kerridge', starts: '2027-01-16' },
			event: { id: 'e1', weapon: 'epee', gender: 'women', category: 'Senior' }
		},
		[drawn],
		table,
		standings(desk.read(), event)!
	);
	const has = (line: string) => assert.ok(xml.includes(line), `${line}\n\nnot in\n\n${xml}`);
	has(
		'<CompetitionIndividuelle ID="e1" Annee="2026/2027" Arme="E" Sexe="F" Categorie="S" Date="16.01.2027" TitreLong="Winter Open" Lieu="Kelsey Kerridge">'
	);
	has(
		'<Tireur ID="1" Nom="OKAFOR" Prenom="Ada" DateNaissance="14.05.2001" Sexe="F" Nation="GBR" Club="Salle Paul, Cambridge" Licence="12345" Classement="7" RangInitial="1" RangFinal="2"/>'
	);
	has(
		'<Tireur ID="4" Nom="MOREAU" Prenom="Di &lt;Dee&gt;" Sexe="F" RangInitial="4" RangFinal="3"/>'
	);
	has(
		'<Tireur ID="3" Nom="HARRIS" Prenom="Cy" Sexe="F" RangInitial="3" RangFinal="3" Statut="A"/>'
	);
	has('<Tireur ID="5" Nom="EVANS" Prenom="Ed" Sexe="F" RangInitial="5" Statut="F"/>');
	assert.ok(!xml.includes('Statut="E"'), 'nobody was excluded');
	assert.ok(!xml.toLowerCase().includes('example.com'), 'no address in the file');
	has('<Arbitre ID="1" Nom="NG" Prenom="Rae"/>');
	has(
		'<TourDePoules PhaseID="Poules" ID="1" NbDePoules="1" NbQualifiesParPoule="0" NbQualifiesParIndice="4" PhaseSuivanteDesQualifies="Tableau">'
	);
	has('<Tireur REF="1" RangInitial="1" RangFinal="1" Statut="Q"/>');
	has('<Poule ID="1" Piste="3">');
	has(
		'<Tireur REF="1" NoDansLaPoule="1" NbVictoires="3" NbMatches="3" TD="15" TR="0" RangPoule="1"/>'
	);
	has('<Arbitre REF="1" Role="P"/>');
	has('<Tableau ID="A4" Titre="Semi-finals" Taille="4">');
	has('<Tireur REF="1" Score="15" Statut="V"/>');
	has('<Tireur REF="3" Statut="A"/>');
	has('<Tableau ID="A2" Titre="Final" Taille="2">');
	has('<SuiteDeTableaux ID="A" Lettre="A" Titre="Direct elimination" NbDeTableaux="2">');
	has('<Match ID="1" Piste="3">');

	// And it reads back as the same fencers.
	assert.deepEqual(
		parseEntries(xml).map(({ given, family, nation, licence, dob, rank }) => [
			given,
			family,
			nation,
			licence,
			dob ?? '',
			rank
		]),
		[
			['Ada', 'OKAFOR', 'GBR', '12345', '14.05.2001', 7],
			['Bo "Bolt"', 'BERG', '', '', '', null],
			['Cy', 'HARRIS', '', '', '', null],
			['Di <Dee>', 'MOREAU', '', '', '', null],
			['Ed', 'EVANS', '', '', '', null]
		]
	);

	// Well formed: every element that opens closes, in order.
	const open: string[] = [];
	for (const [, closing, name, , selfClosing] of xml.matchAll(
		/<(\/?)(\w+)((?:\s+\w+="[^"<]*")*)(\/?)>/g
	)) {
		if (closing) assert.equal(open.pop(), name);
		else if (!selfClosing) open.push(name!);
	}
	assert.deepEqual(open, []);
});

test('FIE XML exports both pistes and per-match referees for a two-piste wheelchair pool', () => {
	const desk = new Log('desk');
	const ev = 'wc';
	const ids = ['a', 'b', 'c', 'd'];
	for (const [index, id] of ids.entries()) {
		desk.write(keys.fencer(ev, id), {
			given: `F${index + 1}`,
			family: 'Para',
			nation: 'GBR',
			club: '',
			rank: index + 1
		});
		desk.write(keys.present(ev, id), true);
	}
	desk.write(keys.rounds(ev), [{ kind: 'pools', hits: 5, wheelchair: true }]);
	desk.write(keys.pools(ev), { id: 'd1', sizes: [4], order: ids, wheelchair: true });
	desk.write(keys.where(ev, 'pool/d1/1'), { piste: '1', referee: 'Alice Smith' });
	desk.write(keys.where(ev, 'pool/d1/1/2'), { piste: '2', referee: 'Bob Jones' });
	desk.write(keys.bout(ev, 'd1', 'a', 'b'), { hits: [5, 2], winner: 0 });
	desk.write(keys.bout(ev, 'd1', 'c', 'd'), { hits: [5, 3], winner: 0 });
	const state = desk.read();
	const drawn = pools(state, ev)!;
	const xml = fieXml(
		{
			competition: { name: 'Wheelchair Open', venue: 'LPFC', starts: '2026-09-12' },
			event: { id: 'wc', weapon: 'foil', gender: 'mixed', category: 'Senior' }
		},
		[drawn],
		null,
		standings(state, ev)!
	);
	assert.ok(xml.includes('<Poule ID="1" Piste="1, 2">'));
	assert.ok(xml.includes('<Arbitre ID="1" Nom="SMITH" Prenom="Alice"/>'));
	assert.ok(xml.includes('<Arbitre ID="2" Nom="JONES" Prenom="Bob"/>'));
	assert.ok(xml.includes('<Match ID="1" Piste="1">'));
	assert.ok(xml.includes('<Match ID="2" Piste="2">'));
});

test('FIE XML exports repêchage, final of 8, and placement suites cleanly', () => {
	const desk = new Log('desk');
	const ev = 'rep';
	const ids = Array.from({ length: 16 }, (_, i) => `r${i + 1}`);
	for (const [index, id] of ids.entries()) {
		desk.write(keys.fencer(ev, id), {
			given: `F${index + 1}`,
			family: 'Test',
			nation: 'GBR',
			club: '',
			rank: index + 1
		});
		desk.write(keys.present(ev, id), true);
	}
	desk.write(keys.rounds(ev), [{ kind: 'de', hits: 15, third: true, placement: 8, repechage: 16 }]);
	desk.write(keys.tableau(ev), {
		id: 't1',
		pools: '',
		seeds: ids,
		third: true,
		placement: 8,
		repechage: 16
	});
	for (let guard = 0; guard < 30; guard++) {
		const tab = tableau(desk.read(), ev)!;
		if (!tab.ready.length) break;
		for (const bout of tab.ready) {
			desk.write(keys.de(ev, tab.id, bout.key), {
				fencers: [bout.top!.fencer.id, bout.bottom!.fencer.id],
				hits: [15, 10],
				winner: 0
			});
		}
	}
	const state = desk.read();
	const tab = tableau(state, ev)!;
	const xml = fieXml(
		{
			competition: { name: 'Rep Open', venue: 'LPFC', starts: '2026-09-12' },
			event: { id: 'rep', weapon: 'epee', gender: 'men', category: 'Senior' }
		},
		[],
		tab,
		standings(state, ev)!
	);
	assert.ok(xml.includes('<SuiteDeTableaux ID="R" Lettre="R" Titre="Repêchage"'));
	assert.ok(xml.includes('<SuiteDeTableaux ID="F" Lettre="F" Titre="Final of 8"'));
	assert.ok(xml.includes('<SuiteDeTableaux ID="C" Lettre="C" Titre="Third place"'));
	assert.ok(xml.includes('<SuiteDeTableaux ID="P" Lettre="P" Titre="Placement matches"'));
});

test('usfaResultsCsv exports USFA ID, pre-event rating, unofficial earned rating, and event rating', () => {
	const sixStandings = {
		final: true,
		places: Array.from({ length: 6 }, (_, i) => ({
			place: i + 1,
			note: '',
			fencer: {
				id: `f${i + 1}`,
				given: `Fencer${i + 1}`,
				family: `Last${i + 1}`,
				name: `Fencer${i + 1} Last${i + 1}`,
				club: 'Midwest FA',
				nation: 'USA',
				licence: `10000000${i + 1}`,
				rank: null,
				rating: 'U',
				present: true
			}
		})),
		unplaced: []
	};
	const lines = usfaResultsCsv(sixStandings, { year: 2026, category: 'Open' }).split('\r\n');
	assert.equal(
		lines[0],
		'Place,Last Name,First Name,Club,USFA ID,Pre-Event Rating,Earned Rating (Unofficial),Event Rating'
	);
	assert.equal(lines[1], '1,Last1,Fencer1,Midwest FA,100000001,U,E26,E1');
	assert.equal(lines[2], '2,Last2,Fencer2,Midwest FA,100000002,U,,E1');
});

test('poolLayoutReport produces an untruncated plain-language DT record of moves, manual edits, and rosters', () => {
	const desk = new Log('desk');
	const ev = 'layout-ev';
	const entries = [
		{ id: 'f1', given: 'Ada', family: 'Alpha', club: 'Club X', nation: 'GBR', rank: 1 },
		{ id: 'f2', given: 'Bo', family: 'Beta', club: 'Club Y', nation: 'GBR', rank: 2 },
		{ id: 'f3', given: 'Cy', family: 'Gamma', club: 'Club Y', nation: 'GBR', rank: 3 },
		{ id: 'f4', given: 'Di', family: 'Delta', club: 'Club X', nation: 'GBR', rank: 4 },
		{ id: 'f5', given: 'Ed', family: 'Epsilon', club: 'Club Z', nation: 'GBR', rank: 5 },
		{ id: 'f6', given: 'Fi', family: 'Zeta', club: 'Club Z', nation: 'GBR', rank: 6 },
		{ id: 'f7', given: 'Gus', family: 'Late', club: 'Club W', nation: 'GBR', rank: null }
	];
	for (const f of entries) {
		desk.write(keys.fencer(ev, f.id), {
			given: f.given,
			family: f.family,
			club: f.club,
			nation: f.nation,
			rank: f.rank
		});
		desk.write(keys.present(ev, f.id), true);
	}
	desk.write(keys.pools(ev), {
		id: 'd1',
		sizes: [3, 3],
		order: entries.slice(0, 6).map((f) => f.id)
	});
	desk.write(keys.late(ev, 'd1', 'f7'), { pool: 1 });
	const drawn = pools(desk.read(), ev)!;
	const report = poolLayoutReport(
		{ competitionName: 'British Open', eventTitle: 'Senior Foil', round: 1 },
		drawn
	);
	assert.match(report, /Pool Layout Report: British Open \/ Senior Foil/);
	assert.match(report, /Pools: 2 \(sizes: 3, 4\)/);
	assert.match(report, /Late additions:\n {2}- Gus LATE added to Pool 2/);
	assert.match(report, /Pool 1 \(3 fencers\)/);
	assert.match(report, /Pool 2 \(4 fencers\)/);
});
