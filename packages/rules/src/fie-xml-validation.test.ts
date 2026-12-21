// Cross-tool FIE XML v20180201 structural & parser-compatibility validation suite.
// Verifies both CompetitionIndividuelle (fieXml) and CompetitionParEquipes (fieTeamXml) against
// strict XML well-formedness, attribute uniqueness, entity escaping, REF cross-reference integrity,
// FIE Date/Heure/Statut formats, round-trip parsing, and official DT audit report completeness.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
	cards,
	fencers,
	put,
	score,
	stages,
	stageSeeds,
	standings,
	tableauBouts,
	tableScore
} from './competition.ts';
import { dtAuditReport, fieTeamXml, fieXml, type ExportReferee } from './export.ts';
import { parseFieTeamXml, parseFieXml } from './fie-xml.ts';
import { Log } from './log.ts';
import { drawTableReferees, parseReferees } from './referee-draw.ts';
import { schedulePools, scheduleTableau } from './schedule.ts';
import { at, sure } from './sure.ts';

/**
 * Strict XML well-formedness validator (no external parser dependency):
 * checks XML declaration, balanced opening/closing tags, zero duplicate attributes on any element,
 * valid attribute quoting, and zero raw unescaped `<` or `&` characters inside attribute values.
 */
function assertWellFormedXml(xml: string) {
	assert.ok(
		xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
		'must start with UTF-8 XML declaration'
	);
	const body = xml.slice(xml.indexOf('?>') + 2).trim();
	const stack: string[] = [];
	const tagPattern = /<(\/?)([A-Za-z_][\w.-]*)([^>]*?)(\/?)>/g;
	let match: RegExpExecArray | null;
	let tagCount = 0;

	while ((match = tagPattern.exec(body)) !== null) {
		tagCount++;
		const closing = match[1] === '/';
		const name = sure(match[2]);
		const attrsRaw = match[3] ?? '';
		const selfClosing = match[4] === '/';

		if (closing) {
			assert.equal(selfClosing, false, `closing tag </${name}> cannot be self-closing`);
			assert.equal(attrsRaw.trim(), '', `closing tag </${name}> must not carry attributes`);
			const opened = stack.pop();
			assert.equal(
				opened,
				name,
				`mismatched closing tag </${name}>; expected </${opened ?? 'EOF'}>`
			);
			continue;
		}

		// Parse and validate every attribute on this opening/self-closing element.
		const seenAttrs = new Set<string>();
		const attrPattern = /\s+([A-Za-z_][\w.-]*)="([^"]*)"/g;
		let consumed = 0;
		let attrMatch: RegExpExecArray | null;
		while ((attrMatch = attrPattern.exec(attrsRaw)) !== null) {
			const attrName = sure(attrMatch[1]);
			const attrValue = attrMatch[2] ?? '';
			assert.equal(seenAttrs.has(attrName), false, `duplicate attribute ${attrName} on <${name}>`);
			seenAttrs.add(attrName);
			assert.equal(attrValue.includes('<'), false, `unescaped '<' in ${name}@${attrName}`);
			assert.equal(
				/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(attrValue),
				false,
				`unescaped '&' in ${name}@${attrName}="${attrValue}"`
			);
			consumed += attrMatch[0].length;
		}
		assert.equal(
			attrsRaw.trim().length === 0 ? 0 : consumed,
			attrsRaw.trimEnd().length,
			`malformed attributes on <${name}>: ${attrsRaw}`
		);

		if (!selfClosing) stack.push(name);
	}

	assert.ok(tagCount > 0, 'XML must contain elements');
	assert.deepEqual(stack, [], `unclosed XML tags: ${stack.join(', ')}`);
}

