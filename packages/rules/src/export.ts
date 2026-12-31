import { federationNumber } from './events.ts';
// FIE XML names and section references follow "XML input and output files for FIE fencing competitions" (20180201).
import {
	names,
	printed,
	tableauBouts,
	type Card,
	type Where,
	type CompetitionStage,
	type Fencer,
	type pools,
	type standings,
	type tableau
} from './competition.ts';
import {
	evaluateUsfaStandings,
	startedUnplaced,
	normalizeClassification,
	parseClassification,
	usfaEventCode
} from './usfa.ts';
import { refereeIndex } from './referee-identity.ts';
import type { RefereeDraw, RefereeUsageRow } from './referee-draw.ts';

type Pools = NonNullable<ReturnType<typeof pools>>;
type Tableau = NonNullable<ReturnType<typeof tableau>>;
type Standings = NonNullable<ReturnType<typeof standings>>;
type Details = {
	competition: { name: string; venue: string; starts: string; ends?: string };
	event: {
		id: string;
		weapon: 'foil' | 'epee' | 'sabre';
		gender: 'men' | 'women' | 'mixed';
		category: string;
	};
};

const cell = (text: string | number) => {
	const raw = String(text);
	// Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) before quoting, matching the
	// server's csvCell: a crafted name must not run as a formula when the CSV is opened.
	const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
	return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** Place, names, club, nation, licence and any note, a fencer a line, as a spreadsheet opens it. */
export function resultsCsv(results: Standings) {
	const rows = [
		['Place', 'Family name', 'Given name', 'Club', 'Nation', 'Licence', 'Note'],
		...[...results.places, ...results.unplaced.map((row) => ({ place: '', ...row }))].map(
			({ place, fencer, note }) => [
				place,
				fencer.family,
				fencer.given,
				fencer.club,
				fencer.nation,
				fencer.licence,
				note
			]
		)
	];
	return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Placed finishers in British Fencing's Sport:80 results-upload CSV template:
 * Rank, BFA (membership number), First Name, Last Name, DOB.
 * Unplaced fencers (DNS or excluded) are omitted, as Sport:80 ranks only placed finishers.
 */
export function sport80Csv(results: Standings) {
	const ids = exportNumbers(
		results.places.map((row) => row.fencer),
		'GBR'
	);
	const rows = [
		['Rank', 'BFA', 'First Name', 'Last Name', 'DOB'],
		...results.places.map(({ place, fencer }) => [
			place,
			// Compare compact numbers for duplicates, but preserve the desk's British formatting.
			ids.has(fencer.id) &&
			/^[\d\s-]+$/.test(fencer.licence) &&
			fencer.nation.toUpperCase() === 'GBR'
				? fencer.licence
				: (ids.get(fencer.id) ?? ''),
			fencer.given,
			fencer.family,
			fieDate(fencer.dob)?.replaceAll('.', '/') ?? fencer.dob ?? ''
		])
	];
	return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/**
 * USA Fencing results CSV including USFA member ID, club, pre-event classification,
 * unofficial earned classification (from the 2026–2027 USA Fencing Ratings Chart),
 * and the event rating group (e.g. E1, D1, C1–C3, B1–B3, A1–A4, or NR).
 */
export function usfaResultsCsv(
	results: Standings,
	options: { year?: number; category?: string } = {}
) {
	const evaluation = evaluateUsfaStandings(results, options);
	const ids = exportNumbers(
		results.places.map((row) => row.fencer),
		'USA'
	);
	const rows = [
		[
			'Place',
			'Last Name',
			'First Name',
			'Club',
			'USFA ID',
			'Pre-Event Rating',
			'Earned Rating (Unofficial)',
			'Event Rating'
		],
		...results.places.map(({ place, fencer }) => [
			place,
			fencer.family,
			fencer.given,
			fencer.club,
			ids.get(fencer.id) ?? '',
			normalizeClassification(fencer.rating),
			evaluation.earned.get(fencer.id) ?? '',
			evaluation.actual
		])
	];
	return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Formats a full date of birth as DD.MM.YYYY for FIE XML's DateNaissance (6.2.3), or null. */
function fieDate(dob: string | undefined) {
	if (!dob) return null;
	const value = dob.trim();
	const [, isoYear, isoMonth, isoDay] = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value) ?? [];
	if (isoYear && isoMonth && isoDay)
		return `${isoDay.padStart(2, '0')}.${isoMonth.padStart(2, '0')}.${isoYear}`;
	const [, day, month, year] = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(value) ?? [];
	if (day && month && year) return `${day.padStart(2, '0')}.${month.padStart(2, '0')}.${year}`;
	return null;
}

type Attributes = Record<string, string | number | null | undefined>;
const escape = (text: string) =>
	text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
function formatAttributes(attributes: Attributes) {
	return Object.entries(attributes)
		.filter(([, value]) => value !== null && value !== undefined && value !== '')
		.map(([key, value]) => ` ${key}="${escape(String(value))}"`)
		.join('');
}
/** An element, its attributes that have a value, and its children a level in. */
function element(name: string, attributes: Attributes, children: string[] = []) {
	const set = formatAttributes(attributes);
	if (!children.length) return `<${name}${set}/>`;
	const inside = children.map((child) => child.replaceAll(/^/gm, '\t')).join('\n');
	return `<${name}${set}>\n${inside}\n</${name}>`;
}
/** A single-line leaf element with escaped text content. */
function textElement(name: string, attributes: Attributes, text: string) {
	return `<${name}${formatAttributes(attributes)}>${escape(text)}</${name}>`;
}

/** Names as the FIE's files have them: the family name in capitals. */
const named = ({ given, family }: { given: string; family: string }) => ({
	Nom: family.toUpperCase(),
	Prenom: given
});

const ARMS = { foil: 'F', epee: 'E', sabre: 'S' };
const SEXES = { men: 'M', women: 'F', mixed: 'X' };
// The categories the FIE has a letter for (6.1.1); any other goes as the organiser wrote it.
const CATEGORIES: Record<string, string> = { Senior: 'S', Junior: 'J', Cadet: 'C', Veteran: 'V' };
// FIE XML §6.2.2 encodes the departure reason. Organisation o.74 and o.79 distinguish
// unplaced pool departures from a DE withdrawal, where the fencer keeps a place.
// Technical t.124.3.b treats P-black as a loss, so it must never become an E here.
const status = (out: string, started: boolean) => (out === 'excluded' ? 'E' : started ? 'A' : 'F');

type Phase = { kind: 'pools'; drawn: Pools } | { kind: 'de'; table: Tableau };

export type ExportReferee = {
	id?: string;
	label: string;
	nation?: string;
	club?: string;
	licence?: string;
	category?: string;
};

const withinPool = (drawn: Pools) =>
	drawn.pools.flatMap((pool) => pool.fencers).toSorted((a, b) => a.seed - b.seed);

const phaseParticipants = (phase: Phase): (Fencer & { seed: number })[] =>
	phase.kind === 'pools'
		? withinPool(phase.drawn)
		: phase.table.seeds.map(({ seed, fencer }) => Object.assign({}, fencer, { seed }));

/** FIE o.85–87: top pool qualifiers can bypass the preliminary tableau. Conversely,
 * exempt entrants joining the next phase never qualified through these pools. */
export function poolQualifiers(drawn: Pools, next: Phase | undefined) {
	const through = new Set<string>();
	if (next) {
		const ranked = new Set(drawn.ranking.map((line) => line.id));
		for (const { id } of phaseParticipants(next)) if (ranked.has(id)) through.add(id);
		if (next.kind === 'de') {
			for (const { id } of next.table.bypassed) if (ranked.has(id)) through.add(id);
		}
	}
	return through;
}

type Appointment = Pick<Where, 'referee' | 'official'>;
function collectIndividualData(
	rounds: Pools[],
	table: Tableau | null,
	results: Standings,
	allStages?: CompetitionStage[],
	refereeDetails: ExportReferee[] = []
) {
	const phases: Phase[] = allStages
		? allStages.flatMap((stage): Phase[] =>
				stage.kind === 'pools'
					? stage.drawn
						? [
								{
									kind: 'pools',
									drawn: stage.barrage?.complete
										? { ...stage.drawn, ranking: stage.barrage.resolvedRanking }
										: stage.drawn
								}
							]
						: []
					: stage.table
						? [{ kind: 'de', table: stage.table }]
						: []
			)
		: [
				...rounds.map((drawn): Phase => ({ kind: 'pools', drawn })),
				...(table ? [{ kind: 'de' as const, table }] : [])
			];
	// Everyone who fenced in any stage, keeping initial seeding order from the first stage they appear in.
	const seen = new Map<string, Fencer & { seed: number }>();
	for (const phase of phases) {
		for (const fencer of phaseParticipants(phase)) {
			if (!seen.has(fencer.id)) seen.set(fencer.id, fencer);
		}
	}
	for (const row of [...results.places, ...results.unplaced]) {
		if (!seen.has(row.fencer.id)) {
			seen.set(row.fencer.id, Object.assign({}, row.fencer, { seed: seen.size + 1 }));
		}
	}
	const everyone = [...seen.values()];
	// Those who left, and how: in any pool stage, or before a bout of any tableau stage.
	const left = new Map<string, string>();
	for (const phase of phases) {
		if (phase.kind === 'pools') {
			for (const { fencer, status: out, started } of phase.drawn.out) {
				if (!left.has(fencer.id)) left.set(fencer.id, status(out, started));
			}
		} else {
			const seededIds = new Set(phase.table.seeds.map((seed) => seed.fencer.id));
			for (const { fencer } of phase.table.unplaced) {
				if (seededIds.has(fencer.id)) left.set(fencer.id, 'E');
			}
			for (const { fencer, note } of phase.table.places) {
				if (note && seededIds.has(fencer.id)) left.set(fencer.id, 'A');
			}
		}
	}
	for (const row of results.unplaced) if (row.note === 'Excluded') left.set(row.fencer.id, 'E');
	const directory = refereeIndex(refereeDetails);
	const referees = new Map<string, { number: number; name: string; info?: ExportReferee }>();
	const add = (person: Appointment) => {
		const name = printed(person.referee);
		const key = directory.keyOf(person);
		if (name && !referees.has(key))
			referees.set(key, { number: referees.size + 1, name, info: directory.resolve(person) });
	};
	for (const phase of phases) {
		if (phase.kind === 'pools') {
			for (const { where, second } of phase.drawn.pools) {
				add(where);
				if (second) add(second.where);
			}
		} else {
			for (const { where } of tableauBouts(phase.table)) {
				add(where);
				for (const assistant of where.assistants ?? []) add(assistant);
			}
		}
	}
	const numberOf = (person: Appointment) => referees.get(directory.keyOf(person))?.number;
	return { phases, everyone, left, referees: [...referees.values()], numberOf };
}

/** The whole event as the FIE's XML: its fencers, referees, pools and tableaux, bout by bout. */
export function fieXml(
	{ competition, event }: Details,
	rounds: Pools[],
	table: Tableau | null,
	results: Standings,
	allStages?: CompetitionStage[],
	refereeDetails?: ExportReferee[]
) {
	const { phases, everyone, left, referees, numberOf } = collectIndividualData(
		rounds,
		table,
		results,
		allStages,
		refereeDetails
	);
	const within = withinPool;
	const participantsOf = phaseParticipants;
	// The file's own numbers for fencers and referees: ours are too long for other software.
	const ref = new Map(everyone.map((fencer, index) => [fencer.id, index + 1]));
	const final = new Map(results.places.map(({ place, fencer }) => [fencer.id, place]));
	const referee = (person: Appointment, role: 'P' | 'A' | 'V' = 'P') => {
		const number = numberOf(person);
		return number ? [element('Arbitre', { REF: number, Role: role })] : [];
	};
	const matchReferees = (where: Where) => [
		...referee(where),
		...(where.assistants ?? []).flatMap((a) => referee(a, a.role))
	];
	const poolTotal = phases.filter((phase) => phase.kind === 'pools').length;
	const deTotal = phases.filter((phase) => phase.kind === 'de').length;
	const phaseIds = phases.map((phase, index) => {
		const ordinal = phases.slice(0, index + 1).filter((one) => one.kind === phase.kind).length;
		if (phase.kind === 'pools') return poolTotal > 1 ? `Poules ${ordinal}` : 'Poules';
		return deTotal > 1 ? `Tableau ${ordinal}` : 'Tableau';
	});

	const poolRound = (drawn: Pools, index: number) => {
		const next = phases[index + 1];
		const through = poolQualifiers(drawn, next);
		return element(
			'TourDePoules',
			{
				PhaseID: phaseIds[index],
				ID: index + 1,
				NbDePoules: drawn.pools.length,
				NbQualifiesParPoule: 0,
				NbQualifiesParIndice: through.size,
				// The last stage of an event has no next, and qualifies nobody (6.2.2).
				PhaseSuivanteDesQualifies: next ? phaseIds[index + 1] : null
			},
			[
				...within(drawn).map((fencer) =>
					element('Tireur', {
						REF: ref.get(fencer.id),
						RangInitial: fencer.seed,
						RangFinal: drawn.ranking.find((line) => line.id === fencer.id)?.place,
						Statut: fencer.out
							? left.get(fencer.id)
							: next
								? through.has(fencer.id)
									? 'Q'
									: 'N'
								: null
					})
				),
				...drawn.pools.map((pool, poolIndex) => {
					const pistes = [pool.where.piste, pool.second?.where.piste].filter(Boolean).join(', ');
					const secondRef =
						pool.second && numberOf(pool.second.where) !== numberOf(pool.where)
							? referee(pool.second.where)
							: [];
					return element(
						'Poule',
						{
							ID: poolIndex + 1,
							Piste: pistes,
							Date: fieDate(pool.where.date),
							Heure: pool.where.time
						},
						[
							...pool.fencers.map((fencer, seat) => {
								const line = pool.lines.find((found) => found.id === fencer.id);
								return element('Tireur', {
									REF: ref.get(fencer.id),
									NoDansLaPoule: seat + 1,
									NbVictoires: line?.victories,
									NbMatches: line?.bouts,
									TD: line?.scored,
									TR: line?.received,
									RangPoule: line?.place
								});
							}),
							...referee(pool.where),
							...secondRef,
							...pool.bouts.map((bout, number) => {
								const at = bout.piste === 2 && pool.second ? pool.second.where : pool.where;
								return element(
									'Match',
									{
										ID: number + 1,
										Piste: at.piste,
										Date: fieDate(at.date),
										Heure: at.time
									},
									[
										...referee(at),
										...(['right', 'left'] as const).map((side, hits) =>
											element('Tireur', {
												REF: ref.get(bout[side].id),
												Score: bout.result?.hits[hits],
												// A fencer who left has that against their bouts, which count for nobody.
												Statut: bout[side].out
													? left.get(bout[side].id)
													: bout.result && !bout.annulled
														? bout.result.winner === side
															? 'V'
															: 'D'
														: null
											})
										)
									]
								);
							})
						]
					);
				})
			]
		);
	};

	// A bye, or a fencer not yet known, is an empty Tireur, so the bout still has its two sides
	// (6.2.6).
	const match = (bout: Tableau['tables'][number]['bouts'][number]) =>
		element(
			'Match',
			{
				ID: bout.number,
				Piste: bout.where.piste,
				Date: fieDate(bout.where.date),
				Heure: bout.where.time
			},
			[
				...matchReferees(bout.where),
				...(['top', 'bottom'] as const).map((side, hits) =>
					element(
						'Tireur',
						bout[side]
							? {
									REF: ref.get(bout[side].fencer.id),
									Score: bout.hits?.[hits],
									Statut:
										!bout.winner || bout.bye
											? null
											: bout.winner === side
												? 'V'
												: bout.out
													? status(bout.out, true)
													: 'D'
								}
							: {}
					)
				)
			]
		);
	const tables = (made: Tableau, index: number) => {
		const next = phases[index + 1];
		const through = new Set(next ? participantsOf(next).map((fencer) => fencer.id) : []);
		return element(
			'PhaseDeTableaux',
			{
				PhaseID: phaseIds[index],
				ID: index + 1,
				PhaseSuivanteDesQualifies: next ? phaseIds[index + 1] : null
			},
			[
				...made.seeds.map(({ seed, fencer }) =>
					element('Tireur', {
						REF: ref.get(fencer.id),
						RangInitial: seed,
						RangFinal: final.get(fencer.id),
						Statut: left.get(fencer.id) ?? (next ? (through.has(fencer.id) ? 'Q' : 'N') : null)
					})
				),
				element(
					'SuiteDeTableaux',
					{ ID: 'A', Lettre: 'A', Titre: 'Direct elimination', NbDeTableaux: made.tables.length },
					made.tables.map((round) =>
						element(
							'Tableau',
							{
								ID: `A${round.size}`,
								Titre: round.name,
								Taille: round.size,
								DestinationDesElimines:
									made.third && !made.final.length && round.size === 4 ? 'C2' : null
							},
							round.bouts.map(match)
						)
					)
				),
				...(made.repechage.length
					? [
							element(
								'SuiteDeTableaux',
								{
									ID: 'R',
									Lettre: 'R',
									Titre: 'Repêchage',
									NbDeTableaux: made.repechage.length
								},
								made.repechage.map((round) =>
									element(
										'Tableau',
										{ ID: `R${round.round}`, Titre: round.name, Taille: round.size },
										round.bouts.map(match)
									)
								)
							)
						]
					: []),
				...(made.final.length
					? [
							element(
								'SuiteDeTableaux',
								{
									ID: 'F',
									Lettre: 'F',
									Titre: 'Final of 8',
									NbDeTableaux: made.final.length
								},
								made.final.map((round) =>
									element(
										'Tableau',
										{
											ID: `F${round.size}`,
											Titre: round.name,
											Taille: round.size,
											DestinationDesElimines: made.third && round.size === 4 ? 'C2' : null
										},
										round.bouts.map(match)
									)
								)
							)
						]
					: []),
				// A suite that fences for a place has that place's letter: C, for third (6.2.13).
				...(made.third
					? [
							element(
								'SuiteDeTableaux',
								{ ID: 'C', Lettre: 'C', Titre: made.third.name, NbDeTableaux: 1 },
								[
									element('Tableau', { ID: 'C2', Titre: made.third.name, Taille: 2 }, [
										match(made.third)
									])
								]
							)
						]
					: []),
				...(() => {
					const deeper = made.placements.filter((round) => round.id !== '3');
					return deeper.length
						? [
								element(
									'SuiteDeTableaux',
									{
										ID: 'P',
										Lettre: 'P',
										Titre: 'Placement matches',
										NbDeTableaux: deeper.length
									},
									deeper.map((round) =>
										element(
											'Tableau',
											{
												ID: `P${round.from}-${round.to}-${round.size}`,
												Titre: round.name,
												Taille: round.size
											},
											round.bouts.map(match)
										)
									)
								)
							]
						: [];
				})()
			]
		);
	};

	const [year, month, day] = competition.starts.split('-');
	return (
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		element(
			'CompetitionIndividuelle',
			{
				ID: event.id,
				Version: '3.3',
				// The season, as the FIE and the federations count it: from September to August.
				Annee: Number(month) >= 9 ? `${year}/${Number(year) + 1}` : `${Number(year) - 1}/${year}`,
				Arme: ARMS[event.weapon],
				Sexe: SEXES[event.gender],
				Categorie: CATEGORIES[event.category] ?? event.category,
				Date: `${day}.${month}.${year}`,
				TitreLong: competition.name,
				Lieu: competition.venue
			},
			[
				element(
					'Tireurs',
					{},
					everyone.map((fencer) =>
						element('Tireur', {
							ID: ref.get(fencer.id),
							...named(fencer),
							DateNaissance: fieDate(fencer.dob),
							Sexe: event.gender === 'mixed' ? null : SEXES[event.gender],
							Nation: fencer.nation,
							Ligue: fencer.division,
							Club: fencer.club,
							Licence: fencer.licence,
							// The ranking they came with, their seeding here, and where they finished (6.2.3).
							Classement: fencer.rank,
							RangInitial: fencer.seed,
							RangFinal: final.get(fencer.id),
							Statut: left.get(fencer.id)
						})
					)
				),
				element(
					'Arbitres',
					{},
					referees.map(({ number, name, info }) => {
						return element('Arbitre', {
							ID: number,
							...named(names(name)),
							Nation: info?.nation?.toUpperCase(),
							Club: info?.club,
							Licence: info?.licence,
							Categorie: info?.category?.toUpperCase()
						});
					})
				),
				element(
					'Phases',
					{},
					phases.map((phase, index) =>
						phase.kind === 'pools' ? poolRound(phase.drawn, index) : tables(phase.table, index)
					)
				)
			]
		) +
		'\n'
	);
}

export type TeamXmlMember = {
	id: string;
	given: string;
	family: string;
	club: string;
	nation: string;
	division?: string;
	licence: string;
	dob?: string;
	rating?: string;
	rank: number | null;
};

export type TeamXmlTeam = {
	id: string;
	name: string;
	club: string;
	nation: string;
	division?: string;
	rank: number | null;
	seed: number;
	finalPlace: number | null;
	status?: 'A' | 'E' | 'F';
	members: TeamXmlMember[];
};

export type TeamXmlLeg = {
	leg: number;
	members: [string | null, string | null];
	cumulative: [number, number];
};

export type TeamXmlMatch = {
	number: number;
	piste?: string;
	referee?: string;
	assistants?: { role: 'V' | 'A'; referee: string }[];
	teams: [string | null, string | null];
	hits: [number, number] | null;
	winner: 0 | 1 | null;
	bye?: boolean;
	annulled?: boolean;
	loserStatus?: 'A' | 'E' | 'F';
	legs?: TeamXmlLeg[];
};

export type TeamXmlSuite = {
	id: string;
	letter: string;
	title: string;
	tables: { id: string; title: string; size: number; matches: TeamXmlMatch[] }[];
};

export type TeamXmlPool = {
	id: number;
	piste?: string;
	referee?: string;
	teams: {
		id: string;
		seat: number;
		victories: number;
		bouts: number;
		scored: number;
		received: number;
		place?: number;
	}[];
	matches: TeamXmlMatch[];
};

export type TeamXmlPhase =
	| {
			kind: 'pools';
			id: string;
			qualifiers: string[];
			rankings: { id: string; initialRank: number; finalRank?: number; status?: string }[];
			pools: TeamXmlPool[];
	  }
	| {
			kind: 'de';
			id: string;
			rankings: { id: string; initialRank: number; finalRank?: number; status?: string }[];
			suites: TeamXmlSuite[];
	  };

const matchRefNames = (m: TeamXmlMatch) => [
	printed(m.referee ?? ''),
	...(m.assistants ?? []).map((a) => printed(a.referee))
];

/**
 * Exports a team competition in the FIE's `<CompetitionParEquipes>` XML format (version 3.3),
 * including `<Equipes>` with nested `<Tireur>` rosters, pool rounds, DE/placement suites, and
 * `<Assaut>` cumulative running scores per relay leg.
 */
export function fieTeamXml(
	{ competition, event }: Details,
	equipes: TeamXmlTeam[],
	phases: TeamXmlPhase[]
) {
	const teamRef = new Map(equipes.map((t, index) => [t.id, index + 1]));
	const memberRef = new Map<string, number>();
	let nextMember = 1;
	for (const team of equipes) {
		for (const member of team.members) {
			if (!memberRef.has(member.id)) memberRef.set(member.id, nextMember++);
		}
	}

	const referees = [
		...new Set(
			phases
				.flatMap((phase) =>
					phase.kind === 'pools'
						? phase.pools.flatMap((pool) => [
								printed(pool.referee ?? ''),
								...pool.matches.flatMap(matchRefNames)
							])
						: phase.suites.flatMap((s) => s.tables.flatMap((t) => t.matches.flatMap(matchRefNames)))
				)
				.filter(Boolean)
		)
	];
	const refereeEl = (typed: string | undefined, role: 'P' | 'V' | 'A' = 'P') => {
		const name = printed(typed ?? '');
		return name ? [element('Arbitre', { REF: referees.indexOf(name) + 1, Role: role })] : [];
	};

	const renderMatch = (match: TeamXmlMatch) =>
		element('Match', { ID: match.number, Piste: match.piste }, [
			...refereeEl(match.referee, 'P'),
			...(match.assistants ?? []).flatMap((a) => refereeEl(a.referee, a.role)),
			...([0, 1] as const).map((side) => {
				const teamId = match.teams[side];
				if (!teamId) return element('Equipe', {});
				const statut =
					match.winner === null || match.bye
						? null
						: match.winner === side
							? 'V'
							: (match.loserStatus ?? 'D');
				return element('Equipe', {
					REF: teamRef.get(teamId),
					Score: match.hits?.[side],
					Statut: statut
				});
			}),
			...(match.legs ?? []).map((leg) =>
				element(
					'Assaut',
					{ ID: leg.leg },
					([0, 1] as const).map((side) => {
						const mId = leg.members[side];
						return element(
							'Tireur',
							mId
								? { REF: memberRef.get(mId), Score: leg.cumulative[side] }
								: { Score: leg.cumulative[side] }
						);
					})
				)
			)
		]);

	const [year, month, day] = competition.starts.split('-');
	return (
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		element(
			'CompetitionParEquipes',
			{
				ID: event.id,
				Version: '3.3',
				Annee: Number(month) >= 9 ? `${year}/${Number(year) + 1}` : `${Number(year) - 1}/${year}`,
				Arme: ARMS[event.weapon],
				Sexe: SEXES[event.gender],
				Categorie: CATEGORIES[event.category] ?? event.category,
				Date: `${day}.${month}.${year}`,
				TitreLong: competition.name,
				Lieu: competition.venue
			},
			[
				element(
					'Equipes',
					{},
					equipes.map((team) =>
						element(
							'Equipe',
							{
								ID: teamRef.get(team.id),
								Nom: team.name,
								Club: team.club,
								Nation: team.nation,
								Ligue: team.division,
								Classement: team.rank,
								RangInitial: team.seed,
								RangFinal: team.finalPlace,
								Statut: team.status
							},
							team.members.map((member) =>
								element('Tireur', {
									ID: memberRef.get(member.id),
									...named(member),
									DateNaissance: fieDate(member.dob),
									Sexe: event.gender === 'mixed' ? null : SEXES[event.gender],
									Nation: member.nation,
									Ligue: member.division,
									Club: member.club,
									Licence: member.licence,
									Classement: member.rank
								})
							)
						)
					)
				),
				element(
					'Arbitres',
					{},
					referees.map((name, index) =>
						element('Arbitre', { ID: index + 1, ...named(names(name)) })
					)
				),
				element(
					'Phases',
					{},
					phases.map((phase, index) => {
						const next = phases[index + 1];
						if (phase.kind === 'pools') {
							return element(
								'TourDePoules',
								{
									PhaseID: phase.id,
									ID: index + 1,
									NbDePoules: phase.pools.length,
									NbQualifiesParPoule: 0,
									NbQualifiesParIndice: phase.qualifiers.length,
									PhaseSuivanteDesQualifies: next ? next.id : null
								},
								[
									...phase.rankings.map((r) =>
										element('Equipe', {
											REF: teamRef.get(r.id),
											RangInitial: r.initialRank,
											RangFinal: r.finalRank,
											Statut: r.status
										})
									),
									...phase.pools.map((pool) =>
										element('Poule', { ID: pool.id, Piste: pool.piste }, [
											...pool.teams.map((line) =>
												element('Equipe', {
													REF: teamRef.get(line.id),
													NoDansLaPoule: line.seat,
													NbVictoires: line.victories,
													NbMatches: line.bouts,
													TD: line.scored,
													TR: line.received,
													RangPoule: line.place
												})
											),
											...refereeEl(pool.referee),
											...pool.matches.map(renderMatch)
										])
									)
								]
							);
						}
						return element(
							'PhaseDeTableaux',
							{
								PhaseID: phase.id,
								ID: index + 1,
								PhaseSuivanteDesQualifies: next ? next.id : null
							},
							[
								...phase.rankings.map((r) =>
									element('Equipe', {
										REF: teamRef.get(r.id),
										RangInitial: r.initialRank,
										RangFinal: r.finalRank,
										Statut: r.status
									})
								),
								...phase.suites.map((suite) =>
									element(
										'SuiteDeTableaux',
										{
											ID: suite.id,
											Lettre: suite.letter,
											Titre: suite.title,
											NbDeTableaux: suite.tables.length
										},
										suite.tables.map((table) =>
											element(
												'Tableau',
												{ ID: table.id, Titre: table.title, Taille: table.size },
												table.matches.map(renderMatch)
											)
										)
									)
								)
							]
						);
					})
				)
			]
		) +
		'\n'
	);
}

const FRD_WEAPONS: Record<Details['event']['weapon'], 'Foil' | 'Epee' | 'Saber'> = {
	foil: 'Foil',
	epee: 'Epee',
	sabre: 'Saber'
};
const FRD_GENDERS: Record<Details['event']['gender'], 'Men' | 'Women' | 'Mixed'> = {
	men: 'Men',
	women: 'Women',
	mixed: 'Mixed'
};
const FRD_FENCER_GENDER: Record<Details['event']['gender'], 'M' | 'F' | null> = {
	men: 'M',
	women: 'F',
	mixed: null
};

/** Formats a USFA rating in AskFRED's 5-char form (`A2026`..`E2026`), `U`, or null if blank/invalid. */
function frdRating(raw: string | null | undefined): string | null {
	const normalized = normalizeClassification(raw);
	if (!normalized) return null;
	if (normalized === 'U') return 'U';
	const parsed = parseClassification(normalized);
	if (!parsed) return null;
	return parsed.year > 0 ? `${parsed.letter}${parsed.year}` : parsed.letter;
}

/** Extracts a 4-digit birth year from YYYY-MM-DD, DD/MM/YYYY, DD.MM.YYYY, or YYYY. */
function frdBirthYear(dob: string | undefined): string | null {
	if (!dob) return null;
	const value = dob.trim();
	const iso = /^((?:19|20)\d{2})(?:[-./]\d{1,2}[-./]\d{1,2})?$/.exec(value);
	if (iso?.[1]) return iso[1];
	const dmy = /^\d{1,2}[-./]\d{1,2}[-./]((?:19|20)\d{2})$/.exec(value);
	return dmy?.[1] ?? null;
}

/** Maps a Fency event category label to AskFRED's AgeLimitMin / AgeLimitMax values. */
function frdAgeLimits(category: string): { AgeLimitMin: string; AgeLimitMax: string } {
	const text = category.trim();
	if (/\b(y\s?8|u(?:nder)?\s?8)\b/i.test(text)) return { AgeLimitMin: 'None', AgeLimitMax: 'Y8' };
	if (/\b(y\s?10|u(?:nder)?\s?10)\b/i.test(text))
		return { AgeLimitMin: 'None', AgeLimitMax: 'Y10' };
	if (/\b(y\s?12|u(?:nder)?\s?12)\b/i.test(text))
		return { AgeLimitMin: 'None', AgeLimitMax: 'Y12' };
	if (/\b(y\s?14|u(?:nder)?\s?14)\b/i.test(text))
		return { AgeLimitMin: 'None', AgeLimitMax: 'Y14' };
	if (/\b(cadet|u(?:nder)?\s?17)\b/i.test(text))
		return { AgeLimitMin: 'None', AgeLimitMax: 'Cadet' };
	if (/\b(junior|u(?:nder)?\s?20)\b/i.test(text))
		return { AgeLimitMin: 'None', AgeLimitMax: 'Junior' };
	if (/\b(vet(?:eran)?\s*40|v40)\b/i.test(text))
		return { AgeLimitMin: 'Vet40', AgeLimitMax: 'Vet40' };
	if (/\b(vet(?:eran)?\s*50|v50)\b/i.test(text))
		return { AgeLimitMin: 'Vet50', AgeLimitMax: 'Vet50' };
	if (/\b(vet(?:eran)?\s*60|v60)\b/i.test(text))
		return { AgeLimitMin: 'Vet60', AgeLimitMax: 'Vet60' };
	if (/\b(vet(?:eran)?\s*70|v70)\b/i.test(text))
		return { AgeLimitMin: 'Vet70', AgeLimitMax: 'Vet70' };
	if (/\b(vet(?:eran)?s?|vetcombined)\b/i.test(text))
		return { AgeLimitMin: 'VetCombined', AgeLimitMax: 'None' };
	if (/\bsenior\b/i.test(text)) return { AgeLimitMin: 'Senior', AgeLimitMax: 'None' };
	return { AgeLimitMin: 'None', AgeLimitMax: 'None' };
}

function frdEventDateTime(starts: string): string | null {
	return /^\d{4}-\d{2}-\d{2}$/.test(starts) ? `${starts} 09:00:00` : null;
}

function frdClubAbbreviation(club: string): string {
	const words = club
		.trim()
		.split(/\s+/)
		.map((w) => w.replaceAll(/[^A-Za-z0-9]/g, ''))
		.filter(Boolean);
	if (words.length >= 2) {
		return words
			.slice(0, 6)
			.map((w) => w.slice(0, 1).toUpperCase())
			.join('');
	}
	return (words[0] ?? club.trim()).slice(0, 6).toUpperCase();
}

function buildFrdClubDatabase(clubs: Iterable<string>) {
	const clubIds = new Map<string, number>();
	for (const raw of clubs) {
		const name = raw.trim();
		if (name && !clubIds.has(name)) clubIds.set(name, -(clubIds.size + 1));
	}
	const node = element(
		'ClubDatabase',
		{},
		[...clubIds.entries()].map(([name, id]) =>
			element('Club', { ClubID: id, Name: name, Abbreviation: frdClubAbbreviation(name) })
		)
	);
	return { clubIds, node };
}

/** A number can recur across events, but never identify two entrants in the same field. */
function exportNumbers(
	entries: readonly { id: string; licence?: string; nation?: string; federationKeys?: string[] }[],
	issuer: 'USA' | 'GBR'
) {
	const ids = new Map<string, string>();
	const owners = new Map<string, string>();
	for (const entry of entries) {
		const number = federationNumber(entry, issuer);
		if (!number) continue;
		const other = owners.get(number);
		if (other !== undefined && other !== entry.id) {
			ids.delete(other);
			continue;
		}
		owners.set(number, entry.id);
		ids.set(entry.id, number);
	}
	return ids;
}
function renderFrdFencer(
	memberNumber: string | undefined,
	fencerId: number,
	fencer: {
		given: string;
		family: string;
		club: string;
		licence: string;
		dob?: string;
		rating?: string;
	},
	weapon: 'Foil' | 'Epee' | 'Saber',
	gender: 'M' | 'F' | null,
	clubIds: Map<string, number>
) {
	const clubKey = fencer.club.trim();
	const children: string[] = [];
	if (memberNumber) {
		children.push(textElement('Membership', { Type: 'USFA' }, memberNumber));
	}
	const rating = frdRating(fencer.rating);
	if (rating) {
		children.push(textElement('Rating', { Weapon: weapon }, rating));
	}
	return element(
		'Fencer',
		{
			FencerID: fencerId,
			FirstName: fencer.given,
			LastName: fencer.family,
			BirthYear: frdBirthYear(fencer.dob),
			Gender: gender,
			ClubID1: clubKey ? clubIds.get(clubKey) : null
		},
		children
	);
}

function renderFrdRefereeDatabase(referees: string[]): string[] {
	if (!referees.length) return [];
	return [
		element(
			'RefereeDatabase',
			{},
			referees.map((name, index) => {
				const parsed = names(name);
				return element('Referee', {
					RefereeID: -(index + 1),
					FirstName: parsed.given,
					LastName: parsed.family
				});
			})
		)
	];
}

export type AskFredOptions = {
	/** Optional AskFRED TournamentID (defaults to "-1" for standalone events created outside AskFRED). */
	tournamentId?: string;
	/** Optional AskFRED EventID (defaults to "-1"). */
	eventId?: string;
	/** Override calendar year used for earned USFA rating suffixes (defaults to competition start year). */
	year?: number;
};

/**
 * Exports an individual event's results in AskFRED's `.frd` XML format (`FencingData` v5.0,
 * `Context="Results"`): `<Tournament>` with `<FinalResults>` and `<RoundResults>` (pools and DE
 * tables), `<ClubDatabase>`, `<FencerDatabase>` (USFA membership + ratings), and `<RefereeDatabase>`.
 */
export function askFredFrd(
	{ competition, event }: Details,
	rounds: Pools[],
	table: Tableau | null,
	results: Standings,
	allStages?: CompetitionStage[],
	options: AskFredOptions = {}
): string {
	const { phases, everyone, left, referees } = collectIndividualData(
		rounds,
		table,
		results,
		allStages
	);
	const weapon = FRD_WEAPONS[event.weapon];
	const fencerGender = FRD_FENCER_GENDER[event.gender];
	const numbers = exportNumbers(everyone, 'USA');
	const fencerIds = new Map(everyone.map((fencer, index) => [fencer.id, -(index + 1)]));
	const { clubIds, node: clubDb } = buildFrdClubDatabase(everyone.map((f) => f.club));

	const eventYear =
		options.year ?? (Number(competition.starts.slice(0, 4)) || new Date().getUTCFullYear());
	const usfa = evaluateUsfaStandings(results, { year: eventYear, category: event.category });
	const nonDnsUnplaced = results.unplaced.filter((row) => left.get(row.fencer.id) !== 'F');
	const entries = results.places.length + nonDnsUnplaced.length || everyone.length;

	const finalResultsNode = element('FinalResults', {}, [
		...results.places.map(({ place, fencer }) => {
			const statusCode = left.get(fencer.id);
			const earned = usfa.earned.get(fencer.id);
			return element('Result', {
				CompetitorID: fencerIds.get(fencer.id),
				Place: place,
				Excluded: statusCode === 'E' ? 'True' : 'False',
				DNF: statusCode === 'A' ? 'True' : 'False',
				Rating: earned ? frdRating(earned) : null
			});
		}),
		...nonDnsUnplaced.map(({ fencer }) => {
			const statusCode = left.get(fencer.id);
			return element('Result', {
				CompetitorID: fencerIds.get(fencer.id),
				Excluded: statusCode === 'E' ? 'True' : 'False',
				DNF: statusCode === 'A' ? 'True' : 'False'
			});
		})
	]);

	const renderDeBout = (bout: Tableau['tables'][number]['bouts'][number]): string | null => {
		if (!bout.top && !bout.bottom) return null;
		if (bout.bye || (bout.winner !== null && (!bout.top || !bout.bottom))) {
			const present = bout.top ?? bout.bottom;
			if (!present) return null;
			return element('Bout', {}, [
				element('Competitor', {
					CompetitorID: fencerIds.get(present.fencer.id),
					Score: 0,
					Status: 'V',
					Called: 1
				}),
				element('Bye', {})
			]);
		}
		if (!bout.top || !bout.bottom) return null;
		const top = bout.top;
		const bottom = bout.bottom;
		if (!bout.winner) {
			return element('Bout', {}, [
				element('Competitor', { CompetitorID: fencerIds.get(top.fencer.id), Called: 1 }),
				element('Competitor', { CompetitorID: fencerIds.get(bottom.fencer.id), Called: 2 })
			]);
		}
		return element('Bout', {}, [
			element('Competitor', {
				CompetitorID: fencerIds.get(top.fencer.id),
				Score: bout.hits?.[0] ?? 0,
				Status: bout.winner === 'top' ? 'V' : 'D',
				Called: 1
			}),
			element('Competitor', {
				CompetitorID: fencerIds.get(bottom.fencer.id),
				Score: bout.hits?.[1] ?? 0,
				Status: bout.winner === 'bottom' ? 'V' : 'D',
				Called: 2
			})
		]);
	};

	const roundNodes: string[] = [];
	let roundSeq = 1;
	for (const [index, phase] of phases.entries()) {
		const next = phases[index + 1];
		if (phase.kind === 'pools') {
			const drawn = phase.drawn;
			const through = poolQualifiers(drawn, next);
			const seeding = element(
				'RoundSeeding',
				{},
				withinPool(drawn).map((fencer) => {
					const seedStatus = fencer.out ? 'W' : next ? (through.has(fencer.id) ? 'P' : 'N') : 'P';
					return element('Competitor', {
						CompetitorID: fencerIds.get(fencer.id),
						Seed: fencer.seed,
						Status: seedStatus
					});
				})
			);
			const poolsNodes = drawn.pools.map((pool, poolIndex) => {
				const active = pool.fencers.filter((fencer) => !fencer.out);
				const competitorRows = active.map((fencer, seat) => {
					const line = pool.lines.find((found) => found.id === fencer.id);
					return element('Competitor', {
						CompetitorID: fencerIds.get(fencer.id),
						CompetitorNum: seat + 1,
						Victories: line?.victories ?? 0,
						Bouts: line?.bouts ?? 0,
						TS: line?.scored ?? 0,
						TR: line?.received ?? 0,
						Rank: line?.place ?? seat + 1
					});
				});
				const boutRows = pool.bouts.flatMap((bout) => {
					if (bout.annulled || !bout.result || bout.right.out || bout.left.out) return [];
					const { hits, winner } = bout.result;
					return [
						element('Bout', {}, [
							element('Competitor', {
								CompetitorID: fencerIds.get(bout.right.id),
								Score: hits[0],
								Status: winner === 'right' ? 'V' : 'D',
								Called: 1
							}),
							element('Competitor', {
								CompetitorID: fencerIds.get(bout.left.id),
								Score: hits[1],
								Status: winner === 'left' ? 'V' : 'D',
								Called: 2
							})
						])
					];
				});
				return element('Pool', { Seq: poolIndex + 1 }, [...competitorRows, ...boutRows]);
			});
			roundNodes.push(
				element('Round', { Type: 'Pool', Desc: 'Pools', Seq: roundSeq++ }, [seeding, ...poolsNodes])
			);
		} else {
			const made = phase.table;
			const seeding = element(
				'RoundSeeding',
				{},
				made.seeds.map(({ seed, fencer }) =>
					element('Competitor', { CompetitorID: fencerIds.get(fencer.id), Seed: seed })
				)
			);
			const allTables: { size: number; bouts: Tableau['tables'][number]['bouts'] }[] = [
				...made.tables,
				...made.repechage,
				...made.final,
				...(made.third ? [{ size: 2, bouts: [made.third] }] : []),
				...made.placements.filter((round) => round.id !== '3')
			];
			let tableSeq = 1;
			const tableNodes: string[] = [];
			for (const round of allTables) {
				const bouts = round.bouts.map(renderDeBout).filter((b): b is string => b !== null);
				if (bouts.length) {
					tableNodes.push(element('Table', { Seq: tableSeq++, Of: round.size }, bouts));
				}
			}
			roundNodes.push(
				element('Round', { Type: 'DE', Desc: 'Tables', Seq: roundSeq++ }, [seeding, ...tableNodes])
			);
		}
	}

	const eventNode = element(
		'Event',
		{
			EventID: options.eventId ?? '-1',
			Weapon: weapon,
			Gender: FRD_GENDERS[event.gender],
			IsTeam: 'False',
			Entries: entries,
			Rating: usfa.actual,
			...frdAgeLimits(event.category),
			RatingLimit: 'None',
			EventDateTime: frdEventDateTime(competition.starts)
		},
		[finalResultsNode, ...(roundNodes.length ? [element('RoundResults', {}, roundNodes)] : [])]
	);

	const tournamentNode = element(
		'Tournament',
		{
			TournamentID: options.tournamentId ?? '-1',
			Name: competition.name,
			Location: competition.venue,
			StartDate: competition.starts,
			EndDate: competition.ends || competition.starts
		},
		[eventNode]
	);

	const fencerDb = element(
		'FencerDatabase',
		{},
		everyone.map((fencer, index) =>
			renderFrdFencer(
				numbers.get(fencer.id),
				fencerIds.get(fencer.id) ?? -(index + 1),
				fencer,
				weapon,
				fencerGender,
				clubIds
			)
		)
	);

	return (
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		element(
			'FencingData',
			{
				Version: '5.0',
				Context: 'Results',
				Source: 'Fency',
				xmlns: 'http://www.askfred.net'
			},
			[
				tournamentNode,
				clubDb,
				fencerDb,
				...renderFrdRefereeDatabase(referees.map((ref) => ref.name))
			]
		) +
		'\n'
	);
}

/**
 * Exports a team event's results in AskFRED's `.frd` XML format (`FencingData` v5.0,
 * `Context="Results"`, `IsTeam="True"`), including `<TeamDatabase>` and `<FencerDatabase>`
 * with non-colliding synthetic IDs.
 */
export function askFredTeamFrd(
	{ competition, event }: Details,
	equipes: TeamXmlTeam[],
	phases: TeamXmlPhase[],
	options: AskFredOptions = {}
): string {
	const weapon = FRD_WEAPONS[event.weapon];
	const fencerGender = FRD_FENCER_GENDER[event.gender];
	const teamIds = new Map(equipes.map((team, index) => [team.id, -(index + 1)]));

	const uniqueMembers = new Map<string, TeamXmlMember>();
	for (const team of equipes) {
		for (const member of team.members) {
			if (!uniqueMembers.has(member.id)) uniqueMembers.set(member.id, member);
		}
	}
	const membersList = [...uniqueMembers.values()];
	const numbers = exportNumbers(membersList, 'USA');
	const memberIds = new Map(
		membersList.map((member, index) => [member.id, -(equipes.length + index + 1)])
	);

	const { clubIds, node: clubDb } = buildFrdClubDatabase([
		...equipes.map((t) => t.club),
		...membersList.map((m) => m.club)
	]);

	const referees = [
		...new Set(
			phases
				.flatMap((phase) =>
					phase.kind === 'pools'
						? phase.pools.flatMap((pool) => [
								printed(pool.referee ?? ''),
								...pool.matches.flatMap(matchRefNames)
							])
						: phase.suites.flatMap((s) => s.tables.flatMap((t) => t.matches.flatMap(matchRefNames)))
				)
				.filter(Boolean)
		)
	];

	const placedTeams = equipes
		.filter((team): team is TeamXmlTeam & { finalPlace: number } => team.finalPlace !== null)
		.toSorted((a, b) => a.finalPlace - b.finalPlace || a.seed - b.seed);
	const unplacedActiveTeams = equipes.filter(
		(team) => team.finalPlace === null && team.status !== 'F'
	);
	const entries = placedTeams.length + unplacedActiveTeams.length || equipes.length;

	const finalResultsNode = element('FinalResults', {}, [
		...placedTeams.map((team) =>
			element('Result', {
				CompetitorID: teamIds.get(team.id),
				Place: team.finalPlace,
				Excluded: team.status === 'E' ? 'True' : 'False',
				DNF: team.status === 'A' ? 'True' : 'False'
			})
		),
		...unplacedActiveTeams.map((team) =>
			element('Result', {
				CompetitorID: teamIds.get(team.id),
				Excluded: team.status === 'E' ? 'True' : 'False',
				DNF: team.status === 'A' ? 'True' : 'False'
			})
		)
	]);

	const renderTeamMatch = (match: TeamXmlMatch, skipIncomplete: boolean): string | null => {
		if (match.annulled) return null;
		const [t0, t1] = match.teams;
		if (!t0 && !t1) return null;
		if (match.bye || (match.winner !== null && (!t0 || !t1))) {
			const presentId = t0 ?? t1;
			if (!presentId) return null;
			return element('Bout', {}, [
				element('Competitor', {
					CompetitorID: teamIds.get(presentId),
					Score: 0,
					Status: 'V',
					Called: 1
				}),
				element('Bye', {})
			]);
		}
		if (!t0 || !t1) return null;
		if (match.winner === null) {
			if (skipIncomplete) return null;
			return element('Bout', {}, [
				element('Competitor', { CompetitorID: teamIds.get(t0), Called: 1 }),
				element('Competitor', { CompetitorID: teamIds.get(t1), Called: 2 })
			]);
		}
		return element('Bout', {}, [
			element('Competitor', {
				CompetitorID: teamIds.get(t0),
				Score: match.hits?.[0] ?? 0,
				Status: match.winner === 0 ? 'V' : 'D',
				Called: 1
			}),
			element('Competitor', {
				CompetitorID: teamIds.get(t1),
				Score: match.hits?.[1] ?? 0,
				Status: match.winner === 1 ? 'V' : 'D',
				Called: 2
			})
		]);
	};

	const roundNodes: string[] = [];
	let roundSeq = 1;
	for (const [index, phase] of phases.entries()) {
		if (phase.kind === 'pools') {
			const qualifiers = new Set(phase.qualifiers);
			const next = phases[index + 1];
			const seeding = element(
				'RoundSeeding',
				{},
				phase.rankings.map((row) => {
					const seedStatus =
						row.status === 'A' || row.status === 'E' || row.status === 'F'
							? 'W'
							: next
								? qualifiers.has(row.id)
									? 'P'
									: 'N'
								: 'P';
					return element('Competitor', {
						CompetitorID: teamIds.get(row.id),
						Seed: row.initialRank,
						Status: seedStatus
					});
				})
			);
			const poolNodes = phase.pools.map((pool, poolIndex) =>
				element('Pool', { Seq: poolIndex + 1 }, [
					...pool.teams.map((line) =>
						element('Competitor', {
							CompetitorID: teamIds.get(line.id),
							CompetitorNum: line.seat,
							Victories: line.victories,
							Bouts: line.bouts,
							TS: line.scored,
							TR: line.received,
							Rank: line.place
						})
					),
					...pool.matches
						.map((match) => renderTeamMatch(match, true))
						.filter((node): node is string => node !== null)
				])
			);
			roundNodes.push(
				element('Round', { Type: 'Pool', Desc: 'Pools', Seq: roundSeq++ }, [seeding, ...poolNodes])
			);
		} else {
			const seeding = element(
				'RoundSeeding',
				{},
				phase.rankings.map((row) =>
					element('Competitor', {
						CompetitorID: teamIds.get(row.id),
						Seed: row.initialRank
					})
				)
			);
			let tableSeq = 1;
			const tableNodes: string[] = [];
			for (const suite of phase.suites) {
				for (const table of suite.tables) {
					const bouts = table.matches
						.map((match) => renderTeamMatch(match, false))
						.filter((node): node is string => node !== null);
					if (bouts.length) {
						tableNodes.push(element('Table', { Seq: tableSeq++, Of: table.size }, bouts));
					}
				}
			}
			roundNodes.push(
				element('Round', { Type: 'DE', Desc: 'Tables', Seq: roundSeq++ }, [seeding, ...tableNodes])
			);
		}
	}

	const eventNode = element(
		'Event',
		{
			EventID: options.eventId ?? '-1',
			Weapon: weapon,
			Gender: FRD_GENDERS[event.gender],
			IsTeam: 'True',
			Entries: entries,
			Rating: 'NR',
			...frdAgeLimits(event.category),
			RatingLimit: 'None',
			EventDateTime: frdEventDateTime(competition.starts)
		},
		[finalResultsNode, ...(roundNodes.length ? [element('RoundResults', {}, roundNodes)] : [])]
	);

	const tournamentNode = element(
		'Tournament',
		{
			TournamentID: options.tournamentId ?? '-1',
			Name: competition.name,
			Location: competition.venue,
			StartDate: competition.starts,
			EndDate: competition.ends || competition.starts
		},
		[eventNode]
	);

	const fencerDb = element(
		'FencerDatabase',
		{},
		membersList.map((member, index) =>
			renderFrdFencer(
				numbers.get(member.id),
				memberIds.get(member.id) ?? -(equipes.length + index + 1),
				member,
				weapon,
				fencerGender,
				clubIds
			)
		)
	);

	const teamDb = element(
		'TeamDatabase',
		{},
		equipes.map((team) => {
			const clubKey = team.club.trim();
			return element(
				'Team',
				{
					TeamID: teamIds.get(team.id),
					Name: team.name,
					ClubID: clubKey ? clubIds.get(clubKey) : null
				},
				team.members.map((member) => element('Member', { FencerID: memberIds.get(member.id) }))
			);
		})
	);

	return (
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		element(
			'FencingData',
			{
				Version: '5.0',
				Context: 'Results',
				Source: 'Fency',
				xmlns: 'http://www.askfred.net'
			},
			[tournamentNode, clubDb, fencerDb, teamDb, ...renderFrdRefereeDatabase(referees)]
		) +
		'\n'
	);
}

/**
 * Formats a 4-space indented XML element:
 * attributes with `null`/`undefined` are omitted, empty strings `""` are preserved, and empty
 * elements self-close with ` />`.
 */
function usfaElement(name: string, attributes: Attributes, children: string[] = []): string {
	const attrs = Object.entries(attributes)
		.filter(([, value]) => value !== null && value !== undefined)
		.map(([key, value]) => ` ${key}="${escape(String(value))}"`)
		.join('');
	if (!children.length) return `<${name}${attrs} />`;
	const inside = children.map((child) => child.replaceAll(/^/gm, '    ')).join('\n');
	return `<${name}${attrs}>\n${inside}\n</${name}>`;
}

export type UsfaResultsEventInput = {
	competition: { name: string; venue: string; starts: string; ends?: string };
	event: {
		id: string;
		weapon: 'foil' | 'epee' | 'sabre';
		gender: 'men' | 'women' | 'mixed';
		category: string;
		mode?: 'standing' | 'seated';
		isTeam?: boolean;
		title?: string;
		/** Optional USA Fencing registration XML EventID (regional/national events). */
		externalId?: string;
	};
	rounds: Pools[];
	table: Tableau | null;
	results: Standings;
	allStages?: CompetitionStage[];
};

export type UsfaValidationIssue = {
	kind: 'no-events' | 'missing-fencer-id' | 'missing-referee-id' | 'team-skipped';
	eventTitle?: string;
	personName?: string;
	licence?: string;
};

export type UsfaResultsOptions = {
	/** Optional USA Fencing registration XML TournamentID (regional/national events). */
	tournamentId?: string;
	/** Source attribute on `<FencingResults>` (defaults to `"Fency"`). */
	source?: string;
	/** Referee roster with licences so pool/DE assignments resolve to 9-digit USFA IDs. */
	referees?: ExportReferee[];
	/** Override calendar year for earned rating suffixes (defaults to competition start year). */
	year?: number;
};

export type UsfaResultsOutput = {
	xml: string;
	errors: UsfaValidationIssue[];
	eventsExported: number;
	refereesExported: number;
};

/**
 * Exports one or more finished individual events in USA Fencing's `.results` XML format
 * (`<FencingResults Version="2.0">`).
 * Validates 9-digit USA Fencing member numbers for every fencer and used referee, returning
 * any missing-ID issues alongside the serialized XML so callers can warn before upload.
 */
export function usfaResultsXml(
	events: readonly UsfaResultsEventInput[],
	options: UsfaResultsOptions = {}
): UsfaResultsOutput {
	const errors: UsfaValidationIssue[] = [];
	const reportedMissing = new Set<string>();
	const refs = options.referees ?? [];
	const refIds = exportNumbers(
		refs.map((r, i) => ({ ...r, id: String(i) })),
		'USA'
	);
	const directory = refereeIndex(
		refs.map((ref, i) => ({ ...ref, licence: refIds.get(String(i)) ?? '' }))
	);
	const usedReferees = new Map<string, { label: string; memberNum: string }>();
	const resolveBoutReferee = (person: Appointment, tag: string): string | null => {
		const label = printed(person.referee);
		if (!label) return null;
		const key = directory.keyOf(person);
		const info = directory.resolve(person);
		const valid = info?.licence;
		if (!valid) {
			const missingKey = `referee:${key}`;
			if (!reportedMissing.has(missingKey)) {
				reportedMissing.add(missingKey);
				errors.push({
					kind: 'missing-referee-id',
					personName: label,
					licence: info?.licence ?? ''
				});
			}
		}
		if (!usedReferees.has(key)) {
			usedReferees.set(key, { label, memberNum: valid ?? '' });
		}
		return usfaElement(tag, { MemberNum: valid ?? '' });
	};

	const eventNodes: string[] = [];

	for (const input of events) {
		const eventTitle = input.event.title ?? input.event.category;
		if (input.event.isTeam) {
			errors.push({ kind: 'team-skipped', eventTitle });
			continue;
		}
		const { phases, everyone, left } = collectIndividualData(
			input.rounds,
			input.table,
			input.results,
			input.allStages
		);
		const eventYear =
			options.year ?? (Number(input.competition.starts.slice(0, 4)) || new Date().getUTCFullYear());
		const withdrawals = input.results.unplaced.filter(startedUnplaced);
		const usfa = evaluateUsfaStandings(input.results, {
			year: eventYear,
			category: input.event.category
		});
		const numbers = exportNumbers(
			everyone.filter((f) => left.get(f.id) !== 'F'),
			'USA'
		);
		const resolveFencerMemberNum = (fencer: Fencer): string => {
			const valid = numbers.get(fencer.id);
			if (valid) return valid;
			const key = `fencer:${input.event.id}:${fencer.id}:${fencer.family}:${fencer.given}`;
			if (!reportedMissing.has(key)) {
				reportedMissing.add(key);
				errors.push({
					kind: 'missing-fencer-id',
					eventTitle,
					personName: fencer.name || `${fencer.given} ${fencer.family}`.trim(),
					licence: fencer.licence
				});
			}
			return '';
		};

		const resultNodes: string[] = [
			...input.results.places.map(({ place, fencer }) => {
				const earned = usfa.earned.get(fencer.id);
				return usfaElement('Result', {
					Place: String(place),
					MemberNum: resolveFencerMemberNum(fencer),
					LastName: fencer.family.toUpperCase(),
					FirstName: fencer.given,
					Earned: earned ?? null
				});
			}),
			...withdrawals.map(({ fencer, note }) => {
				return usfaElement('Result', {
					Place: note === 'Excluded' ? 'EXC' : 'DNF',
					MemberNum: resolveFencerMemberNum(fencer),
					LastName: fencer.family.toUpperCase(),
					FirstName: fencer.given
				});
			})
		];

		const renderElimBout = (
			bout: Tableau['tables'][number]['bouts'][number],
			boutNum: number
		): string | null => {
			if (!bout.top && !bout.bottom) return null;
			const top = bout.top;
			const bottom = bout.bottom;
			const isTopBye = !top;
			const isBottomBye = !bottom;
			const outSide = bout.out && bout.winner ? (bout.winner === 'top' ? 'bottom' : 'top') : null;
			const outCode = bout.out === 'excluded' ? 'EXC' : 'MED';

			const renderSide = (
				tag: 'Competitor1' | 'Competitor2',
				side: 'top' | 'bottom',
				entry: Tableau['tables'][number]['bouts'][number]['top'],
				otherIsBye: boolean,
				hitsIndex: 0 | 1
			): string => {
				if (!entry) return usfaElement(tag, { Status: 'BYE' });
				const memberNum = resolveFencerMemberNum(entry.fencer);
				if (outSide === side) {
					return usfaElement(tag, { MemberNum: memberNum, Status: outCode });
				}
				if (otherIsBye || outSide !== null) {
					return usfaElement(tag, { MemberNum: memberNum });
				}
				if (!bout.winner) {
					return usfaElement(tag, { MemberNum: memberNum, Score: '', Status: '' });
				}
				return usfaElement(tag, {
					MemberNum: memberNum,
					Score: String(bout.hits?.[hitsIndex] ?? 0),
					Status: bout.winner === side ? 'V' : 'D'
				});
			};

			const crew = [bout.where, ...(bout.where.assistants ?? [])].filter((person) =>
				printed(person.referee)
			);
			const uniqueRefs = new Map(crew.map((person) => [directory.keyOf(person), person]));
			const refNodes = [...uniqueRefs.values()]
				.slice(0, 4)
				.map((person, idx) => resolveBoutReferee(person, `Referee${idx + 1}`))
				.filter((node): node is string => node !== null);

			return usfaElement('Bout', { BoutNum: String(boutNum) }, [
				renderSide('Competitor1', 'top', top, isBottomBye, 0),
				renderSide('Competitor2', 'bottom', bottom, isTopBye, 1),
				...refNodes
			]);
		};

		const roundNodes: string[] = [];
		for (const [phaseIndex, phase] of phases.entries()) {
			const roundNum = phaseIndex + 1;
			if (phase.kind === 'pools') {
				const drawn = phase.drawn;
				const next = phases[phaseIndex + 1];
				const numPromoted = next ? poolQualifiers(drawn, next).size : drawn.ranking.length;
				const poolNodes = drawn.pools.map((pool, poolIndex) => {
					const active = pool.fencers.filter((fencer) => !fencer.out);
					const positionOf = new Map(active.map((fencer, idx) => [fencer.id, idx + 1]));
					const boutNodes = pool.bouts.flatMap((bout) => {
						if (bout.annulled || bout.right.out || bout.left.out) return [];
						const pos1 = positionOf.get(bout.right.id);
						const pos2 = positionOf.get(bout.left.id);
						if (!pos1 || !pos2) return [];
						const c1 = usfaElement('Competitor1', {
							PoolPosition: String(pos1),
							MemberNum: resolveFencerMemberNum(bout.right),
							Score: bout.result ? String(bout.result.hits[0]) : '',
							Status: bout.result ? (bout.result.winner === 'right' ? 'V' : 'D') : ''
						});
						const c2 = usfaElement('Competitor2', {
							PoolPosition: String(pos2),
							MemberNum: resolveFencerMemberNum(bout.left),
							Score: bout.result ? String(bout.result.hits[1]) : '',
							Status: bout.result ? (bout.result.winner === 'left' ? 'V' : 'D') : ''
						});
						return [usfaElement('Bout', {}, [c1, c2])];
					});
					const poolRefNodes = [
						resolveBoutReferee(pool.where, 'Referee1'),
						pool.second && directory.keyOf(pool.second.where) !== directory.keyOf(pool.where)
							? resolveBoutReferee(pool.second.where, 'Referee2')
							: null
					].filter((node): node is string => node !== null);

					return usfaElement('Pool', { PoolNum: poolIndex + 1 }, [
						usfaElement('Bouts', {}, boutNodes),
						...poolRefNodes
					]);
				});
				roundNodes.push(
					usfaElement(
						'Round',
						{ RoundNum: roundNum, RoundType: 'Pool', NumPromoted: String(numPromoted) },
						[usfaElement('Pools', {}, poolNodes)]
					)
				);
			} else {
				const made = phase.table;
				const deTables: string[] = [];
				const mainTables = [...made.tables];
				if (made.final.length && !mainTables.some((t) => t.size === 2)) {
					mainTables.push(...made.final);
				}
				for (const round of mainTables) {
					const bouts = round.bouts
						.map((bout, idx) => renderElimBout(bout, idx + 1))
						.filter((node): node is string => node !== null);
					if (bouts.length) {
						deTables.push(
							usfaElement('DETable', { TableName: `T${round.size}` }, [
								usfaElement('Bouts', {}, bouts)
							])
						);
					}
				}
				if (made.third) {
					const thirdBout = renderElimBout(made.third, 1);
					if (thirdBout) {
						deTables.push(
							usfaElement('DETable', { TableName: 'FO3' }, [usfaElement('Bouts', {}, [thirdBout])])
						);
					}
				}
				roundNodes.push(
					usfaElement('Round', { RoundNum: roundNum, RoundType: 'DE' }, [
						usfaElement('DETables', {}, deTables)
					])
				);
			}
		}

		eventNodes.push(
			usfaElement(
				'Event',
				{
					EventID: options.tournamentId && input.event.externalId ? input.event.externalId : null,
					EventCode: usfaEventCode(input.event),
					IsTeam: 'false'
				},
				[usfaElement('FinalResults', {}, resultNodes), usfaElement('RoundScores', {}, roundNodes)]
			)
		);
	}

	if (!eventNodes.length) {
		errors.push({ kind: 'no-events' });
	}

	const refereeNodes = [...usedReferees.values()].map(({ label, memberNum }) => {
		const parsed = names(label);
		return usfaElement('Referee', {
			MemberNum: memberNum,
			LastName: parsed.family.toUpperCase(),
			FirstName: parsed.given
		});
	});

	const xml =
		'<?xml version="1.0" encoding="utf-8"?>\n' +
		usfaElement(
			'FencingResults',
			{
				Version: '2.0',
				Source: options.source ?? 'Fency',
				TournamentID: options.tournamentId ?? null
			},
			[usfaElement('Events', {}, eventNodes), usfaElement('Referees', {}, refereeNodes)]
		) +
		'\n';

	return {
		xml,
		errors,
		eventsExported: eventNodes.length,
		refereesExported: refereeNodes.length
	};
}

/**
 * Exports the competition-wide referee usage report as CSV for federation grading and payment.
 */
export function refereeUsageCsv(rows: RefereeUsageRow[]): string {
	const table = [
		[
			'Date',
			'Referee',
			'Nation',
			'Club',
			'Category',
			'Pools',
			'Pool bouts',
			'DE bouts',
			'Video bouts',
			'Assistant bouts',
			'Team matches',
			'Estimated minutes',
			'Estimated hours'
		],
		...rows.map((row) => [
			row.date,
			row.refereeName,
			row.nation,
			row.club,
			row.category,
			row.pools,
			row.poolBouts,
			row.deBouts,
			row.videoBouts,
			row.assistantBouts,
			row.teamMatches,
			row.estimatedMinutes,
			(row.estimatedMinutes / 60).toFixed(2)
		])
	];
	return table.map((line) => line.map(cell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Generates an untruncated plain-language pool draw layout report for the bout committee:
 * separation rule, pool sizes, per-pool rosters with affiliation counts, serpentine moves,
 * manual overrides, late additions, and any unavoidable fair-share clashes.
 */
export function poolLayoutReport(
	details: { competitionName: string; eventTitle: string; round?: number },
	drawn: Pools
): string {
	const roundLabel = details.round && details.round > 1 ? ` (Round ${details.round})` : '';
	const lines: string[] = [
		`Pool Layout Report: ${details.competitionName} / ${details.eventTitle}${roundLabel}`,
		`Pools: ${drawn.pools.length} (sizes: ${drawn.pools.map((p) => p.fencers.length).join(', ')})`,
		`Separation: ${drawn.byNation ? 'Nation (FIE o.68.2), then club' : 'Club'}`,
		`Entrants in draw: ${drawn.pools.reduce((sum, p) => sum + p.fencers.length, 0)}${drawn.exempt.length ? ` (+${drawn.exempt.length} exempt)` : ''}`,
		'',
		'Serpentine separation moves:'
	];
	if (!drawn.moves.length) {
		lines.push('  None (plain serpentine had no separable conflicts).');
	} else {
		for (const move of drawn.moves) {
			lines.push(
				`  - ${move.fencer.name} (seed ${move.fencer.seed}, ${move.fencer.club || move.fencer.nation || 'unaffiliated'}): Pool ${move.from + 1} -> Pool ${move.to + 1}`
			);
		}
	}
	lines.push('');

	if (drawn.byHand.length) {
		lines.push('Manual bout-committee moves:');
		for (const m of drawn.byHand) {
			lines.push(
				`  - ${m.fencer.name} (seed ${m.fencer.seed}): Pool ${m.from + 1} -> Pool ${m.to + 1}${m.reason ? ` (${m.reason})` : ''}`
			);
		}
		lines.push('');
	}

	if (drawn.late.length) {
		lines.push('Late additions:');
		for (const l of drawn.late) {
			lines.push(`  - ${l.fencer.name} added to Pool ${l.pool + 1}`);
		}
		lines.push('');
	}

	lines.push('Remaining clashes over fair share:');
	if (!drawn.clashes.length) {
		lines.push('  None.');
	} else {
		for (const clash of drawn.clashes) {
			lines.push(
				`  - Pool ${clash.pool + 1}: ${clash.ids.length} from ${clash.value} (${clash.byHand ? 'due to manual move' : 'no legal move available'})`
			);
		}
	}
	lines.push('', 'Pools:');

	drawn.pools.forEach((pool, idx) => {
		const meta = [
			pool.where.piste ? `Piste ${pool.where.piste}` : '',
			pool.where.time ? `@ ${pool.where.time}` : '',
			printed(pool.where.referee) ? `Ref: ${printed(pool.where.referee)}` : ''
		]
			.filter(Boolean)
			.join(' | ');
		lines.push(`  Pool ${idx + 1} (${pool.fencers.length} fencers)${meta ? ` [${meta}]` : ''}`);
		pool.fencers.forEach((f, pos) => {
			const aff = [f.club, f.nation].filter(Boolean).join(', ');
			lines.push(`    ${pos + 1}. ${f.name} (seed ${f.seed}${aff ? `; ${aff}` : ''})`);
		});
	});

	return lines.join('\n') + '\n';
}

export type DtAuditOptions = {
	competitionName: string;
	venue?: string;
	date?: string;
	eventTitle: string;
	stages: CompetitionStage[];
	/** `name` names a team's member as well as the team, where the card is to one of them. */
	cards?: readonly (Card & { name?: string })[];
	/** Every drawing of lots for referees (FIE t.50.6). */
	refereeDraws?: readonly RefereeDraw[];
	results: Standings;
	fencers?: readonly Fencer[];
	manualChanges?: readonly { time?: string; area: string; summary: string; reason?: string }[];
	locale?: 'de' | 'en';
};

const describeStageFormula = (stage: CompetitionStage, de: boolean): string => {
	if (stage.kind === 'pools') {
		const parts = [
			de ? `Vorrunden auf ${stage.spec.hits} Treffer` : `Pools to ${stage.spec.hits} hits`
		];
		if (stage.cut && stage.cut.keep !== null) {
			parts.push(
				stage.cut.percent
					? de
						? `${stage.cut.keep} % weiter (${100 - stage.cut.keep} % ausgeschieden)`
						: `keep ${stage.cut.keep}% (${100 - stage.cut.keep}% cut)`
					: de
						? `Top ${stage.cut.keep} weiter`
						: `keep top ${stage.cut.keep}`
			);
		}
		if (stage.spec.exempt)
			parts.push(
				de
					? `Top ${stage.spec.exempt} gesetzt (Freilos Vorrunde)`
					: `top ${stage.spec.exempt} exempt`
			);
		if (stage.spec.wheelchair)
			parts.push(de ? 'Rollstuhlfechten 2-Bahnen-Runden' : 'wheelchair 2-piste pools');
		return de
			? `Phase ${stage.stage}: ${parts.join(', ')}`
			: `Stage ${stage.stage}: ${parts.join(', ')}`;
	}
	const parts = [
		de
			? `Direktausscheid auf ${stage.spec.hits} Treffer`
			: `Direct elimination to ${stage.spec.hits} hits`
	];
	if (stage.spec.to && stage.spec.to > 1)
		parts.push(
			de ? `unvollständiger KO bis ${stage.spec.to}` : `incomplete DE to ${stage.spec.to}`
		);
	if (stage.spec.bypass)
		parts.push(
			de
				? `Top ${stage.spec.bypass} nach Vorrunden direkt im Haupttableau`
				: `top ${stage.spec.bypass} from pools bypass`
		);
	if (stage.spec.exempt)
		parts.push(
			de ? `Top ${stage.spec.exempt} direkt gesetzt` : `top ${stage.spec.exempt} exempt joining`
		);
	if (stage.spec.fieBands)
		parts.push(
			stage.spec.exempt
				? de
					? 'Gesetzte paarweise ausgelost (o.87.2)'
					: 'Exempt seeds drawn in pairs (o.87.2)'
				: de
					? 'Team-Paare ab Setzplatz 5 ausgelost (o.102.1)'
					: 'Team pairs from seed 5 (o.102.1)'
		);
	if (stage.spec.repechage)
		parts.push(
			de ? `Hoffnungslauf ab T${stage.spec.repechage}` : `repechage from T${stage.spec.repechage}`
		);
	if (stage.spec.placement)
		parts.push(
			de
				? `Ausfechten aller Plätze ab T${stage.spec.placement}`
				: `placement matches from T${stage.spec.placement}`
		);
	else if (stage.spec.third) parts.push(de ? 'Gefecht um Platz 3' : '3rd-place bout');
	return de
		? `Phase ${stage.stage}: ${parts.join(', ')}`
		: `Stage ${stage.stage}: ${parts.join(', ')}`;
};

const cardColourLabel = (colour: string, de: boolean): string => {
	if (!de) return colour.toUpperCase();
	if (colour === 'yellow') return 'GELB';
	if (colour === 'red') return 'ROT';
	if (colour === 'black') return 'SCHWARZ';
	if (colour === 'p-yellow') return 'P-GELB';
	if (colour === 'p-red') return 'P-ROT';
	if (colour === 'p-black') return 'P-SCHWARZ';
	return colour.toUpperCase();
};

const formatAffiliation = (fencer: Fencer): string =>
	[fencer.nation, fencer.division, fencer.club, fencer.licence].filter(Boolean).join(' / ');

/**
 * Generates the official Directoire Technique (DT) audit pack for an event:
 * formula announcement, pool separation & tie-break record, DE summary, card/sanction register
 * (for the FIE report and Jury of Appeal), and official classification.
 */
export function dtAuditReport(options: DtAuditOptions): string {
	const {
		competitionName,
		venue = '',
		date = '',
		eventTitle,
		stages,
		results,
		locale = 'en'
	} = options;
	const de = locale === 'de';
	const cardList = options.cards ?? [];
	const byId = new Map<string, Fencer>();
	for (const f of options.fencers ?? []) byId.set(f.id, f);
	for (const row of [...results.places, ...results.unplaced]) byId.set(row.fencer.id, row.fencer);

	const lines: string[] = [
		de
			? 'Technisches Direktorium (TD) · Offizieller Prüfbericht'
			: 'Directoire Technique Official Audit Report',
		de
			? `Wettkampf: ${competitionName}${venue ? ` (${venue})` : ''}${date ? ` | Datum: ${date}` : ''}`
			: `Competition: ${competitionName}${venue ? ` (${venue})` : ''}${date ? ` | Date: ${date}` : ''}`,
		de ? `Wettbewerb: ${eventTitle}` : `Event: ${eventTitle}`,
		de
			? `Status: ${results.final ? 'OFFIZIELLE ENDRANGLISTE' : 'VORLÄUFIG'}`
			: `Status: ${results.final ? 'FINAL OFFICIAL CLASSIFICATION' : 'PROVISIONAL'}`,
		'',
		de ? '1. Austragungsmodus' : '1. Formula Announcement',
		...stages.map((stage) => `  - ${describeStageFormula(stage, de)}`)
	];

	const poolStages = stages.filter(
		(stage): stage is Extract<CompetitionStage, { kind: 'pools' }> => stage.kind === 'pools'
	);
	lines.push(
		'',
		de
			? '2. Vorrunden-Auslosung, Trennung & Punktgleichheit'
			: '2. Pool Draws, Separation & Tie-Break Lots'
	);
	if (!poolStages.some((s) => s.drawn)) {
		lines.push(de ? '  Keine Vorrunden ausgelost.' : '  No pool stages drawn.');
	} else {
		for (const stage of poolStages) {
			const drawn = stage.drawn;
			if (!drawn) continue;
			const hadPriorPools =
				!stage.spec.banded &&
				stage.before?.from === 'pools' &&
				new Set(Object.values(stage.before.priorPools ?? {}).flat()).size > 1;
			const sepLabel = de
				? drawn.byNation
					? hadPriorPools
						? 'Nation, Verein, Vorrunde und Landesverband'
						: 'Nation, Verein und Landesverband'
					: hadPriorPools
						? 'Verein, Vorrunde und Landesverband'
						: 'Verein und Landesverband'
				: drawn.byNation
					? hadPriorPools
						? 'nation, club, then prior pools'
						: 'nation then club'
					: hadPriorPools
						? 'club then prior pools'
						: 'club';
			lines.push(
				de
					? `  Vorrunde ${stage.ordinal}: ${drawn.pools.length} Runden (${drawn.pools.map((p) => p.fencers.length).join(', ')}), Trennung nach ${sepLabel}, ${drawn.moves.length} automatische Umsetzungen, ${drawn.byHand.length} manuelle Änderungen, ${drawn.clashes.length} Konflikte.`
					: `  Round ${stage.ordinal}: ${drawn.pools.length} pools (${drawn.pools.map((p) => p.fencers.length).join(', ')}), separation by ${sepLabel}, ${drawn.moves.length} serpentine moves, ${drawn.byHand.length} manual moves, ${drawn.clashes.length} clashes.`
			);
			const byPlace = new Map<number, string[]>();
			for (const line of stage.barrage?.complete ? stage.barrage.resolvedRanking : drawn.ranking) {
				const list = byPlace.get(line.place) ?? [];
				const aff = [line.fencer.nation, line.fencer.division, line.fencer.club]
					.filter(Boolean)
					.join(' / ');
				list.push(`${line.fencer.name}${aff ? ` (${aff})` : ''}`);
				byPlace.set(line.place, list);
			}
			const ties = [...byPlace.entries()].filter(([, list]) => list.length > 1);
			if (ties.length) {
				lines.push(
					de
						? '  Punktgleichheit nach Vorrunden (FIE o.73, ex aequo / Los bei Setzreihenfolge):'
						: '  Pool ranking ties (FIE o.73, equal rank / lot for DE seeding):'
				);
				for (const [place, tied] of ties) {
					lines.push(
						de
							? `    - Platz ${place} (ex aequo): ${tied.join(' | ')}`
							: `    - Equal ${place}: ${tied.join(' | ')}`
					);
				}
			} else {
				lines.push(de ? '  Punktgleichheit nach Vorrunden: Keine.' : '  Pool ranking ties: None.');
			}
		}
	}

	const deStages = stages.filter(
		(stage): stage is Extract<CompetitionStage, { kind: 'de' }> => stage.kind === 'de'
	);
	lines.push('', de ? '3. Direktausscheid' : '3. Direct Elimination Summary');
	if (!deStages.some((s) => s.table)) {
		lines.push(
			de ? '  Kein Direktausscheid-Tableau ausgelost.' : '  No direct elimination brackets drawn.'
		);
	} else {
		for (const stage of deStages) {
			const table = stage.table;
			if (!table) continue;
			const bouts = tableauBouts(table).filter((b) => !b.bye && b.top && b.bottom);
			const fenced = bouts.filter((b) => b.winner !== null);
			const exits = bouts.filter((b) => b.out);
			lines.push(
				de
					? `  Direktausscheid ${stage.ordinal}: ${table.seeds.length} Starter im Tableau${table.bypassed.length ? `, ${table.bypassed.length} direkt gesetzt` : ''}${table.to > 1 ? ` (bis ${table.to})` : ''}; ${fenced.length}/${bouts.length} Gefechte gewertet.`
					: `  DE ${stage.ordinal}: ${table.seeds.length} active seeds${table.bypassed.length ? `, ${table.bypassed.length} bypassed` : ''}${table.to > 1 ? ` (stop at ${table.to})` : ''}; ${fenced.length}/${bouts.length} bouts decided.`
			);
			for (const b of exits) {
				const outSide = b.winner === 'top' ? b.bottom : b.top;
				if (outSide) {
					lines.push(
						de
							? `    - ${b.name} Gefecht ${b.number}: ${outSide.fencer.name} (${b.out === 'excluded' ? 'Ausschluss' : 'Aufgabe'})`
							: `    - ${b.name} bout ${b.number}: ${outSide.fencer.name} (${b.out})`
					);
				}
			}
		}
	}

	const manualChanges = options.manualChanges ?? [];
	if (manualChanges.length) {
		lines.push(
			'',
			de
				? '3b. Manuelle TD-Änderungen (Kampfrichter-Tausch / Nachrücker / Sonderentscheidungen)'
				: '3b. Manual Technical Directorate Changes (Referee Swaps / Reserves / Overrides)'
		);
		for (const entry of manualChanges) {
			const prefix = entry.time ? `[${entry.time}] ` : '';
			const why = entry.reason ? ` (${entry.reason})` : '';
			lines.push(`  - ${prefix}${entry.area}: ${entry.summary}${why}`);
		}
	}

	const refereeDraws = options.refereeDraws ?? [];
	if (refereeDraws.length) {
		const places = new Map<string, string>();
		for (const stage of stages) {
			if (stage.kind === 'pools')
				for (const [index, pool] of (stage.drawn?.pools ?? []).entries()) {
					places.set(pool.place, `Pool ${index + 1}`);
					if (pool.second) places.set(pool.second.place, `Pool ${index + 1} (2)`);
				}
			else if (stage.table)
				for (const bout of tableauBouts(stage.table))
					places.set(bout.place, `${bout.name} ${bout.number}`);
		}
		const roles = de
			? { P: 'Kampfrichter', V: 'Video-Kampfrichter', A: 'Seitenrichter' }
			: { P: 'Referee', V: 'Video referee', A: 'Judge' };
		lines.push(
			'',
			de ? '3c. Auslosung der Kampfrichter (t.50.6)' : '3c. Referee Draws by Lot (t.50.6)'
		);
		for (const draw of refereeDraws) {
			const submitted = draw.submitted.map(
				(one) => printed(one.name) + (one.nation ? ` (${one.nation})` : '')
			);
			lines.push(
				`  - ${draw.at} | ${roles[draw.role]}`,
				`    ${de ? 'Zur Auswahl' : 'Submitted'}: ${submitted.join(', ')}`,
				...draw.picks.map(
					(pick) =>
						`    ${places.get(pick.place) ?? pick.place}: ${printed(pick.name)}${pick.redone ? (de ? ' [neu ausgelost]' : ' [redrawn]') : ''}`
				)
			);
		}
	}

	// This is a summary. Technical t.163 also requires the offence group on the
	// scoresheet. A register alone does not discharge black-card reporting (t.169.2).
	lines.push(
		'',
		de
			? '4. Karten- und Sanktionsregister (Technisches Direktorium / FIE-Bericht)'
			: '4. Cards & Sanctions Register (Jury of Appeal / FIE Report)'
	);
	if (!cardList.length) {
		lines.push(de ? '  Keine Karten vergeben.' : '  No cards recorded.');
	} else {
		for (const card of cardList) {
			const fencer = byId.get(card.fencer);
			const who = fencer
				? `${fencer.name}${fencer.nation ? ` (${[fencer.nation, fencer.division].filter(Boolean).join(' / ')})` : ''}`
				: card.person
					? printed(card.person)
					: card.fencer;
			const whose = card.member && card.name ? printed(card.name) : who;
			const by = printed(card.by) || (de ? 'Kampfrichter' : 'Referee');
			lines.push(
				`  - [${cardColourLabel(card.colour, de)}] ${whose} | ${card.at} | ${de ? 'Kampfrichter' : 'Referee'}: ${by}`
			);
			if (card.offence)
				lines.push(
					card.offence.startsWith('119')
						? `    ${de ? 'Regelbezug' : 'Call'}: t.${card.offence}`
						: `    ${de ? 'Strafgruppe' : 'Offence group'}: ${card.offence}${card.offPiste ? (de ? ' · abseits der Bahn (t.168)' : ' · off the piste (t.168)') : ''}`
				);
			if (card.issued) lines.push(`    ${de ? 'Ausgestellt' : 'Issued'}: ` + printed(card.issued));
			if (card.reported)
				lines.push(`    ${de ? 'Gemeldet' : 'Reported'}: ` + printed(card.reported));
			if (card.appeal) lines.push(`    ${de ? 'Einspruch' : 'Appeal (card)'}: ` + card.appeal);
		}
	}

	lines.push('', de ? '5. Offizielle Endrangliste' : '5. Classification');
	const identify = (id: string) => byId.get(id)?.name ?? id;
	for (const stage of stages) {
		if (stage.kind === 'pools') {
			const ruling = stage.barrage?.ruling;
			if (ruling?.selected.length)
				lines.push(
					(de ? '  TD-Entscheidung: ' : '  Committee decision: ') +
						ruling.selected.map(identify).join(', ') +
						' | ' +
						ruling.reason.replace(/[\r\n]/g, ' ')
				);
		} else {
			const review = stage.table?.review;
			if (review?.pending)
				lines.push(de ? '  Endrangliste in Prüfung' : '  Classification under review');
			const decision = review?.decision;
			if (decision) {
				lines.push(
					(de ? '  Bestätigte Punkte: ' : '  Confirmed points: ') +
						(decision.points.map(identify).join(', ') || (de ? 'Keine' : 'None'))
				);
				if (decision.bronze)
					lines.push(
						(de ? '  Besser platzierter 3. Platz: ' : '  Higher ranked third: ') +
							identify(decision.bronze)
					);
			}
		}
	}
	for (const row of results.places) {
		const aff = formatAffiliation(row.fencer);
		lines.push(
			`  ${String(row.place).padStart(3, ' ')}. ${row.fencer.name}${aff ? ` (${aff})` : ''}${row.note ? ` [${row.note}]` : ''}`
		);
	}
	if (results.unplaced.length) {
		lines.push(de ? '  Nicht platziert / Ausgeschlossen:' : '  Unplaced / Excluded:');
		for (const row of results.unplaced) {
			const aff = formatAffiliation(row.fencer);
			lines.push(
				`    - ${row.fencer.name}${aff ? ` (${aff})` : ''}${row.note ? ` [${row.note}]` : ''}`
			);
		}
	}

	return lines.join('\n') + '\n';
}
