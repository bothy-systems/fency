// Direct elimination pod assignment (Layer 1) and live hands-free autopilot (Layer 2).
// Pure functions over the competition log and drawn tableau: zero UI or I/O dependencies.
import {
	clubKey,
	stages,
	tableauBouts,
	tableauRounds,
	type DrawnTableau,
	type Where
} from './competition.ts';
import { keyOf, kindOf, readAs, type DispatchConfig, type State } from './kept.ts';
import { teamClubs, teamMembers, teams } from './team.ts';

export type DrawnBout = DrawnTableau['tables'][number]['bouts'][number];

export type Pod = {
	/** 1-based pod number, top to bottom of the bracket. */
	index: number;
	/** Bout key at the top of this pod (e.g. `16/1` for pod 1 running down through L16). */
	rootKey: string;
	/** Highest-seeded fencer currently in this pod, for quick DT recognition. */
	topSeed: { seed: number; name: string } | null;
	/** All unfinished, non-bye bouts in this pod, earliest round first. */
	bouts: DrawnBout[];
	/** Total non-bye bouts in this pod (including finished), for progress display. */
	total: number;
};

export type PodOption = {
	/** Size of the top round included in each pod (e.g. 16 = L64->L16, stopping before L8). */
	through: number;
	/** Size of the opening round of the bracket (e.g. 64). */
	from: number;
	/** Number of pods (`through / 2`, e.g. 8 pods when through=16). */
	podCount: number;
	/** Human name of the top round included in each pod (e.g. "Table of 16"). */
	throughName: string;
	pods: Pod[];
};

export type PodAssignment = {
	piste: string;
	referee?: string;
	official?: string;
};

export type WorkingReferee = {
	id: string;
	label: string;
	club: string;
	nation?: string;
};

export type WhereWrite = {
	place: string;
	where: Where;
};

export type RestingNotice = {
	boutKey: string;
	place: string;
	fencerId: string;
	fencerName: string;
	untilMs: number;
};

export type ConflictNotice = {
	boutKey: string;
	place: string;
	refereeName: string;
	fencerName: string;
	piste: string;
};

const samePiste = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const pisteKey = (piste: string) => piste.trim().toLowerCase();

const parseMainKey = (key: string): { size: number; number: number } | null => {
	const match = /^(\d+)\/(\d+)$/.exec(key);
	if (!match) return null;
	const size = Number(match[1]);
	const number = Number(match[2]);
	return size >= 2 && (size & (size - 1)) === 0 && number >= 1 ? { size, number } : null;
};

/**
 * Every main-bracket bout key in the subtree feeding `targetKey` (inclusive), ordered earliest
 * round first and top-to-bottom within each round.
 */
export function branchKeys(table: DrawnTableau, targetKey: string): string[] {
	const parsed = parseMainKey(targetKey);
	if (!parsed) return [targetKey];
	const existing = new Set(table.tables.flatMap((round) => round.bouts.map((bout) => bout.key)));
	if (!existing.has(targetKey)) return [];
	const keys: string[] = [];
	for (const round of table.tables) {
		if (round.size < parsed.size) continue;
		const factor = round.size / parsed.size;
		const first = (parsed.number - 1) * factor + 1;
		const last = parsed.number * factor;
		for (let n = first; n <= last; n++) {
			const candidate = `${round.size}/${n}`;
			if (existing.has(candidate)) keys.push(candidate);
		}
	}
	return keys;
}

/**
 * Every sensible pod partition for the main bracket (requires at least 2 rounds). Each option
 * groups subtrees up to and including round `through`, giving `through / 2` pods.
 */
