import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	keys,
	parseEntries,
	pools,
	score,
	seedTableau,
	stages,
	standings,
	tableau,
	tableScore
} from './competition.ts';
import {
	askFredFrd,
	askFredTeamFrd,
	fieXml,
	poolLayoutReport,
	resultsCsv,
	sport80Csv,
	usfaResultsCsv,
	usfaResultsXml
} from './export.ts';
import { federationSnapshot, federationNumber } from './events.ts';
import { get, put } from './kept.ts';
import { readRatingReport } from './classification.ts';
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
						dob: '2001-05-14',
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
			'3,Harris,Cy,,,,Did not finish',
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
		'<CompetitionIndividuelle ID="e1" Version="3.3" Annee="2026/2027" Arme="E" Sexe="F" Categorie="S" Date="16.01.2027" TitreLong="Winter Open" Lieu="Kelsey Kerridge">'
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
	assert.match(report, /^Separation: Club$/m);
	assert.match(report, /Pool Layout Report: British Open \/ Senior Foil/);
	assert.match(report, /Pools: 2 \(sizes: 3, 4\)/);
	assert.match(report, /Late additions:\n {2}- Gus LATE added to Pool 2/);
	assert.match(report, /Pool 1 \(3 fencers\)/);
	assert.match(report, /Pool 2 \(4 fencers\)/);
});

