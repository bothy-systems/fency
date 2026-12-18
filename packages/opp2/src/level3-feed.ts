// Pure browser/Node OpenPiste Level 3 + Level 2 live MQTT-over-WebSockets feed engine.
// Connects directly to any OPP2/OPP3 WebSocket broker (Fency Desktop :9001, Mosquitto :9001,
// or a §20 federation cloud broker) with zero REST calls, reconstructs Level 3 tournament state,
// and dynamically subscribes to Level 2 piste telemetry for running matches (§4.3, §18-§20).
import type { LivePiste, LiveSide, LiveTeam } from '@fency/piste/live';
import {
	Level3Store,
	type CloudBridgePrefix,
	type Level3Athlete,
	type Level3CompetitionView,
	type Level3MatchPayload,
	type Level3Team,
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
	iocNation,
	parseAnyLevel2Topic,
	type Opp2ClockPayload,
	type Opp2FencerIdentity,
	type Opp2LightsPayload,
	type Opp2ScorePayload,
	type Opp2ScoreSide,
	type Opp2Uw2fPayload
} from './opp2.ts';

const decoder = new TextDecoder();

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const asNumber = (value: unknown, fallback = 0) =>
	typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const asBool = (value: unknown, fallback = false) =>
	typeof value === 'boolean' ? value : fallback;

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

/** Validate a WebSocket MQTT broker URL (`ws://` or `wss://`). */
export function isValidWsBrokerUrl(raw: string | null | undefined): boolean {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) return false;
	try {
		const parsed = new URL(trimmed);
		return (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') && Boolean(parsed.hostname);
	} catch {
		return false;
	}
}

export type Level2PisteMatchMeta = {
	competition?: string;
	phase?: string;
	poultab?: string;
	slotLabel?: string;
	match?: number;
	target?: number;
	round?: number;
	totalRounds?: number;
	weapon?: 'F' | 'E' | 'S';
	type?: 'I' | 'T';
};

export type Level2PisteLive = {
	piste: string;
	online: boolean;
	state: 'F' | 'H' | 'P' | 'E' | 'W';
	weapon?: 'F' | 'E' | 'S';
	score?: Opp2ScorePayload;
	clock?: Opp2ClockPayload;
	clockReceivedAt?: number;
	lights?: Opp2LightsPayload;
	uw2f?: Opp2Uw2fPayload;
	fencers?: {
		left?: Opp2FencerIdentity;
		right?: Opp2FencerIdentity;
		leftTeam?: string;
		rightTeam?: string;
		referee?: { id?: string; name?: string; nation?: string };
	};
	match?: Level2PisteMatchMeta;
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
	scoreLeft: number | null;
	scoreRight: number | null;
	clockText: string;
	clockRunning: boolean;
};

const LEVEL2_PISTE_SUFFIXES = [
	'apparatus/connection',
	'apparatus/score',
	'apparatus/clock',
	'apparatus/lights',
	'apparatus/uw2f',
	'apparatus/match',
	'apparatus/control',
	'software/fencers',
	'software/match',
	'software/score',
	'software/clock'
] as const;

