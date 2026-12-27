import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Fencer } from './competition.ts';
import {
	buildTeamsFromFencers,
	mergeTeamImport,
	parseQuickRosterNames,
	parseTeamImport
} from './team-import.ts';
import type { Team, TeamMember } from './team.ts';

const mkFencer = (id: string, family: string, club: string, rank: number): Fencer => ({
	id,
	name: `${family} A`,
	family,
	given: 'A',
	club,
	nation: 'GBR',
	licence: id,
	rank,
	present: true
});

describe('team-import', () => {
	it('parses FIE BaseCompetitionParEquipes XML team entry lists', () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<BaseCompetitionParEquipes Version="3.3" Arme="F" Sexe="M">
  <Equipes>
    <Equipe ID="1" Nom="Cambridge 1" Club="CUFC" Nation="GBR" RangInitial="1">
      <Tireur ID="101" Nom="HARRINGTON" Prenom="Oliver" Licence="GBR102441" Club="CUFC" Nation="GBR" Classement="4"/>
      <Tireur ID="102" Nom="PATEL" Prenom="Dev" Licence="GBR108219" Club="CUFC" Nation="GBR" Classement="9"/>
      <Tireur ID="103" Nom="WHITAKER" Prenom="Theo" Licence="GBR112004" Club="CUFC" Nation="GBR" Classement="14"/>
    </Equipe>
    <Equipe ID="2" Nom="Oxford 1" Club="OUFC" Nation="GBR" RangInitial="2">
      <Tireur ID="201" Nom="KENSINGTON" Prenom="Henry" Licence="GBR103112" Classement="6"/>
    </Equipe>
  </Equipes>
</BaseCompetitionParEquipes>`;
		const res = parseTeamImport(xml);
		assert.equal(res.format, 'xml');
		assert.equal(res.error, undefined);
		assert.equal(res.teams.length, 2);
		assert.equal(res.teams[0]?.name, 'Cambridge 1');
		assert.equal(res.teams[0]?.rank, 1);
		assert.equal(res.teams[0]?.members.length, 3);
		assert.equal(res.teams[0]?.members[0]?.family, 'HARRINGTON');
		assert.equal(res.teams[1]?.members[0]?.club, 'OUFC');
		assert.equal(res.teams[1]?.members[0]?.nation, 'GBR');
	});

	it('parses AskFRED / standard CSV with a Team column and groups members', () => {
		const csv = [
			'Team,Family,Given,Club,Nation,Licence,Rank',
			'Cambridge 1,Harrington,Oliver,CUFC,GBR,GBR102441,4',
			'Cambridge 1,Patel,Dev,CUFC,GBR,GBR108219,9',
			'Cambridge 1,Whitaker,Theo,CUFC,GBR,GBR112004,14',
			'Oxford 1,Kensington,Henry,OUFC,GBR,GBR103112,6'
		].join('\n');
		const res = parseTeamImport(csv);
		assert.equal(res.format, 'csv');
		assert.equal(res.teams.length, 2);
		assert.equal(res.teams[0]?.name, 'Cambridge 1');
		assert.equal(res.teams[0]?.club, 'CUFC');
		assert.equal(res.teams[0]?.members.length, 3);
		assert.equal(res.teams[1]?.members.length, 1);
	});

	it('keeps dates of birth, which veteran teams are checked by (o.119.2)', () => {
		const res = parseTeamImport(
			'Team,Name,Date of birth\nNorth,Sam Bell,1970-01-02\nNorth,Jo Day,'
		);
		assert.deepEqual(
			res.teams[0]?.members.map((one) => one.dob),
			['1970-01-02', undefined]
		);
	});

	it('parses quick roster lines and one-team-per-line lists', () => {
		const raw = [
			'Cambridge 1 (CUFC, GBR): Oliver Harrington, Dev Patel, Theo Whitaker, Lucas Beaumont',
			'Oxford 1: Henry Kensington, Kenji Nakamura, Daniel Okafor',
			'Imperial 1, ICFC, GBR, 3',
			'Durham 1'
		].join('\n');
		const res = parseTeamImport(raw);
		assert.equal(res.format, 'lines');
		assert.equal(res.teams.length, 4);
		assert.equal(res.teams[0]?.club, 'CUFC');
		assert.equal(res.teams[0]?.nation, 'GBR');
		assert.equal(res.teams[0]?.members.length, 4);
		assert.equal(res.teams[0]?.members[0]?.family, 'Harrington');
		assert.equal(res.teams[0]?.members[0]?.given, 'Oliver');
		assert.equal(res.teams[2]?.club, 'ICFC');
		assert.equal(res.teams[2]?.rank, 3);
		assert.equal(res.teams[3]?.name, 'Durham 1');
		assert.equal(res.teams[3]?.members.length, 0);
	});

	it('builds teams grouped by club and splits large clubs evenly by ranking', () => {
		const fencers: Fencer[] = [
			mkFencer('1', 'One', 'CUFC', 1),
			mkFencer('2', 'Two', 'CUFC', 5),
			mkFencer('3', 'Three', 'CUFC', 8),
			mkFencer('4', 'Four', 'CUFC', 12),
			mkFencer('5', 'Five', 'CUFC', 15),
			mkFencer('6', 'Six', 'CUFC', 20),
			mkFencer('7', 'Seven', 'OUFC', 3),
			mkFencer('8', 'Eight', 'OUFC', 10),
			mkFencer('9', 'Nine', 'OUFC', 18)
		];
		const built = buildTeamsFromFencers(fencers, 'club', 4);
		assert.equal(built.length, 3);
		assert.equal(built[0]?.name, 'CUFC 1');
		assert.deepEqual(
			built[0]?.members.map((m) => m.rank),
			[1, 5, 8]
		);
		assert.equal(built[1]?.name, 'CUFC 2');
		assert.deepEqual(
			built[1]?.members.map((m) => m.rank),
			[12, 15, 20]
		);
		assert.equal(built[2]?.name, 'OUFC 1');
		assert.equal(built[2]?.members.length, 3);
	});

	it('merges imported teams non-destructively without duplicating existing teams or members', () => {
		const existingTeams: Team[] = [
			{ id: 't1', name: 'Cambridge 1', club: 'CUFC', nation: 'GBR', rank: 1, present: true }
		];
		const existingMembers = new Map<string, TeamMember[]>([
			[
				't1',
				[
					{
						id: 'm1',
						teamId: 't1',
						name: 'Oliver HARRINGTON',
						family: 'Harrington',
						given: 'Oliver',
						club: 'CUFC',
						nation: 'GBR',
						licence: 'GBR102441',
						rank: 4,
						present: true
					}
				]
			]
		]);
		const plan = mergeTeamImport(existingTeams, existingMembers, [
			{
				name: 'Cambridge 1',
				club: 'CUFC',
				nation: 'GBR',
				rank: 1,
				members: [
					{
						family: 'Harrington',
						given: 'Oliver',
						club: 'CUFC',
						nation: 'GBR',
						licence: 'GBR102441',
						rank: 4
					},
					{
						family: 'Patel',
						given: 'Dev',
						club: 'CUFC',
						nation: 'GBR',
						licence: 'GBR108219',
						rank: 9
					}
				]
			},
			{
				name: 'Oxford 1',
				club: 'OUFC',
				nation: 'GBR',
				rank: 2,
				members: []
			}
		]);
		assert.equal(plan.newTeams.length, 1);
		assert.equal(plan.addMembers.length, 1);
		assert.equal(plan.addMembers[0]?.members.length, 1);
		assert.equal(plan.addMembers[0]?.members[0]?.family, 'Patel');
		assert.equal(plan.skippedTeams, 1);
		assert.equal(plan.skippedMembers, 1);
	});

	it('parses quick comma/newline squad names with team defaults', () => {
		const members = parseQuickRosterNames('Oliver Harrington, Dev Patel\nWHITAKER Theo', {
			club: 'CUFC',
			nation: 'GBR'
		});
		assert.equal(members.length, 3);
		assert.equal(members[0]?.family, 'Harrington');
		assert.equal(members[0]?.given, 'Oliver');
		assert.equal(members[2]?.family, 'WHITAKER');
		assert.equal(members[2]?.given, 'Theo');
		assert.equal(members[2]?.club, 'CUFC');
	});
});
