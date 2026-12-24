// Builds FIE <CompetitionParEquipes> XML (version 3.3) from a live team event's CRDT log,
// FIE o.5–6 distinguish the team match from its component relays. Keep their
// cumulative scores inside the match. Local formats can use fewer than nine legs.
import {
	score,
	stages,
	standings,
	tableScore,
	type Card,
	type DeStage,
	type DrawnPools,
	type DrawnTableau,
	type CompetitionStage,
	type Fencer,
	type PoolStage
} from '@fency/rules/competition';
import {
	isSparringFormat,
	isTeamCompetition,
	type CompetitionFormat,
	type CompetitionMode,
	type CompetitionParticipants,
	type Gender,
	type Weapon
} from '@fency/rules/events';
import {
	askFredFrd,
	askFredTeamFrd,
	dtAuditReport,
	fieTeamXml,
	fieXml,
	poolQualifiers,
	usfaResultsXml,
	type ExportReferee,
	type TeamXmlLeg,
	type TeamXmlMatch,
	type TeamXmlPhase,
	type TeamXmlTeam,
	type UsfaResultsEventInput,
	type UsfaResultsOutput
} from '@fency/rules/export';
import type { State } from '@fency/rules/kept';
import { relayMatchFromState, teamMembers, teams } from '@fency/rules/team';
import type { RefereeDraw } from '@fency/rules/referee-draw';

export type OpenTeamMatch = {
	matchId: string;
	heading: string;
	teams: [{ id: string; name: string }, { id: string; name: string }];
	where?: DrawnTableau['ready'][number]['where'];
	onsyncscore: (hits: [number, number], winner: 0 | 1) => void;
};

export const poolTeamMatch = (
	event: string,
	draws: string,
	bout: DrawnPools['pools'][number]['bouts'][number],
	heading: string,
	set: (writes: [string, unknown][]) => unknown
): OpenTeamMatch => ({
	matchId: bout.key,
	heading,
	teams: [
		{ id: bout.right.id, name: bout.right.name },
		{ id: bout.left.id, name: bout.left.name }
	],
	where: bout.where ?? undefined,
	onsyncscore: (hits, winner) =>
		void set([
			score(event, draws, bout.right.id, bout.left.id, hits, winner === 0 ? 'right' : 'left')
		])
});

export const deTeamMatch = (
	event: string,
	tableId: string,
	bout: DrawnTableau['ready'][number],
	heading: string,
	set: (writes: [string, unknown][]) => unknown
): OpenTeamMatch | null => {
	if (!bout.top || !bout.bottom) return null;
	const [top, bottom] = [bout.top.fencer, bout.bottom.fencer];
	return {
		matchId: `${tableId}/${bout.key}`,
		heading,
		teams: [
			{ id: top.id, name: top.name },
			{ id: bottom.id, name: bottom.name }
		],
		where: bout.where,
		onsyncscore: (hits, winner) =>
			void set([
				tableScore(
					event,
					tableId,
					bout.key,
					[top.id, bottom.id],
					hits,
					winner === 0 ? 'top' : 'bottom'
				)
			])
	};
};

type ExportDetails = {
	competition: { name: string; venue: string; starts: string; ends?: string };
	event: { id: string; weapon: Weapon; gender: Gender; category: string };
};

const loserStatusOf = (out: 'withdrew' | 'excluded' | null | undefined): 'A' | 'E' | undefined =>
	out === 'excluded' ? 'E' : out === 'withdrew' ? 'A' : undefined;

function extractLegs(state: State, eventId: string, matchId: string): TeamXmlLeg[] | undefined {
	const relay = relayMatchFromState(state, eventId, matchId);
	if (!relay.legs.length) return undefined;
	return relay.legs.map((leg) => ({
		leg: leg.leg,
		members: [leg.members[0], leg.members[1]],
		cumulative: [leg.cumulative[0], leg.cumulative[1]]
	}));
}

