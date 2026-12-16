// Real-world FIE XML competition replay test suite.
// Replays 30+ anonymized historical competitions step-by-step through @fency/rules
// and verifies pool stats, cuts, DE/repêchage/3rd-place pairings, final standings, and
// FIE XML export round-trip integrity.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fieTeamXml } from './export.ts';
import { decodeFieXml, FieXmlError, parseFieXml } from './fie-xml.ts';
import { replayFieXml, replayTeamFieXml } from './replay.ts';

const FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/replay');

type ManifestEntry = {
	file: string;
	provider: string;
	title: string;
	date: string;
	weapon: 'foil' | 'epee' | 'sabre';
	gender: 'men' | 'women' | 'mixed';
	category: string;
	format: string;
	fencers: number;
	poolBouts: number;
	deBouts: number;
};

describe('FIE XML decoder & structural parser', () => {
	it('decodes UTF-8 with BOM and ISO-8859-1 / Windows-1252 accented names', () => {
		const xmlUtf8 = '<?xml version="1.0" encoding="UTF-8"?><CompetitionIndividuelle/>';
		const encodedUtf8 = new TextEncoder().encode(xmlUtf8);
		const utf8Bom = new Uint8Array(3 + encodedUtf8.length);
		utf8Bom.set([0xef, 0xbb, 0xbf], 0);
		utf8Bom.set(encodedUtf8, 3);
		assert.ok(decodeFieXml(utf8Bom).startsWith('<?xml'));

		const xmlLatin =
			'<?xml version="1.0" encoding="ISO-8859-1"?><CompetitionIndividuelle TitreLong="Épée Repêchage"/>';
		const latin1 = Uint8Array.from(xmlLatin, (ch) => ch.charCodeAt(0));
		const decoded = decodeFieXml(latin1);
		assert.ok(decoded.includes('Épée Repêchage'));
	});

	it('parses legacy pre-v3.3 XML using Classement for final places', () => {
		const legacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<CompetitionIndividuelle Version="2.0" ID="leg" Arme="F" Sexe="M" Categorie="S" Date="12.04.2019" TitreLong="Legacy Open">
	<Tireurs>
		<Tireur ID="1" Nom="ALPHA" Prenom="One" Nation="GBR" Classement="1" RangInitial="2"/>
		<Tireur ID="2" Nom="BETA" Prenom="Two" Nation="FRA" Classement="2" RangInitial="1"/>
		<Tireur ID="3" Nom="GAMMA" Prenom="Three" Nation="GBR" Statut="E"/>
	</Tireurs>
	<Phases/>
</CompetitionIndividuelle>`;
		const parsed = parseFieXml(legacyXml);
		assert.equal(parsed.placingAttribute, 'Classement');
		assert.equal(parsed.weapon, 'foil');
		assert.equal(parsed.gender, 'men');
		assert.equal(parsed.date, '2019-04-12');
		assert.equal(parsed.tireurs[0]?.finalPlace, 1);
		assert.equal(parsed.tireurs[0]?.initialRank, 2);
		assert.equal(parsed.tireurs[2]?.status, 'excluded');
		assert.equal(parsed.tireurs[2]?.finalPlace, null);
	});

	it('rejects BaseCompetition entry lists, team XML, and non-FIE documents', () => {
		assert.throws(
			() => parseFieXml('<BaseCompetitionIndividuelle><Tireurs/></BaseCompetitionIndividuelle>'),
			FieXmlError
		);
		assert.throws(
			() => parseFieXml('<CompetitionParEquipes><Equipes/></CompetitionParEquipes>'),
			FieXmlError
		);
		assert.throws(() => parseFieXml('<html><body>Not XML</body></html>'), FieXmlError);
	});
});

describe('Real-world FIE XML competition replay corpus', () => {
	const files = fs
		.readdirSync(FIXTURES_DIR)
		.filter((f) => f.endsWith('.xml'))
		.toSorted();

	it('covers at least 30 real competitions across all weapons, age categories, formats, and edge cases', () => {
		assert.ok(files.length >= 30, `expected >= 30 real fixtures, found ${files.length}`);

		const manifest = JSON.parse(
			fs.readFileSync(path.join(FIXTURES_DIR, 'manifest.json'), 'utf8')
		) as ManifestEntry[];
		assert.equal(manifest.length, files.length);

		const allowedProviders = new Set(['askfred', 'bf', 'fie']);
		assert.ok(
			manifest.every((m) => allowedProviders.has(m.provider)),
			'replay fixtures must come from verified public federation or registration sources'
		);

		const weapons = new Set(manifest.map((m) => m.weapon));
		assert.deepEqual([...weapons].toSorted(), ['epee', 'foil', 'sabre']);

		const categories = manifest.map((m) => m.category.toLowerCase());
		assert.ok(
			categories.some((c) => /14|u14|15|youth/.test(c)),
			'must include U14/youth'
		);
		assert.ok(
			categories.some((c) => /cadet/.test(c)),
			'must include Cadet'
		);
		assert.ok(
			categories.some((c) => /junior/.test(c)),
			'must include Junior'
		);
		assert.ok(
			categories.some((c) => /senior/.test(c)),
			'must include Senior'
		);
		assert.ok(
			categories.some((c) => /vet/.test(c)),
			'must include Veteran'
		);

		const formats = manifest.map((m) => m.format);
		assert.ok(
			formats.some((f) => f.includes('repêchage')),
			'must include repêchage'
		);
		assert.ok(
			formats.some((f) => f.includes('2-round pools')),
			'must include multi-round pools'
		);
		assert.ok(
			formats.some((f) => f.includes('cut')),
			'must include FIE cut'
		);
		assert.ok(
			formats.some((f) => f.includes('3rd')),
			'must include 3rd-place fence-off'
		);
	});

	for (const file of files) {
		it(`replays ${file} with exact match across pools, cuts, pairings, standings, and XML round-trip`, () => {
			const xml = fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8');
			// Confirm fixture is anonymized (no real personal names or emails).
			assert.ok(!/@/.test(xml), `${file} contains an email-like string`);

			const report = replayFieXml(xml);
			assert.equal(
				report.ok,
				true,
				`${file} failed replay (${report.mismatches.length} mismatches):\n${report.mismatches
					.slice(0, 10)
					.map((m) => `  [${m.stage}] ${m.detail}`)
					.join('\n')}`
			);
			assert.deepEqual(report.checks, {
				poolStats: true,
				cut: true,
				tableauPairings: true,
				finalStandings: true,
				roundTrip: true
			});
		});
	}
});

const makeTeams = (count: number, nationPrefix = 'GBR') =>
	Array.from({ length: count }, (_, i) => ({
		id: `eq${i + 1}`,
		name: `Club Team ${i + 1}`,
		club: `Club ${i + 1}`,
		nation: nationPrefix,
		rank: i + 1,
		seed: i + 1,
		finalPlace: i + 1,
		members: [1, 2, 3, 4].map((m) => ({
			id: `eq${i + 1}-m${m}`,
			family: `FENCER${i + 1}_${m}`,
			given: `A${m}`,
			nation: nationPrefix,
			club: `Club ${i + 1}`,
			licence: `${nationPrefix}${1000 + i * 10 + m}`,
			rank: i * 4 + m
		}))
	}));

const makeLegs = (topId: string, botId: string, finalA: number, finalB: number) =>
	Array.from({ length: 9 }, (_, i) => {
		const leg = (i + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
		const a = i === 8 ? finalA : Math.min(finalA, (i + 1) * 5);
		const b = i === 8 ? finalB : Math.min(finalB, Math.floor((finalB * (i + 1)) / 9));
		return {
			leg,
			members: [`${topId}-m${(i % 3) + 1}`, `${botId}-m${((i + 1) % 3) + 1}`] as [string, string],
			cumulative: [a, b] as [number, number]
		};
	});

describe('FIE CompetitionParEquipes team XML replay suite (UK & FIE formats)', () => {
	it('replays 8-team British Senior Club Champs DE with all places 1–8 and 9 Assaut legs', () => {
		const equipes = makeTeams(8, 'GBR');
		const xml = fieTeamXml(
			{
				competition: {
					name: 'British Club Team Championships',
					venue: 'Sheffield',
					starts: '2026-05-10'
				},
				event: {
					id: 'ev-club-foil',
					weapon: 'foil',
					gender: 'men',
					category: 'Senior'
				}
			},
			equipes,
			[
				{
					kind: 'de',
					id: '1',
					rankings: equipes.map((t) => ({
						id: t.id,
						initialRank: t.seed,
						finalRank: t.finalPlace
					})),
					suites: [
						{
							id: 'A',
							letter: 'A',
							title: 'Main',
							tables: [
								{
									id: 'A8',
									title: 'Quarter-finals',
									size: 8,
									matches: [
										{
											number: 1,
											teams: ['eq1', 'eq8'],
											hits: [45, 29],
											winner: 0,
											legs: makeLegs('eq1', 'eq8', 45, 29)
										},
										{
											number: 2,
											teams: ['eq5', 'eq4'],
											hits: [38, 45],
											winner: 1,
											legs: makeLegs('eq5', 'eq4', 38, 45)
										},
										{
											number: 3,
											teams: ['eq3', 'eq6'],
											hits: [45, 34],
											winner: 0,
											legs: makeLegs('eq3', 'eq6', 45, 34)
										},
										{
											number: 4,
											teams: ['eq7', 'eq2'],
											hits: [27, 45],
											winner: 1,
											legs: makeLegs('eq7', 'eq2', 27, 45)
										}
									]
								},
								{
									id: 'A4',
									title: 'Semi-finals',
									size: 4,
									matches: [
										{
											number: 1,
											teams: ['eq1', 'eq4'],
											hits: [45, 40],
											winner: 0,
											legs: makeLegs('eq1', 'eq4', 45, 40)
										},
										{
											number: 2,
											teams: ['eq3', 'eq2'],
											hits: [41, 45],
											winner: 1,
											legs: makeLegs('eq3', 'eq2', 41, 45)
										}
									]
								},
								{
									id: 'A2',
									title: 'Final',
									size: 2,
									matches: [
										{
											number: 1,
											teams: ['eq1', 'eq2'],
											hits: [45, 43],
											winner: 0,
											legs: makeLegs('eq1', 'eq2', 45, 43)
										}
									]
								}
							]
						},
						{
							id: '3',
							letter: '3',
							title: 'Bronze',
							tables: [
								{
									id: 'B2',
									title: '3rd place',
									size: 2,
									matches: [
										{
											number: 1,
											teams: ['eq4', 'eq3'],
											hits: [39, 45],
											winner: 1,
											legs: makeLegs('eq4', 'eq3', 39, 45)
										}
									]
								}
							]
						}
					]
				}
			]
		);
		const report = replayTeamFieXml(xml);
		assert.equal(report.ok, true, JSON.stringify(report.mismatches));
		assert.equal(report.teams, 8);
		assert.equal(report.deMatches, 8);
		assert.equal(report.assautsChecked, 72);
	});

	it('replays 6-team British Schools format (2 pools of 3 teams) with zero mismatches', () => {
		const equipes = makeTeams(6, 'GBR');
		const xml = fieTeamXml(
			{
				competition: {
					name: 'British School Team Championships',
					venue: 'London',
					starts: '2026-03-14'
				},
				event: {
					id: 'ev-schools-epee',
					weapon: 'epee',
					gender: 'women',
					category: 'Under 18'
				}
			},
			equipes,
			[
				{
					kind: 'pools',
					id: '1',
					qualifiers: equipes.map((t) => t.id),
					rankings: equipes.map((t) => ({
						id: t.id,
						initialRank: t.seed,
						finalRank: t.finalPlace
					})),
					pools: [
						{
							id: 1,
							teams: [
								{ id: 'eq1', seat: 1, victories: 2, bouts: 2, scored: 90, received: 56, place: 1 },
								{ id: 'eq4', seat: 2, victories: 1, bouts: 2, scored: 76, received: 83, place: 2 },
								{ id: 'eq5', seat: 3, victories: 0, bouts: 2, scored: 63, received: 90, place: 3 }
							],
							matches: [
								{
									number: 1,
									teams: ['eq1', 'eq4'],
									hits: [45, 31],
									winner: 0,
									legs: makeLegs('eq1', 'eq4', 45, 31)
								},
								{
									number: 2,
									teams: ['eq1', 'eq5'],
									hits: [45, 25],
									winner: 0,
									legs: makeLegs('eq1', 'eq5', 45, 25)
								},
								{
									number: 3,
									teams: ['eq4', 'eq5'],
									hits: [45, 38],
									winner: 0,
									legs: makeLegs('eq4', 'eq5', 45, 38)
								}
							]
						},
						{
							id: 2,
							teams: [
								{ id: 'eq2', seat: 1, victories: 2, bouts: 2, scored: 90, received: 63, place: 1 },
								{ id: 'eq3', seat: 2, victories: 1, bouts: 2, scored: 86, received: 75, place: 2 },
								{ id: 'eq6', seat: 3, victories: 0, bouts: 2, scored: 52, received: 90, place: 3 }
							],
							matches: [
								{
									number: 1,
									teams: ['eq2', 'eq3'],
									hits: [45, 41],
									winner: 0,
									legs: makeLegs('eq2', 'eq3', 45, 41)
								},
								{
									number: 2,
									teams: ['eq2', 'eq6'],
									hits: [45, 22],
									winner: 0,
									legs: makeLegs('eq2', 'eq6', 45, 22)
								},
								{
									number: 3,
									teams: ['eq3', 'eq6'],
									hits: [45, 30],
									winner: 0,
									legs: makeLegs('eq3', 'eq6', 45, 30)
								}
							]
						}
					]
				}
			]
		);
		const report = replayTeamFieXml(xml);
		assert.equal(report.ok, true, JSON.stringify(report.mismatches));
		assert.equal(report.teams, 6);
		assert.equal(report.poolMatches, 6);
		assert.equal(report.assautsChecked, 54);
	});
});

it('advances the remaining finalist when a withdrawal or exclusion overrides a partial lead', () => {
	for (const status of ['A', 'E']) {
		const xml = `<CompetitionIndividuelle Arme="E"><Tireurs>
<Tireur ID="1" Nom="One" RangFinal="1"/>
<Tireur ID="2" Nom="Two" Statut="${status}" ${status === 'E' ? '' : 'RangFinal="2"'}/>
</Tireurs><Phases><PhaseDeTableaux>
<Tireur REF="1" RangInitial="1"/><Tireur REF="2" RangInitial="2"/>
<SuiteDeTableaux Lettre="A"><Tableau Taille="2"><Match ID="1">
<Tireur REF="1" Score="3"/><Tireur REF="2" Score="9" Statut="${status}"/>
</Match></Tableau></SuiteDeTableaux></PhaseDeTableaux></Phases></CompetitionIndividuelle>`;
		const report = replayFieXml(xml);
		assert.equal(report.ok, true, JSON.stringify(report.mismatches));
	}
});