export function podOptions(table: DrawnTableau): PodOption[] {
	if (table.tables.length < 2) return [];
	const opening = table.tables[0];
	if (!opening) return [];
	const byKey = new Map(
		table.tables.flatMap((round) => round.bouts.map((bout) => [bout.key, bout] as const))
	);
	const options: PodOption[] = [];
	// Skip the opening round itself (each bout is trivially 1 pod of 1 bout) and the Final
	// (single pod of the whole bracket) unless the bracket only has 2 rounds (Semis -> Final).
	for (const round of table.tables.slice(1)) {
		if (round.size === 2 && table.tables.length > 2) continue;
		const pods: Pod[] = round.bouts.map((root, index) => {
			const subtree = branchKeys(table, root.key)
				.map((key) => byKey.get(key))
				.filter((bout): bout is DrawnBout => !!bout && !bout.bye);
			const seeds = subtree.flatMap((bout) => [bout.top, bout.bottom].filter((side) => !!side));
			const best = seeds.reduce<{ seed: number; name: string } | null>(
				(lowest, side) =>
					!lowest || side.seed < lowest.seed ? { seed: side.seed, name: side.fencer.name } : lowest,
				null
			);
			return {
				index: index + 1,
				rootKey: root.key,
				topSeed: best,
				bouts: subtree.filter((bout) => !bout.winner),
				total: subtree.length
			};
		});
		options.push({
			through: round.size,
			from: opening.size,
			podCount: round.bouts.length,
			throughName: round.name,
			pods
		});
	}
	return options;
}

/**
 * Picks the cleanest default pod partition for `pisteCount` pistes: prefers the largest pod count
 * that fits on the available pistes while stopping before Semi-finals (through >= 8) when possible.
 */
export function defaultPodOption(options: PodOption[], pisteCount: number): PodOption | null {
	if (!options.length) return null;
	if (pisteCount <= 0) return options.find((one) => one.through >= 8) ?? options[0] ?? null;
	const beforeSemis = options.filter((one) => one.through >= 8);
	const candidates = beforeSemis.length ? beforeSemis : options;
	const fits = candidates.filter((one) => one.podCount <= pisteCount);
	if (fits.length) {
		return fits.toSorted((a, b) => b.podCount - a.podCount)[0] ?? null;
	}
	return candidates.toSorted((a, b) => a.podCount - b.podCount)[0] ?? null;
}

// Piste changes must preserve the crew, reporting ticks and schedule. A new
// name without an official ID must also clear the previous principal's ID.
function onPiste(where: Where, piste: string, referee?: string, official?: string): Where {
	const next = { ...where, piste };
	if (referee !== undefined) {
		next.referee = referee.trim();
		if (official) next.official = official;
		else delete next.official;
	}
	return next;
}

type Appointment = Pick<Where, 'official' | 'referee'>;

const refereeName = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

function refereeDirectory(refs: WorkingReferee[]) {
	const ids = new Map(refs.map((r) => [r.id, r]));
	const labels = new Map(refs.map((r) => [refereeName(r.label), r]));
	const resolve = (person: Appointment) =>
		(person.official ? ids.get(person.official) : undefined) ??
		(person.referee.trim() ? labels.get(refereeName(person.referee)) : undefined);
	function conflicts(where: Where, principal: Appointment) {
		const ref = resolve(principal);
		const nation = ref?.nation?.trim().toUpperCase();
		return where.assistants?.some((assistant) => {
			const other = resolve(assistant);
			const id = principal.official || ref?.id;
			const otherId = assistant.official || other?.id;
			const same =
				id && otherId
					? id === otherId
					: !!principal.referee.trim() &&
						refereeName(principal.referee) === refereeName(assistant.referee);
			return same || (!!nation && nation === other?.nation?.trim().toUpperCase());
		});
	}
	const idOf = (person: Appointment) => person.official || resolve(person)?.id;
	return { resolve, conflicts, idOf };
}

const sameWhere = (a: Where, b: Where) =>
	a.piste === b.piste &&
	a.referee === b.referee &&
	(a.official ?? '') === (b.official ?? '') &&
	(a.time ?? '') === (b.time ?? '') &&
	(a.date ?? '') === (b.date ?? '');

/**
 * Computes `where` writes to stamp each pod's unfinished, non-bye bouts onto its assigned piste
 * (and optional referee). Idempotent: skips bouts that already have the exact same assignment.
 */
