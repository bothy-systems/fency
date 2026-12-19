// Advance piste and start-time scheduling for pools and direct elimination brackets (T256 -> Final),
// plus competition-wide timetable projection derived directly from existing `where` entries.
// Pure functions over State, DrawnPools and DrawnTableau: deterministic, conflict-free across
// pistes, with a configurable gap between direct elimination rounds.
import {
	stages,
	tableauBouts,
	tableauRounds,
	type DrawnPools,
	type DrawnTableau,
	type Where
} from './competition.ts';
import {
	fullDate,
	isTeamCompetition,
	isTeamFormat,
	type CompetitionFormat,
	type CompetitionParticipants
} from './events.ts';
import { distinctPistes } from './pistes.ts';
import type { State } from './kept.ts';
import type { DrawnBout, WhereWrite } from './pods.ts';
import { at, sure } from './sure.ts';

/** Parses a 24-hour clock string ("09:30") into minutes from midnight, or null if invalid. */
export function parseClock(text: string): number | null {
	const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text);
	if (!match) return null;
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
	return hours * 60 + minutes;
}

/** Formats minutes from midnight into "HH:MM" (wrapping cleanly past 24:00 if needed). */
export function formatClock(totalMinutes: number): string {
	const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
	const hours = Math.floor(normalized / 60);
	const minutes = normalized % 60;
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Saved slot lengths survive a change of scheduling defaults. */
export function slotMinutes(where: Where, fallback: number) {
	return where.durationMinutes || fallback;
}

/** Wall-clock planning estimates include changeovers, not just fencing time. */
export function defaultBoutMinutes(weapon?: string, format?: CompetitionFormat | null): number {
	const isSabre = weapon === 'sabre';
	if (format === 'bucs_3w' || format === 'winton_6w') return 90;
	if (format === 'best_of_9') return isSabre ? 45 : 60;
	if (format === 'relay') return isSabre ? 60 : 75;
	return isSabre ? 20 : 25;
}

/**
 * Default pool wave length in minutes given the largest pool size, weapon, and format.
 */
export function defaultPoolWaveMinutes(
	maxPoolSize: number,
	weapon?: string,
	format?: CompetitionFormat | null
): number {
	if (isTeamFormat(format)) return maxPoolSize >= 4 ? 180 : 120;
	// Beyond the standard pool sizes, budget at the seven-person pace (21 bouts).
	// Round up to five minutes so larger pools don't get the same slot as a seven.
	if (maxPoolSize > 7) {
		const bouts = (maxPoolSize * (maxPoolSize - 1)) / 2;
		const seven = weapon === 'sabre' ? 75 : 90;
		return 5 * Math.ceil((bouts * seven) / (21 * 5));
	}
	const base = maxPoolSize >= 7 ? 90 : maxPoolSize >= 6 ? 75 : 60;
	return weapon === 'sabre' ? Math.max(45, base - 15) : base;
}

// A general-purpose calendar must represent overnight slots correctly. For FIE
// events the organiser must also check o.33.1 (midnight and daily participation).
function scheduledStart(minutes: number, date?: string) {
	const time = formatClock(minutes);
	if (!date) return { time };
	const day = Date.parse(date);
	if (minutes < 1440 || !Number.isFinite(day)) return { time, date };
	const next = new Date(day + Math.floor(minutes / 1440) * 86400000);
	return { time, date: next.toISOString().slice(0, 10) };
}

export type PoolScheduleOptions = {
	/** First wave start time ("HH:MM"), e.g. "09:00". */
	startTime: string;
	/** Minutes between pool waves on the same piste (default 90 min for 6/7-fencer pools). */
	waveMinutes?: number;
	/** Optional number of flights/waves (caps concurrent pistes used per wave so pools spread evenly). */
	flights?: number;
	/** Optional ISO date ("YYYY-MM-DD") written to FIE XML Date attribute. */
	date?: string;
};

/**
 * Assigns pistes and wave start times to every pool in advance, preserving any existing referees.
 * Two-piste wheelchair pools receive two distinct pistes in the same wave.
 * This reserves a wave only. Check o.71.2 rest between pool bouts on the piste.
 */
export function schedulePools(
	drawn: DrawnPools,
	pistes: string[],
	options: PoolScheduleOptions
): WhereWrite[] {
	const startMin = parseClock(options.startTime);
	const allPistes = distinctPistes(pistes);
	if (startMin === null || !allPistes.length || !drawn.pools.length) return [];

	const waveMinutes = Math.max(15, Math.round(options.waveMinutes ?? 90));
	const date = options.date?.trim() || undefined;
	const hasTwoPiste = drawn.pools.some((p) => Boolean(p.second));
	const minPistes = hasTwoPiste ? 2 : 1;
	if (allPistes.length < minPistes) return [];
	const flights = options.flights && options.flights >= 1 ? Math.floor(options.flights) : undefined;
	const pistesPerFlight = flights
		? Math.max(minPistes, Math.ceil(drawn.pools.length / flights) * (hasTwoPiste ? 2 : 1))
		: allPistes.length;
	const usable = allPistes.slice(0, Math.min(allPistes.length, pistesPerFlight));

	const freeAt = usable.map(() => startMin);
	const writes: WhereWrite[] = [];

	const takeEarliest = (excludeIndex = -1) => {
		let best = -1;
		for (let i = 0; i < freeAt.length; i++) {
			if (i === excludeIndex) continue;
			if (best < 0 || at(freeAt, i) < at(freeAt, best)) best = i;
		}
		return best;
	};

	for (const pool of drawn.pools) {
		const p1 = takeEarliest();
		if (p1 < 0) break;
		if (pool.second) {
			const p2 = takeEarliest(p1);
			const waveStart = Math.max(at(freeAt, p1), at(freeAt, p2));
			const start = scheduledStart(waveStart, date);
			freeAt[p1] = waveStart + waveMinutes;
			freeAt[p2] = waveStart + waveMinutes;
			writes.push(
				{
					place: pool.place,
					where: { ...pool.where, piste: at(usable, p1), ...start, durationMinutes: waveMinutes }
				},
				{
					place: pool.second.place,
					where: {
						...pool.second.where,
						piste: at(usable, p2),
						...start,
						durationMinutes: waveMinutes
					}
				}
			);
		} else {
			const waveStart = at(freeAt, p1);
			const start = scheduledStart(waveStart, date);
			freeAt[p1] = waveStart + waveMinutes;
			writes.push({
				place: pool.place,
				where: { ...pool.where, piste: at(usable, p1), ...start, durationMinutes: waveMinutes }
			});
		}
	}
	return writes;
}

/** Earliest next start in local minutes relative to the proposed day (o.80.3).
 * Use the same score log clock as live dispatch, rounded up to a whole minute.
 * Older scores without a timestamp use the scheduled slot. Byes and walkovers
 * do not start a rest interval. Undated plans use a single local clock.
 */
export function earliestAfterFeeder(
	feeder: DrawnBout,
	where: Where,
	duration: number,
	rest: number,
	day?: string
): number | null {
	if (feeder.bye || (feeder.winner && !feeder.hits)) return null;
	const offset = (date?: string) => {
		if (!day || !date) return 0;
		const delta = (Date.parse(date) - Date.parse(day)) / 60000;
		return Number.isFinite(delta) ? delta : 0;
	};
	if (feeder.winner && feeder.scoredAt) {
		const ms = Date.parse(feeder.scoredAt);
		if (Number.isFinite(ms)) {
			const end = new Date((Math.ceil(ms / 60000) + rest) * 60000);
			const date = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
			const clock = end.getHours() * 60 + end.getMinutes();
			if (day) return offset(new Date(date).toISOString().slice(0, 10)) + clock;
			const scored = new Date(ms);
			return scored.getHours() * 60 + scored.getMinutes() + Math.ceil((ms % 60000) / 60000) + rest;
		}
	}
	const start = parseClock(where.time ?? '');
	return start === null ? null : offset(where.date) + start + slotMinutes(where, duration) + rest;
}

export type TableauScheduleOptions = {
	/** Start time ("HH:MM") of the opening DE round, e.g. "11:30". */
	startTime: string;
	/** Scheduled slot length per DE bout in minutes (default 20 min for 15-hit DE). */
	boutMinutes?: number;
	/** Minimum rest gap in minutes between a fencer's feeder bout end and next bout start (FIE default 10). */
	restMinutes?: number;
	/** Optional stop-round size (e.g. 8 stops after QF, omitting SF/Final; default 2 = whole bracket). */
	through?: number;
	/** Optional ISO date ("YYYY-MM-DD") written to FIE XML Date attribute. */
	date?: string;
};

// Empty placement byes may be omitted, so use the original bracket slot.
const bracketIndex = (bout: DrawnBout) => Number(bout.key.split('/').at(-1));

/** The planner and the preview must agree on which finishes start the rest
 * clock (o.80.3). Follow known entrants through reseeding and byes. While
 * entrants are unknown reserve the whole source wave for a reseeded draw. */
export function scheduleBouts(table: DrawnTableau) {
	const rounds = tableauRounds(table);
	const medal = table.final.length ? table.final : table.tables;
	const previous = new Map<string, DrawnBout>();
	const result: { bout: DrawnBout; feeders: DrawnBout[]; policySize: number }[] = [];
	let rep: DrawnBout[] = [];
	for (const round of rounds) {
		const { section, size, placement, policySize } = round;
		let source: DrawnBout[] = [];
		let reseed = false;
		if (placement) {
			// A branch starts with losers from the medal bracket. Descendants
			// take either winners or losers from the enclosing placement range.
			source =
				rounds.find(
					(r) =>
						r.placement &&
						r.size === 2 * size &&
						r.placement.from <= placement.from &&
						r.placement.to >= placement.to
				)?.bouts ??
				medal.find((r) => r.size === policySize)?.bouts ??
				[];
		} else if (section === 'repechage') {
			const merge = rep.length > 0 && rep.length * 2 === size;
			const direct = table.tables.find((r) => r.size === (merge ? size : size * 2))?.bouts ?? [];
			source = merge ? [...direct, ...rep] : rep.length ? rep : direct;
			reseed = merge;
			rep = round.bouts;
		} else if (section === 'final' && size === table.final[0]?.size) {
			source = [...(table.tables.at(-1)?.bouts ?? []), ...rep];
			reseed = true;
		} else {
			source =
				(section === 'final' ? table.final : table.tables).find((r) => r.size === size * 2)
					?.bouts ?? [];
		}
		const indexed = new Map(source.map((b) => [bracketIndex(b), b]));
		for (const bout of round.bouts) {
			if (bout.bye) continue;
			const n = bracketIndex(bout) * 2;
			const feeders =
				bout.top && bout.bottom
					? [previous.get(bout.top.fencer.id), previous.get(bout.bottom.fencer.id)]
					: reseed
						? source
						: [indexed.get(n - 1), indexed.get(n)];
			result.push({
				bout,
				policySize,
				feeders: feeders.filter((b): b is DrawnBout => !!b && !b.bye)
			});
			if (bout.winner && bout.hits)
				for (const side of [bout.top, bout.bottom]) if (side) previous.set(side.fencer.id, bout);
		}
	}
	return result;
}

/**
 * Generates a complete advance piste + start-time schedule for an incomplete or complete DE
 * bracket (T256, T128, T64, ... Final, plus 3rd-place bout if configured).
 *
 * Guarantees:
 * - Zero piste overlaps (each piste runs one bout at a time in non-overlapping `boutMinutes` slots).
 * - Every round-(N) bout starts at least `restMinutes` after BOTH of its round-(N-1) feeder bouts finish.
 * - Prefers keeping a bout on one of its feeders' pistes when equally free (minimizing fencer walks).
 * - Preserves any already-assigned referees on every bout.
 */
export function scheduleTableau(
	table: DrawnTableau,
	pistes: string[],
	options: TableauScheduleOptions
): WhereWrite[] {
	const startMin = parseClock(options.startTime);
	const usable = distinctPistes(pistes);
	if (startMin === null || !usable.length) return [];

	const boutMinutes = Math.max(5, Math.round(options.boutMinutes ?? 20));
	// FIE Organisation Rules (August 2026), o.80.3. Allow ten minutes from the later
	// feeder finish by default. Local formats can explicitly override the interval.
	const restMinutes = Math.max(table.minimumRest ?? 0, Math.round(options.restMinutes ?? 10));
	const through = options.through ?? 2;
	const date = options.date?.trim() || undefined;

	const freeAt = new Map<string, number>(usable.map((p) => [p, startMin]));
	const readyAt = new Map<string, number>();
	const boutPiste = new Map<string, string>();
	const writes: WhereWrite[] = [];

	const assignBout = (place: string, key: string, existing: Where, feederKeys: string[]) => {
		let earliest = startMin;
		const preferredPistes = new Set<string>();
		for (const fk of feederKeys) {
			earliest = Math.max(earliest, readyAt.get(fk) ?? startMin);
			const fp = boutPiste.get(fk);
			if (fp) preferredPistes.add(fp);
		}
		// Pick the piste that can start this bout earliest; break ties by feeder-piste locality then order.
		let chosen = at(usable, 0);
		let chosenStart = Math.max(earliest, sure(freeAt.get(chosen)));
		for (const p of usable.slice(1)) {
			const candidateStart = Math.max(earliest, sure(freeAt.get(p)));
			if (
				candidateStart < chosenStart ||
				(candidateStart === chosenStart && preferredPistes.has(p) && !preferredPistes.has(chosen))
			) {
				chosen = p;
				chosenStart = candidateStart;
			}
		}
		const end = chosenStart + boutMinutes;
		freeAt.set(chosen, end);
		readyAt.set(key, end + restMinutes);
		boutPiste.set(key, chosen);
		const next: Where = {
			...existing,
			piste: chosen,
			durationMinutes: boutMinutes,
			restMinutes,
			...scheduledStart(chosenStart, date)
		};
		writes.push({ place, where: next });
	};

	// FIE o.80.1–2. Visit bouts in tableau order. This planner does not reserve
	// dedicated quarter or eighth sections on parallel pistes.
	for (const { bout, feeders, policySize } of scheduleBouts(table)) {
		if (bout.winner) {
			const ready = earliestAfterFeeder(bout, bout.where, boutMinutes, restMinutes, date);
			if (ready !== null) readyAt.set(bout.key, ready);
		} else if (policySize >= through)
			assignBout(
				bout.place,
				bout.key,
				bout.where,
				feeders.map((b) => b.key)
			);
	}

	return writes;
}

export type TimetableCompetition = {
	id: string;
	name: string;
	weapon?: string;
	participants?: CompetitionParticipants | null;
	format?: CompetitionFormat | null;
	date?: string;
	address?: string;
};

export type TimetableEntry = {
	/** Internal assignment details for the desk. Omitted from public timetables. */
	participantNames?: string[];
	assignment?: {
		/** Event-local roster IDs and dependency information, never sent to public timetables. */
		participants?: string[];
		stage?: number;
		feeders?: string[];
		minimumRest?: number;
		lane?: number;
		/** Desk-only progress. Log entries record score entry, not physical touch times. */
		progress?: { total: number; remaining: number; recorded: string[] };
		incompleteSchedule?: boolean;
		scoredAt?: string;
		walkover?: boolean;
		where: Where;
		minutes: number;
		ordinal: number;
		pool?: number;
		bout?: string;
		waiting?: boolean;
	};
	date: string;
	time: string;
	piste: string;
	eventId: string;
	eventName: string;
	eventAddress?: string;
	kind: 'pool' | 'de';
	label: string;
	detail: string;
	referee: string;
	done: boolean;
};

const timeKey = (t: string) => parseClock(t) ?? 9999;

/**
 * Pure competition-wide timetable projection derived directly from `where` entries on drawn pools
 * and DE bouts across all events. Only includes entries with a scheduled `time` (or `piste` when
 * `includeUnscheduled` is true), sorted chronologically by date, clock time, and piste.
 */
export function buildTimetable(
	state: State,
	events: TimetableCompetition[],
	options: {
		defaultDate?: string;
		includeUnscheduled?: boolean;
		includeHeld?: boolean;
		includeAssignments?: boolean;
		/** Private lookup in the organizer only. */
		includeParticipants?: boolean;
	} = {}
): TimetableEntry[] {
	const entries: TimetableEntry[] = [];
	const fallbackDate = options.defaultDate?.trim() ?? '';

	for (const ev of events) {
		const evDate = ev.date?.trim() || fallbackDate;
		const evStages = stages(state, ev.id);
		const poolCount = evStages.filter((s) => s.kind === 'pools').length;

		for (const stage of evStages) {
			if (stage.kind === 'pools' && stage.drawn) {
				const minutes = defaultPoolWaveMinutes(
					Math.max(1, ...stage.drawn.pools.map((pool) => pool.fencers.length)),
					ev.weapon,
					ev.format
				);
				const incompleteSchedule =
					options.includeAssignments &&
					stage.drawn.pools.some((pool) =>
						pool.bouts.some(
							(b) =>
								!b.annulled &&
								!b.result &&
								!(b.piste === 2 ? pool.second?.where : pool.where)?.time?.trim()
						)
					);
				const roundPrefix = poolCount > 1 ? `R${stage.ordinal} ` : '';
				stage.drawn.pools.forEach((pool, index) => {
					const slots = pool.second
						? [
								{ where: pool.where, suffix: ' (P1)' },
								{ where: pool.second.where, suffix: ' (P2)' }
							]
						: [{ where: pool.where, suffix: '' }];
					const active = pool.bouts.filter((b) => !b.annulled).length;
					const done = active > 0 && pool.scored.length === active;
					for (const [indexInPool, slot] of slots.entries()) {
						const lane = pool.bouts.filter(
							(b) => !b.annulled && (!pool.second || b.piste === indexInPool + 1)
						);
						const remaining = lane.filter((b) => !b.result);
						const time = slot.where.time?.trim() ?? '';
						const piste = slot.where.piste.trim();
						if (!time && !(options.includeUnscheduled && piste)) continue;
						entries.push({
							date: slot.where.date?.trim() || evDate,
							time,
							piste,
							eventId: ev.id,
							eventName: ev.name,
							...(ev.address ? { eventAddress: ev.address } : {}),
							kind: 'pool',
							...(options.includeParticipants
								? { participantNames: pool.fencers.map((f) => f.name) }
								: {}),
							...(options.includeAssignments
								? {
										assignment: {
											where: slot.where,
											stage: stage.stage,
											lane: indexInPool + 1,
											incompleteSchedule,
											progress: {
												total: lane.length,
												remaining: remaining.length,
												recorded: lane.flatMap((b) => {
													const stamp = b.result && state.get(b.key)?.[0]?.at;
													return stamp ? [stamp] : [];
												})
											},
											participants: [...new Set(remaining.flatMap((b) => [b.right.id, b.left.id]))],
											minutes: slotMinutes(slot.where, minutes),
											ordinal: stage.ordinal,
											pool: index + 1
										}
									}
								: {}),
							label: `${roundPrefix}Pool ${index + 1}${slot.suffix}`,
							detail: `${pool.fencers.length} ${isTeamCompetition(ev) ? 'teams' : 'fencers'}`,
							referee: slot.where.referee.trim(),
							// The desk can free one piste while the other half of a split pool continues.
							done: options.includeAssignments ? !remaining.length : done
						});
					}
				});
			} else if (stage.kind === 'de' && stage.table && (!stage.table.held || options.includeHeld)) {
				const sources = options.includeAssignments
					? new Map(
							scheduleBouts(stage.table).map(({ bout, feeders }) => [
								bout.key,
								feeders.map((b) => b.key)
							])
						)
					: undefined;
				const bouts = tableauBouts(stage.table);
				const incompleteSchedule =
					options.includeAssignments &&
					bouts.some((b) => !b.bye && !b.winner && !b.where.time?.trim());
				for (const bout of bouts) {
					if (bout.bye) continue;
					const time = bout.where.time?.trim() ?? '';
					const piste = bout.where.piste.trim();
					if (!time && !(options.includeUnscheduled && piste)) continue;
					const pairing =
						bout.top && bout.bottom
							? `${bout.top.fencer.name} vs ${bout.bottom.fencer.name}`
							: bout.top?.fencer.name || bout.bottom?.fencer.name || 'TBD';
					entries.push({
						date: bout.where.date?.trim() || evDate,
						time,
						piste,
						eventId: ev.id,
						eventName: ev.name,
						...(ev.address ? { eventAddress: ev.address } : {}),
						kind: 'de',
						...(options.includeParticipants
							? {
									participantNames: [bout.top, bout.bottom].flatMap((side) =>
										side ? [side.fencer.name] : []
									)
								}
							: {}),
						...(options.includeAssignments
							? {
									assignment: {
										where: bout.where,
										stage: stage.stage,
										participants: [bout.top, bout.bottom].flatMap((side) =>
											side ? [side.fencer.id] : []
										),
										feeders: sources?.get(bout.key),
										incompleteSchedule,
										scoredAt: bout.scoredAt,
										walkover: !!bout.winner && !bout.hits,
										minimumRest: Math.max(
											stage.table.minimumRest ?? 0,
											bout.where.restMinutes ?? 0
										),
										minutes: slotMinutes(bout.where, defaultBoutMinutes(ev.weapon, ev.format)),
										ordinal: stage.ordinal,
										bout: bout.key,
										waiting: !bout.top || !bout.bottom
									}
								}
							: {}),
						label: bout.name,
						detail: pairing,
						referee: bout.where.referee.trim(),
						done: Boolean(bout.winner)
					});
				}
			}
		}
	}

	return entries.toSorted(
		(a, b) =>
			a.date.localeCompare(b.date) ||
			timeKey(a.time) - timeKey(b.time) ||
			a.piste.localeCompare(b.piste, undefined, { numeric: true }) ||
			a.eventName.localeCompare(b.eventName) ||
			a.label.localeCompare(b.label, undefined, { numeric: true })
	);
}

export type CallRoomSide = {
	id: string;
	seed: number;
	name: string;
	club: string;
	nation: string;
	reported: boolean;
};

export type CallRoomEntry = {
	boutKey: string;
	place: string;
	roundSize: number;
	roundName: string;
	piste: string;
	boutTime: string;
	callTime: string;
	callDate?: string;
	top: CallRoomSide;
	bottom: CallRoomSide;
	video: boolean;
	ready: boolean;
};

/**
 * Pure Call Room queue projection for a drawn tableau: lists all unfenced, non-bye bouts with
 * both fencers known in rounds at or below `callRoomFrom`, with computed report-by clock time
 * (`boutTime - callRoomMinutes`), video-review marker (`size <= videoFrom`), and check-in status.
 */
export function callRoomQueue(
	table: DrawnTableau,
	options: { callRoomFrom?: number; callRoomMinutes?: number; videoFrom?: number } = {}
): CallRoomEntry[] {
	const callRoomFrom = options.callRoomFrom ?? Infinity;
	const callRoomMinutes = Math.max(0, Math.round(options.callRoomMinutes ?? 20));
	const videoFrom = options.videoFrom ?? 0;
	const entries: CallRoomEntry[] = [];

	for (const round of tableauRounds(table)) {
		if (round.policySize > callRoomFrom) continue;
		for (const bout of round.bouts) {
			if (bout.bye || bout.winner || !bout.top || !bout.bottom) continue;
			const boutTime = bout.where.time?.trim() ?? '';
			const parsed = boutTime ? parseClock(boutTime) : null;
			const date = fullDate(bout.where.date?.trim() ?? '');
			const report = parsed === null ? null : parsed - callRoomMinutes;
			const callTime = report === null ? '' : formatClock(report);
			const callDate =
				date && report !== null
					? new Date(Date.parse(date) + report * 60000).toISOString().slice(0, 10)
					: undefined;
			const reported = bout.where.reported ?? [false, false];
			entries.push({
				boutKey: bout.key,
				place: bout.place,
				roundSize: round.policySize,
				roundName: round.name,
				piste: bout.where.piste.trim(),
				boutTime,
				callTime,
				callDate,
				top: {
					id: bout.top.fencer.id,
					seed: bout.top.seed,
					name: bout.top.fencer.name,
					club: bout.top.fencer.club,
					nation: bout.top.fencer.nation,
					reported: Boolean(reported[0])
				},
				bottom: {
					id: bout.bottom.fencer.id,
					seed: bout.bottom.seed,
					name: bout.bottom.fencer.name,
					club: bout.bottom.fencer.club,
					nation: bout.bottom.fencer.nation,
					reported: Boolean(reported[1])
				},
				video: videoFrom > 0 && round.policySize <= videoFrom,
				ready: Boolean(reported[0] && reported[1])
			});
		}
	}

	return entries.toSorted(
		(a, b) =>
			(a.callDate ?? '9999-12-31').localeCompare(b.callDate ?? '9999-12-31') ||
			timeKey(a.callTime) - timeKey(b.callTime) ||
			b.roundSize - a.roundSize ||
			a.piste.localeCompare(b.piste, undefined, { numeric: true }) ||
			a.boutKey.localeCompare(b.boutKey, undefined, { numeric: true })
	);
}