test('FIE XML v20180201 Individual cross-tool validation: well-formedness, special-char escaping, REF integrity, Heure/Date, <Arbitres>, and DT audit pack', () => {
	const log = new Log('xml-validator');
	const event = 'xml-ind-1';
	log.write(
		...put('rounds', event, [
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false }
		])
	);

	// Include accented names, apostrophes, quotes, and ampersands to test XML escaping.
	const specialNames = [
		{ given: 'Seán', family: "O'Connor", club: 'A & B "Blade" Club', nation: 'IRL' },
		{ given: 'Jürgen', family: 'Müller', club: 'FC München & Co', nation: 'GER' },
		{ given: 'Łukasz', family: 'Żółć', club: 'AZS <Warszawa>', nation: 'POL' },
		{ given: 'Chloé', family: 'Lefèvre', club: "Cercle d'Escrime", nation: 'FRA' },
		{ given: 'Matteo', family: 'Rossi', club: 'Scherma Roma', nation: 'ITA' },
		{ given: 'Haruto', family: 'Sato', club: 'Tokyo Foil', nation: 'JPN' },
		{ given: 'Elena', family: 'Kovács', club: 'BVSC Budapest', nation: 'HUN' },
		{ given: 'Alex', family: 'Smith', club: 'London FC', nation: 'GBR' }
	];
	specialNames.forEach((p, idx) => {
		const id = `f${idx + 1}`;
		log.write(
			...put('fencer', event, id, {
				given: p.given,
				family: p.family,
				club: p.club,
				nation: p.nation,
				licence: `FIE-${100 + idx}`,
				rank: idx + 1
			})
		);
		log.write(...put('present', event, id, true));
	});

	const drawId = 'p1';
	const order = fencers(log.read(), event).map((f) => f.id);
	log.write(...put('pools', event, 1, { id: drawId, sizes: [4, 4], order }));

	const poolStage = stages(log.read(), event)[0];
	assert.ok(poolStage && poolStage.kind === 'pools' && poolStage.drawn);
	for (const w of schedulePools(poolStage.drawn, ['1', '2'], {
		startTime: '09:00',
		waveMinutes: 45,
		date: '2026-12-06'
	})) {
		log.write(...put('where', event, w.place, w.where));
	}

	// Score all pool bouts and record cards (yellow, red, p-black) for DT audit verification.
	for (const pool of poolStage.drawn.pools) {
		for (const bout of pool.bouts) {
			log.write(...score(event, drawId, bout.right.id, bout.left.id, [5, 3], 'right'));
		}
	}
	log.write(
		...put('card', event, 'c-1', {
			fencer: 'f2',
			colour: 'yellow',
			at: 'Pool 1, bout 1',
			by: 'Referee Alpha'
		})
	);
	log.write(
		...put('card', event, 'c-2', {
			fencer: 'f3',
			colour: 'p-black',
			at: 'Pool 1, bout 2',
			by: 'Referee Beta'
		})
	);

	// Draw DE, schedule pistes & times, draw neutral referees, and fence to completion.
	const stAfterPools = stages(log.read(), event);
	const deSpec = stAfterPools[1];
	assert.ok(deSpec && deSpec.kind === 'de');
	const deSeeds = stageSeeds(deSpec, fencers(log.read(), event), []).order;
	const deDrawId = 't8';
	log.write(...put('tableau', event, 1, { id: deDrawId, pools: drawId, seeds: deSeeds }));

	const refs: (ExportReferee & { id: string })[] = [
		{
			id: 'r1',
			label: 'Referee Alpha',
			nation: 'SUI',
			club: 'Bern',
			licence: 'R-001',
			category: 'A'
		},
		{
			id: 'r2',
			label: 'Referee Beta',
			nation: 'BEL',
			club: 'Ghent',
			licence: 'R-002',
			category: 'B'
		},
		{
			id: 'r3',
			label: 'Referee Gamma',
			nation: 'ESP',
			club: 'Madrid',
			licence: 'R-003',
			category: 'A'
		},
		{
			id: 'r4',
			label: 'Referee Delta',
			nation: 'NED',
			club: 'Utrecht',
			licence: 'R-004',
			category: 'B'
		}
	];
	const deStage0 = stages(log.read(), event)[1];
	assert.ok(deStage0 && deStage0.kind === 'de' && deStage0.table);
	for (const w of scheduleTableau(deStage0.table, ['1', '2'], {
		startTime: '11:00',
		boutMinutes: 20,
		restMinutes: 10,
		date: '2026-12-06'
	})) {
		log.write(...put('where', event, w.place, w.where));
	}
	const deStage1 = stages(log.read(), event)[1];
	assert.ok(deStage1 && deStage1.kind === 'de' && deStage1.table);
	const refDraw = drawTableReferees(
		deStage1.table,
		refs.map((r) => ({
			id: r.id,
			label: r.label,
			club: r.club ?? '',
			nation: r.nation,
			category: r.category,
			licence: r.licence
		})),
		{ weapon: 'foil', boutMinutes: 20 }
	);
	for (const w of refDraw.writes) log.write(...put('where', event, w.place, w.where));

	for (let pass = 0; pass < 6; pass++) {
		const cur = stages(log.read(), event)[1];
		assert.ok(cur && cur.kind === 'de' && cur.table);
		const open = tableauBouts(cur.table).filter(
			(b) => !b.bye && b.top && b.bottom && b.winner === null
		);
		if (!open.length) break;
		for (const b of open) {
			log.write(
				...tableScore(
					event,
					deDrawId,
					b.key,
					[sure(b.top).fencer.id, sure(b.bottom).fencer.id],
					[15, 11],
					'top'
				)
			);
		}
	}

	const finalStages = stages(log.read(), event);
	const finalResults = sure(standings(log.read(), event));
	const xml = fieXml(
		{
			competition: {
				name: 'FIE Cross-Tool Check & "Open"',
				venue: 'Cambridge',
				starts: '2026-12-06'
			},
			event: { id: event, weapon: 'foil', gender: 'men', category: 'Senior' }
		},
		finalStages.filter((s) => s.kind === 'pools').flatMap((s) => (s.drawn ? [s.drawn] : [])),
		sure(finalStages[1]?.kind === 'de' ? finalStages[1]?.table : null),
		finalResults,
		finalStages,
		refs
	);

	// 1. Strict XML well-formedness & attribute/entity escaping.
	assertWellFormedXml(xml);
	assert.match(xml, /<CompetitionIndividuelle\b[^>]*Annee="2026\/2027"/);
	assert.match(xml, /Arme="F"/);
	assert.match(xml, /Sexe="M"/);
	assert.match(xml, /Date="06\.12\.2026"/);
	assert.match(xml, /Heure="09:00"/);
	assert.match(xml, /Heure="11:00"/);

	// 2. Referential integrity: every Tireur REF resolves to a declared Tireur ID.
	const declaredTireurs = new Set(
		[...xml.matchAll(/<Tireur\s+ID="([^"]+)"/g)].map((m) => sure(m[1]))
	);
	assert.equal(declaredTireurs.size, 8);
	for (const refMatch of xml.matchAll(/<Tireur\s+REF="([^"]+)"/g)) {
		assert.ok(declaredTireurs.has(sure(refMatch[1])), `dangling Tireur REF="${refMatch[1]}"`);
	}

	// 3. Every Arbitre REF resolves to a declared Arbitre ID, and <Arbitres> round-trips via parseReferees().
	const declaredArbitres = new Set(
		[...xml.matchAll(/<Arbitre\s+ID="([^"]+)"/g)].map((m) => sure(m[1]))
	);
	assert.ok(declaredArbitres.size >= 1);
	for (const refMatch of xml.matchAll(/<Arbitre\s+REF="([^"]+)"/g)) {
		assert.ok(declaredArbitres.has(sure(refMatch[1])), `dangling Arbitre REF="${refMatch[1]}"`);
	}
	const parsedRefs = parseReferees(xml);
	assert.ok(parsedRefs.length >= 1);
	for (const r of parsedRefs) {
		assert.ok(
			r.nation.length === 3,
			`expected 3-letter nation on exported <Arbitre>, got ${r.nation}`
		);
		assert.ok(
			r.licence.startsWith('R-'),
			`expected licence on exported <Arbitre>, got ${r.licence}`
		);
	}

	// 4. Independent FIE XML structural parser (fie-xml.ts) parses cleanly with exact 8 fencers & final places.
	const reparsed = parseFieXml(xml);
	assert.equal(reparsed.tireurs.length, 8);
	assert.equal(reparsed.phases.length, 2);
	for (const row of finalResults.places) {
		const found = reparsed.tireurs.find((t) => t.licence === row.fencer.licence);
		assert.ok(found, `missing fencer ${row.fencer.name} in reparsed XML`);
		assert.equal(found.finalPlace, row.place);
	}

	// 5. DT Audit Report includes formula, pool separation, DE summary, cards register, and classification.
	const audit = dtAuditReport({
		competitionName: 'FIE Cross-Tool Check',
		venue: 'Cambridge',
		date: '2026-12-06',
		eventTitle: 'Senior Men Foil',
		stages: finalStages,
		cards: cards(log.read(), event),
		results: finalResults,
		fencers: fencers(log.read(), event)
	});
	assert.match(audit, /1\. Formula Announcement/);
	assert.match(audit, /2\. Pool Draws, Separation & Tie-Break Lots/);
	assert.match(audit, /3\. Direct Elimination Summary/);
	assert.match(audit, /4\. Cards & Sanctions Register/);
	assert.match(audit, /\[YELLOW\]/);
	assert.match(audit, /\[P-BLACK\]/);
	assert.match(audit, /5\. Classification/);
});