function buildTeamExportData(
	state: State,
	details: ExportDetails,
	eventStages: CompetitionStage[],
	results: ReturnType<typeof standings>,
	seeds: Map<string, number>
): { equipes: TeamXmlTeam[]; phases: TeamXmlPhase[] } {
	const eventId = details.event.id;
	const placeByTeam = new Map<string, number>();
	if (results) {
		for (const row of results.places) placeByTeam.set(row.fencer.id, row.place);
	}

	const rawTeams = teams(state, eventId);
	const equipes: TeamXmlTeam[] = rawTeams.map((team, idx) => ({
		id: team.id,
		name: team.name,
		club: team.club,
		nation: team.nation,
		...(team.division ? { division: team.division } : {}),
		rank: team.rank,
		seed: seeds.get(team.id) ?? idx + 1,
		finalPlace: placeByTeam.get(team.id) ?? null,
		members: teamMembers(state, eventId, team.id).map((m) => ({
			id: m.id,
			given: m.given,
			family: m.family,
			club: m.club,
			nation: m.nation,
			...(m.division ? { division: m.division } : {}),
			licence: m.licence,
			...(m.dob ? { dob: m.dob } : {}),
			...(m.rating ? { rating: m.rating } : {}),
			rank: m.rank
		}))
	}));

	const phases: TeamXmlPhase[] = [];

	// Only drawn stages get a phase. A later withdrawal must not change the
	// qualification status the team earned in an earlier round (FIE XML 6.2.2).
	type DrawnStage =
		| { kind: 'pools'; drawn: DrawnPools; ordinal: number }
		| { kind: 'de'; table: DrawnTableau; ordinal: number };
	const drawnStages = eventStages.flatMap((stage): DrawnStage[] => {
		const { ordinal } = stage;
		if (stage.kind === 'pools')
			return stage.drawn ? [{ kind: 'pools', ordinal, drawn: stage.drawn }] : [];
		return stage.table ? [{ kind: 'de', ordinal, table: stage.table }] : [];
	});
	const byId = new Map(equipes.map((team) => [team.id, team]));
	for (const [index, stage] of drawnStages.entries()) {
		const next = drawnStages[index + 1];
		const departures = new Map<string, 'A' | 'E' | 'F'>();
		function record(id: string, status: 'A' | 'E' | 'F') {
			departures.set(id, status);
			const team = byId.get(id);
			if (team) team.status = status;
		}
		const status = (id: string, through: Set<string>) =>
			departures.get(id) ?? (next ? (through.has(id) ? 'Q' : 'N') : undefined);
		if (stage.kind === 'pools') {
			const drawn = stage.drawn;
			const through = poolQualifiers(drawn, next);
			const ranks = new Map(drawn.ranking.map((line) => [line.id, line.place]));
			const entrants = drawn.pools
				.flatMap((pool) => pool.fencers)
				.toSorted((a, b) => a.seed - b.seed);
			const started = new Map(drawn.out.map((row) => [row.fencer.id, row.started]));
			const rankings = entrants.map(({ id, seed, out }) => {
				if (out) record(id, out === 'excluded' ? 'E' : started.get(id) ? 'A' : 'F');
				return { id, initialRank: seed, finalRank: ranks.get(id), status: status(id, through) };
			});
			phases.push({
				kind: 'pools',
				id: `P${stage.ordinal}`,
				qualifiers: [...through],
				rankings,
				pools: drawn.pools.map((pool, poolIndex) => ({
					id: poolIndex + 1,
					piste: pool.where.piste,
					referee: pool.where.referee,
					teams: pool.fencers.map((fencer, seat) => {
						const line = pool.lines.find((one) => one.id === fencer.id);
						return {
							id: fencer.id,
							seat: seat + 1,
							victories: line?.victories ?? 0,
							bouts: line?.bouts ?? 0,
							scored: line?.scored ?? 0,
							received: line?.received ?? 0,
							place: line?.place
						};
					}),
					matches: pool.bouts.map((bout, matchIndex): TeamXmlMatch => {
						const legs = extractLegs(state, eventId, bout.key);
						return {
							number: matchIndex + 1,
							piste: bout.where?.piste || pool.where.piste,
							referee: bout.where?.referee || pool.where.referee,
							teams: [bout.right.id, bout.left.id],
							hits: bout.result ? [bout.result.hits[0], bout.result.hits[1]] : null,
							winner: bout.result ? (bout.result.winner === 'right' ? 0 : 1) : null,
							...(bout.annulled ? { annulled: true } : {}),
							...(legs ? { legs } : {})
						};
					})
				}))
			});
			continue;
		}
		const table = stage.table;
		const active = new Set(table.seeds.map(({ fencer }) => fencer.id));
		for (const { fencer } of table.unplaced) if (active.has(fencer.id)) record(fencer.id, 'E');
		for (const { fencer, note } of table.places)
			if (note && active.has(fencer.id)) record(fencer.id, 'A');
		const through = new Set(
			next?.kind === 'pools'
				? next.drawn.pools.flatMap((pool) => pool.fencers.map((f) => f.id))
				: next?.table.seeds.map(({ fencer }) => fencer.id)
		);
		const rankings = table.seeds.map((seeded) => ({
			id: seeded.fencer.id,
			initialRank: seeded.seed,
			status: status(seeded.fencer.id, through),
			...(placeByTeam.has(seeded.fencer.id) ? { finalRank: placeByTeam.get(seeded.fencer.id) } : {})
		}));

		const toMatch = (
			bout: (typeof table.tables)[number]['bouts'][number],
			num: number
		): TeamXmlMatch => {
			const matchId = `${table.id}/${bout.key}`;
			const legs = extractLegs(state, eventId, matchId);
			const loserStatus = loserStatusOf(bout.out);
			return {
				number: num,
				piste: bout.where.piste,
				referee: bout.where.referee,
				...(bout.where.assistants?.length ? { assistants: bout.where.assistants } : {}),
				teams: [bout.top?.fencer.id ?? null, bout.bottom?.fencer.id ?? null],
				hits: bout.hits ? [bout.hits[0], bout.hits[1]] : null,
				winner: bout.winner ? (bout.winner === 'top' ? 0 : 1) : null,
				...(bout.bye ? { bye: true } : {}),
				...(loserStatus ? { loserStatus } : {}),
				...(legs ? { legs } : {})
			};
		};

		const suites: TeamXmlPhase & { kind: 'de' } extends { suites: infer S } ? S : never = [
			{
				id: `DE${stage.ordinal}`,
				letter: 'A',
				title: 'Tableau principal',
				tables: table.tables.map((round) => ({
					id: `A${round.size}`,
					title: round.name,
					size: round.size,
					matches: round.bouts.map((bout, i) => toMatch(bout, i + 1))
				}))
			}
		];

		for (let pIndex = 0; pIndex < table.placements.length; pIndex++) {
			const placement = table.placements[pIndex];
			if (!placement) continue;
			const letter = String.fromCharCode(66 + pIndex);
			suites.push({
				id: `P${stage.ordinal}-${pIndex + 1}`,
				letter,
				title: placement.name,
				tables: [
					{
						id: `${letter}${placement.size}`,
						title: placement.name,
						size: placement.size,
						matches: placement.bouts.map((bout, i) => toMatch(bout, i + 1))
					}
				]
			});
		}

		phases.push({
			kind: 'de',
			id: `T${stage.ordinal}`,
			rankings,
			suites
		});
	}

	return { equipes, phases };
}

