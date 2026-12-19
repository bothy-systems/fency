// Pure Fency-to-OpenPiste Level 3 (OPP3) tournament snapshot adapter.
// Projects Fency's CRDT competition state (`@fency/rules/competition` + `@fency/rules/team`)
// and live piste sources (OPP2 boxes, Cyrano boxes, or referee phones) into a declarative
// `Level3TournamentSnapshot` ready for incremental publishing via `Level3Publisher`.
import {
	fencySoftware,
	iocNation,
	isValidTopicSegment,
	level3MatchId,
	slugifyLevel3Id,
	toLevel3Domain,
	toLevel3Sex,
	toLevel3Weapon,
	type Level3Athlete,
	type Level3CompetitionSnapshot,
	type Level3MatchData,
	type Level3PhaseSnapshot,
	type Level3PhaseType,
	type Level3Referee,
	type Level3ResultStatus,
	type Level3Status,
	type Level3Team,
	type Level3TournamentSnapshot,
	type PhaseRankingEntry,
	type PoolResultEntry,
	type TableauMatchEntry
} from '@fency/opp2/level3';
import type { LivePiste } from '@fency/piste/live';
import {
	fencers as fencersOf,
	initialSeeds,
	stages as stagesOf,
	standings as standingsOf,
	tableauRounds,
	type CompetitionStage,
	type Fencer
} from '@fency/rules/competition';
import { isTeamCompetition } from '@fency/rules/events';
import type { State } from '@fency/rules/kept';
import { pistesGiven } from '@fency/rules/pistes';
import {
	relayMatchFromState,
	relaySpecForMatch,
	teamMembers,
	teams as teamsOf
} from '@fency/rules/team';
import type { MachinesCompetition } from './machines.ts';

export type ActivePisteBout = {
	piste: string;
	eventId?: string;
	leftId: string;
	rightId: string;
	leftTeam?: string;
	rightTeam?: string;
	/** True when the referee swapped sides on the scoring apparatus. */
	swapped?: boolean;
};

export type Opp3SnapshotInput = {
	data: MachinesCompetition;
	state: State;
	/** Active live piste feeds (OPP2, Cyrano, or referee phone log board) to mark running matches `'R'`. */
	livePistes?: readonly LivePiste[];
	/** Exact active OPP2 bouts per piste for unambiguous §19 ID-based running-match resolution. */
	activePisteBouts?: readonly ActivePisteBout[];
	/** Public base URL (e.g. `https://fency.events`) for `live_url` attribution. */
	liveBaseUrl?: string;
	/** Desktop app version string included in §8.1 `software.version`. */
	appVersion?: string;
};

const norm = (value: string) =>
	value
		.normalize('NFKD')
		.replaceAll(/[\u0300-\u036f]/g, '')
		.trim()
		.toLowerCase();

export function tournamentIdForCompetition(
	comp: Pick<MachinesCompetition['competition'], 'slug' | 'id'>
): string {
	const candidate = (comp.slug || comp.id || '').trim();
	if (isValidTopicSegment(candidate) && candidate !== '_provision') return candidate;
	return slugifyLevel3Id(candidate) || 'tournament';
}

function safeSegment(raw: string, fallback: string): string {
	const trimmed = raw.trim();
	if (isValidTopicSegment(trimmed) && trimmed !== '_provision') return trimmed;
	return slugifyLevel3Id(trimmed) || fallback;
}

export function extractIsoDate(raw: string | null | undefined): string | undefined {
	if (!raw) return undefined;
	const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
	return match?.[1];
}

function extractYear(starts: string | null | undefined): number {
	const match = /^(\d{4})/.exec((starts ?? '').trim());
	if (match) {
		const year = Number(match[1]);
		if (Number.isInteger(year) && year >= 1900) return year;
	}
	return new Date().getUTCFullYear();
}

function mapOutStatus(out: string | null | undefined, started = true): Level3ResultStatus | null {
	if (!out) return null;
	const lower = out.trim().toLowerCase();
	if (lower === 'excluded' || lower === 'exc') return 'EXC';
	if (lower === 'dns' || lower === 'did not start') return 'DNS';
	if (lower === 'dnf' || lower === 'did not finish') return 'DNF';
	if (lower === 'med') return 'MED';
	if (lower === 'withdrew') return started ? 'DNF' : 'DNS';
	return null;
}