export function assignPods(
	table: DrawnTableau,
	through: number,
	assignments: PodAssignment[],
	roster: WorkingReferee[] = []
): WhereWrite[] {
	const option = podOptions(table).find((one) => one.through === through);
	if (!option) return [];
	const crew = refereeDirectory(roster);
	const writes: WhereWrite[] = [];
	option.pods.forEach((pod, index) => {
		const target = assignments[index];
		const piste = target?.piste.trim() ?? '';
		if (!piste) return;
		for (const bout of pod.bouts) {
			const next =
				(table.quarterNeutral && (!bout.top || !bout.bottom)) ||
				(target?.referee &&
					crew.conflicts(bout.where, { referee: target.referee, official: target.official }))
					? onPiste(bout.where, piste)
					: onPiste(bout.where, piste, target?.referee, target?.official);
			if (!sameWhere(bout.where, next)) writes.push({ place: bout.place, where: next });
		}
	});
	return writes;
}

/**
 * Stamps `where` (piste, and referee if provided) onto `targetKey` and every unfinished, non-bye
 * feeder bout in its branch. Completed bouts and byes are never modified.
 */
export function assignBranch(
	table: DrawnTableau,
	targetKey: string,
	where: Where,
	roster: WorkingReferee[] = []
): WhereWrite[] {
	const crew = refereeDirectory(roster);
	const piste = where.piste.trim();
	const keys = new Set(branchKeys(table, targetKey));
	const writes: WhereWrite[] = [];
	for (const round of table.tables) {
		for (const bout of round.bouts) {
			if (!keys.has(bout.key) || bout.bye || bout.winner) continue;
			const next =
				(table.quarterNeutral && (!bout.top || !bout.bottom)) || crew.conflicts(bout.where, where)
					? onPiste(bout.where, piste)
					: onPiste(bout.where, piste, where.referee.trim() || undefined, where.official);
			if (!sameWhere(bout.where, next)) writes.push({ place: bout.place, where: next });
		}
	}
	return writes;
}

/** Number of unfinished, non-bye feeder bouts strictly earlier than `targetKey` in its branch. */
export function unfinishedFeeders(table: DrawnTableau, targetKey: string): number {
	const keys = new Set(branchKeys(table, targetKey));
	keys.delete(targetKey);
	if (!keys.size) return 0;
	let count = 0;
	for (const round of table.tables) {
		for (const bout of round.bouts) {
			if (keys.has(bout.key) && !bout.bye && !bout.winner) count++;
		}
	}
	return count;
}

/**
 * Earliest timestamp (ms) at which each fencer finishes their FIE rest period after their most
 * recent completed bout in `event`. Only returns fencers still resting at `nowMs`.
 */
export function restUntilByFencer(
	state: State,
	event: string,
	restMinutes: number,
	nowMs = Date.now()
): Map<string, number> {
	const restMs = restMinutes * 60_000;
	const until = new Map<string, number>();
	if (restMs <= 0) return until;

	for (const [key, entries] of state) {
		const entry = entries[0];
		if (!entry || entry.value === null) continue;
		const parsed = kindOf(key);
		if (!parsed || parsed.event !== event) continue;
		const atMs = Date.parse(entry.at);
		if (!Number.isFinite(atMs)) continue;
		const readyAt = atMs + restMs;
		if (readyAt <= nowMs) continue;

		if (parsed.kind === 'de') {
			const val = readAs(key, entry.value);
			// Withdrawals/exclusions (hits === null) did not fence a bout, so no rest needed.
			if (!val || typeof val !== 'object' || !('fencers' in val) || val.hits === null) continue;
			for (const fencerId of val.fencers) {
				if (readyAt > (until.get(fencerId) ?? 0)) until.set(fencerId, readyAt);
			}
		} else if (parsed.kind === 'bout') {
			const pairKey = parsed.rest[1] ?? '';
			const [a, b] = pairKey.split(':');
			if (a && readyAt > (until.get(a) ?? 0)) until.set(a, readyAt);
			if (b && readyAt > (until.get(b) ?? 0)) until.set(b, readyAt);
		}
	}
	return until;
}