export function buildTeamXml(
	state: State,
	details: ExportDetails,
	poolStages: PoolStage[],
	deStages: DeStage[],
	results: ReturnType<typeof standings>,
	seeds: Map<string, number>,
	eventStages: CompetitionStage[] = [...poolStages, ...deStages].toSorted(
		(a, b) => a.stage - b.stage
	)
): string {
	const { equipes, phases } = buildTeamExportData(state, details, eventStages, results, seeds);
	return fieTeamXml(details, equipes, phases);
}

export function buildTeamFrd(
	state: State,
	details: ExportDetails,
	poolStages: PoolStage[],
	deStages: DeStage[],
	results: ReturnType<typeof standings>,
	seeds: Map<string, number>,
	eventStages: CompetitionStage[] = [...poolStages, ...deStages].toSorted(
		(a, b) => a.stage - b.stage
	)
): string {
	const { equipes, phases } = buildTeamExportData(state, details, eventStages, results, seeds);
	return askFredTeamFrd(details, equipes, phases);
}

export function buildEventXml(
	log: State,
	isTeam: boolean,
	data: {
		competition: { name: string; venue: string; starts: string; ends?: string };
		event: { id: string; weapon: Weapon; gender: Gender; category: string };
		referees: ExportReferee[];
	},
	poolStages: PoolStage[],
	deStages: DeStage[],
	eventStages: CompetitionStage[],
	results: NonNullable<ReturnType<typeof standings>>,
	entrySeeds: Map<string, number>
): string {
	return isTeam
		? buildTeamXml(log, data, poolStages, deStages, results, entrySeeds, eventStages)
		: fieXml(
				data,
				poolStages.flatMap((s) => s.drawn ?? []),
				deStages.findLast((s) => s.table)?.table ?? null,
				results,
				eventStages,
				data.referees
			);
}