function eventTitle(ev: MachinesCompetition['events'][number]): string {
	const parts = [ev.category, ev.gender, ev.weapon].filter(Boolean);
	if (parts.length) {
		return parts
			.map((p) => (p ? p.charAt(0).toUpperCase() + p.slice(1) : ''))
			.filter(Boolean)
			.join(' ');
	}
	return ev.id;
}

type SideIdentity = {
	id: string;
	name: string;
	given?: string;
	family?: string;
};

/** Exact normalized display-name variants matching `written()`, OPP2 `fencerName()`, and Cyrano `display()`. */
function fencerNameVariants(side: SideIdentity): Set<string> {
	const set = new Set<string>();
	const full = norm(side.name);
	if (full) set.add(full);
	const family = norm(side.family ?? '');
	const given = norm(side.given ?? '');
	if (family && given) {
		const initial = given.charAt(0);
		set.add(`${initial}. ${family}`);
		set.add(`${initial} ${family}`);
		set.add(`${family} ${initial}.`);
		set.add(`${family} ${initial}`);
		set.add(`${given} ${family}`);
		set.add(`${family} ${given}`);
	} else if (family) {
		set.add(family);
	}
	return set;
}

type LiveMatchInfo = {
	running: boolean;
	scoreLeft: number | null;
	scoreRight: number | null;
	round?: number;
};

function parseLiveScore(raw: string): number | null {
	const trimmed = raw.trim();
	if (!/^\d+$/.test(trimmed)) return null;
	const n = Number.parseInt(trimmed, 10);
	return Number.isInteger(n) && n >= 0 ? n : null;
}

function matchRunningOnPiste(
	liveByPiste: ReadonlyMap<string, LivePiste>,
	activeByPiste: ReadonlyMap<string, ActivePisteBout>,
	piste: string | null | undefined,
	eventId: string,
	isTeam: boolean,
	left: SideIdentity,
	right: SideIdentity
): LiveMatchInfo {
	const none: LiveMatchInfo = { running: false, scoreLeft: null, scoreRight: null };
	if (!piste) return none;
	const pisteKey = norm(piste);
	const live = liveByPiste.get(pisteKey);
	if (!live || live.state === 'E' || live.state === 'W') return none;

	const liveRound =
		isTeam && live.team && Number.isInteger(live.team.leg) && live.team.leg >= 1
			? live.team.leg
			: undefined;
	const extractScores = (swapped: boolean): LiveMatchInfo => ({
		running: true,
		scoreLeft: parseLiveScore(swapped ? live.right.score : live.left.score),
		scoreRight: parseLiveScore(swapped ? live.left.score : live.right.score),
		...(liveRound !== undefined ? { round: liveRound } : {})
	});

	// 1. Exact §19 ID match from active OPP2 session (unambiguous across same-name fencers).
	const active = activeByPiste.get(pisteKey);
	if (active && (!active.eventId || active.eventId === eventId)) {
		if (isTeam) {
			const liveLeftTeam = norm(active.leftTeam ?? '');
			const liveRightTeam = norm(active.rightTeam ?? '');
			const leftName = norm(left.name);
			const rightName = norm(right.name);
			if (liveLeftTeam && liveRightTeam) {
				if (liveLeftTeam === leftName && liveRightTeam === rightName) {
					return extractScores(Boolean(active.swapped));
				}
				if (liveLeftTeam === rightName && liveRightTeam === leftName) {
					return extractScores(!active.swapped);
				}
			}
		} else {
			if (active.leftId === left.id && active.rightId === right.id) {
				return extractScores(Boolean(active.swapped));
			}
			if (active.leftId === right.id && active.rightId === left.id) {
				return extractScores(!active.swapped);
			}
		}
	}

	// 2. Team fallback: compare team names against `live.team.leftTeam` / `live.team.rightTeam`.
	if (isTeam) {
		const liveLeftTeam = norm(live.team?.leftTeam ?? '');
		const liveRightTeam = norm(live.team?.rightTeam ?? '');
		const leftName = norm(left.name);
		const rightName = norm(right.name);
		if (!liveLeftTeam || !liveRightTeam || !leftName || !rightName) return none;
		if (liveLeftTeam === leftName && liveRightTeam === rightName) return extractScores(false);
		if (liveLeftTeam === rightName && liveRightTeam === leftName) return extractScores(true);
		return none;
	}

	// 3. Individual fallback (Cyrano / legacy LivePiste): exact match against known name formats.
	const liveLeftName = norm(live.left.name);
	const liveRightName = norm(live.right.name);
	if (!liveLeftName || !liveRightName) return none;
	const leftSet = fencerNameVariants(left);
	const rightSet = fencerNameVariants(right);
	const direct = leftSet.has(liveLeftName) && rightSet.has(liveRightName);
	const swapped = leftSet.has(liveRightName) && rightSet.has(liveLeftName);
	if (direct && swapped) return none;
	if (direct) return extractScores(false);
	if (swapped) return extractScores(true);
	return none;
}