/** Events present in the competition log. */
const eventsIn = (state: State) =>
	new Set([...state.keys()].flatMap((key) => /^event\/([^/]+)\//.exec(key)?.[1] ?? []));

/**
 * Pistes that currently have live work actively running on them across ALL events:
 * - any unfinished pool (1-piste or 2-piste), or
 * - any ready (fencers known, unfinished) DE bout.
 * Note: future DE bouts with unknown fencers do NOT mark a piste as live-busy, so idle pistes
 * whose pod finished early can work-steal ready bouts from backed-up pods.
 */
function liveBusyPistes(state: State): Set<string> {
	const busy = new Set<string>();
	for (const ev of eventsIn(state)) {
		for (const stage of stages(state, ev)) {
			if (stage.kind === 'pools') {
				for (const pool of stage.drawn?.pools ?? []) {
					const open1 = pool.bouts.some(
						(bout) => (!pool.second || bout.piste === 1) && !bout.annulled && !bout.result
					);
					if (open1 && pool.where.piste.trim()) busy.add(pisteKey(pool.where.piste));
					if (pool.second) {
						const open2 = pool.bouts.some(
							(bout) => bout.piste === 2 && !bout.annulled && !bout.result
						);
						if (open2 && pool.second.where.piste.trim())
							busy.add(pisteKey(pool.second.where.piste));
					}
				}
			} else if (stage.table) {
				for (const bout of tableauBouts(stage.table)) {
					if (!bout.bye && !bout.winner && bout.top && bout.bottom && bout.where.piste.trim()) {
						busy.add(pisteKey(bout.where.piste));
					}
				}
			}
		}
	}
	return busy;
}

const teamClubMap = (state: State, event?: string): Map<string, Set<string>> => {
	const out = new Map<string, Set<string>>();
	const events = event ? [event] : [...eventsIn(state)];
	for (const ev of events) {
		for (const team of teams(state, ev)) {
			const clubs = new Set(
				teamClubs(team, teamMembers(state, ev, team.id))
					.map((c) => clubKey(c))
					.filter(Boolean)
			);
			if (clubs.size) out.set(team.id, clubs);
		}
	}
	return out;
};

/** Crew thresholds follow the places at stake. A 5th-place decider belongs
 * to the last eight, not the gold final. Bronze is already in placements.
 * Keep the actual bracket width separate for the t.50 neutrality check. */
export function crewRounds(table: DrawnTableau) {
	return [
		...[...table.tables, ...table.final].map(({ size, bouts }) => ({
			size,
			bouts,
			sideDraw: false,
			bracketSize: size
		})),
		...table.repechage.map(({ size, bouts }) => ({
			size,
			bouts,
			sideDraw: true,
			bracketSize: size
		})),
		...table.placements.map(({ size, to, bouts }) => ({
			size: 2 ** Math.ceil(Math.log2(to)),
			bouts,
			sideDraw: true,
			bracketSize: size
		}))
	];
}

/**
 * Technical t.50.3,5. Group the current round in bracket order, including byes.
 * Both semi-finals and the final share the field of four. An unresolved feeder
 * must not look like an empty slot. Rebuild after each change of participants.
 */
export function principalFields(table: DrawnTableau) {
	const fields = new Map<
		string,
		{ pending: boolean; nations: Map<string, NonNullable<DrawnBout['top']>['fencer']> }
	>();
	if (!table.quarterNeutral) return fields;
	const semis = (table.final.length ? table.final : table.tables).find((r) => r.size === 4);
	for (const round of crewRounds(table)) {
		const width = Math.max(1, round.bracketSize <= 4 ? round.bouts.length : round.bracketSize / 8);
		for (let i = 0; i < round.bouts.length; i += width) {
			const group = round.bouts.slice(i, i + width);
			const participants = round.size <= 4 && semis ? semis.bouts : group;
			const nations = new Map<string, NonNullable<DrawnBout['top']>['fencer']>();
			let pending = false;
			for (const bout of participants) {
				for (const side of [bout.top, bout.bottom]) {
					if (!side && bout.bye) continue;
					const nation = side?.fencer.nation?.trim().toUpperCase();
					if (!side || !nation) pending = true;
					else nations.set(nation, side.fencer);
				}
			}
			for (const bout of group) fields.set(bout.place, { pending, nations });
		}
	}
	return fields;
}

const conflictingFencer = (
	referee: WorkingReferee,
	bout: DrawnBout,
	memberClubs?: Map<string, Set<string>>
) => {
	const refClub = clubKey(referee.club);
	const refNation = referee.nation?.trim().toUpperCase() ?? '';
	for (const fencer of [bout.top?.fencer, bout.bottom?.fencer]) {
		if (!fencer) continue;
		if (refClub && clubKey(fencer.club) === refClub) return fencer;
		if (refClub && memberClubs?.get(fencer.id)?.has(refClub)) return fencer;
		const fencerNation = fencer.nation?.trim().toUpperCase() ?? '';
		if (refNation && fencerNation && fencerNation === refNation) return fencer;
	}
	return null;
};

const hasConflict = (
	referee: WorkingReferee,
	bout: DrawnBout,
	memberClubs?: Map<string, Set<string>>
) => !!conflictingFencer(referee, bout, memberClubs);

const podHasConflict = (
	referee: WorkingReferee,
	pod: Pod,
	memberClubs?: Map<string, Set<string>>
) =>
	pod.bouts.some((bout) => !!bout.top && !!bout.bottom && hasConflict(referee, bout, memberClubs));

/**
 * Competition-wide referee activity:
 * - `activeCount`: how many currently active pools or piste-front ready DE bouts each official has
 *   across every event in the competition (so referees are never double-booked across events).
 * - `openLoad`: total unfinished assigned pools/bouts per official for load balancing.
 */
const inc = (map: Map<string, number>, id: string) => {
	if (id) map.set(id, (map.get(id) ?? 0) + 1);
};

function refereeActivity(
	state: State,
	workingRefs: WorkingReferee[]
): { activeCount: Map<string, number>; openLoad: Map<string, number> } {
	const activeCount = new Map<string, number>(workingRefs.map((r) => [r.id, 0]));
	const openLoad = new Map<string, number>(workingRefs.map((r) => [r.id, 0]));

	const directory = refereeDirectory(workingRefs);
	function countCrew(where: Where, active: boolean) {
		for (const member of [where, ...(where.assistants ?? [])]) {
			const id = directory.idOf(member);
			if (!id) continue;
			inc(openLoad, id);
			if (active) inc(activeCount, id);
		}
	}

	for (const ev of eventsIn(state)) {
		for (const stage of stages(state, ev)) {
			if (stage.kind === 'pools') {
				for (const pool of stage.drawn?.pools ?? []) {
					const open1 = pool.bouts.some(
						(bout) => (!pool.second || bout.piste === 1) && !bout.annulled && !bout.result
					);
					if (open1) countCrew(pool.where, true);
					if (pool.second) {
						const open2 = pool.bouts.some(
							(bout) => bout.piste === 2 && !bout.annulled && !bout.result
						);
						if (open2) countCrew(pool.second.where, true);
					}
				}
			} else if (stage.table) {
				const seenPiste = new Set<string>();
				for (const bout of tableauBouts(stage.table)) {
					if (bout.bye || bout.winner) continue;
					const key = pisteKey(bout.where.piste);
					const active = !!bout.top && !!bout.bottom && (!key || !seenPiste.has(key));
					if (active && key) seenPiste.add(key);
					countCrew(bout.where, active);
				}
			}
		}
	}

	return { activeCount, openLoad };
}

/** Set of referee official IDs currently active on an open pool or ready DE bout in any event. */
export function liveBusyReferees(state: State, refs: WorkingReferee[] = []): Set<string> {
	const { activeCount } = refereeActivity(state, refs);
	return new Set([...activeCount].filter(([, count]) => count > 0).map(([id]) => id));
}

/**
 * Picks one referee per section/quarter for the "Fill referees" action: prefers distinct referees
 * who are not currently busy in another event, have no club/nation conflict with the section's
 * ready bouts, and have the lightest open load across the competition.
 */
export function fillPodReferees(
	state: State,
	pods: Pod[],
	workingRefs: WorkingReferee[],
	table?: DrawnTableau,
	roster: WorkingReferee[] = workingRefs
): string[] {
	const crew = refereeDirectory(roster);
	const fields = table ? principalFields(table) : undefined;
	if (!workingRefs.length) return pods.map(() => '');
	const { activeCount, openLoad } = refereeActivity(state, workingRefs);
	const memberClubs = teamClubMap(state);
	const used = new Set<string>();

	return pods.map((pod) => {
		const unused = workingRefs.filter(
			(r) =>
				!used.has(r.id) &&
				pod.bouts.every((b) => {
					const field = fields?.get(b.place);
					if (field && (!b.top || !b.bottom)) return true;
					if (crew.conflicts(b.where, { official: r.id, referee: r.label })) return false;
					if (!field) return true;
					const nation = r.nation?.trim().toUpperCase();
					return !!nation && !field.pending && !field.nations.has(nation);
				})
		);
		if (!unused.length) return '';
		const ranked = unused.toSorted((a, b) => {
			const busyDiff =
				((activeCount.get(a.id) ?? 0) > 0 ? 1 : 0) - ((activeCount.get(b.id) ?? 0) > 0 ? 1 : 0);
			if (busyDiff !== 0) return busyDiff;
			const conflictDiff =
				(podHasConflict(a, pod, memberClubs) ? 1 : 0) -
				(podHasConflict(b, pod, memberClubs) ? 1 : 0);
			if (conflictDiff !== 0) return conflictDiff;
			return (openLoad.get(a.id) ?? 0) - (openLoad.get(b.id) ?? 0);
		});
		const chosen = ranked[0];
		if (!chosen) return '';
		used.add(chosen.id);
		openLoad.set(chosen.id, (openLoad.get(chosen.id) ?? 0) + 1);
		return chosen.id;
	});
}

/**
 * Most recently finished bout's referee on each piste in this tableau, using log timestamps.
 */
function lastRefereeByPiste(state: State, event: string, table: DrawnTableau): Map<string, string> {
	const latest = new Map<string, { atMs: number; official: string }>();
	for (const bout of tableauBouts(table)) {
		if (bout.bye || !bout.winner || !bout.where.piste.trim() || !bout.where.official) continue;
		const key = keyOf('de', event, table.id, bout.key);
		const atMs = Date.parse(state.get(key)?.[0]?.at ?? '') || 0;
		const pKey = pisteKey(bout.where.piste);
		const prev = latest.get(pKey);
		if (!prev || atMs >= prev.atMs) latest.set(pKey, { atMs, official: bout.where.official });
	}
	return new Map([...latest].map(([pKey, info]) => [pKey, info.official]));
}

/**
 * Live DE auto-assign step:
 * 1. Keeps section/quarter locality (active ready bouts already on a piste stay put).
 * 2. When a piste in the allowed pool is idle, dispatches:
 *    - first, any unassigned ready bout (within `config.through` stop-round),
 *    - otherwise, work-steals a queued ready bout from the most backed-up piste (one with >= 2
 *      ready bouts queued, always leaving that piste's first active bout untouched).
 * 3. Respects FIE rest (`config.restMinutes`, default 10): skips bouts where either fencer is
 *    still resting (unless `ignoreRestKeys` explicitly overrides them) and reports them in
 *    `resting`.
 * 4. When `config.autoRef` is enabled (default true), uses competition-wide referee availability
 *    to assign free non-conflicting referees onto active bouts (both newly dispatched and already
 *    pisted) and automatically swaps out referees who hit a mid-quarter club/nation conflict
 *    (reporting any unresolved conflicts in `conflicts`).
 */
export function autopilotStep(input: {
	state: State;
	event: string;
	table: DrawnTableau;
	venuePistes: string[];
	config: DispatchConfig;
	workingRefs?: WorkingReferee[];
	nowMs?: number;
	ignoreRestKeys?: Set<string>;
}): { writes: WhereWrite[]; resting: RestingNotice[]; conflicts: ConflictNotice[] } {
	const {
		state,
		event,
		table,
		venuePistes,
		config,
		workingRefs = [],
		nowMs = Date.now(),
		ignoreRestKeys = new Set()
	} = input;

	if (!config.active) return { writes: [], resting: [], conflicts: [] };

	const pool = config.pistes.length ? config.pistes : venuePistes;
	const stopThrough = config.through ?? 2;
	const restMinutes = Math.max(table.minimumRest ?? 0, config.restMinutes ?? 10);
	const autoRef = config.autoRef !== false;
	const stickyRef = config.stickyRef !== false;

	const allowedRefIds = config.referees !== undefined ? new Set(config.referees) : null;
	const eligibleRefs = allowedRefIds
		? workingRefs.filter((r) => allowedRefIds.has(r.id))
		: workingRefs;
	const crew = refereeDirectory(workingRefs);

	// Determine which rounds are eligible (main bracket rounds with size >= stopThrough, plus
	// repêchage/placement rounds when stopThrough <= 2 / all rounds enabled).
	const eligibleKeys = new Set<string>();
	for (const round of tableauRounds(table)) {
		if (round.section === 'main') {
			if (round.size >= stopThrough) {
				for (const bout of round.bouts) eligibleKeys.add(bout.key);
			}
		} else if (stopThrough <= 2) {
			for (const bout of round.bouts) eligibleKeys.add(bout.key);
		}
	}

	const restUntil = restUntilByFencer(state, event, restMinutes, nowMs);
	const eligibleReady = table.ready.filter((bout) => eligibleKeys.has(bout.key));
	const resting: RestingNotice[] = [];
	const restingBoutKeys = new Set<string>();

	for (const bout of eligibleReady) {
		if (!table.minimumRest && ignoreRestKeys.has(bout.key)) continue;
		const candidates = [bout.top?.fencer, bout.bottom?.fencer].filter((f) => !!f);
		let latestUntil = 0;
		let restingFencer: { id: string; name: string } | null = null;
		for (const fencer of candidates) {
			const until = restUntil.get(fencer.id) ?? 0;
			if (until > latestUntil) {
				latestUntil = until;
				restingFencer = { id: fencer.id, name: fencer.name };
			}
		}
		if (restingFencer && latestUntil > nowMs) {
			restingBoutKeys.add(bout.key);
			resting.push({
				boutKey: bout.key,
				place: bout.place,
				fencerId: restingFencer.id,
				fencerName: restingFencer.name,
				untilMs: latestUntil
			});
		}
	}

	// Competition-wide referee tracking & sticky-ref memory.
	const lastRef = lastRefereeByPiste(state, event, table);
	const { activeCount, openLoad } = refereeActivity(state, workingRefs);
	const memberClubs = teamClubMap(state, event);
	const isBusy = (id: string) => (activeCount.get(id) ?? 0) > 0;
	const takeRef = (id: string) => {
		activeCount.set(id, (activeCount.get(id) ?? 0) + 1);
		openLoad.set(id, (openLoad.get(id) ?? 0) + 1);
	};
	const releaseRef = (id: string) => {
		const cur = activeCount.get(id) ?? 0;
		if (cur > 0) activeCount.set(id, cur - 1);
	};

	const fields = principalFields(table);
	const fieldConflict = (ref: WorkingReferee, bout: DrawnBout) =>
		fields.get(bout.place)?.nations.get(ref.nation?.trim().toUpperCase() ?? '') ??
		conflictingFencer(ref, bout, memberClubs);
	const suitable = (ref: WorkingReferee, bout: DrawnBout) => {
		const field = fields.get(bout.place);
		if (field && (field.pending || !ref.nation?.trim())) return false;
		if (crew.conflicts(bout.where, { official: ref.id, referee: ref.label })) return false;
		return !fieldConflict(ref, bout);
	};
	const pickFreeRef = (piste: string, bout: DrawnBout, excludeId = ''): WorkingReferee | null => {
		if (!autoRef || !eligibleRefs.length) return null;
		if (stickyRef && piste.trim()) {
			const prevId = lastRef.get(pisteKey(piste));
			const prev =
				prevId && prevId !== excludeId ? eligibleRefs.find((r) => r.id === prevId) : undefined;
			if (prev && !isBusy(prev.id) && suitable(prev, bout)) return prev;
		}
		const free = eligibleRefs
			.filter((r) => r.id !== excludeId && !isBusy(r.id) && suitable(r, bout))
			.toSorted((a, b) => (openLoad.get(a.id) ?? 0) - (openLoad.get(b.id) ?? 0));
		return free[0] ?? null;
	};

	const writes: WhereWrite[] = [];
	const conflicts: ConflictNotice[] = [];
	const touched = new Set<string>();

	// Group ready bouts by currently assigned piste.
	const byPiste = new Map<string, DrawnBout[]>();
	for (const bout of eligibleReady) {
		const p = bout.where.piste.trim();
		if (!p) continue;
		const key = pisteKey(p);
		const list = byPiste.get(key) ?? [];
		list.push(bout);
		byPiste.set(key, list);
	}

	// Pass 1: dispatch unassigned or work-stolen ready bouts onto idle pistes.
	const busyPistes = liveBusyPistes(state);
	const idlePistes = pool.filter((piste) => !busyPistes.has(pisteKey(piste)));

	if (idlePistes.length) {
		const unassigned = eligibleReady.filter(
			(bout) => !bout.where.piste.trim() && !restingBoutKeys.has(bout.key)
		);
		const stealable: DrawnBout[] = [];
		const backedUp = [...byPiste.values()]
			.filter((list) => list.length >= 2)
			.toSorted((a, b) => b.length - a.length);
		for (const list of backedUp) {
			for (const bout of list.slice(1)) {
				if (!restingBoutKeys.has(bout.key)) stealable.push(bout);
			}
		}

		const queue = [...unassigned, ...stealable];
		for (const piste of idlePistes) {
			const bout = queue.find((candidate) => {
				if (touched.has(candidate.key)) return false;
				// A queued bout becomes active when it moves to a free piste.
				if (!candidate.where.piste.trim()) return true;
				return !candidate.where.assistants?.some((a) => isBusy(crew.idOf(a) ?? ''));
			});
			if (!bout) break;
			touched.add(bout.key);
			if (bout.where.piste.trim()) {
				for (const assistant of bout.where.assistants ?? []) {
					const id = crew.idOf(assistant);
					if (id) inc(activeCount, id);
				}
			}

			let referee = bout.where.referee;
			let official = bout.where.official;
			if (autoRef && eligibleRefs.length) {
				const currentRef = crew.resolve(bout.where);
				const conflict = currentRef ? fieldConflict(currentRef, bout) : null;
				if (!referee) {
					const picked = pickFreeRef(piste, bout);
					if (picked) {
						referee = picked.label;
						official = picked.id;
						takeRef(picked.id);
					}
				} else if (currentRef && conflict) {
					const picked = pickFreeRef(piste, bout, currentRef.id);
					if (picked) {
						referee = picked.label;
						official = picked.id;
						takeRef(picked.id);
					} else {
						conflicts.push({
							boutKey: bout.key,
							place: bout.place,
							refereeName: currentRef.label,
							fencerName: conflict.name,
							piste
						});
					}
				} else if (stickyRef && !samePiste(bout.where.piste, piste)) {
					const prevId = lastRef.get(pisteKey(piste));
					const prev = prevId ? eligibleRefs.find((r) => r.id === prevId) : undefined;
					if (prev && !isBusy(prev.id) && suitable(prev, bout)) {
						referee = prev.label;
						official = prev.id;
						takeRef(prev.id);
					}
				}
			}

			const next = onPiste(bout.where, piste, referee, official);
			if (!sameWhere(bout.where, next)) writes.push({ place: bout.place, where: next });
		}
	}

	// Pass 2: already-pisted active ready bouts: assign free referees where missing and
	// auto-swap out any referee who hits a mid-quarter club/nation conflict.
	if (autoRef && eligibleRefs.length) {
		for (const list of byPiste.values()) {
			const activeBout = list.find((b) => !touched.has(b.key) && !restingBoutKeys.has(b.key));
			if (!activeBout) continue;
			const piste = activeBout.where.piste.trim();
			const currentRef = crew.resolve(activeBout.where);
			if (!activeBout.where.referee.trim()) {
				const picked = pickFreeRef(piste, activeBout);
				if (picked) {
					takeRef(picked.id);
					writes.push({
						place: activeBout.place,
						where: { ...activeBout.where, referee: picked.label, official: picked.id }
					});
				}
			} else if (currentRef) {
				const conflict = fieldConflict(currentRef, activeBout);
				if (conflict) {
					const replacement = pickFreeRef(piste, activeBout, currentRef.id);
					if (replacement) {
						releaseRef(currentRef.id);
						takeRef(replacement.id);
						writes.push({
							place: activeBout.place,
							where: { ...activeBout.where, referee: replacement.label, official: replacement.id }
						});
					} else {
						conflicts.push({
							boutKey: activeBout.key,
							place: activeBout.place,
							refereeName: currentRef.label,
							fencerName: conflict.name,
							piste
						});
					}
				}
			}
		}
	}

	return { writes, resting, conflicts };
}