const assertWellFormedXml = (xml: string) => {
	const open: string[] = [];
	for (const [, closing, name, , selfClosing] of xml.matchAll(
		/<(\/?)(\w+)((?:\s+[\w:]+="[^"<]*")*)(\/?)>/g
	)) {
		if (closing) assert.equal(open.pop(), name);
		else if (!selfClosing) open.push(name!);
	}
	assert.deepEqual(open, []);
};

test('askFredFrd exports AskFRED FencingData 5.0 XML with ratings, pools, DE byes, clubs, and referees', () => {
	const desk = new Log('desk');
	const ev = 'frd-ev';
	const roster = [
		{
			id: 'f1',
			given: 'Alice',
			family: 'Smith',
			club: 'Boston Fencing Club',
			licence: '100111222',
			dob: '2004-06-15',
			rating: 'U'
		},
		{
			id: 'f2',
			given: 'Beth',
			family: 'Jones',
			club: 'Boston Fencing Club',
			licence: '100222333',
			dob: '14/03/2003',
			rating: 'E24'
		},
		{
			id: 'f3',
			given: 'Cara',
			family: 'Lee',
			club: 'Manhattan FC',
			licence: '100333444',
			dob: '2002-01-01',
			rating: 'U'
		},
		{
			id: 'f4',
			given: 'Dana',
			family: 'Kim',
			club: 'Manhattan FC',
			licence: '100444555',
			dob: '2001-09-20',
			rating: 'U'
		},
		{
			id: 'f5',
			given: 'Eva',
			family: 'Chen',
			club: '',
			licence: '',
			dob: '2005-02-10',
			rating: 'U'
		},
		{
			id: 'f6',
			given: 'Fay',
			family: 'Park',
			club: 'Bay Area Blades',
			licence: '100666777',
			dob: '2000-11-30',
			rating: 'U'
		},
		{
			id: 'f7',
			given: 'Gina',
			family: 'NoShow',
			club: '',
			licence: '',
			dob: '',
			rating: 'U'
		}
	];
	for (const f of roster) {
		desk.write(keys.fencer(ev, f.id), {
			given: f.given,
			family: f.family,
			club: f.club,
			nation: 'USA',
			licence: f.licence,
			dob: f.dob,
			rating: f.rating,
			rank: null
		});
		desk.write(keys.present(ev, f.id), true);
	}
	const activeIds = roster.slice(0, 6).map((f) => f.id);
	desk.write(keys.pools(ev), { id: 'p1', sizes: [7], order: roster.map((f) => f.id) });
	// f7 withdraws before fencing (DNS)
	desk.write(keys.out(ev, 'p1', 'f7'), 'withdrew');
	desk.write(keys.where(ev, 'pool/p1/1'), { piste: '1', referee: 'Sam Taylor' });
	desk.write(keys.where(ev, 'de/t1/2/1'), { piste: '2', referee: 'hidden@example.com' });
	activeIds.forEach((winner, i) =>
		activeIds
			.slice(i + 1)
			.forEach((loser) => desk.write(...score(ev, 'p1', winner, loser, [5, i], 'right')))
	);
	const drawn = pools(desk.read(), ev)!;
	// Cut 1 fencer (f6 eliminated in pools, top 5 advance to T8 with 3 byes)
	desk.write(keys.tableau(ev), { id: 't1', pools: 'p1', seeds: seedTableau(drawn.ranking, 5) });
	desk.write(...tableScore(ev, 't1', '8/2', ['f5', 'f4'], [15, 10], 'top'));
	desk.write(...tableScore(ev, 't1', '4/1', ['f1', 'f5'], [15, 8], 'top'));
	desk.write(...tableScore(ev, 't1', '4/2', ['f3', 'f2'], null, 'bottom', 'withdrew'));
	desk.write(...tableScore(ev, 't1', '2/1', ['f1', 'f2'], [15, 12], 'top'));
	const tab = tableau(desk.read(), ev)!;
	const state = desk.read();

	const frd = askFredFrd(
		{
			competition: {
				name: 'Fall ROC',
				venue: 'Boston Convention Center',
				starts: '2026-10-18',
				ends: '2026-10-19'
			},
			event: { id: ev, weapon: 'sabre', gender: 'women', category: 'Senior' }
		},
		[drawn],
		tab,
		standings(state, ev)!
	);

	assertWellFormedXml(frd);
	const has = (snippet: string) =>
		assert.ok(frd.includes(snippet), `Expected:\n${snippet}\n\nin:\n${frd}`);

	// Root prolog, namespace, and exact top-level child order
	has(
		'<FencingData Version="5.0" Context="Results" Source="Fency" xmlns="http://www.askfred.net">'
	);
	const tournamentPos = frd.indexOf('<Tournament ');
	const clubDbPos = frd.indexOf('<ClubDatabase>');
	const fencerDbPos = frd.indexOf('<FencerDatabase>');
	const refDbPos = frd.indexOf('<RefereeDatabase>');
	assert.ok(tournamentPos > 0 && clubDbPos > tournamentPos && fencerDbPos > clubDbPos);
	assert.ok(refDbPos > fencerDbPos);

	// Tournament & Event attributes (US Saber spelling, Women gender, E1 event rating from 6 starters)
	has(
		'<Tournament TournamentID="-1" Name="Fall ROC" Location="Boston Convention Center" StartDate="2026-10-18" EndDate="2026-10-19">'
	);
	has(
		'<Event EventID="-1" Weapon="Saber" Gender="Women" IsTeam="False" Entries="6" Rating="E1" AgeLimitMin="Senior" AgeLimitMax="None" RatingLimit="None" EventDateTime="2026-10-18 09:00:00">'
	);

	// FinalResults: 1st place (f1 = -1) earns E2026; f3 (-3) withdrew in DE -> DNF="True"; DNS f7 omitted from FinalResults
	has('<Result CompetitorID="-1" Place="1" Excluded="False" DNF="False" Rating="E2026"/>');
	has('<Result CompetitorID="-3" Place="3" Excluded="False" DNF="True"/>');
	assert.ok(!frd.includes('<Result CompetitorID="-7"'), 'DNS fencer omitted from FinalResults');

	// Pool RoundSeeding: f1..f5 promoted (P, including f3 who later withdrew in DE), f6 cut (N), f7 pool withdrawal (W)
	has('<Round Type="Pool" Desc="Pools" Seq="1">');
	has('<Competitor CompetitorID="-1" Seed="1" Status="P"/>');
	has('<Competitor CompetitorID="-3" Seed="3" Status="P"/>');
	has('<Competitor CompetitorID="-6" Seed="6" Status="N"/>');
	has('<Competitor CompetitorID="-7" Seed="7" Status="W"/>');
	// Active pool row for f1 excludes DNS f7 bouts (5 bouts, not 6)
	has(
		'<Competitor CompetitorID="-1" CompetitorNum="1" Victories="5" Bouts="5" TS="25" TR="0" Rank="1"/>'
	);

	// DE tables include Bye for top seed in T8 and final bout score
	has('<Round Type="DE" Desc="Tables" Seq="2">');
	has('<Table Seq="1" Of="8">');
	has('<Competitor CompetitorID="-1" Score="0" Status="V" Called="1"/>\n\t\t\t\t\t\t\t<Bye/>');
	has('<Table Seq="3" Of="2">');
	has('<Competitor CompetitorID="-1" Score="15" Status="V" Called="1"/>');
	has('<Competitor CompetitorID="-2" Score="12" Status="D" Called="2"/>');

	// ClubDatabase deduplicated & FencerDatabase has USFA membership and 5-char rating
	has('<Club ClubID="-1" Name="Boston Fencing Club" Abbreviation="BFC"/>');
	has(
		'<Fencer FencerID="-2" FirstName="Beth" LastName="Jones" BirthYear="2003" Gender="F" ClubID1="-1">'
	);
	has('<Membership Type="USFA">100222333</Membership>');
	has('<Rating Weapon="Saber">E2024</Rating>');

	// RefereeDatabase includes Sam Taylor and omits raw email
	has('<Referee RefereeID="-1" FirstName="Sam" LastName="Taylor"/>');
	assert.ok(!frd.includes('example.com'), 'no raw email leaked to RefereeDatabase');
});

test('askFredTeamFrd exports team events with TeamDatabase and non-colliding member IDs', () => {
	const frd = askFredTeamFrd(
		{
			competition: { name: 'Team Nationals', venue: 'Columbus', starts: '2026-07-04' },
			event: { id: 'team-1', weapon: 'foil', gender: 'men', category: 'Junior' }
		},
		[
			{
				id: 't1',
				name: 'Boston A',
				club: 'Boston Fencing Club',
				nation: 'USA',
				rank: 1,
				seed: 1,
				finalPlace: 1,
				members: [
					{
						id: 'm1',
						given: 'Al',
						family: 'Adams',
						club: 'Boston Fencing Club',
						nation: 'USA',
						licence: '10001',
						dob: '2007-05-01',
						rating: 'A25',
						rank: 1
					},
					{
						id: 'm2',
						given: 'Ben',
						family: 'Baker',
						club: 'Boston Fencing Club',
						nation: 'USA',
						licence: '10002',
						rating: 'B26',
						rank: 2
					}
				]
			},
			{
				id: 't2',
				name: 'New York A',
				club: 'NYAC',
				nation: 'USA',
				rank: 2,
				seed: 2,
				finalPlace: 2,
				members: [
					{
						id: 'm3',
						given: 'Carl',
						family: 'Clark',
						club: 'NYAC',
						nation: 'USA',
						licence: '10003',
						rating: 'C25',
						rank: 3
					}
				]
			}
		],
		[
			{
				kind: 'de',
				id: 'T1',
				rankings: [
					{ id: 't1', initialRank: 1, finalRank: 1 },
					{ id: 't2', initialRank: 2, finalRank: 2 }
				],
				suites: [
					{
						id: 'DE1',
						letter: 'A',
						title: 'Direct elimination',
						tables: [
							{
								id: 'A2',
								title: 'Final',
								size: 2,
								matches: [
									{
										number: 1,
										referee: 'Pat Reed',
										teams: ['t1', 't2'],
										hits: [45, 38],
										winner: 0
									}
								]
							}
						]
					}
				]
			}
		]
	);

	assertWellFormedXml(frd);
	assert.ok(frd.includes('IsTeam="True"'));
	assert.ok(frd.includes('AgeLimitMax="Junior"'));
	assert.ok(frd.includes('<Result CompetitorID="-1" Place="1" Excluded="False" DNF="False"/>'));
	assert.ok(frd.includes('<Result CompetitorID="-2" Place="2" Excluded="False" DNF="False"/>'));
	assert.ok(frd.includes('<TeamDatabase>'));
	assert.ok(frd.includes('<Team TeamID="-1" Name="Boston A" ClubID="-1">'));
	// 2 teams (-1, -2), so members start at -3, -4, -5 (no ID collisions)
	assert.ok(frd.includes('<Member FencerID="-3"/>'));
	assert.ok(frd.includes('<Member FencerID="-4"/>'));
	assert.ok(
		frd.includes(
			'<Fencer FencerID="-3" FirstName="Al" LastName="Adams" BirthYear="2007" Gender="M" ClubID1="-1">'
		)
	);
	assert.ok(frd.includes('<Rating Weapon="Foil">A2025</Rating>'));
	assert.ok(frd.includes('<Referee RefereeID="-1" FirstName="Pat" LastName="Reed"/>'));
});

test('usfaResultsXml exports USA Fencing FencingResults 2.0 XML', () => {
	const desk = new Log('desk');
	const ev = 'usfa-ev';
	const roster = [
		{ id: 'f1', given: 'Alice', family: 'Smith', licence: '100111222', rating: 'U' },
		{ id: 'f2', given: 'Beth', family: 'Jones', licence: 'USA100222333', rating: 'E24' },
		{ id: 'f3', given: 'Cara', family: 'Lee', licence: '100333444', rating: 'U' },
		{ id: 'f4', given: 'Dana', family: 'Kim', licence: '100444555', rating: 'U' },
		{ id: 'f5', given: 'Eva', family: 'Chen', licence: '100555666', rating: 'U' },
		{ id: 'f6', given: 'Fay', family: 'Park', licence: '100666777', rating: 'U' },
		{ id: 'f7', given: 'Gina', family: 'NoShow', licence: '', rating: 'U' }
	];
	for (const f of roster) {
		desk.write(keys.fencer(ev, f.id), {
			given: f.given,
			family: f.family,
			club: 'Boston FC',
			nation: 'USA',
			licence: f.licence,
			rating: f.rating,
			rank: null
		});
		desk.write(keys.present(ev, f.id), true);
	}
	const activeIds = roster.slice(0, 6).map((f) => f.id);
	desk.write(keys.pools(ev), { id: 'p1', sizes: [7], order: roster.map((f) => f.id) });
	// f7 withdraws before fencing (DNS) -> omitted from active pool & FinalResults, no missing-ID error
	desk.write(keys.out(ev, 'p1', 'f7'), 'withdrew');
	desk.write(keys.where(ev, 'pool/p1/1'), { piste: '1', referee: 'Sam Taylor' });
	desk.write(keys.where(ev, 'de/t1/2/1'), { piste: '2', referee: 'Sam Taylor' });
	activeIds.forEach((winner, i) =>
		activeIds
			.slice(i + 1)
			.forEach((loser) => desk.write(...score(ev, 'p1', winner, loser, [5, i], 'right')))
	);
	const drawn = pools(desk.read(), ev)!;
	// Top 5 advance to T8 (3 byes) with 3rd-place fence-off enabled
	desk.write(keys.tableau(ev), {
		id: 't1',
		pools: 'p1',
		seeds: seedTableau(drawn.ranking, 5),
		third: true
	});
	desk.write(...tableScore(ev, 't1', '8/2', ['f5', 'f4'], [15, 10], 'top'));
	desk.write(...tableScore(ev, 't1', '4/1', ['f1', 'f5'], [15, 8], 'top'));
	desk.write(...tableScore(ev, 't1', '4/2', ['f3', 'f2'], null, 'bottom', 'withdrew'));
	desk.write(...tableScore(ev, 't1', '3/1', ['f5', 'f3'], [15, 11], 'top'));
	desk.write(...tableScore(ev, 't1', '2/1', ['f1', 'f2'], [15, 12], 'top'));
	const tab = tableau(desk.read(), ev)!;
	const state = desk.read();

	const out = usfaResultsXml(
		[
			{
				competition: { name: 'Fall Open', venue: 'Boston', starts: '2026-10-18' },
				event: { id: ev, weapon: 'sabre', gender: 'women', category: 'Open' },
				rounds: [drawn],
				table: tab,
				results: standings(state, ev)!
			}
		],
		{
			referees: [{ label: 'Sam Taylor', licence: '100999888' }]
		}
	);

	assert.deepEqual(out.errors, []);
	const ambiguous = usfaResultsXml(
		[
			{
				competition: { name: 'Open', venue: 'Boston', starts: '2026-10-18' },
				event: { id: ev, weapon: 'sabre', gender: 'women', category: 'Open' },
				rounds: [drawn],
				table: tab,
				results: standings(state, ev)!
			}
		],
		{
			referees: [
				{ label: 'Sam Taylor', licence: '100999888' },
				{ label: 'SAM TAYLOR', licence: '100999777' }
			]
		}
	);
	assert.deepEqual(
		ambiguous.errors.map((issue) => issue.kind),
		['missing-referee-id']
	);
	assert.doesNotMatch(ambiguous.xml, /100999(888|777)/);
	assert.equal(out.eventsExported, 1);
	assert.equal(out.refereesExported, 1);
	assertWellFormedXml(out.xml);

	const has = (snippet: string) =>
		assert.ok(out.xml.includes(snippet), `Expected:\n${snippet}\n\nin:\n${out.xml}`);

	// Root & local tournament (no TournamentID or EventID)
	has('<?xml version="1.0" encoding="utf-8"?>');
	has('<FencingResults Version="2.0" Source="Fency">');
	assert.ok(!out.xml.includes('TournamentID='));
	has('<Event EventCode="D1AWS" IsTeam="false">');
	assert.ok(!out.xml.includes('EventID='));

	// Final results: uppercase LastName, normalized 9-digit USFA ID, E26 earned by 1st place
	has('<Result Place="1" MemberNum="100111222" LastName="SMITH" FirstName="Alice" Earned="E26" />');
	has('<Result Place="2" MemberNum="100222333" LastName="JONES" FirstName="Beth" />');
	// DNS f7 is excluded from FinalResults
	assert.ok(!out.xml.includes('NOSHOW'));

	// Pool round: NumPromoted="5", PoolPosition 1..6, scores & V/D, pool referee
	has('<Round RoundNum="1" RoundType="Pool" NumPromoted="5">');
	has('<Pool PoolNum="1">');
	has('<Competitor1 PoolPosition="1" MemberNum="100111222" Score="5" Status="V" />');
	has('<Referee1 MemberNum="100999888" />');

	// DE round: T8 bye (present fencer has MemberNum only, absent has Status="BYE"), MED withdrawal, FO3
	has('<Round RoundNum="2" RoundType="DE">');
	has('<DETable TableName="T8">');
	has('<Competitor1 MemberNum="100111222" />');
	has('<Competitor2 Status="BYE" />');
	// Semifinal withdrawal: f3 withdrew -> Status="MED" without Score; winner f2 has MemberNum only
	has('<Competitor1 MemberNum="100333444" Status="MED" />');
	has('<Competitor2 MemberNum="100222333" />');
	// 3rd-place fence-off uses TableName="FO3"
	has('<DETable TableName="FO3">');
	// Final bout includes referee
	has('<DETable TableName="T2">');
	// Top-level deduplicated Referees section
	has('<Referee MemberNum="100999888" LastName="TAYLOR" FirstName="Sam" />');
});

test('usfaResultsXml reports missing 9-digit USFA member IDs once per fencer and referee and bundles multiple events', () => {
	const desk = new Log('desk');
	const makeEvent = (ev: string, fencers: [string, string, string, string][]) => {
		for (const [id, given, family, licence] of fencers) {
			desk.write(keys.fencer(ev, id), {
				given,
				family,
				club: 'Metro FC',
				nation: 'USA',
				licence,
				rank: null
			});
			desk.write(keys.present(ev, id), true);
		}
		const ids = fencers.map(([id]) => id);
		desk.write(keys.pools(ev), { id: 'p1', sizes: [ids.length], order: ids });
		desk.write(keys.where(ev, 'pool/p1/1'), { piste: '1', referee: 'Alex Ref' });
		ids.forEach((w, i) =>
			ids.slice(i + 1).forEach((l) => desk.write(...score(ev, 'p1', w, l, [5, 2], 'right')))
		);
		const drawn = pools(desk.read(), ev)!;
		desk.write(keys.tableau(ev), { id: 't1', pools: 'p1', seeds: seedTableau(drawn.ranking, 3) });
		desk.write(...tableScore(ev, 't1', '4/2', [ids[1]!, ids[2]!], [15, 9], 'top'));
		desk.write(...tableScore(ev, 't1', '2/1', [ids[0]!, ids[1]!], [15, 11], 'top'));
		const state = desk.read();
		return {
			rounds: [drawn],
			table: tableau(state, ev)!,
			results: standings(state, ev)!
		};
	};

	const e1 = makeEvent('ev1', [
		['a1', 'One', 'Alpha', '100000001'],
		['a2', 'Two', 'Beta', '12345'], // invalid (not 9 digits)
		['a3', 'Three', 'Gamma', '100000003']
	]);
	const e2 = makeEvent('ev2', [
		['b1', 'Four', 'Delta', '100000004'],
		['b2', 'Five', 'Epsilon', '100000005'],
		['b3', 'Six', 'Zeta', '100000006']
	]);

	const out = usfaResultsXml(
		[
			{
				competition: { name: 'Multi ROC', venue: 'NYC', starts: '2026-11-01' },
				event: {
					id: 'ev1',
					weapon: 'foil',
					gender: 'men',
					category: 'Div II',
					title: "Div II Men's Foil",
					externalId: '8801'
				},
				...e1
			},
			{
				competition: { name: 'Multi ROC', venue: 'NYC', starts: '2026-11-01' },
				event: {
					id: 'ev2',
					weapon: 'epee',
					gender: 'women',
					category: 'Y14',
					title: "Y14 Women's Epee",
					externalId: '8802'
				},
				...e2
			}
		],
		{
			tournamentId: '5500',
			referees: [{ label: 'Alex Ref', licence: '' }]
		}
	);

	assertWellFormedXml(out.xml);
	assert.equal(out.eventsExported, 2);
	assert.equal(out.refereesExported, 1);
	assert.ok(out.xml.includes('TournamentID="5500"'));
	assert.ok(out.xml.includes('<Event EventID="8801" EventCode="DV2MF" IsTeam="false">'));
	assert.ok(out.xml.includes('<Event EventID="8802" EventCode="Y14WE" IsTeam="false">'));

	// Missing IDs reported once each (not repeated per bout)
	assert.deepEqual(out.errors, [
		{
			kind: 'missing-fencer-id',
			eventTitle: "Div II Men's Foil",
			personName: 'Two BETA',
			licence: '12345'
		},
		{
			kind: 'missing-referee-id',
			personName: 'Alex Ref',
			licence: ''
		}
	]);
});

test('linked membership numbers travel with a selected credential, not a replacement or an ambiguous match', () => {
	const entry = {
		licence: 'FIE63438',
		nation: 'CAN',
		given: 'Ada',
		family: 'One',
		club: '',
		rank: null
	};
	const credentials = ['USA100235027', 'GBR012345', 'FIE63438'];
	const log = new Log('desk');
	log.write(
		...put('fencer', 'event', 'entrant', { ...entry, ...federationSnapshot(entry, credentials) })
	);
	const saved = get(log.read(), 'fencer', 'event', 'entrant')!;
	assert.equal(federationNumber(saved, 'USA'), '100235027');
	assert.equal(federationNumber(saved, 'GBR'), '012345');
	assert.equal(federationNumber({ ...saved, licence: 'FIE63439' }, 'USA'), '');
	assert.equal(
		federationNumber(
			{ ...entry, ...federationSnapshot(entry, [...credentials, 'USA999999999']) },
			'USA'
		),
		''
	);
	assert.equal(federationNumber({ ...entry, licence: '100235027' }, 'USA'), '');
	assert.equal(federationNumber({ ...entry, licence: 'USFA-100 235 027' }, 'USA'), '100235027');
});

test('USA files agree on membership, starters and awards, and preserve unknown ratings', () => {
	const details = {
		competition: { name: 'Open', venue: 'Boston', starts: '2026-05-01' },
		event: { id: 'e', weapon: 'foil' as const, gender: 'women' as const, category: 'Open' }
	};
	const places = ['FIE63438', 'USA100000002', 'USFA-100000002', 'GBR12345', '100000004'].map(
		(licence, i) => ({
			place: i + 1,
			note: '',
			fencer: {
				id: String(i),
				name: 'Test ' + i,
				given: 'Test',
				family: 'F' + i,
				nation: 'CAN',
				club: '',
				rank: null,
				present: true,
				licence,
				...(i === 0 ? { federationKeys: ['FIE63438', 'USA100235027'] } : {}),
				...(i === 1 ? { rating: 'U' } : {})
			}
		})
	);
	const withdrawn = {
		fencer: { ...places[0]!.fencer, id: '6', licence: 'USA100000006' },
		note: 'Did not finish'
	};
	const results = { final: true, places, unplaced: [withdrawn] };
	const csv = usfaResultsCsv(results, { year: 2026 });
	assert.match(csv, /1,F0,Test,,100235027,,E26,E1/);
	assert.match(csv, /2,F1,Test,,,U,,E1/);
	assert.match(sport80Csv(results), /4,12345,Test,F3/);
	const xml = usfaResultsXml([{ ...details, rounds: [], table: null, results }]);
	assert.equal(xml.errors.length, 4);
	assert.match(xml.xml, /Place="DNF" MemberNum="100000006"/);
	const frd = askFredFrd(details, [], null, results);
	assert.match(frd, /Membership Type="USFA">100235027/);
	assert.match(frd, /Rating="E2026"/);
	assert.match(xml.xml, /MemberNum="100235027".*Earned="E26"/);
	for (const file of [csv, frd, xml.xml])
		assert.doesNotMatch(file, /FIE63438|GBR12345|100000002|100000004/);
	assert.match(
		usfaResultsCsv({ ...results, unplaced: [{ ...withdrawn, note: 'Did not start' }] }),
		/100235027,,,NR/
	);
	const pending = readRatingReport({
		event: '12345678-1234-1234-1234-123456789012',
		reported: 'A25',
		weapon: 'foil',
		observed: '2025-06-15',
		asOf: '2026-05-01'
	});
	const unresolved = {
		...results,
		places: places.map((row) => ({ ...row, fencer: { ...row.fencer, ratingReport: pending } }))
	};
	for (const file of [
		usfaResultsCsv(unresolved, { year: 2026 }),
		askFredFrd(details, [], null, unresolved),
		usfaResultsXml([{ ...details, rounds: [], table: null, results: unresolved }]).xml
	])
		assert.doesNotMatch(file, /A25|A2025|E26|E2026/);
});

test('pool exports count qualifiers who bypass preliminary DE and omit entrants exempt from pools', () => {
	const ids = ['a', 'b', 'c', 'd', 'e'];
	const details = {
		competition: { name: 'Winter Open', venue: 'West', starts: '2027-01-16' },
		event: { id: event, weapon: 'epee', gender: 'women', category: 'Senior' } as const
	};
	for (const prelim of [true, false]) {
		const desk = new Log('desk');
		for (const [i, id] of [...ids, 'x'].entries()) {
			desk.write(keys.fencer(event, id), {
				given: 'Ada',
				family: id,
				club: 'West',
				nation: 'USA',
				licence: String(100000000 + i),
				rank: i + 1
			});
			desk.write(keys.present(event, id), true);
		}
		desk.write(keys.rounds(event), [
			{ kind: 'pools', hits: 5 },
			{ kind: 'cut', keep: 3 },
			...(prelim ? [{ kind: 'de', hits: 15, third: false, to: 2, bypass: 1 }] : []),
			{ kind: 'de', hits: 15, third: false, exempt: 1 }
		]);
		desk.write(keys.pools(event), { id: 'pool', order: ids, sizes: [5], exempt: ['x'] });
		for (const [i, winner] of ids.entries()) {
			for (const loser of ids.slice(i + 1))
				desk.write(...score(event, 'pool', winner, loser, [5, 1], 'right'));
		}
		if (prelim)
			desk.write(keys.tableau(event), {
				id: 'prelim',
				pools: 'pool',
				seeds: ['b', 'c'],
				to: 2,
				bypass: ['a'],
				exempt: ['x']
			});
		desk.write(keys.tableau(event, prelim ? 2 : 1), {
			id: 'main',
			pools: prelim ? 'prelim' : 'pool',
			seeds: ['x', 'a', 'b', 'c']
		});
		const state = desk.read();
		const rounds = [pools(state, event)!];
		const table = tableau(state, event, prelim ? 2 : 1)!;
		const results = standings(state, event)!;
		const allStages = stages(state, event);
		const xml = fieXml(details, rounds, table, results, allStages);
		const poolXml = xml.split('</TourDePoules>')[0]!;
		assert.match(poolXml, /NbQualifiesParIndice="3"/);
		assert.match(poolXml, /RangInitial="1" RangFinal="1" Statut="Q"/);
		assert.match(poolXml, /RangInitial="4" RangFinal="4" Statut="N"/);
		const frd = askFredFrd(details, rounds, table, results, allStages);
		assert.match(frd, /Seed="1" Status="P"/);
		assert.match(frd, /Seed="4" Status="N"/);
		const usfa = usfaResultsXml([{ ...details, rounds, table, results, allStages }]);
		assert.match(usfa.xml, /NumPromoted="3"/);
	}
});