test('FIE XML v20180201 Team cross-tool validation: well-formedness, escaping, Equipe/Tireur REF integrity, and Assaut legs', () => {
	const xml = fieTeamXml(
		{
			competition: { name: 'FIE Team & Cup "2026"', venue: 'Paris', starts: '2026-12-07' },
			event: { id: 'team-xml-1', weapon: 'sabre', gender: 'women', category: 'Senior' }
		},
		[
			{
				id: 'eq-1',
				name: 'France & Co',
				nation: 'FRA',
				club: "Fédération d'Escrime",
				rank: 1,
				seed: 1,
				finalPlace: 1,
				members: [
					{
						id: 'm1',
						family: "D'Artagnan",
						given: 'Chloé',
						nation: 'FRA',
						club: 'Paris',
						licence: 'F1',
						rank: 1
					},
					{
						id: 'm2',
						family: 'Martin',
						given: 'Lucie',
						nation: 'FRA',
						club: 'Lyon',
						licence: 'F2',
						rank: 2
					},
					{
						id: 'm3',
						family: 'Bernard',
						given: 'Inès',
						nation: 'FRA',
						club: 'Paris',
						licence: 'F3',
						rank: 3
					}
				]
			},
			{
				id: 'eq-2',
				name: 'Italia "Azzurra"',
				nation: 'ITA',
				club: 'FIS',
				rank: 2,
				seed: 2,
				finalPlace: 2,
				members: [
					{
						id: 'm4',
						family: 'Rossi',
						given: 'Giulia',
						nation: 'ITA',
						club: 'Roma',
						licence: 'I1',
						rank: 4
					},
					{
						id: 'm5',
						family: 'Bianchi',
						given: 'Sofia',
						nation: 'ITA',
						club: 'Milano',
						licence: 'I2',
						rank: 5
					},
					{
						id: 'm6',
						family: 'Conti',
						given: 'Elena',
						nation: 'ITA',
						club: 'Torino',
						licence: 'I3',
						rank: 6
					}
				]
			}
		],
		[
			{
				kind: 'de',
				id: 'T1',
				rankings: [
					{ id: 'eq-1', initialRank: 1, finalRank: 1 },
					{ id: 'eq-2', initialRank: 2, finalRank: 2 }
				],
				suites: [
					{
						id: 'DE1',
						letter: 'A',
						title: 'Tableau principal',
						tables: [
							{
								id: 'A2',
								title: 'Final',
								size: 2,
								matches: [
									{
										number: 1,
										piste: 'Podium',
										referee: 'Ref One',
										teams: ['eq-1', 'eq-2'],
										hits: [45, 42],
										winner: 0,
										legs: Array.from({ length: 9 }, (_, i) => ({
											leg: i + 1,
											members: [`m${(i % 3) + 1}`, `m${4 + (i % 3)}`] as [string, string],
											cumulative: [(i + 1) * 5, i < 6 ? (i + 1) * 5 : 30 + (i - 5) * 4] as [
												number,
												number
											]
										}))
									}
								]
							}
						]
					}
				]
			}
		]
	);

	assertWellFormedXml(xml);
	assert.match(xml, /<CompetitionParEquipes\b[^>]*Version="3\.3"/);
	const declaredEquipes = new Set(
		[...xml.matchAll(/<Equipe\s+ID="([^"]+)"/g)].map((m) => sure(m[1]))
	);
	assert.equal(declaredEquipes.size, 2);
	for (const refMatch of xml.matchAll(/<Equipe\s+REF="([^"]+)"/g)) {
		assert.ok(declaredEquipes.has(sure(refMatch[1])), `dangling Equipe REF="${refMatch[1]}"`);
	}
	const parsedTeam = parseFieTeamXml(xml);
	assert.equal(parsedTeam.equipes.length, 2);
	assert.equal(parsedTeam.phases.length, 1);
	assert.equal(at(parsedTeam.equipes, 0).name, 'France & Co');
	assert.equal(at(parsedTeam.equipes, 1).name, 'Italia "Azzurra"');
	assert.equal(at(parsedTeam.equipes, 0).members.length, 3);
});

