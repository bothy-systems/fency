// Pure browser/Node OpenPiste Level 3 + Level 2 live MQTT-over-WebSockets feed engine.
// Connects directly to any OPP2/OPP3 WebSocket broker (Fency Desktop :9001, Mosquitto :9001,
// or a §20 federation cloud broker) with zero REST calls, reconstructs Level 3 tournament state,
// and dynamically subscribes to Level 2 piste telemetry for running matches (§4.3, §18-§20).
import type { LivePiste, LiveSide, LiveTeam } from '@fency/piste/live';
import {
	Level3Store,
	isValidCalendarDate,
	isValidTopicSegment,
	type CloudBridgePrefix,
	type Level3Athlete,
	type Level3CompetitionView,
	type Level3MatchPayload,
	type Level3TournamentView
} from './level3.ts';
import {
	MqttWsClient,
	type MqttWsClientOptions,
	type MqttWsState,
	type WebSocketLike
} from './mqtt-ws.ts';
import {
	OPP2_PROTOCOL,
	formatOpp2Time,
	hasScore,
	isSnapshot,
	type SnapshotTimes,
	pCardDisplay,
	iocNation,
	parseAnyLevel2Topic,
	timestampMs,
	type Opp2ClockPayload,
	type Opp2FencerIdentity,
	type Opp2LightsPayload,
	type Opp2ScorePayload,
	type Opp2ScoreSide,
	type Opp2Uw2fPayload
} from './level2.ts';

const decoder = new TextDecoder();

const MAX_SUBSCRIBED_PISTES = 64;
const MAX_PISTE_STATES = 128;
const CLOCK_STALE_MS = 10_000;
const COUNTRY_CODE_RE = /^[A-Z]{3}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const asNumber = (value: unknown, fallback = 0) =>
	typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const asBool = (value: unknown, fallback = false) =>
	typeof value === 'boolean' ? value : fallback;

const monotonicNow = (): number =>
	typeof performance !== 'undefined' && typeof performance.now === 'function'
		? performance.now()
		: Date.now();

/** Parse a safe `http:` or `https:` URL (blocks `javascript:`, `data:`, etc.). */
export function sanitizeHttpUrl(raw: string | null | undefined): string | null {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
		return null;
	} catch {
		return null;
	}
}

/** Validate a WebSocket MQTT broker URL (`ws://` or `wss://`), rejecting embedded credentials. */
export function isValidWsBrokerUrl(raw: string | null | undefined): boolean {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) return false;
	try {
		const parsed = new URL(trimmed);
		if (parsed.username || parsed.password) return false;
		return (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') && Boolean(parsed.hostname);
	} catch {
		return false;
	}
}

/** Strip query string and hash from a WebSocket broker URL before persisting to storage. */
export function stripBrokerUrlQuery(raw: string): string {
	try {
		const parsed = new URL(raw.trim());
		parsed.search = '';
		parsed.hash = '';
		parsed.username = '';
		parsed.password = '';
		return parsed.href.replace(/\/$/, '');
	} catch {
		return '';
	}
}

export type ParsedPrefix = {
	root: string;
	tournamentId: string;
	cloud?: CloudBridgePrefix;
};

/**
 * Strictly parse a user-supplied tournament or §20 cloud prefix into an MQTT root:
 * - Local: `{tid}` or `openpiste/{tid}` (2 segments)
 * - Cloud (§20): `{CCC}/{YYYY}/{MM}/{DD}/{tid}` or `openpiste/{CCC}/{YYYY}/{MM}/{DD}/{tid}` (6 segments)
 * Returns `null` if malformed (wildcards, whitespace, `_provision`, invalid date/country, wrong depth).
 */