/** Normalize a Level 3 / cloud prefix into a clean topic root (e.g. `openpiste/paris2026`). */
export function normalizePrefix(raw: string | null | undefined): string {
	const cleaned = (raw ?? '')
		.trim()
		.replace(/^\/+|\/+$/g, '')
		.replace(/\/#$/, '');
	if (!cleaned) return '';
	if (cleaned.includes('+') || cleaned.includes('#') || cleaned.includes('\0')) return '';
	return cleaned.startsWith('openpiste/') ? cleaned : `openpiste/${cleaned}`;
}

export function tournamentTopicRoot(tournament: Level3TournamentView): string {
	if (tournament.cloud) {
		const [year, month, day] = tournament.cloud.startDate.split('-');
		return `openpiste/${tournament.cloud.country}/${year}/${month}/${day}/${tournament.tournamentId}`;
	}
	return `openpiste/${tournament.tournamentId}`;
}

export function level2PistePrefix(tournament: Level3TournamentView | null): string {
	if (tournament?.cloud) {
		const [year, month, day] = tournament.cloud.startDate.split('-');
		return `openpiste/${tournament.cloud.country}/${year}/${month}/${day}/${tournament.tournamentId}`;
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

function pCardDisplay(level: number | undefined): string {
	if (!level || level <= 0) return '';
	if (level === 1) return '1';
	if (level === 2) return '2';
	return '3';
}

/** Compute live interpolated clock display text from the last received OPP2 clock packet. */
export function formatInterpolatedClock(
	clock: Opp2ClockPayload | undefined,
	receivedAt: number | undefined,
	nowMs: number
): string {
	if (!clock) return '';
	if (!clock.running) return clock.time || formatOpp2Time(clock.time_ms);
	const elapsed = receivedAt !== undefined ? Math.max(0, nowMs - receivedAt) : 0;
	const remaining = Math.max(0, clock.time_ms - elapsed);
	return formatOpp2Time(remaining);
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

function lookupCompetitor(
	comp: Level3CompetitionView | undefined,
	id: string | null | undefined
): { name: string; nation: string; teamName?: string } | null {
	if (!id || !comp?.roster) return null;
	if (comp.roster.athletes) {
		const found = comp.roster.athletes.find((a) => a.id === id);
		if (found) return { name: formatAthleteName(found), nation: found.nation };
	}
	if (comp.roster.teams) {
		const foundTeam: Level3Team | undefined = comp.roster.teams.find((t) => t.id === id);
		if (foundTeam) {
			return { name: foundTeam.name, nation: foundTeam.nation, teamName: foundTeam.name };
		}
		for (const team of comp.roster.teams) {
			const member = team.members.find((m) => m.id === id);
			if (member) {
				return {
					name: formatAthleteName(member),
					nation: team.nation,
					teamName: team.name
				};
			}
		}
	}
	return null;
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

function matchesFencerId(liveId: string | undefined, level3Id: string | null | undefined): boolean {
	if (!liveId || !level3Id) return false;
	return liveId.trim().toLowerCase() === level3Id.trim().toLowerCase();
}

/**
 * Join a Level 3 match with its Level 2 live piste telemetry (§19).
 * Handles fencer side swaps cleanly so Level 3 match scores stay mapped to `athlete_left_id` /
 * `athlete_right_id` while the `<PisteStrip>` reflects the physical red (left) / green (right)
 * apparatus sides.
 */
export function joinMatchWithLivePiste(
	match: Level3MatchPayload,
	tournament: Level3TournamentView,
	telemetry: Level2PisteLive | undefined,
	nowMs = Date.now()
): JoinedLiveMatch {
	const comp = tournament.competitions.get(match.competition_id);
	const phase = comp?.phases.get(match.phase_id);
	const isTeam = comp?.meta?.type === 'T';
	const leftEntry = lookupCompetitor(comp, match.athlete_left_id);
	const rightEntry = lookupCompetitor(comp, match.athlete_right_id);

	const refObj = match.referee_id
		? tournament.referees.find((r) => r.id === match.referee_id)
		: undefined;
	const refereeName = refObj?.name || telemetry?.fencers?.referee?.name || null;

	const useLive = Boolean(match.status === 'R' && telemetry && telemetry.online);

	// Detect if physical apparatus sides are swapped relative to Level 3 left/right.
	let swapped = false;
	if (useLive && telemetry?.fencers) {
		const liveLeftId = telemetry.fencers.left?.id;
		const liveRightId = telemetry.fencers.right?.id;
		const direct =
			matchesFencerId(liveLeftId, match.athlete_left_id) &&
			matchesFencerId(liveRightId, match.athlete_right_id);
		const flipped =
			matchesFencerId(liveLeftId, match.athlete_right_id) &&
			matchesFencerId(liveRightId, match.athlete_left_id);
		if (flipped && !direct) swapped = true;
	}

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

	const scoreLeft =
		useLive && telemetry?.score
			? swapped
				? telemetry.score.right.score
				: telemetry.score.left.score
			: matchScoreLeft;
	const scoreRight =
		useLive && telemetry?.score
			? swapped
				? telemetry.score.left.score
				: telemetry.score.right.score
			: matchScoreRight;

	const clockText = useLive
		? formatInterpolatedClock(telemetry?.clock, telemetry?.clockReceivedAt, nowMs)
		: '';
	const clockRunning = Boolean(useLive && telemetry?.clock?.running);

	const competitionTitle = comp?.meta?.title || match.competition_id;
	const phaseTitle =
		phase?.meta?.title ||
		(match.pool_id ? `Pool ${match.pool_id}` : match.phase_type === 'DE' ? 'DE' : match.phase_id);
	const context = match.pool_id ? `${phaseTitle} · Pool ${match.pool_id}` : phaseTitle;

	const legNum = telemetry?.match?.round ?? match.round;
	const team: LiveTeam | undefined =
		isTeam && (physLeftFallback?.teamName || physRightFallback?.teamName || legNum !== undefined)
			? {
					leg: legNum ?? 1,
					totalLegs: telemetry?.match?.totalRounds ?? 9,
					target: telemetry?.match?.target ?? (legNum ? legNum * 5 : 45),
					leftTeam:
						telemetry?.fencers?.leftTeam ||
						physLeftFallback?.teamName ||
						physLeftFallback?.name ||
						'',
					rightTeam:
						telemetry?.fencers?.rightTeam ||
						physRightFallback?.teamName ||
						physRightFallback?.name ||
						''
				}
			: undefined;

	const pisteState: LivePiste['state'] = useLive
		? telemetry?.clock?.running
			? 'F'
			: (telemetry?.state ?? 'H')
		: match.status === 'R'
			? 'H'
			: match.status === 'F'
				? 'E'
				: 'W';

	const piste: LivePiste = {
		piste: match.piste ?? telemetry?.piste ?? '',
		state: pisteState,
		weapon: comp?.meta?.weapon ?? telemetry?.weapon ?? '',
		stopwatch: clockText,
		priority: useLive ? (telemetry?.score?.priority ?? 'N') : 'N',
		context,
		left: liveSideFromTelemetry(
			physLeftFallback,
			useLive ? telemetry?.fencers?.left : undefined,
			useLive ? telemetry?.score?.left : undefined,
			physLeftScoreFallback,
			useLive ? (telemetry?.lights?.left.red ?? false) : false,
			useLive ? (telemetry?.lights?.left.white ?? false) : false,
			useLive ? telemetry?.uw2f?.left.p_card : undefined,
			physLeftWinner
		),
		right: liveSideFromTelemetry(
			physRightFallback,
			useLive ? telemetry?.fencers?.right : undefined,
			useLive ? telemetry?.score?.right : undefined,
			physRightScoreFallback,
			useLive ? (telemetry?.lights?.right.green ?? false) : false,
			useLive ? (telemetry?.lights?.right.white ?? false) : false,
			useLive ? telemetry?.uw2f?.right.p_card : undefined,
			physRightWinner
		),
		...(team ? { team } : {}),
		source: useLive ? 'machine' : 'log',
		updatedAt: telemetry?.updatedAt ?? nowMs
	};

	return {
		match,
		piste,
		live: useLive,
		refereeName,
		competitionId: match.competition_id,
		competitionTitle,
		phaseTitle,
		scoreLeft,
		scoreRight,
		clockText,
		clockRunning
	};
}

/** Build a display-ready `LivePiste` directly from standalone Level 2 telemetry (no Level 3 match yet). */
export function telemetryToLivePiste(telemetry: Level2PisteLive, nowMs = Date.now()): LivePiste {
	const clockText = formatInterpolatedClock(telemetry.clock, telemetry.clockReceivedAt, nowMs);
	const isTeam = telemetry.match?.type === 'T';
	const team: LiveTeam | undefined =
		isTeam && (telemetry.fencers?.leftTeam || telemetry.fencers?.rightTeam)
			? {
					leg: telemetry.match?.round ?? 1,
					totalLegs: telemetry.match?.totalRounds ?? 9,
					target: telemetry.match?.target ?? 45,
					leftTeam: telemetry.fencers?.leftTeam ?? '',
					rightTeam: telemetry.fencers?.rightTeam ?? ''
				}
			: undefined;

	return {
		piste: telemetry.piste,
		state: telemetry.clock?.running ? 'F' : telemetry.state,
		weapon: telemetry.weapon ?? telemetry.match?.weapon ?? '',
		stopwatch: clockText,
		priority: telemetry.score?.priority ?? 'N',
		context: telemetry.match?.slotLabel ?? '',
		left: liveSideFromTelemetry(
			null,
			telemetry.fencers?.left,
			telemetry.score?.left,
			null,
			telemetry.lights?.left.red ?? false,
			telemetry.lights?.left.white ?? false,
			telemetry.uw2f?.left.p_card,
			false
		),
		right: liveSideFromTelemetry(
			null,
			telemetry.fencers?.right,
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
	clientId?: string;
	createSocket?: (url: string, protocol: string) => WebSocketLike;
};

/**
 * Stateful OpenPiste Level 3 + Level 2 MQTT-over-WebSockets consumer.
 * Discovers tournaments, subscribes to all 11 Level 3 topics for the active tournament,
 * and dynamically manages Level 2 piste subscriptions for running matches (§19).
 */
export class Level3LiveFeed {
	readonly store = new Level3Store();
	private readonly pisteState = new Map<string, Level2PisteLive>();
	private readonly listeners = new Set<() => void>();
	private readonly client: MqttWsClient;
	private readonly explicitPrefix: string;

	private state: MqttWsState = 'disconnected';
	private lastError: string | null = null;
	private selectedTournamentKey: string | null = null;
	private watchAllPistes: boolean;
	private pinnedPiste: string | null;
	private messageCount = 0;

	private subscribedTournamentRoot: string | null = null;
	private readonly subscribedPisteKeys = new Set<string>();

	constructor(options: Level3LiveFeedOptions) {
		this.explicitPrefix = normalizePrefix(options.prefix);
		this.watchAllPistes = Boolean(options.watchAllPistes);
		this.pinnedPiste = options.pinnedPiste?.trim() || null;

		const clientOpts: MqttWsClientOptions = {
			url: options.url,
			...(options.clientId ? { clientId: options.clientId } : {}),
			...(options.username ? { username: options.username } : {}),
			...(options.username && options.password ? { password: options.password } : {}),
			...(options.createSocket ? { createSocket: options.createSocket } : {})
		};
		this.client = new MqttWsClient(clientOpts);

		this.client.onState((nextState, err) => {
			this.state = nextState;
			if (err) this.lastError = err;
			else if (nextState === 'connected') this.lastError = null;
			this.notify();
		});

		this.client.onMessage((msg) => {
			const text = decoder.decode(msg.payload);
			this.ingestMessage(msg.topic, text, Date.now());
		});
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
		const first = this.store.tournaments.keys().next().value;
		return typeof first === 'string' ? first : null;
	}

	getSelectedTournament(): Level3TournamentView | null {
		const key = this.getSelectedTournamentKey();
		return key ? (this.store.tournaments.get(key) ?? null) : null;
	}

	getTournaments(): { key: string; view: Level3TournamentView }[] {
		return [...this.store.tournaments.entries()].map(([key, view]) => ({ key, view }));
	}

	/** Look up Level 2 live telemetry for a piste within the active tournament's namespace. */
	getPisteTelemetry(piste: string, cloud?: CloudBridgePrefix): Level2PisteLive | undefined {
		const cKey = cloudKeyFor(cloud);
		return this.pisteState.get(`${cKey}\0${piste}`) ?? this.pisteState.get(`\0${piste}`);
	}

	/** All Level 2 pistes heard in the active tournament's namespace. */
	getAllPisteTelemetry(cloud?: CloudBridgePrefix): Level2PisteLive[] {
		const cKey = cloudKeyFor(cloud);
		const prefix = `${cKey}\0`;
		const out: Level2PisteLive[] = [];
		for (const [k, v] of this.pisteState.entries()) {
			if (k.startsWith(prefix)) out.push(v);
		}
		return out;
	}

	/** Currently active Level 2 piste subscription prefixes (for diagnostics & tests). */
	getSubscribedPistes(): string[] {
		return [...this.subscribedPisteKeys];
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
			this.subscribeTournamentRoot(this.explicitPrefix);
		} else {
			// Lightweight discovery across both local and §20 cloud-bridged brokers.
			this.client.subscribe('openpiste/+/meta', 1);
			this.client.subscribe('openpiste/+/+/+/+/+/meta', 1);
		}
		this.syncLevel2Subscriptions();
		this.client.connect();
	}

	close(): void {
		this.client.close();
	}

	setTournament(key: string): void {
		if (this.selectedTournamentKey === key) return;
		this.selectedTournamentKey = key;
		const view = this.store.tournaments.get(key);
		if (view) {
			this.subscribeTournamentRoot(tournamentTopicRoot(view));
		}
		this.syncLevel2Subscriptions();
		this.notify();
	}

	setWatchAllPistes(watch: boolean): void {
		if (this.watchAllPistes === watch) return;
		this.watchAllPistes = watch;
		this.syncLevel2Subscriptions();
	}

	setPinnedPiste(piste: string | null): void {
		const next = piste?.trim() || null;
		if (this.pinnedPiste === next) return;
		this.pinnedPiste = next;
		this.syncLevel2Subscriptions();
	}

	private subscribeTournamentRoot(root: string): void {
		if (this.subscribedTournamentRoot === root) return;
		if (this.subscribedTournamentRoot) {
			const prev = this.subscribedTournamentRoot;
			this.client.unsubscribe(`${prev}/meta`);
			this.client.unsubscribe(`${prev}/pistes`);
			this.client.unsubscribe(`${prev}/officials`);
			this.client.unsubscribe(`${prev}/competition/#`);
			this.client.unsubscribe(`${prev}/match/+`);
		}
		this.subscribedTournamentRoot = root;
		this.client.subscribe(`${root}/meta`, 1);
		this.client.subscribe(`${root}/pistes`, 1);
		this.client.subscribe(`${root}/officials`, 1);
		this.client.subscribe(`${root}/competition/#`, 1);
		this.client.subscribe(`${root}/match/+`, 1);
	}

	/** Synchronize dynamic Level 2 subscriptions with running matches + pinned/watched pistes (§19). */
	private syncLevel2Subscriptions(): void {
		const activeTournament = this.getSelectedTournament();
		const basePrefix = activeTournament
			? level2PistePrefix(activeTournament)
			: this.explicitPrefix.split('/').length === 6
				? this.explicitPrefix
				: 'openpiste';

		const desired = new Set<string>();
		if (activeTournament) {
			for (const match of activeTournament.matches.values()) {
				if (match.status === 'R' && match.piste?.trim()) {
					desired.add(`${basePrefix}/${match.piste.trim()}`);
				}
			}
			if (this.watchAllPistes) {
				for (const p of activeTournament.pistes) {
					if (p.trim()) desired.add(`${basePrefix}/${p.trim()}`);
				}
			}
		}
		if (this.pinnedPiste) {
			desired.add(`${basePrefix}/${this.pinnedPiste}`);
		}

		for (const pisteRoot of desired) {
			if (!this.subscribedPisteKeys.has(pisteRoot)) {
				this.subscribedPisteKeys.add(pisteRoot);
				for (const suffix of LEVEL2_PISTE_SUFFIXES) {
					this.client.subscribe(`${pisteRoot}/${suffix}`, 0);
				}
			}
		}
		for (const pisteRoot of this.subscribedPisteKeys) {
			if (!desired.has(pisteRoot)) {
				this.subscribedPisteKeys.delete(pisteRoot);
				for (const suffix of LEVEL2_PISTE_SUFFIXES) {
					this.client.unsubscribe(`${pisteRoot}/${suffix}`);
				}
			}
		}
	}

	/** Ingest one MQTT message (either Level 3 or Level 2, local or §20 cloud-bridged). */
	ingestMessage(topic: string, rawPayload: string, nowMs = Date.now()): boolean {
		this.messageCount += 1;

		// 1. Try Level 3 first.
		if (this.store.ingest(topic, rawPayload)) {
			if (!this.selectedTournamentKey || !this.store.tournaments.has(this.selectedTournamentKey)) {
				const firstKey = this.store.tournaments.keys().next().value;
				if (typeof firstKey === 'string') {
					this.selectedTournamentKey = firstKey;
					const view = this.store.tournaments.get(firstKey);
					if (view) this.subscribeTournamentRoot(tournamentTopicRoot(view));
				}
			}
			this.syncLevel2Subscriptions();
			this.notify();
			return true;
		}

		// 2. Try Level 2 (local or §20 cloud-bridged).
		const l2 = parseAnyLevel2Topic(topic);
		if (!l2) return false;
		if (rawPayload.trim().length === 0) return false;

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

		const key = `${cloudKeyFor(l2.cloud)}\0${l2.piste}`;
		let entry = this.pisteState.get(key);
		if (!entry) {
			entry = {
				piste: l2.piste,
				online: true,
				state: 'W',
				updatedAt: nowMs
			};
			this.pisteState.set(key, entry);
		}
		entry.updatedAt = nowMs;

		let changed = false;
		if (l2.publisher === 'apparatus') {
			switch (l2.type) {
				case 'connection': {
					entry.online = asBool(json.online, false);
					if (!entry.online) entry.state = 'W';
					changed = true;
					break;
				}
				case 'score': {
					entry.online = true;
					entry.score = {
						right: parseScoreSide(json.right),
						left: parseScoreSide(json.left),
						priority: asString(json.priority, 'N').toUpperCase() || 'N'
					};
					if (entry.state === 'W') entry.state = 'H';
					changed = true;
					break;
				}
				case 'clock': {
					entry.online = true;
					const running = asBool(json.running);
					const timeMs = asNumber(json.time_ms);
					entry.clock = {
						running,
						time_ms: timeMs,
						time: asString(json.time) || formatOpp2Time(timeMs),
						...(typeof json.ts === 'number' ? { ts: json.ts } : {})
					};
					entry.clockReceivedAt = nowMs;
					entry.state = running ? 'F' : entry.state === 'F' ? 'H' : entry.state;
					changed = true;
					break;
				}
				case 'lights': {
					entry.online = true;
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
					entry.online = true;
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
					entry.online = true;
					const w = asString(json.weapon).toUpperCase();
					if (w === 'F' || w === 'E' || w === 'S') {
						entry.weapon = w;
						changed = true;
					}
					break;
				}
				case 'control': {
					entry.online = true;
					const ev = asString(json.event).toLowerCase();
					if (ev === 'start' || ev === 'resume') entry.state = 'F';
					else if (ev === 'pause' || ev === 'halt') entry.state = 'H';
					else if (ev === 'end' || ev === 'bout_end') entry.state = 'E';
					else if (ev === 'reset') entry.state = 'W';
					changed = true;
					break;
				}
			}
		} else if (l2.publisher === 'software') {
			switch (l2.type) {
				case 'fencers': {
					const leftF = parseFencerIdentity(json.left);
					const rightF = parseFencerIdentity(json.right);
					const leftTeam =
						isRecord(json.left) && isRecord(json.left.team)
							? asString(json.left.team.name).trim()
							: '';
					const rightTeam =
						isRecord(json.right) && isRecord(json.right.team)
							? asString(json.right.team.name).trim()
							: '';
					const ref = isRecord(json.referee)
						? {
								...(asString(json.referee.id).trim()
									? { id: asString(json.referee.id).trim() }
									: {}),
								...(asString(json.referee.name).trim()
									? { name: asString(json.referee.name).trim() }
									: {}),
								...(asString(json.referee.nation).trim()
									? { nation: iocNation(asString(json.referee.nation)) }
									: {})
							}
						: undefined;
					entry.fencers = {
						...(leftF ? { left: leftF } : {}),
						...(rightF ? { right: rightF } : {}),
						...(leftTeam ? { leftTeam } : {}),
						...(rightTeam ? { rightTeam } : {}),
						...(ref ? { referee: ref } : {})
					};
					changed = true;
					break;
				}
				case 'match': {
					const w = asString(json.weapon).toUpperCase();
					const weapon = w === 'F' || w === 'E' || w === 'S' ? w : undefined;
					const rawType = asString(json.type).toUpperCase();
					const type = rawType === 'T' ? 'T' : rawType === 'I' ? 'I' : undefined;
					entry.match = {
						...(asString(json.competition).trim()
							? { competition: asString(json.competition).trim() }
							: {}),
						...(asString(json.phase).trim() ? { phase: asString(json.phase).trim() } : {}),
						...(asString(json.poultab).trim() ? { poultab: asString(json.poultab).trim() } : {}),
						...(asString(json.slot_label).trim()
							? { slotLabel: asString(json.slot_label).trim() }
							: {}),
						...(typeof json.match === 'number' ? { match: json.match } : {}),
						...(typeof json.target === 'number' ? { target: json.target } : {}),
						...(typeof json.round === 'number' ? { round: json.round } : {}),
						...(typeof json.total_rounds === 'number' ? { totalRounds: json.total_rounds } : {}),
						...(weapon ? { weapon } : {}),
						...(type ? { type } : {})
					};
					if (weapon && !entry.weapon) entry.weapon = weapon;
					changed = true;
					break;
				}
				case 'score': {
					if (!entry.score) {
						entry.score = {
							right: parseScoreSide(json.right),
							left: parseScoreSide(json.left),
							priority: asString(json.priority, 'N').toUpperCase() || 'N'
						};
						changed = true;
					}
					break;
				}
				case 'clock': {
					if (!entry.clock) {
						const timeMs = asNumber(json.time_ms);
						entry.clock = {
							running: asBool(json.running),
							time_ms: timeMs,
							time: asString(json.time) || formatOpp2Time(timeMs)
						};
						entry.clockReceivedAt = nowMs;
						changed = true;
					}
					break;
				}
			}
		}

		if (changed) this.notify();
		return changed;
	}
}