function buildReferees(raw: MachinesCompetition['referees']): {
	list: Level3Referee[];
	byKey: Map<string, string>;
} {
	const list: Level3Referee[] = [];
	const byKey = new Map<string, string>();
	const seenIds = new Set<string>();

	for (const ref of raw ?? []) {
		const name = (ref.name ?? '').trim();
		// Never publish email addresses as referee names onto retained public MQTT topics.
		if (!name || name.includes('@')) continue;
		const id = safeSegment(ref.id ?? ref.account ?? ref.licence ?? name, '');
		if (!id || seenIds.has(id)) continue;
		seenIds.add(id);
		list.push({
			id,
			name,
			nation: iocNation(ref.nation ?? ''),
			role: 'P'
		});
		const keys = [id, ref.id, ref.account, ref.licence, name, ref.email];
		for (const k of keys) {
			if (k?.trim()) byKey.set(norm(k), id);
		}
	}
	return { list, byKey };
}

function derivePhaseStatus(
	totalBouts: number,
	finishedBouts: number,
	anyRunning: boolean,
	hasByes = false
): Level3Status {
	if (totalBouts > 0 && finishedBouts >= totalBouts) return 'F';
	if (totalBouts === 0 && hasByes) return 'F';
	if (finishedBouts > 0 || anyRunning) return 'R';
	return 'P';
}

function deriveCompetitionStatus(
	stages: readonly CompetitionStage[],
	finalStandings: ReturnType<typeof standingsOf>,
	anyMatchRunning: boolean
): Level3Status {
	if (finalStandings?.final) return 'F';
	if (anyMatchRunning) return 'R';
	for (const stage of stages) {
		if (stage.kind === 'pools' && stage.drawn) {
			if (stage.drawn.fenced > 0) return 'R';
		} else if (stage.kind === 'de' && stage.table) {
			if (stage.table.finished || stage.table.fencedIds.size > 0) return 'R';
		}
	}
	return 'P';
}

function buildAthleteEntry(
	fencer: Fencer,
	seed: number | undefined,
	finalRank: number | null,
	status: Level3ResultStatus | null
): Level3Athlete {
	const family = fencer.family?.trim() || fencer.name?.trim() || fencer.id;
	const given = fencer.given?.trim() || '';
	return {
		id: fencer.id,
		name: family,
		...(given ? { first_name: given } : {}),
		nation: iocNation(fencer.nation ?? ''),
		...(fencer.licence ? { licence: fencer.licence } : {}),
		...(fencer.club ? { club: fencer.club } : {}),
		...(seed !== undefined && seed >= 1 ? { initial_rank: seed } : {}),
		final_rank: finalRank,
		status
	};
}

/**
 * Pure snapshot projection from Fency's CRDT `State` + competition metadata to an OPP3
 * `Level3TournamentSnapshot` compliant with §8-§19.
 */