export function parsePrefixInput(raw: string | null | undefined): ParsedPrefix | null {
	const cleaned = (raw ?? '')
		.trim()
		.replace(/^\/+|\/+$/g, '')
		.replace(/\/#$/, '');
	if (!cleaned) return null;
	const parts = cleaned.split('/');
	const stripped = parts[0] === 'openpiste' ? parts.slice(1) : parts;
	if (stripped.length === 1) {
		const tid = stripped[0] ?? '';
		if (!isValidTopicSegment(tid) || tid === '_provision' || tid === 'openpiste') return null;
		return { root: `openpiste/${tid}`, tournamentId: tid };
	}
	if (stripped.length === 5) {
		const [rawCountry, year, month, day, tid] = stripped;
		const country = (rawCountry ?? '').toUpperCase();
		if (
			!COUNTRY_CODE_RE.test(country) ||
			!year ||
			!month ||
			!day ||
			!isValidCalendarDate(year, month, day) ||
			!tid ||
			!isValidTopicSegment(tid) ||
			tid === '_provision'
		) {
			return null;
		}
		return {
			root: `openpiste/${country}/${year}/${month}/${day}/${tid}`,
			tournamentId: tid,
			cloud: { country, startDate: `${year}-${month}-${day}`, tournamentId: tid }
		};
	}
	return null;
}

/** Normalize a Level 3 / cloud prefix into a clean topic root, or `""` if invalid/empty. */
export function normalizePrefix(raw: string | null | undefined): string {
	return parsePrefixInput(raw)?.root ?? '';
}

export function isValidPisteId(piste: string | null | undefined): piste is string {
	if (!piste) return false;
	return isValidTopicSegment(piste) && piste !== '_provision';
}

export type Level2FencerSnapshot = {
	left?: Opp2FencerIdentity;
	right?: Opp2FencerIdentity;
	leftTeam?: string;
	rightTeam?: string;
	referee?: { id?: string; name?: string; nation?: string };
};

export type Level2PisteMatchMeta = {
	competition?: string;
	phaseType?: string;
	phase?: string;
	poule?: string;
	slotLabel?: string;
	match?: number;
	target?: number;
	round?: number;
	/** Number of periods/rounds in the bout (§16 `periods`, falling back to `total_rounds`). */
	periods?: number;
	totalRounds?: number;
	weapon?: 'F' | 'E' | 'S';
	type?: 'I' | 'T';
};

export type Level2PisteRecordMeta = {
	competition?: string;
	label?: string;
	referee?: { id?: string; name?: string; nation?: string };
};

export type Level2PisteLive = {
	piste: string;
	online: boolean;
	connectionExplicitOffline?: boolean;
	state: 'F' | 'H' | 'P' | 'E' | 'W';
	weapon?: 'F' | 'E' | 'S';
	score?: Opp2ScorePayload;
	/** Wall clocks are comparable only within one publisher on this piste. */
	snapshotUtc?: Partial<Record<'apparatus' | 'software', SnapshotTimes>>;
	clock?: Opp2ClockPayload;
	clockReceivedAt?: number;
	/** True when a retained or cloud-bridged running clock was clamped because its timestamp was stale (§31.7). */
	clockStale?: boolean;
	lights?: Opp2LightsPayload;
	uw2f?: Opp2Uw2fPayload;
	/** Retained `apparatus/fencers` (authoritative physical left/right sides on the box). */
	apparatusFencers?: Level2FencerSnapshot;
	/** `software/fencers` assignment from CMS. */
	fencers?: Level2FencerSnapshot;
	match?: Level2PisteMatchMeta;
	/** Retained `software/record` slot context (§17). */
	record?: Level2PisteRecordMeta;
	updatedAt: number;
};

export type JoinedLiveMatch = {
	match: Level3MatchPayload;
	piste: LivePiste;
	live: boolean;
	refereeName: string | null;
	competitionId: string;
	competitionTitle: string;
	phaseTitle: string;
	poolId: string | null;
	scoreLeft: number | null;
	scoreRight: number | null;
	clockText: string;
	clockRunning: boolean;
};

export type RosterEntry = {
	name: string;
	nation: string;
	teamId?: string;
	teamName?: string;
};

export type CompetitionRosterIndex = {
	byId: Map<string, RosterEntry>;
	memberToTeamId: Map<string, string>;
};

const LEVEL2_PISTE_SUFFIXES = [
	'apparatus/connection',
	'apparatus/state',
	'apparatus/fencers',
	'apparatus/score',
	'apparatus/clock',
	'apparatus/lights',
	'apparatus/uw2f',
	'apparatus/match',
	'apparatus/control',
	'software/fencers',
	'software/match',
	'software/record',
	'software/score',
	'software/clock',
	'software/uw2f'
] as const;

export function tournamentTopicRoot(tournament: Level3TournamentView): string {
	if (tournament.cloud) {
		const [year, month, day] = tournament.cloud.startDate.split('-');
		return `openpiste/${tournament.cloud.country}/${year}/${month}/${day}/${tournament.tournamentId}`;
	}
	return `openpiste/${tournament.tournamentId}`;
}

export function level2PistePrefix(
	tournament: Level3TournamentView | null,
	explicitCloud?: CloudBridgePrefix
): string {
	const cloud = tournament?.cloud ?? explicitCloud;
	if (cloud) {
		const [year, month, day] = cloud.startDate.split('-');
		return `openpiste/${cloud.country}/${year}/${month}/${day}/${cloud.tournamentId}`;
	}
	return 'openpiste';
}

function cloudKeyFor(cloud?: CloudBridgePrefix): string {
	return cloud ? `${cloud.country}/${cloud.startDate}/${cloud.tournamentId}` : '';
}

function parseScoreSide(raw: unknown): Opp2ScoreSide {
	const r = isRecord(raw) ? raw : {};
	const statusRaw = asString(r.status).toUpperCase();
	const status =
		statusRaw === 'V' || statusRaw === 'D' || statusRaw === 'E' || statusRaw === 'A'
			? statusRaw
			: '';
	return {
		score: Math.max(0, Math.trunc(asNumber(r.score, 0))),
		yellow_card: asBool(r.yellow_card),
		red_cards: Math.max(0, Math.trunc(asNumber(r.red_cards, 0))),
		black_card: asBool(r.black_card),
		status
	};
}

function parseFencerIdentity(raw: unknown): Opp2FencerIdentity | undefined {
	if (!isRecord(raw)) return undefined;
	const fencer = isRecord(raw.fencer) ? raw.fencer : raw;
	const id = asString(fencer.id).trim();
	const name = asString(fencer.name).trim();
	const nation = asString(fencer.nation).trim();
	if (!id && !name && !nation) return undefined;
	return {
		id,
		name,
		nation: iocNation(nation)
	};
}

function parseFencersMessage(json: Record<string, unknown>): Level2FencerSnapshot {
	const leftF = parseFencerIdentity(json.left);
	const rightF = parseFencerIdentity(json.right);
	const leftTeam =
		isRecord(json.left) && isRecord(json.left.team) ? asString(json.left.team.name).trim() : '';
	const rightTeam =
		isRecord(json.right) && isRecord(json.right.team) ? asString(json.right.team.name).trim() : '';
	const rawRef =
		isRecord(json.common) && isRecord(json.common.referee)
			? json.common.referee
			: isRecord(json.referee)
				? json.referee
				: null;
	const ref = rawRef
		? {
				...(asString(rawRef.id).trim() ? { id: asString(rawRef.id).trim() } : {}),
				...(asString(rawRef.name).trim() ? { name: asString(rawRef.name).trim() } : {}),
				...(asString(rawRef.nation).trim() ? { nation: iocNation(asString(rawRef.nation)) } : {})
			}
		: undefined;
	return {
		...(leftF ? { left: leftF } : {}),
		...(rightF ? { right: rightF } : {}),
		...(leftTeam ? { leftTeam } : {}),
		...(rightTeam ? { rightTeam } : {}),
		...(ref ? { referee: ref } : {})
	};
}

/** Remaining milliseconds on an OPP2 clock given monotonic `receivedAt` and `nowMs`. */
export function remainingClockMs(
	clock: Opp2ClockPayload | undefined,
	receivedAt: number | undefined,
	nowMs: number
): number {
	if (!clock) return 0;
	if (!clock.running) return Math.max(0, clock.time_ms);
	const elapsed = receivedAt !== undefined ? Math.max(0, nowMs - receivedAt) : 0;
	return Math.max(0, clock.time_ms - elapsed);
}

/** Compute live interpolated clock display text from the last received OPP2 clock packet. */
export function formatInterpolatedClock(
	clock: Opp2ClockPayload | undefined,
	receivedAt: number | undefined,
	nowMs: number
): string {
	if (!clock) return '';
	if (!clock.running) return clock.time || formatOpp2Time(clock.time_ms);
	return formatOpp2Time(remainingClockMs(clock, receivedAt, nowMs));
}

/** Display name for a Level 3 athlete ("F. Dupont" or "Dupont"). */
export function formatAthleteName(athlete: Pick<Level3Athlete, 'name' | 'first_name'>): string {
	const family = athlete.name.trim();
	const first = (athlete.first_name ?? '').trim();
	if (first && family) return `${first.charAt(0)}. ${family}`;
	return family || first;
}

/** Full display name for a Level 3 athlete ("Francois Dupont"). */
export function formatAthleteFullName(athlete: Pick<Level3Athlete, 'name' | 'first_name'>): string {
	const family = athlete.name.trim();
	const first = (athlete.first_name ?? '').trim();
	if (first && family) return `${first} ${family}`;
	return family || first;
}

/** Pre-index a competition's roster (athletes + teams + team members) for O(1) join lookups. */
export function buildRosterIndex(comp: Level3CompetitionView | undefined): CompetitionRosterIndex {
	const byId = new Map<string, RosterEntry>();
	const memberToTeamId = new Map<string, string>();
	if (!comp?.roster) return { byId, memberToTeamId };
	for (const a of comp.roster.athletes ?? []) {
		if (!byId.has(a.id)) {
			byId.set(a.id, { name: formatAthleteName(a), nation: a.nation });
		}
	}
	for (const tm of comp.roster.teams ?? []) {
		if (!byId.has(tm.id)) {
			byId.set(tm.id, { name: tm.name, nation: tm.nation, teamId: tm.id, teamName: tm.name });
		}
		for (const m of tm.members) {
			memberToTeamId.set(m.id.trim().toLowerCase(), tm.id);
			if (!byId.has(m.id)) {
				byId.set(m.id, {
					name: formatAthleteName(m),
					nation: tm.nation,
					teamId: tm.id,
					teamName: tm.name
				});
			}
		}
	}
	return { byId, memberToTeamId };
}

/** Pre-index a tournament's referee names by ID for O(1) lookup. */
export function buildRefereeIndex(tournament: Level3TournamentView): Map<string, string> {
	const map = new Map<string, string>();
	for (const ref of tournament.referees) {
		if (!map.has(ref.id)) map.set(ref.id, ref.name);
	}
	return map;
}

function liveSideFromTelemetry(
	fallback: { name: string; nation: string } | null,
	liveFencer: Opp2FencerIdentity | undefined,
	scoreSide: Opp2ScoreSide | undefined,
	fallbackScore: number | null,
	light: boolean,
	white: boolean,
	pCard: number | undefined,
	isWinner: boolean
): LiveSide {
	const status = scoreSide?.black_card ? 'E' : scoreSide?.status || (isWinner ? 'V' : '');
	const score =
		scoreSide !== undefined
			? String(scoreSide.score)
			: fallbackScore !== null
				? String(fallbackScore)
				: '';
	return {
		name: liveFencer?.name || fallback?.name || '',
		nation: liveFencer?.nation || fallback?.nation || '',
		score,
		status,
		yellow: scoreSide?.yellow_card ?? false,
		red: (scoreSide?.red_cards ?? 0) > 0,
		light,
		white,
		pcard: pCardDisplay(pCard)
	};
}

function sameId(a: string | undefined, b: string | null | undefined): boolean {
	if (!a || !b) return false;
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function sameName(a: string | undefined, b: string | undefined): boolean {
	if (!a || !b) return false;
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function resolveLiveTeamId(
	side: Opp2FencerIdentity | undefined,
	sideTeamName: string | undefined,
	index: CompetitionRosterIndex,
	leftId: string | null | undefined,
	rightId: string | null | undefined,
	leftEntry: RosterEntry | null,
	rightEntry: RosterEntry | null
): string | null {
	if (side?.id) {
		if (sameId(side.id, leftId) && leftId) return leftId;
		if (sameId(side.id, rightId) && rightId) return rightId;
		const mapped = index.memberToTeamId.get(side.id.trim().toLowerCase());
		if (mapped) return mapped;
	}
	if (sideTeamName) {
		if (leftId && sameName(sideTeamName, leftEntry?.teamName ?? leftEntry?.name)) return leftId;
		if (rightId && sameName(sideTeamName, rightEntry?.teamName ?? rightEntry?.name)) return rightId;
	}
	return null;
}

/**
 * Join a Level 3 match with its Level 2 live piste telemetry (§19).
 * Verifies bout identity when live fencers are present so stale telemetry from a previous bout
 * never contaminates a new bout, and handles physical side swaps for both individual and team matches.
 */
export function joinMatchWithLivePiste(
	match: Level3MatchPayload,
	tournament: Level3TournamentView,
	telemetry: Level2PisteLive | undefined,
	nowMs = monotonicNow(),
	indexes?: {
		roster?: CompetitionRosterIndex;
		referees?: ReadonlyMap<string, string>;
	}
): JoinedLiveMatch {
	const comp = tournament.competitions.get(match.competition_id);
	const phase = comp?.phases.get(match.phase_id);
	const isTeam = comp?.meta?.type === 'T';
	const rosterIdx = indexes?.roster ?? buildRosterIndex(comp);
	const leftEntry = match.athlete_left_id
		? (rosterIdx.byId.get(match.athlete_left_id) ?? null)
		: null;
	const rightEntry = match.athlete_right_id
		? (rosterIdx.byId.get(match.athlete_right_id) ?? null)
		: null;

	const effectiveFencers = telemetry?.apparatusFencers ?? telemetry?.fencers;
	const refNameFromMap = match.referee_id
		? indexes?.referees
			? indexes.referees.get(match.referee_id)
			: tournament.referees.find((r) => r.id === match.referee_id)?.name
		: undefined;

	// Determine whether telemetry belongs to this running match and whether physical sides are swapped.
	let useLive = Boolean(match.status === 'R' && telemetry && telemetry.online);
	let swapped = false;

	if (useLive && effectiveFencers) {
		if (isTeam) {
			const teamLeft = resolveLiveTeamId(
				effectiveFencers.left,
				effectiveFencers.leftTeam,
				rosterIdx,
				match.athlete_left_id,
				match.athlete_right_id,
				leftEntry,
				rightEntry
			);
			const teamRight = resolveLiveTeamId(
				effectiveFencers.right,
				effectiveFencers.rightTeam,
				rosterIdx,
				match.athlete_left_id,
				match.athlete_right_id,
				leftEntry,
				rightEntry
			);
			const hasIdentities = Boolean(
				effectiveFencers.left?.id ||
				effectiveFencers.right?.id ||
				effectiveFencers.leftTeam ||
				effectiveFencers.rightTeam
			);
			if (teamLeft && teamRight) {
				const direct =
					sameId(teamLeft, match.athlete_left_id) && sameId(teamRight, match.athlete_right_id);
				const flipped =
					sameId(teamLeft, match.athlete_right_id) && sameId(teamRight, match.athlete_left_id);
				if (flipped && !direct) swapped = true;
				else if (!direct && !flipped) useLive = false;
			} else if (hasIdentities && match.athlete_left_id && match.athlete_right_id) {
				// Telemetry explicitly names different fencers/teams than this match.
				useLive = false;
			}
		} else {
			const liveLeftId = effectiveFencers.left?.id;
			const liveRightId = effectiveFencers.right?.id;
			if ((liveLeftId || liveRightId) && match.athlete_left_id && match.athlete_right_id) {
				const direct =
					(!liveLeftId || sameId(liveLeftId, match.athlete_left_id)) &&
					(!liveRightId || sameId(liveRightId, match.athlete_right_id));
				const flipped =
					(!liveLeftId || sameId(liveLeftId, match.athlete_right_id)) &&
					(!liveRightId || sameId(liveRightId, match.athlete_left_id));
				if (flipped && !direct) swapped = true;
				else if (!direct && !flipped) useLive = false;
			}
		}
	}

	const liveTelemetry = useLive ? telemetry : undefined;
	const liveFencers = useLive ? effectiveFencers : undefined;
	const refereeName =
		refNameFromMap || liveFencers?.referee?.name || liveTelemetry?.record?.referee?.name || null;

	const physLeftFallback = swapped ? rightEntry : leftEntry;
	const physRightFallback = swapped ? leftEntry : rightEntry;
	const matchScoreLeft = match.score_left ?? null;
	const matchScoreRight = match.score_right ?? null;
	const physLeftScoreFallback = swapped ? matchScoreRight : matchScoreLeft;
	const physRightScoreFallback = swapped ? matchScoreLeft : matchScoreRight;
	const physLeftWinner =
		match.winner_id !== null &&
		match.winner_id !== undefined &&
		match.winner_id === (swapped ? match.athlete_right_id : match.athlete_left_id);
	const physRightWinner =
		match.winner_id !== null &&
		match.winner_id !== undefined &&
		match.winner_id === (swapped ? match.athlete_left_id : match.athlete_right_id);

	const scoreLeft = liveTelemetry?.score
		? swapped
			? liveTelemetry.score.right.score
			: liveTelemetry.score.left.score
		: matchScoreLeft;
	const scoreRight = liveTelemetry?.score
		? swapped
			? liveTelemetry.score.left.score
			: liveTelemetry.score.right.score
		: matchScoreRight;

	const clockText = liveTelemetry
		? formatInterpolatedClock(liveTelemetry.clock, liveTelemetry.clockReceivedAt, nowMs)
		: '';
	const clockRunning = Boolean(
		liveTelemetry?.clock?.running &&
		remainingClockMs(liveTelemetry.clock, liveTelemetry.clockReceivedAt, nowMs) > 0
	);

	const competitionTitle = comp?.meta?.title || match.competition_id;
	const phaseTitle = phase?.meta?.title ?? '';
	const poolId = match.pool_id ?? null;
	const context = phaseTitle || liveTelemetry?.match?.slotLabel || '';

	const legNum = liveTelemetry?.match?.round ?? match.round;
	const team: LiveTeam | undefined =
		isTeam && (physLeftFallback?.teamName || physRightFallback?.teamName || legNum !== undefined)
			? {
					leg: legNum ?? 1,
					totalLegs: liveTelemetry?.match?.periods ?? liveTelemetry?.match?.totalRounds ?? 9,
					target: liveTelemetry?.match?.target ?? (legNum ? legNum * 5 : 45),
					leftTeam:
						liveFencers?.leftTeam || physLeftFallback?.teamName || physLeftFallback?.name || '',
					rightTeam:
						liveFencers?.rightTeam || physRightFallback?.teamName || physRightFallback?.name || ''
				}
			: undefined;

	const pisteState: LivePiste['state'] = liveTelemetry
		? clockRunning
			? 'F'
			: (liveTelemetry.state ?? 'H')
		: match.status === 'R'
			? 'H'
			: match.status === 'F'
				? 'E'
				: 'W';

	const piste: LivePiste = {
		piste: match.piste ?? liveTelemetry?.piste ?? '',
		state: pisteState,
		weapon: comp?.meta?.weapon ?? liveTelemetry?.weapon ?? '',
		stopwatch: clockText,
		priority: liveTelemetry?.score?.priority ?? 'N',
		context,
		left: liveSideFromTelemetry(
			physLeftFallback,
			liveFencers?.left,
			liveTelemetry?.score?.left,
			physLeftScoreFallback,
			liveTelemetry?.lights?.left.red ?? false,
			liveTelemetry?.lights?.left.white ?? false,
			liveTelemetry?.uw2f?.left.p_card,
			physLeftWinner
		),
		right: liveSideFromTelemetry(
			physRightFallback,
			liveFencers?.right,
			liveTelemetry?.score?.right,
			physRightScoreFallback,
			liveTelemetry?.lights?.right.green ?? false,
			liveTelemetry?.lights?.right.white ?? false,
			liveTelemetry?.uw2f?.right.p_card,
			physRightWinner
		),
		...(team ? { team } : {}),
		source: useLive ? 'machine' : 'log',
		updatedAt: liveTelemetry?.updatedAt ?? nowMs
	};

	return {
		match,
		piste,
		live: useLive,
		refereeName,
		competitionId: match.competition_id,
		competitionTitle,
		phaseTitle,
		poolId,
		scoreLeft,
		scoreRight,
		clockText,
		clockRunning
	};
}

/** Build a display-ready `LivePiste` directly from standalone Level 2 telemetry (no Level 3 match yet). */
export function telemetryToLivePiste(
	telemetry: Level2PisteLive,
	nowMs = monotonicNow()
): LivePiste {
	const effectiveFencers = telemetry.apparatusFencers ?? telemetry.fencers;
	const clockText = formatInterpolatedClock(telemetry.clock, telemetry.clockReceivedAt, nowMs);
	const running = Boolean(
		telemetry.clock?.running &&
		remainingClockMs(telemetry.clock, telemetry.clockReceivedAt, nowMs) > 0
	);
	const isTeam = telemetry.match?.type === 'T';
	const team: LiveTeam | undefined =
		isTeam && (effectiveFencers?.leftTeam || effectiveFencers?.rightTeam)
			? {
					leg: telemetry.match?.round ?? 1,
					totalLegs: telemetry.match?.periods ?? telemetry.match?.totalRounds ?? 9,
					target: telemetry.match?.target ?? 45,
					leftTeam: effectiveFencers?.leftTeam ?? '',
					rightTeam: effectiveFencers?.rightTeam ?? ''
				}
			: undefined;

	return {
		piste: telemetry.piste,
		state: running ? 'F' : telemetry.state,
		weapon: telemetry.weapon ?? telemetry.match?.weapon ?? '',
		stopwatch: clockText,
		priority: telemetry.score?.priority ?? 'N',
		context: telemetry.match?.slotLabel ?? '',
		left: liveSideFromTelemetry(
			null,
			effectiveFencers?.left,
			telemetry.score?.left,
			null,
			telemetry.lights?.left.red ?? false,
			telemetry.lights?.left.white ?? false,
			telemetry.uw2f?.left.p_card,
			false
		),
		right: liveSideFromTelemetry(
			null,
			effectiveFencers?.right,
			telemetry.score?.right,
			null,
			telemetry.lights?.right.green ?? false,
			telemetry.lights?.right.white ?? false,
			telemetry.uw2f?.right.p_card,
			false
		),
		...(team ? { team } : {}),
		source: 'machine',
		updatedAt: telemetry.updatedAt
	};
}

function fencerPairKey(snap: Level2FencerSnapshot | undefined): string {
	if (!snap) return '';
	const ids = [
		snap.left?.id?.trim().toLowerCase() ?? '',
		snap.right?.id?.trim().toLowerCase() ?? ''
	]
		.filter(Boolean)
		.toSorted();
	return ids.join('\0');
}

export type Level3LiveFeedOptions = {
	url: string;
	username?: string;
	password?: string;
	/** Optional explicit tournament root prefix (e.g. `paris2026` or `FRA/2026/01/16/paris2026`). */
	prefix?: string;
	/** Subscribe to all known tournament pistes at Level 2 (for Live Pistes view). */
	watchAllPistes?: boolean;
	/** Always subscribe to a specific piste ID at Level 2 (for OBS single-piste overlay). */
	pinnedPiste?: string | null;
	/** Settle window (ms) after reconnect before falling back tournament selection or pruning pistes. */
	reconnectSettleMs?: number;
	clientId?: string;
	createSocket?: (url: string, protocol: string) => WebSocketLike;
};

const DEFAULT_RECONNECT_SETTLE_MS = 1500;

/**
 * Stateful OpenPiste Level 3 + Level 2 MQTT-over-WebSockets consumer.
 * Discovers tournaments, subscribes to all 11 Level 3 topics for the active tournament,
 * and dynamically manages bounded, validated Level 2 piste subscriptions for running matches (§19).
 */
export class Level3LiveFeed {
	readonly store = new Level3Store();
	private readonly pisteState = new Map<string, Level2PisteLive>();
	private readonly listeners = new Set<() => void>();
	private readonly client: MqttWsClient;
	private readonly explicitPrefix: ParsedPrefix | null;
	private readonly reconnectSettleMs: number;

	private state: MqttWsState = 'disconnected';
	private hadConnectedOnce = false;
	private reconnectSettling = false;
	private reconnectSettleTimer: ReturnType<typeof setTimeout> | null = null;
	private lastError: string | null = null;
	private selectedTournamentKey: string | null = null;
	private watchAllPistes: boolean;
	private pinnedPiste: string | null;
	private messageCount = 0;

	private subscribedTournamentRoot: string | null = null;
	private readonly subscribedPisteKeys = new Map<string, string>(); // pisteRoot -> pisteState key

	constructor(options: Level3LiveFeedOptions) {
		this.explicitPrefix = parsePrefixInput(options.prefix);
		this.watchAllPistes = Boolean(options.watchAllPistes);
		const rawPin = options.pinnedPiste?.trim() || null;
		this.pinnedPiste = isValidPisteId(rawPin) ? rawPin : null;
		this.reconnectSettleMs = Math.max(0, options.reconnectSettleMs ?? DEFAULT_RECONNECT_SETTLE_MS);

		const clientOpts: MqttWsClientOptions = {
			url: options.url,
			...(options.clientId ? { clientId: options.clientId } : {}),
			...(options.username ? { username: options.username } : {}),
			...(options.username && options.password ? { password: options.password } : {}),
			...(options.createSocket ? { createSocket: options.createSocket } : {})
		};
		this.client = new MqttWsClient(clientOpts);

		this.client.onState((nextState, err) => {
			if (nextState === 'connected') {
				if (this.hadConnectedOnce) {
					// Broker re-delivers all current retained topics on reconnect; clear stale deleted topics
					// while holding tournament selection & Level 2 subscriptions briefly until retained burst lands.
					this.store.reset();
					this.pisteState.clear();
					this.startReconnectSettle();
				}
				this.hadConnectedOnce = true;
				this.lastError = null;
			} else {
				this.clearReconnectSettle();
				if (err) this.lastError = err;
			}
			this.state = nextState;
			this.notify();
		});

		this.client.onMessage((msg) => {
			const text = decoder.decode(msg.payload);
			this.ingestMessage(msg.topic, text, monotonicNow(), msg.retain, Date.now());
		});
	}

	private clearReconnectSettle(): void {
		if (this.reconnectSettleTimer !== null) {
			clearTimeout(this.reconnectSettleTimer);
			this.reconnectSettleTimer = null;
		}
		this.reconnectSettling = false;
	}

	private startReconnectSettle(): void {
		this.clearReconnectSettle();
		if (this.reconnectSettleMs <= 0) return;
		this.reconnectSettling = true;
		const timer = setTimeout(() => {
			this.reconnectSettleTimer = null;
			this.reconnectSettling = false;
			this.ensureSelectedTournament();
			this.syncLevel2Subscriptions();
			this.notify();
		}, this.reconnectSettleMs);
		const rawTimer: unknown = timer;
		if (typeof rawTimer === 'object' && rawTimer !== null) {
			const unref: unknown = Reflect.get(rawTimer, 'unref');
			if (typeof unref === 'function') Reflect.apply(unref, rawTimer, []);
		}
		this.reconnectSettleTimer = timer;
	}

	private ensureSelectedTournament(): void {
		if (this.selectedTournamentKey && this.store.tournaments.has(this.selectedTournamentKey)) {
			return;
		}
		// During reconnect retained-burst settle, keep the user's prior selection while subscribed to it.
		if (this.reconnectSettling && this.selectedTournamentKey && this.subscribedTournamentRoot) {
			return;
		}
		const firstKey = this.store.tournaments.keys().next().value;
		if (typeof firstKey === 'string') {
			this.selectedTournamentKey = firstKey;
			const view = this.store.tournaments.get(firstKey);
			if (view) this.subscribeTournamentRoot(tournamentTopicRoot(view));
		}
	}

	getState(): MqttWsState {
		return this.state;
	}

	getError(): string | null {
		return this.lastError;
	}

	getMessageCount(): number {
		return this.messageCount;
	}

	getSelectedTournamentKey(): string | null {
		if (this.selectedTournamentKey && this.store.tournaments.has(this.selectedTournamentKey)) {
			return this.selectedTournamentKey;
		}
		if (this.reconnectSettling && this.selectedTournamentKey) {
			return this.selectedTournamentKey;
		}
		const first = this.store.tournaments.keys().next().value;
		return typeof first === 'string' ? first : null;
	}

	getSelectedTournament(): Level3TournamentView | null {
		const key = this.getSelectedTournamentKey();
		return key ? (this.store.tournaments.get(key) ?? null) : null;
	}

	/** Active cloud prefix from the selected tournament or an explicit 6-segment prefix. */
	getActiveCloud(): CloudBridgePrefix | undefined {
		return this.getSelectedTournament()?.cloud ?? this.explicitPrefix?.cloud;
	}

	getTournaments(): { key: string; view: Level3TournamentView }[] {
		return [...this.store.tournaments.entries()].map(([key, view]) => ({ key, view }));
	}

	/** Look up Level 2 live telemetry strictly within the given tournament namespace (no cross-namespace leak). */
	getPisteTelemetry(piste: string, cloud?: CloudBridgePrefix): Level2PisteLive | undefined {
		return this.pisteState.get(`${cloudKeyFor(cloud)}\0${piste}`);
	}

	/** Clear all stored Level 3 and Level 2 state (e.g. on broker reconnect). */
	reset(): void {
		this.store.reset();
		this.pisteState.clear();
	}

	/** All Level 2 pistes heard in the given (or active) tournament namespace. Pass `null` for local namespace explicitly. */
	getAllPisteTelemetry(cloud?: CloudBridgePrefix | null): Level2PisteLive[] {
		const target = cloud === undefined ? this.getActiveCloud() : (cloud ?? undefined);
		const cKey = cloudKeyFor(target);
		const prefix = `${cKey}\0`;
		const out: Level2PisteLive[] = [];
		for (const [k, v] of this.pisteState.entries()) {
			if (k.startsWith(prefix)) out.push(v);
		}
		return out;
	}

	/** Currently active Level 2 piste subscription prefixes (for diagnostics & tests). */
	getSubscribedPistes(): string[] {
		return [...this.subscribedPisteKeys.keys()];
	}

	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notify(): void {
		for (const listener of this.listeners) {
			try {
				listener();
			} catch {
				// Isolate UI listener errors.
			}
		}
	}

	connect(): void {
		if (this.explicitPrefix) {
			this.subscribeTournamentRoot(this.explicitPrefix.root);
		} else {
			// Lightweight discovery across both local and §20/§31.5 cloud-bridged brokers.
			this.client.subscribe('openpiste/+/meta', 1);
			this.client.subscribe('openpiste/+/identity', 1);
			this.client.subscribe('openpiste/+/+/+/+/+/meta', 1);
			this.client.subscribe('openpiste/+/+/+/+/+/identity', 1);
		}
		this.syncLevel2Subscriptions();
		this.client.connect();
	}

	close(): void {
		this.clearReconnectSettle();
		this.client.close();
	}

	setTournament(key: string): void {
		if (this.selectedTournamentKey === key) return;
		this.clearReconnectSettle();
		const prevKey = this.selectedTournamentKey;
		this.selectedTournamentKey = key;
		const view = this.store.tournaments.get(key);
		if (view) {
			const nextRoot = tournamentTopicRoot(view);
			// Clear old detail cache + detail sequence watermarks (keeping discovery meta).
			if (prevKey && prevKey !== key) {
				this.store.clearTournamentDetails(prevKey);
			}
			this.subscribeTournamentRoot(nextRoot);
		}
		this.syncLevel2Subscriptions();
		this.notify();
	}

	setWatchAllPistes(watch: boolean): void {
		if (this.watchAllPistes === watch) return;
		this.clearReconnectSettle();
		this.watchAllPistes = watch;
		this.syncLevel2Subscriptions();
	}

	setPinnedPiste(piste: string | null): void {
		const raw = piste?.trim() || null;
		const next = isValidPisteId(raw) ? raw : null;
		if (this.pinnedPiste === next) return;
		this.clearReconnectSettle();
		this.pinnedPiste = next;
		this.syncLevel2Subscriptions();
	}

	private subscribeTournamentRoot(root: string): void {
		if (this.subscribedTournamentRoot === root) return;
		if (this.subscribedTournamentRoot) {
			const prev = this.subscribedTournamentRoot;
			this.client.unsubscribe(`${prev}/identity`);
			this.client.unsubscribe(`${prev}/meta`);
			this.client.unsubscribe(`${prev}/pistes`);
			this.client.unsubscribe(`${prev}/officials`);
			this.client.unsubscribe(`${prev}/competition/#`);
			this.client.unsubscribe(`${prev}/match/+`);
		}
		this.subscribedTournamentRoot = root;
		this.client.subscribe(`${root}/identity`, 1);
		this.client.subscribe(`${root}/meta`, 1);
		this.client.subscribe(`${root}/pistes`, 1);
		this.client.subscribe(`${root}/officials`, 1);
		this.client.subscribe(`${root}/competition/#`, 1);
		this.client.subscribe(`${root}/match/+`, 1);
	}

	/** Synchronize bounded, validated dynamic Level 2 subscriptions with running matches + pinned/watched pistes (§19). */
	private syncLevel2Subscriptions(): void {
		const activeTournament = this.getSelectedTournament();
		const activeCloud = activeTournament?.cloud ?? this.explicitPrefix?.cloud;
		const basePrefix = level2PistePrefix(activeTournament, this.explicitPrefix?.cloud);
		const cKey = cloudKeyFor(activeCloud);

		const desired = new Map<string, string>(); // pisteRoot -> pisteState key
		const addPiste = (raw: string | null | undefined) => {
			if (desired.size >= MAX_SUBSCRIBED_PISTES) return;
			const trimmed = raw?.trim();
			if (!isValidPisteId(trimmed)) return;
			desired.set(`${basePrefix}/${trimmed}`, `${cKey}\0${trimmed}`);
		};

		// Prioritize pinned piste first, then running matches, then known tournament pistes.
		addPiste(this.pinnedPiste);
		if (activeTournament) {
			for (const match of activeTournament.matches.values()) {
				if (match.status === 'R') addPiste(match.piste);
			}
			if (this.watchAllPistes) {
				for (const p of activeTournament.pistes) addPiste(p);
			}
		}

		for (const [pisteRoot, stateKey] of desired) {
			if (!this.subscribedPisteKeys.has(pisteRoot)) {
				this.subscribedPisteKeys.set(pisteRoot, stateKey);
				for (const suffix of LEVEL2_PISTE_SUFFIXES) {
					this.client.subscribe(`${pisteRoot}/${suffix}`, 0);
				}
			}
		}
		if (this.reconnectSettling) return;
		for (const [pisteRoot, stateKey] of this.subscribedPisteKeys) {
			if (!desired.has(pisteRoot)) {
				this.subscribedPisteKeys.delete(pisteRoot);
				this.pisteState.delete(stateKey);
				for (const suffix of LEVEL2_PISTE_SUFFIXES) {
					this.client.unsubscribe(`${pisteRoot}/${suffix}`);
				}
			}
		}
	}

	private ensurePisteEntry(key: string, piste: string, nowMs: number): Level2PisteLive {
		let entry = this.pisteState.get(key);
		if (entry) {
			// Refresh LRU position.
			this.pisteState.delete(key);
			this.pisteState.set(key, entry);
			return entry;
		}
		while (this.pisteState.size >= MAX_PISTE_STATES) {
			const oldest = this.pisteState.keys().next().value;
			if (typeof oldest === 'string') this.pisteState.delete(oldest);
			else break;
		}
		entry = {
			piste,
			online: true,
			state: 'W',
			updatedAt: nowMs
		};
		this.pisteState.set(key, entry);
		return entry;
	}

	/** Ingest one MQTT message (either Level 3, §31.5 identity, or Level 2, local or §20 cloud-bridged). */
	ingestMessage(
		topic: string,
		rawPayload: string,
		nowMs?: number,
		retained = false,
		wallNowMs?: number
	): boolean {
		const effectiveNowMs = nowMs ?? monotonicNow();
		const effectiveWallMs = wallNowMs ?? (nowMs !== undefined ? nowMs : Date.now());
		this.messageCount += 1;

		// 1. Try Level 3 / §31.5 identity first.
		if (this.store.ingest(topic, rawPayload)) {
			this.ensureSelectedTournament();
			this.syncLevel2Subscriptions();
			this.notify();
			return true;
		}

		// 2. Try Level 2 (local or §20 cloud-bridged).
		const l2 = parseAnyLevel2Topic(topic);
		if (!l2 || !isValidPisteId(l2.piste)) return false;

		const key = `${cloudKeyFor(l2.cloud)}\0${l2.piste}`;

		// Handle empty retained payload clears cleanly.
		if (rawPayload.trim().length === 0) {
			const existing = this.pisteState.get(key);
			if (!existing) return false;
			let cleared = false;
			if (l2.publisher === 'apparatus') {
				if (l2.type === 'score' && existing.score) {
					existing.score = undefined;
					cleared = true;
				} else if (l2.type === 'clock' && existing.clock) {
					existing.clock = undefined;
					existing.clockReceivedAt = undefined;
					existing.clockStale = undefined;
					cleared = true;
				} else if (l2.type === 'lights' && existing.lights) {
					existing.lights = undefined;
					cleared = true;
				} else if (l2.type === 'uw2f' && existing.uw2f) {
					existing.uw2f = undefined;
					cleared = true;
				} else if (l2.type === 'fencers' && existing.apparatusFencers) {
					existing.apparatusFencers = undefined;
					cleared = true;
				} else if (l2.type === 'match' && existing.match) {
					existing.match = undefined;
					cleared = true;
				}
			} else if (l2.publisher === 'software') {
				if (l2.type === 'fencers' && existing.fencers) {
					existing.fencers = undefined;
					cleared = true;
				} else if (l2.type === 'match' && existing.match) {
					existing.match = undefined;
					cleared = true;
				} else if (l2.type === 'record' && existing.record) {
					existing.record = undefined;
					cleared = true;
				}
			}
			if (cleared) this.notify();
			return cleared;
		}

		let json: unknown;
		try {
			json = JSON.parse(rawPayload);
		} catch {
			return false;
		}
		if (!isRecord(json)) return false;

		const isMinimalOffline =
			l2.type === 'connection' && json.online === false && json.protocol === undefined;
		if (!isMinimalOffline && json.protocol !== OPP2_PROTOCOL) return false;

		if (l2.type === 'score' && (!hasScore(json.left) || !hasScore(json.right))) return false;
		const entry = this.ensurePisteEntry(key, l2.piste, effectiveNowMs);
		if (isSnapshot(l2.type) && (l2.publisher === 'apparatus' || l2.publisher === 'software')) {
			const stamp = timestampMs(json.ts);
			if (stamp?.kind === 'ntp') {
				entry.snapshotUtc ??= {};
				const times: SnapshotTimes = (entry.snapshotUtc[l2.publisher] ??= {});
				const previous = times[l2.type];
				if (previous !== undefined && stamp.ms < previous) return false;
				times[l2.type] = stamp.ms;
			}
		}
		entry.updatedAt = effectiveNowMs;

		const markApparatusActivity = () => {
			if (!retained || !entry.connectionExplicitOffline) {
				entry.online = true;
				entry.connectionExplicitOffline = false;
			}
		};

		let changed = false;
		if (l2.publisher === 'apparatus') {
			switch (l2.type) {
				case 'connection': {
					const online = asBool(json.online, false);
					entry.online = online;
					entry.connectionExplicitOffline = !online;
					if (!online) {
						entry.state = 'W';
						if (entry.clock) entry.clock = { ...entry.clock, running: false };
					}
					changed = true;
					break;
				}
				case 'state': {
					markApparatusActivity();
					const st = asString(json.state).toUpperCase();
					if (st === 'F' || st === 'H' || st === 'P' || st === 'E' || st === 'W') {
						entry.state = st;
						changed = true;
					}
					break;
				}
				case 'fencers': {
					markApparatusActivity();
					const nextFencers = parseFencersMessage(json);
					const prevPair = fencerPairKey(entry.apparatusFencers ?? entry.fencers);
					const nextPair = fencerPairKey(nextFencers);
					if (prevPair && nextPair && prevPair !== nextPair) {
						entry.score = undefined;
						entry.lights = undefined;
						entry.uw2f = undefined;
					}
					entry.apparatusFencers = nextFencers;
					changed = true;
					break;
				}
				case 'score': {
					markApparatusActivity();
					entry.score = {
						right: parseScoreSide(json.right),
						left: parseScoreSide(json.left),
						priority: asString(json.priority, 'N').toUpperCase() || 'N'
					};
					if (entry.state === 'W' && entry.online) entry.state = 'H';
					changed = true;
					break;
				}
				case 'clock': {
					markApparatusActivity();
					const rawRunning = entry.online ? asBool(json.running) : false;
					const stale =
						rawRunning &&
						isStaleRunningClock(json.ts, retained, Boolean(l2.cloud), effectiveWallMs);
					const running = stale ? false : rawRunning;
					const timeMs = asNumber(json.time_ms);
					entry.clock = {
						running,
						time_ms: timeMs,
						time: asString(json.time) || formatOpp2Time(timeMs),
						...(typeof json.ts === 'number' ? { ts: json.ts } : {})
					};
					entry.clockReceivedAt = effectiveNowMs;
					entry.clockStale = stale;
					entry.state = running ? 'F' : entry.state === 'F' ? 'H' : entry.state;
					changed = true;
					break;
				}
				case 'lights': {
					markApparatusActivity();
					const right = isRecord(json.right) ? json.right : {};
					const left = isRecord(json.left) ? json.left : {};
					entry.lights = {
						right: { green: asBool(right.green), white: asBool(right.white) },
						left: { red: asBool(left.red), white: asBool(left.white) },
						...(typeof json.ts === 'number' ? { ts: json.ts } : {})
					};
					changed = true;
					break;
				}
				case 'uw2f': {
					markApparatusActivity();
					const right = isRecord(json.right) ? json.right : {};
					const left = isRecord(json.left) ? json.left : {};
					entry.uw2f = {
						...(typeof json.time_ms === 'number' ? { time_ms: json.time_ms } : {}),
						...(typeof json.time === 'string' ? { time: json.time } : {}),
						right: { p_card: Math.max(0, Math.trunc(asNumber(right.p_card, 0))) },
						left: { p_card: Math.max(0, Math.trunc(asNumber(left.p_card, 0))) }
					};
					changed = true;
					break;
				}
				case 'match': {
					markApparatusActivity();
					const meta = parseMatchMetaMessage(json, entry.match);
					entry.match = meta;
					if (meta.weapon) entry.weapon = meta.weapon;
					changed = true;
					break;
				}
				case 'control': {
					markApparatusActivity();
					const cmd = asString(json.command).toUpperCase();
					const ev = asString(json.event).toLowerCase();
					if (cmd === 'END' || ev === 'end' || ev === 'bout_end') entry.state = 'E';
					else if (ev === 'start' || ev === 'resume') entry.state = 'F';
					else if (ev === 'pause' || ev === 'halt') entry.state = 'H';
					else if (ev === 'reset') entry.state = 'W';
					changed = true;
					break;
				}
			}
		} else if (l2.publisher === 'software') {
			switch (l2.type) {
				case 'fencers': {
					const nextFencers = parseFencersMessage(json);
					const prevPair = fencerPairKey(entry.apparatusFencers ?? entry.fencers);
					const nextPair = fencerPairKey(nextFencers);
					if (prevPair && nextPair && prevPair !== nextPair) {
						entry.score = undefined;
						entry.lights = undefined;
						entry.uw2f = undefined;
						entry.apparatusFencers = undefined;
					}
					entry.fencers = nextFencers;
					changed = true;
					break;
				}
				case 'match': {
					const meta = parseMatchMetaMessage(json, entry.match);
					entry.match = meta;
					if (meta.weapon && !entry.weapon) entry.weapon = meta.weapon;
					changed = true;
					break;
				}
				case 'record': {
					const competition = asString(json.competition).trim();
					const phaseType = asString(json.phase_type).trim();
					const label = asString(json.label).trim();
					const rawRef = isRecord(json.referee) ? json.referee : null;
					const refId = rawRef ? asString(rawRef.id).trim() : '';
					const refName = rawRef ? asString(rawRef.name).trim() : '';
					const refNation = rawRef ? asString(rawRef.nation).trim() : '';
					const referee =
						refId || refName || refNation
							? {
									...(refId ? { id: refId } : {}),
									...(refName ? { name: refName } : {}),
									...(refNation ? { nation: iocNation(refNation) } : {})
								}
							: undefined;
					entry.record = {
						...(competition ? { competition } : {}),
						...(label ? { label } : {}),
						...(referee ? { referee } : {})
					};
					if (competition || phaseType || label) {
						entry.match = {
							...entry.match,
							...(competition ? { competition } : {}),
							...(phaseType ? { phaseType } : {}),
							...(label ? { slotLabel: label } : {})
						};
					}
					changed = true;
					break;
				}
				case 'score': {
					entry.score = {
						right: parseScoreSide(json.right),
						left: parseScoreSide(json.left),
						priority: asString(json.priority, 'N').toUpperCase() || 'N'
					};
					changed = true;
					break;
				}
				case 'clock': {
					const timeMs = asNumber(json.time_ms);
					entry.clock = {
						running: asBool(json.running),
						time_ms: timeMs,
						time: asString(json.time) || formatOpp2Time(timeMs)
					};
					entry.clockReceivedAt = effectiveNowMs;
					entry.clockStale = false;
					changed = true;
					break;
				}
				case 'uw2f': {
					const right = isRecord(json.right) ? json.right : {};
					const left = isRecord(json.left) ? json.left : {};
					entry.uw2f = {
						...(typeof json.time_ms === 'number' ? { time_ms: json.time_ms } : {}),
						...(typeof json.time === 'string' ? { time: json.time } : {}),
						right: { p_card: Math.max(0, Math.trunc(asNumber(right.p_card, 0))) },
						left: { p_card: Math.max(0, Math.trunc(asNumber(left.p_card, 0))) }
					};
					changed = true;
					break;
				}
			}
		}

		if (changed) this.notify();
		return changed;
	}
}

function parseMatchMetaMessage(
	json: Record<string, unknown>,
	prev?: Level2PisteMatchMeta
): Level2PisteMatchMeta {
	const w = asString(json.weapon).toUpperCase();
	const weapon = w === 'F' || w === 'E' || w === 'S' ? w : undefined;
	const rawType = asString(json.type).toUpperCase();
	const type = rawType === 'T' ? 'T' : rawType === 'I' ? 'I' : undefined;
	const competition = asString(json.competition).trim();
	const phaseType = asString(json.phase_type).trim();
	const phase = asString(json.phase).trim();
	const poule = asString(json.poule).trim() || asString(json.poultab).trim();
	const rawSlotLabel = asString(json.slot_label).trim();
	const slotLabel =
		rawSlotLabel ||
		(competition && prev?.competition === competition ? (prev.slotLabel ?? '') : '');
	const matchNum =
		typeof json.match === 'number' && Number.isFinite(json.match) && json.match > 0
			? json.match
			: undefined;
	const target =
		typeof json.target === 'number' && Number.isFinite(json.target) && json.target > 0
			? json.target
			: undefined;
	const round =
		typeof json.round === 'number' && Number.isFinite(json.round) && json.round > 0
			? json.round
			: undefined;
	const rawPeriods =
		typeof json.periods === 'number'
			? json.periods
			: typeof json.total_rounds === 'number'
				? json.total_rounds
				: undefined;
	const periods =
		rawPeriods !== undefined && Number.isFinite(rawPeriods) && rawPeriods > 0
			? rawPeriods
			: undefined;
	return {
		...(competition ? { competition } : {}),
		...(phaseType ? { phaseType } : {}),
		...(phase ? { phase } : {}),
		...(poule ? { poule } : {}),
		...(slotLabel ? { slotLabel } : {}),
		...(matchNum !== undefined ? { match: matchNum } : {}),
		...(target !== undefined ? { target } : {}),
		...(round !== undefined ? { round } : {}),
		...(periods !== undefined ? { periods, totalRounds: periods } : {}),
		...(weapon ? { weapon } : {}),
		...(type ? { type } : {})
	};
}

function isStaleRunningClock(
	rawTs: unknown,
	retained: boolean,
	isCloud: boolean,
	refNowMs: number
): boolean {
	if (!retained) return false;
	if (rawTs === undefined) {
		return isCloud;
	}
	if (typeof rawTs === 'number') {
		const parsed = timestampMs(rawTs);
		if (!parsed) return true;
		if (parsed.kind === 'session') return isCloud;
		return refNowMs - parsed.ms > CLOCK_STALE_MS;
	}
	if (typeof rawTs === 'string') {
		const parsed = Date.parse(rawTs);
		if (!Number.isFinite(parsed)) return true;
		return refNowMs - parsed > CLOCK_STALE_MS;
	}
	return true;
}