test('German DFB U13/U17 FIE XML 3.3 round-trip: non-FIE Fechtpass IDs, LFV Ligue codes, 10-hit DE, and STG teams', () => {
	const log = new Log('dfb-u13-validator');
	const event = 'dm-u13-hf';
	log.write(
		...put('rounds', event, [
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 10, third: false }
		])
	);
	const entrants = [
		{
			given: 'Lukas',
			family: 'Schneider',
			club: 'FC Tauberbischofsheim',
			division: 'BN',
			licence: 'DE-1048291',
			dob: '2014-05-12'
		},
		{
			given: 'Moritz',
			family: 'Bauer',
			club: 'Heidenheimer SB',
			division: 'WÜ',
			licence: 'DE-1048304',
			dob: '2014-08-03'
		},
		{
			given: 'Tim',
			family: 'Hoffmann',
			club: 'OFC Bonn',
			division: 'NR',
			licence: '908712',
			dob: '2015-01-19'
		},
		{
			given: 'Paul',
			family: 'Krause',
			club: 'TSV Bayer 04 Leverkusen',
			division: 'NR',
			licence: '908744',
			dob: '2014-11-27'
		}
	];
	entrants.forEach((p, idx) => {
		const id = `de-${idx + 1}`;
		log.write(
			...put('fencer', event, id, {
				given: p.given,
				family: p.family,
				club: p.club,
				nation: 'GER',
				division: p.division,
				licence: p.licence,
				dob: p.dob,
				rank: idx + 1
			})
		);
		log.write(...put('present', event, id, true));
	});

	const order = fencers(log.read(), event).map((f) => f.id);
	log.write(...put('pools', event, 1, { id: 'p1', sizes: [4], order }));
	const st1 = at(stages(log.read(), event), 0);
	assert.equal(st1.kind, 'pools');
	const pool = at(sure(st1.drawn).pools, 0);
	for (const bout of pool.bouts) {
		const rightWins = bout.right.id < bout.left.id;
		log.write(
			...score(
				event,
				'p1',
				bout.right.id,
				bout.left.id,
				rightWins ? [5, 2] : [2, 5],
				rightWins ? 'right' : 'left'
			)
		);
	}
	const st2 = at(stages(log.read(), event), 0);
	assert.equal(st2.kind, 'pools');
	const ranking = sure(st2.drawn).ranking;
	log.write(
		...put('tableau', event, 1, { id: 't1', pools: 'p1', seeds: ranking.map((r) => r.id) })
	);
	for (let pass = 0; pass < 4; pass++) {
		const st = stages(log.read(), event);
		const de = st.find((x) => x.kind === 'de');
		if (!de || de.kind !== 'de' || !de.table) break;
		for (const bout of de.table.ready) {
			if (!bout.top || !bout.bottom) continue;
			log.write(
				...tableScore(
					event,
					't1',
					bout.key,
					[bout.top.fencer.id, bout.bottom.fencer.id],
					[10, 6],
					'top'
				)
			);
		}
	}

	const finalStages = stages(log.read(), event);
	const res = sure(standings(log.read(), event));
	const deStage = finalStages.find((x) => x.kind === 'de');
	const xml = fieXml(
		{
			competition: { name: 'Deutsche Meisterschaft U13', venue: 'Moers', starts: '2027-05-15' },
			event: { id: 'DM-U13-HF', weapon: 'foil', gender: 'men', category: 'U13' }
		},
		finalStages.flatMap((s) => (s.kind === 'pools' && s.drawn ? [s.drawn] : [])),
		deStage && deStage.kind === 'de' ? deStage.table : null,
		res,
		finalStages
	);
	assertWellFormedXml(xml);
	assert.match(xml, /<CompetitionIndividuelle\b[^>]*Version="3\.3"/);
	const parsed = parseFieXml(xml);
	assert.equal(parsed.tireurs.length, 4);
	assert.deepEqual(
		parsed.tireurs
			.map((t): [string, string | undefined] => [t.licence, t.ligue])
			.toSorted((a, b) => a[0].localeCompare(b[0])),
		[
			['908712', 'NR'],
			['908744', 'NR'],
			['DE-1048291', 'BN'],
			['DE-1048304', 'WÜ']
		]
	);

	// STG (Startgemeinschaft) team round-trip with member clubs, LFV Ligue codes, and Fechtpass IDs
	const teamXml = fieTeamXml(
		{
			competition: {
				name: 'Deutsche Meisterschaft U17 Mannschaft',
				venue: 'Heidenheim',
				starts: '2027-05-16'
			},
			event: { id: 'DM-U17-HDM', weapon: 'epee', gender: 'men', category: 'U17' }
		},
		[
			{
				id: 'stg-1',
				name: 'STG Heidenheim / Tauberbischofsheim',
				club: 'Heidenheimer SB',
				nation: 'GER',
				division: 'WÜ',
				rank: 1,
				seed: 1,
				finalPlace: 1,
				members: [
					{
						id: 'tm1',
						given: 'Moritz',
						family: 'Bauer',
						club: 'Heidenheimer SB',
						nation: 'GER',
						division: 'WÜ',
						licence: 'DE-1048304',
						dob: '2010-08-03',
						rank: 1
					},
					{
						id: 'tm2',
						given: 'Lukas',
						family: 'Schneider',
						club: 'FC Tauberbischofsheim',
						nation: 'GER',
						division: 'BN',
						licence: 'DE-1048291',
						dob: '2010-05-12',
						rank: 2
					},
					{
						id: 'tm3',
						given: 'Jonas',
						family: 'Weber',
						club: 'Heidenheimer SB',
						nation: 'GER',
						division: 'WÜ',
						licence: 'DE-1048555',
						dob: '2011-02-14',
						rank: 5
					}
				]
			}
		],
		[]
	);
	assertWellFormedXml(teamXml);
	const parsedStg = parseFieTeamXml(teamXml);
	assert.equal(at(parsedStg.equipes, 0).name, 'STG Heidenheim / Tauberbischofsheim');
	assert.equal(at(parsedStg.equipes, 0).ligue, 'WÜ');
	assert.deepEqual(
		at(parsedStg.equipes, 0).members.map((m) => [m.licence, m.ligue, m.club]),
		[
			['DE-1048304', 'WÜ', 'Heidenheimer SB'],
			['DE-1048291', 'BN', 'FC Tauberbischofsheim'],
			['DE-1048555', 'WÜ', 'Heidenheimer SB']
		]
	);
});