export function buildTournamentSnapshot(input: Opp3SnapshotInput): Level3TournamentSnapshot {
	const { data, state } = input;
	const comp = data.competition;
	const tournamentId = tournamentIdForCompetition(comp);
	const startDate = extractIsoDate(comp.starts);
	const endDate = extractIsoDate(comp.ends);
	const nation = comp.country ? iocNation(comp.country) : '';
	const domain = toLevel3Domain(comp.scope);

	const liveByPiste = new Map<string, LivePiste>();
	for (const entry of input.livePistes ?? []) {
		if (entry.piste.trim()) liveByPiste.set(norm(entry.piste), entry);
	}
	const activeByPiste = new Map<string, ActivePisteBout>();
	for (const entry of input.activePisteBouts ?? []) {
		if (entry.piste.trim()) activeByPiste.set(norm(entry.piste), entry);
	}

	const { list: referees, byKey: refByKey } = buildReferees(data.referees);
	const resolveRefId = (
		where?: { referee?: string | null; official?: string | null } | null
	): string | null => {
		if (!where) return null;
		if (where.official?.trim()) {
			const hit = refByKey.get(norm(where.official));
			if (hit) return hit;
		}
		if (where.referee?.trim()) {
			return refByKey.get(norm(where.referee)) ?? null;
		}
		return null;
	};

	// Deduplicate pistes case-insensitively while preserving `comp.pistes` preferred casing.
	const pisteCanonical = new Map<string, string>();
	const registerPiste = (raw: string | null | undefined): string | null => {
		const trimmed = raw?.trim();
		if (!trimmed) return null;
		const key = norm(trimmed);
		const existing = pisteCanonical.get(key);
		if (existing) return existing;
		pisteCanonical.set(key, trimmed);
		return trimmed;
	};
	for (const p of comp.pistes ?? []) registerPiste(p);
	for (const p of pistesGiven(state)) registerPiste(p);

	const competitions: Level3CompetitionSnapshot[] = [];
	const matches: Level3MatchData[] = [];
	const usedMatchIds = new Set<string>();

	const uniqueMatchId = (base: string): string => {
		let candidate = safeSegment(base, 'm');
		let suffix = 2;
		while (usedMatchIds.has(candidate)) {
			candidate = `${safeSegment(base, 'm')}-${suffix}`;
			suffix += 1;
		}
		usedMatchIds.add(candidate);
		return candidate;
	};

	for (const ev of data.events) {
		const competitionId = safeSegment(ev.id, 'event');
		const isTeam = isTeamCompetition(ev);
		const weapon = toLevel3Weapon(ev.weapon) ?? 'E';
		const sex = toLevel3Sex(ev.gender);
		const eventStages = stagesOf(state, ev.id);
		const finalStandings = standingsOf(state, ev.id);
		const seeds = initialSeeds(state, ev.id);

		const finalPlaceById = new Map<string, number>();
		const finalStatusById = new Map<string, Level3ResultStatus>();
		if (finalStandings) {
			for (const row of finalStandings.places) {
				if (row.place >= 1) finalPlaceById.set(row.fencer.id, row.place);
				const noteStatus = mapOutStatus(row.note, true);
				if (noteStatus) finalStatusById.set(row.fencer.id, noteStatus);
			}
			for (const row of finalStandings.unplaced) {
				const mapped = mapOutStatus(row.note, true);
				if (mapped) finalStatusById.set(row.fencer.id, mapped);
			}
		}

		let roster: Level3CompetitionSnapshot['roster'];
		if (isTeam) {
			const teamList = teamsOf(state, ev.id);
			const mappedTeams: Level3Team[] = teamList.length
				? teamList.map((team) => {
						const members = teamMembers(state, ev.id, team.id).map((m) => ({
							id: m.id,
							name: m.family?.trim() || m.name?.trim() || m.id,
							...(m.given?.trim() ? { first_name: m.given.trim() } : {}),
							...(m.licence ? { licence: m.licence } : {})
						}));
						const seed = seeds.get(team.id);
						return {
							id: team.id,
							name: team.name.trim() || team.id,
							nation: iocNation(team.nation ?? ''),
							...(seed !== undefined && seed >= 1 ? { initial_rank: seed } : {}),
							final_rank: finalPlaceById.get(team.id) ?? null,
							status: finalStatusById.get(team.id) ?? null,
							members
						};
					})
				: fencersOf(state, ev.id).map((f) => {
						const seed = seeds.get(f.id);
						return {
							id: f.id,
							name: f.family?.trim() || f.name?.trim() || f.id,
							nation: iocNation(f.nation ?? ''),
							...(seed !== undefined && seed >= 1 ? { initial_rank: seed } : {}),
							final_rank: finalPlaceById.get(f.id) ?? null,
							status: finalStatusById.get(f.id) ?? null,
							members: []
						};
					});
			roster = { teams: mappedTeams };
		} else {
			const entered = fencersOf(state, ev.id);
			const athletes = entered.map((f) =>
				buildAthleteEntry(
					f,
					seeds.get(f.id),
					finalPlaceById.get(f.id) ?? null,
					finalStatusById.get(f.id) ?? null
				)
			);
			roster = { athletes };
		}

		const phases: Level3PhaseSnapshot[] = [];
		let anyEventMatchRunning = false;

		for (const stage of eventStages) {
			if (stage.kind === 'pools') {
				const phaseId = `p${stage.stage}`;
				const drawn = stage.drawn;
				if (!drawn) {
					phases.push({
						meta: {
							phase_id: phaseId,
							competition_id: competitionId,
							phase_type: 'pool',
							title: stage.ordinal > 1 ? `Pools ${stage.ordinal}` : 'Pools',
							status: 'P'
						}
					});
					continue;
				}

				const poolSnapshots: NonNullable<Level3PhaseSnapshot['pools']> = [];
				let phaseRunning = false;
				let phaseFinishedBouts = 0;
				let phaseTotalBouts = 0;

				drawn.pools.forEach((pool, poolIndex) => {
					const poolId = String(poolIndex + 1);
					const poolPiste = registerPiste(pool.where.piste);
					const poolRefId = resolveRefId(pool.where);
					const secondRefId = resolveRefId(pool.second?.where) ?? poolRefId;

					let poolRunning = false;
					let poolFinished = 0;
					let poolTotal = 0;

					pool.bouts.forEach((bout, boutIndex) => {
						if (bout.annulled) return;
						poolTotal += 1;
						phaseTotalBouts += 1;
						const activePiste = registerPiste(
							bout.where?.piste || (bout.piste === 2 ? pool.second?.where.piste : '') || poolPiste
						);
						const boutRefId =
							resolveRefId(bout.where) ?? (bout.piste === 2 ? secondRefId : poolRefId);

						const finished = bout.result !== null;
						let relayScoreLeft: number | null = null;
						let relayScoreRight: number | null = null;
						let relayRound: number | undefined;
						let relayInProgress = false;
						if (isTeam && !finished) {
							const spec = relaySpecForMatch(state, ev.id, bout.key, stage.spec.hits);
							const relay = relayMatchFromState(state, ev.id, bout.key, spec);
							if (relay.legs.length > 0) {
								relayInProgress = true;
								relayScoreRight = relay.score[0];
								relayScoreLeft = relay.score[1];
								relayRound = Math.min(spec.legs, relay.legs.length + 1);
							}
						}

						const liveMatch = !finished
							? matchRunningOnPiste(
									liveByPiste,
									activeByPiste,
									activePiste,
									ev.id,
									isTeam,
									bout.left,
									bout.right
								)
							: { running: false, scoreLeft: null, scoreRight: null };
						const running = !finished && (liveMatch.running || relayInProgress);
						if (finished) {
							poolFinished += 1;
							phaseFinishedBouts += 1;
						}
						if (running) {
							poolRunning = true;
							phaseRunning = true;
							anyEventMatchRunning = true;
						}

						const status: Level3Status = finished ? 'F' : running ? 'R' : 'P';
						const scoreLeft = bout.result
							? bout.result.hits[1]
							: (liveMatch.scoreLeft ?? relayScoreLeft);
						const scoreRight = bout.result
							? bout.result.hits[0]
							: (liveMatch.scoreRight ?? relayScoreRight);
						const matchId = uniqueMatchId(
							level3MatchId(competitionId, phaseId, `pool-${poolId}`, String(boutIndex + 1))
						);
						const activeRound = liveMatch.round ?? relayRound;
						matches.push({
							match_id: matchId,
							competition_id: competitionId,
							phase_id: phaseId,
							phase_type: 'pool',
							pool_id: poolId,
							piste: activePiste,
							referee_id: boutRefId,
							status,
							athlete_left_id: bout.left.id,
							athlete_right_id: bout.right.id,
							score_left: scoreLeft,
							score_right: scoreRight,
							winner_id: bout.result
								? bout.result.winner === 'left'
									? bout.left.id
									: bout.right.id
								: null,
							...(activeRound !== undefined ? { round: activeRound } : {})
						});
					});

					const poolStatus = derivePhaseStatus(poolTotal, poolFinished, poolRunning);
					const poolOutMap = new Map(
						pool.fencers
							.filter((f) => f.out)
							.map((f) => [
								f.id,
								mapOutStatus(
									f.out,
									pool.bouts.some((b) => b.result && (b.left.id === f.id || b.right.id === f.id))
								)
							])
					);

					const results: PoolResultEntry[] = [
						...pool.lines.map((line) => ({
							athlete_id: line.id,
							rank: line.place >= 1 ? line.place : null,
							victories: line.victories,
							touches_scored: line.scored,
							touches_received: line.received,
							status: null
						})),
						...pool.fencers
							.filter((f) => f.out)
							.map((f) => ({
								athlete_id: f.id,
								rank: null,
								victories: 0,
								touches_scored: 0,
								touches_received: 0,
								status: poolOutMap.get(f.id) ?? null
							}))
					];

					poolSnapshots.push({
						composition: {
							pool_id: poolId,
							phase_id: phaseId,
							competition_id: competitionId,
							piste: poolPiste,
							status: poolStatus,
							athletes: pool.fencers.map((f) => f.id)
						},
						results: {
							pool_id: poolId,
							phase_id: phaseId,
							competition_id: competitionId,
							status: poolStatus,
							results
						}
					});
				});

				const phaseStatus = derivePhaseStatus(phaseTotalBouts, phaseFinishedBouts, phaseRunning);
				const rankingEntries: PhaseRankingEntry[] = [
					...drawn.ranking.map((line) => ({
						rank: line.place >= 1 ? line.place : null,
						athlete_id: line.id,
						status: null
					})),
					...drawn.out.map((entry) => ({
						rank: null,
						athlete_id: entry.fencer.id,
						status: mapOutStatus(entry.status, entry.started)
					}))
				];

				phases.push({
					meta: {
						phase_id: phaseId,
						competition_id: competitionId,
						phase_type: 'pool',
						title: stage.ordinal > 1 ? `Pools ${stage.ordinal}` : 'Pools',
						status: phaseStatus,
						nb_athletes: drawn.pools.reduce((sum, p) => sum + p.fencers.length, 0)
					},
					pools: poolSnapshots,
					...(rankingEntries.length
						? {
								ranking: {
									phase_id: phaseId,
									competition_id: competitionId,
									status: phaseStatus,
									ranking: rankingEntries
								}
							}
						: {})
				});
			} else {
				const table = stage.table;
				if (!table) {
					phases.push({
						meta: {
							phase_id: `de${stage.stage}`,
							competition_id: competitionId,
							phase_type: 'DE',
							title: 'Direct Elimination',
							status: 'P'
						}
					});
					continue;
				}

				const rounds = tableauRounds(table);
				// Attach stage-level DE ranking to the Final (last non-placement round), falling back to last round.
				let rankingRoundIdx = rounds.length - 1;
				for (let i = rounds.length - 1; i >= 0; i--) {
					if (rounds[i]?.section !== 'placement') {
						rankingRoundIdx = i;
						break;
					}
				}

				rounds.forEach((round, roundIdx) => {
					const phaseType: Level3PhaseType =
						round.section === 'repechage'
							? 'repechage'
							: round.section === 'placement'
								? 'classification'
								: 'DE';
					const phaseId = safeSegment(
						`s${stage.stage}-${round.id}`,
						`de-${stage.stage}-${roundIdx + 1}`
					);
					const tableauMatches: TableauMatchEntry[] = [];
					let roundRunning = false;
					let roundFinished = 0;
					let roundTotal = 0;
					let roundHasByes = false;

					round.bouts.forEach((bout, idx) => {
						const position = idx + 1;
						const leftFencer = bout.bottom?.fencer ?? null;
						const rightFencer = bout.top?.fencer ?? null;
						const activePiste = registerPiste(bout.where.piste);
						const refId = resolveRefId(bout.where);

						const finished = bout.bye || bout.winner !== null;
						let relayScoreLeft: number | null = null;
						let relayScoreRight: number | null = null;
						let relayRound: number | undefined;
						let relayInProgress = false;
						if (isTeam && !finished && leftFencer && rightFencer) {
							const relayMatchId = `${table.id}/${bout.key}`;
							const spec = relaySpecForMatch(state, ev.id, relayMatchId, stage.spec.hits);
							const relay = relayMatchFromState(state, ev.id, relayMatchId, spec);
							if (relay.legs.length > 0) {
								relayInProgress = true;
								relayScoreRight = relay.score[0];
								relayScoreLeft = relay.score[1];
								relayRound = Math.min(spec.legs, relay.legs.length + 1);
							}
						}

						const liveMatch =
							!finished && leftFencer !== null && rightFencer !== null
								? matchRunningOnPiste(
										liveByPiste,
										activeByPiste,
										activePiste,
										ev.id,
										isTeam,
										leftFencer,
										rightFencer
									)
								: { running: false, scoreLeft: null, scoreRight: null };
						const running = !finished && (liveMatch.running || relayInProgress);

						if (bout.bye) {
							roundHasByes = true;
						} else {
							roundTotal += 1;
							if (finished) roundFinished += 1;
						}
						if (running) {
							roundRunning = true;
							anyEventMatchRunning = true;
						}

						const status: Level3Status = finished ? 'F' : running ? 'R' : 'P';
						const scoreLeft = bout.hits ? bout.hits[1] : (liveMatch.scoreLeft ?? relayScoreLeft);
						const scoreRight = bout.hits ? bout.hits[0] : (liveMatch.scoreRight ?? relayScoreRight);
						const winnerId =
							bout.winner === 'top'
								? (rightFencer?.id ?? null)
								: bout.winner === 'bottom'
									? (leftFencer?.id ?? null)
									: bout.bye
										? (rightFencer?.id ?? leftFencer?.id ?? null)
										: null;
						const matchId = uniqueMatchId(
							level3MatchId(
								competitionId,
								`s${stage.stage}`,
								round.id,
								String(bout.number || position)
							)
						);

						tableauMatches.push({
							match_id: matchId,
							position,
							athlete_left_id: leftFencer?.id ?? null,
							athlete_right_id: rightFencer?.id ?? null,
							score_left: scoreLeft,
							score_right: scoreRight,
							status,
							winner_id: winnerId
						});

						const activeRound = liveMatch.round ?? relayRound;
						matches.push({
							match_id: matchId,
							competition_id: competitionId,
							phase_id: phaseId,
							phase_type: phaseType,
							piste: activePiste,
							referee_id: refId,
							status,
							athlete_left_id: leftFencer?.id ?? null,
							athlete_right_id: rightFencer?.id ?? null,
							score_left: scoreLeft,
							score_right: scoreRight,
							winner_id: winnerId,
							...(activeRound !== undefined ? { round: activeRound } : {})
						});
					});

					const roundStatus = derivePhaseStatus(
						roundTotal,
						roundFinished,
						roundRunning,
						roundHasByes
					);
					const deRanking: PhaseRankingEntry[] =
						roundIdx === rankingRoundIdx
							? [
									...table.places.map((row) => ({
										rank: row.place >= 1 ? row.place : null,
										athlete_id: row.fencer.id,
										status: mapOutStatus(row.note, true)
									})),
									...table.unplaced.map((row) => ({
										rank: null,
										athlete_id: row.fencer.id,
										status: mapOutStatus(row.note, true)
									}))
								]
							: [];

					phases.push({
						meta: {
							phase_id: phaseId,
							competition_id: competitionId,
							phase_type: phaseType,
							title: round.name,
							status: roundStatus,
							nb_athletes: round.size
						},
						tableau: {
							phase_id: phaseId,
							competition_id: competitionId,
							size: Math.max(2, round.size),
							title: round.name,
							status: roundStatus,
							matches: tableauMatches
						},
						...(deRanking.length
							? {
									ranking: {
										phase_id: phaseId,
										competition_id: competitionId,
										status: table.finished ? 'F' : roundStatus,
										ranking: deRanking
									}
								}
							: {})
					});
				});
			}
		}

		const compStatus = deriveCompetitionStatus(eventStages, finalStandings, anyEventMatchRunning);
		competitions.push({
			meta: {
				competition_id: competitionId,
				tournament_id: tournamentId,
				weapon,
				type: isTeam ? 'T' : 'I',
				...(ev.category ? { category: ev.category } : {}),
				...(sex ? { sex } : {}),
				...(domain ? { domain } : {}),
				title: eventTitle(ev),
				status: compStatus,
				software: fencySoftware(input.appVersion)
			},
			roster,
			phases
		});
	}

	const liveUrl =
		input.liveBaseUrl && comp.slug
			? `${input.liveBaseUrl.replace(/\/+$/, '')}/live/${comp.slug}`
			: undefined;

	return {
		meta: {
			tournament_id: tournamentId,
			name: comp.name || tournamentId,
			...(comp.venue ? { venue: comp.venue } : {}),
			...(nation ? { nation } : {}),
			...(startDate ? { start_date: startDate } : {}),
			...(endDate ? { end_date: endDate } : {}),
			year: extractYear(comp.starts),
			...(domain ? { domain } : {}),
			...(liveUrl ? { live_url: liveUrl } : {}),
			software: fencySoftware(input.appVersion)
		},
		pistes: [...pisteCanonical.values()].toSorted((a, b) =>
			a.localeCompare(b, undefined, { numeric: true })
		),
		officials: [],
		referees,
		competitions,
		matches
	};
}