export function buildEventFrd(
	log: State,
	isTeam: boolean,
	data: {
		competition: { name: string; venue: string; starts: string; ends?: string };
		event: { id: string; weapon: Weapon; gender: Gender; category: string };
	},
	poolStages: PoolStage[],
	deStages: DeStage[],
	eventStages: CompetitionStage[],
	results: NonNullable<ReturnType<typeof standings>>,
	entrySeeds: Map<string, number>
): string {
	return isTeam
		? buildTeamFrd(log, data, poolStages, deStages, results, entrySeeds, eventStages)
		: askFredFrd(
				data,
				poolStages.flatMap((s) => s.drawn ?? []),
				deStages.findLast((s) => s.table)?.table ?? null,
				results,
				eventStages
			);
}

export function buildEventUsfaResults(
	data: {
		competition: { name: string; venue: string; starts: string; ends?: string };
		event: {
			id: string;
			weapon: Weapon;
			gender: Gender;
			category: string;
			mode?: CompetitionMode;
		};
		referees: ExportReferee[];
	},
	eventTitle: string,
	poolStages: PoolStage[],
	deStages: DeStage[],
	eventStages: CompetitionStage[],
	results: NonNullable<ReturnType<typeof standings>>
): UsfaResultsOutput {
	return usfaResultsXml(
		[
			{
				competition: data.competition,
				event: { ...data.event, title: eventTitle },
				rounds: poolStages.flatMap((s) => s.drawn ?? []),
				table: deStages.findLast((s) => s.table)?.table ?? null,
				results,
				allStages: eventStages
			}
		],
		{ referees: data.referees }
	);
}

export function buildCompetitionUsfaResults(
	log: State,
	competition: { name: string; venue: string; starts: string; ends?: string },
	events: readonly {
		id: string;
		weapon: Weapon;
		gender: Gender;
		category: string;
		mode?: CompetitionMode;
		participants?: CompetitionParticipants;
		format?: CompetitionFormat;
		uploaded?: boolean;
	}[],
	referees: readonly ExportReferee[],
	formatTitle: (event: { weapon: Weapon; gender: Gender; category: string }) => string
): UsfaResultsOutput {
	const inputs: UsfaResultsEventInput[] = [];
	for (const ev of events) {
		if (ev.uploaded || isSparringFormat(ev.format) || isTeamCompetition(ev)) continue;
		const eventResults = standings(log, ev.id);
		if (!eventResults?.final) continue;
		const eventStages = stages(log, ev.id);
		const poolStages = eventStages.filter((s): s is PoolStage => s.kind === 'pools');
		const deStages = eventStages.filter((s): s is DeStage => s.kind === 'de');
		inputs.push({
			competition,
			event: {
				id: ev.id,
				weapon: ev.weapon,
				gender: ev.gender,
				category: ev.category,
				mode: ev.mode,
				title: formatTitle(ev)
			},
			rounds: poolStages.flatMap((s) => s.drawn ?? []),
			table: deStages.findLast((s) => s.table)?.table ?? null,
			results: eventResults,
			allStages: eventStages
		});
	}
	return usfaResultsXml(inputs, { referees: [...referees] });
}

export function buildEventAudit(
	data: { competition: { name: string; venue: string; starts: string } },
	eventTitle: string,
	eventStages: CompetitionStage[],
	cards: readonly Card[],
	results: NonNullable<ReturnType<typeof standings>>,
	fencers: readonly Fencer[],
	locale?: string,
	refereeDraws?: readonly RefereeDraw[]
): string {
	return dtAuditReport({
		refereeDraws,
		competitionName: data.competition.name,
		venue: data.competition.venue,
		date: data.competition.starts,
		eventTitle,
		stages: eventStages,
		cards,
		results,
		fencers,
		locale: locale?.startsWith('de') ? 'de' : 'en'
	});
}
