// OpenPiste Protocol Level 2 (OPP2: native JSON over MQTT) for fency.events.
// Spec: https://github.com/OpenPiste/protocols/blob/main/docs/level2.md
// Depends only on @fency/piste (protocol-agnostic bouts, typed FIE validation, and LivePiste),
// with zero coupling to Cyrano.
import {
	boutGroup,
	boutKey,
	isBoutDone,
	matchesFencerId,
	validHits,
	validateEnding,
	type Bout,
	type EndingInput,
	type EndingSide,
	type PCardColour
} from '@fency/piste/bout';
import type { LivePiste, LiveSide, LiveTeam } from '@fency/piste/live';

export const OPP2_PROTOCOL = 'OPP2';
export const OPP2_VERSION = '1.0';
export const OPP2_DEFAULT_HOST = 'openpiste.local';
export const OPP2_DEFAULT_PORT = 1883;

export type Opp2StandardPublisher = 'apparatus' | 'software' | 'remote' | 'var' | 'scoresheet';
export type Opp2VendorPublisher = `x_${string}`;
export type Opp2Publisher = Opp2StandardPublisher | Opp2VendorPublisher;

export type Opp2Topic = {
	piste: string;
	publisher: Opp2Publisher;
	type: string;
};

export type Opp2Publish = {
	topic: string;
	payload: string;
	qos: 0 | 1;
	retain: boolean;
};

export type Opp2LightsPayload = {
	right: { green: boolean; white: boolean };
	left: { red: boolean; white: boolean };
	ts?: number;
};

export type Opp2ClockPayload = {
	running: boolean;
	time_ms: number;
	time: string;
	ts?: number;
};

export type Opp2ScoreSide = {
	score: number;
	status: string;
	yellow_card: boolean;
	red_cards: number;
	black_card: boolean;
};

export type Opp2ScorePayload = {
	right: Opp2ScoreSide;
	left: Opp2ScoreSide;
	priority: string;
};

export type Opp2FencerIdentity = {
	id: string;
	name: string;
	nation: string;
	club?: string;
	club_abbr?: string;
};

export type Opp2FencersPayload = {
	left?: { fencer?: Opp2FencerIdentity };
	right?: { fencer?: Opp2FencerIdentity };
};

export type Opp2Uw2fPayload = {
	time_ms?: number;
	time?: string;
	right: { p_card: number };
	left: { p_card: number };
};

export type Opp2MedicalPayload = {
	active: boolean;
	side: 'left' | 'right';
	duration_ms?: number;
	remaining_ms?: number;
	remaining?: string;
};

export type Opp2PisteState = {
	piste: string;
	online: boolean;
	device?: string;
	fwVersion?: string;
	state: string;
	apparatusWeapon?: string;
	score?: Opp2ScorePayload;
	lights?: Opp2LightsPayload;
	clock?: Opp2ClockPayload;
	uw2f?: Opp2Uw2fPayload;
	medical?: Opp2MedicalPayload;
	apparatusFencers?: Opp2FencersPayload;
	recoveryMatch?: Record<string, unknown>;
	liveScore?: boolean;
	/** UTC snapshots survive a sequence reset. Session clocks are not comparable across boots. */
	snapshotUtc?: SnapshotTimes;
	/** Key of the active bout last sent to this piste (`boutKey(bout)`). */
	shown: string | null;
	/** An MQTT publish is not proof the apparatus loaded the assignment (§15). */
	delivery?: { sentAt: number; failed: boolean };
	/** Active bout metadata cached for LivePiste display. */
	activeBout: Bout | null;
	/** True when the referee swapped left/right sides on the apparatus (OPP2 §15). */
	swapped: boolean;
	/** True when apparatus/fencers did not match active bout (must NAK END per §15 & §25.4). */
	fencerMismatch: boolean;
	/** Current slot_id for retained software/record messages (§17). */
	slotId: string | null;
	/** Current slot group key (`compe/phase/poultab`) for software/record. */
	slotGroup: string | null;
	/** Whether software/connection online has been announced for this piste. */
	announced: boolean;
	/** Deduplication guard so an END control isn't processed twice. */
	lastEndedSeq: number | null;
	/** Last ACK input. A lost ACK can be repeated without writing the result again. */
	confirmed?: string;
	updatedAt: number;
};

export type Opp2Result = {
	piste: string | null;
	publish: Opp2Publish[];
	record: [string, unknown][];
	liveChanged: boolean;
	urgent: boolean;
	mismatchWarning?: string;
};

const PUBLISHERS: ReadonlyMap<string, Opp2StandardPublisher> = new Map([
	['apparatus', 'apparatus'],
	['software', 'software'],
	['remote', 'remote'],
	['var', 'var'],
	['scoresheet', 'scoresheet']
]);

const INVALID_LEVEL2_SEGMENT_RE = /[/+#\0\s]/;
const VENDOR_PUBLISHER_RE = /^x_[a-zA-Z0-9_-]+$/;

function parsePublisher(raw: string): Opp2Publisher | null {
	const std = PUBLISHERS.get(raw);
	if (std) return std;
	if (raw.startsWith('x_') && VENDOR_PUBLISHER_RE.test(raw)) return `x_${raw.slice(2)}`;
	return null;
}

/**
 * Parse an OPP2 Level 2 topic `openpiste/{piste_id}/{publisher}/{message_type...}`.
 * Recognizes the five standard publisher roles plus §29.5 vendor `x_*` roles and
 * `>= 4`-segment subtopics while preserving exact 4-segment behavior.
 */
export function parseTopic(topic: string): Opp2Topic | null {
	const parts = topic.split('/');
	if (parts.length < 4 || parts[0] !== 'openpiste') return null;
	const piste = parts[1];
	const rawPublisher = parts[2];
	if (!piste || piste === '_provision' || !rawPublisher) return null;
	const publisher = parsePublisher(rawPublisher);
	if (!publisher) return null;
	const typeSegments = parts.slice(3);
	if (typeSegments.some((seg) => seg.length === 0 || INVALID_LEVEL2_SEGMENT_RE.test(seg))) {
		return null;
	}
	return { piste, publisher, type: typeSegments.join('/') };
}

export type Opp2CloudLevel2Topic = Opp2Topic & {
	cloud?: {
		country: string;
		startDate: string;
		tournamentId: string;
	};
};

function isValidLevel2Date(yearStr: string, monthStr: string, dayStr: string): boolean {
	if (!/^\d{4}$/.test(yearStr) || !/^\d{2}$/.test(monthStr) || !/^\d{2}$/.test(dayStr)) {
		return false;
	}
	const year = Number(yearStr);
	const month = Number(monthStr);
	const day = Number(dayStr);
	if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
	const dt = new Date(Date.UTC(year, month - 1, day));
	return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/**
 * Parse either a local Level 2 topic (`openpiste/{piste}/{publisher}/{type...}`) or a §20
 * cloud-bridged Level 2 topic (`openpiste/{country}/{YYYY}/{MM}/{DD}/{tid}/{piste}/{publisher}/{type...}`).
 */
export function parseAnyLevel2Topic(topic: string): Opp2CloudLevel2Topic | null {
	const local = parseTopic(topic);
	if (local) {
		return INVALID_LEVEL2_SEGMENT_RE.test(local.piste) ? null : local;
	}
	const parts = topic.split('/');
	if (parts.length < 9 || parts[0] !== 'openpiste') return null;
	const [, country, year, month, day, tournamentId, piste, rawPublisher] = parts;
	const typeSegments = parts.slice(8);
	if (
		!country ||
		!/^[A-Z]{3}$/.test(country) ||
		!year ||
		!month ||
		!day ||
		!isValidLevel2Date(year, month, day) ||
		!tournamentId ||
		tournamentId === '_provision' ||
		INVALID_LEVEL2_SEGMENT_RE.test(tournamentId) ||
		!piste ||
		piste === '_provision' ||
		INVALID_LEVEL2_SEGMENT_RE.test(piste) ||
		!rawPublisher ||
		typeSegments.length === 0 ||
		typeSegments.some((seg) => seg.length === 0 || INVALID_LEVEL2_SEGMENT_RE.test(seg))
	) {
		return null;
	}
	const publisher = parsePublisher(rawPublisher);
	if (!publisher) return null;
	return {
		piste,
		publisher,
		type: typeSegments.join('/'),
		cloud: {
			country,
			startDate: `${year}-${month}-${day}`,
			tournamentId
		}
	};
}

/**
 * URL-safe Level 3 competition identifier sanitization matching `opp3-publisher.ts` (§19).
 * Ensures Level 2 `software/match` / `software/record` `competition` matches Level 3 `competition_id`.
 */
export function level3CompetitionId(id: string, fallback = 'event'): string {
	const trimmed = id.trim();
	if (trimmed.length > 0 && !INVALID_LEVEL2_SEGMENT_RE.test(trimmed) && trimmed !== '_provision') {
		return trimmed;
	}
	const slug = trimmed
		.normalize('NFKD')
		.replaceAll(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replaceAll(/[^a-z0-9-]+/g, '-')
		.replaceAll(/-{2,}/g, '-')
		.replaceAll(/^-+|-+$/g, '');
	return slug || fallback;
}

/** Build an OPP2 Level 2 topic path. */
export const topicFor = (piste: string, publisher: Opp2Publisher, type: string) =>
	`openpiste/${piste}/${publisher}/${type}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const asNumber = (value: unknown, fallback = 0) =>
	typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const asBool = (value: unknown, fallback = false) =>
	typeof value === 'boolean' ? value : fallback;

/** IOC 3-letter uppercase ASCII nation code (OPP2 §26.1). */
export const iocNation = (nation: string) =>
	nation
		.trim()
		.toUpperCase()
		.replaceAll(/[^A-Z]/g, '')
		.slice(0, 3);

const WITHHELD_NAME = 'WITHHELD';

/** Full UTF-8 fencer display name (OPP2 §26.1 supports non-ASCII natively). */
const fencerName = (fencer: Bout['right']) =>
	fencer.hidden
		? WITHHELD_NAME
		: fencer.given && fencer.family
			? `${fencer.given[0]}. ${fencer.family}`
			: fencer.name;

const phaseTypeOf = ({ poultab, isPool }: Bout): 'pool' | 'DE' | 'repechage' | 'classification' => {
	if (isPool) return 'pool';
	if (poultab.startsWith('R')) return 'repechage';
	if (poultab.startsWith('P')) return 'classification';
	if (poultab.startsWith('A') || poultab.startsWith('F') || poultab === '3') return 'DE';
	return 'pool';
};

const slotLabelOf = (bout: Bout): string => {
	if (bout.poultab.startsWith('A')) return `Table of ${bout.poultab.slice(1)}`;
	if (bout.poultab.startsWith('R')) return `Repechage ${bout.poultab.slice(1)}`;
	if (bout.poultab.startsWith('F')) return `Finals ${bout.poultab.slice(1)}`;
	if (bout.poultab.startsWith('P')) return `Classification ${bout.poultab.slice(1)}`;
	if (!bout.isPool && bout.poultab === '3') return '3rd Place';
	return `Pool ${bout.poultab}`;
};

const matchNumberOf = (bout: Bout): number => {
	const parsed = Number.parseInt(bout.match, 10);
	const match = Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
	// Each leg is a separate scoresheet row. Keep its ID stable as more legs arrive.
	return bout.team ? (match - 1) * bout.team.totalLegs + bout.team.leg : match;
};

/** Extract UTC milliseconds from an OPP2 64-bit timestamp (OPP2 §28.6), or identify session-relative time. */
export function timestampMs(ts: unknown): { kind: 'ntp' | 'session'; ms: number } | null {
	if (typeof ts !== 'number' || !Number.isFinite(ts) || ts < 0) return null;
	if (ts >= 0x0100_0000_0000_0000) {
		return { kind: 'session', ms: ts % 0x0100_0000_0000_0000 };
	}
	return { kind: 'ntp', ms: Math.trunc(ts) };
}

/** Build `openpiste/{piste}/software/connection` (OPP2 §9, QoS 1, retained). */
export function softwareConnection(
	piste: string,
	online: boolean,
	seq: number,
	ts: number,
	swVersion = '0.1'
): Opp2Publish {
	const payload = online
		? {
				protocol: OPP2_PROTOCOL,
				version: OPP2_VERSION,
				seq,
				ts,
				online: true,
				software: 'fency.events',
				sw_version: swVersion
			}
		: { online: false };
	return {
		topic: topicFor(piste, 'software', 'connection'),
		payload: JSON.stringify(payload),
		qos: 1,
		retain: true
	};
}

/** Build `openpiste/{piste}/software/fencers` (OPP2 §15, QoS 1, not retained). */
export function softwareFencers(
	piste: string,
	bout: Bout,
	seq: number,
	ts: number,
	swapped = false
): Opp2Publish {
	const rightFencer = swapped ? bout.left : bout.right;
	const leftFencer = swapped ? bout.right : bout.left;
	const refName = bout.referee.includes('@') ? '' : bout.referee.trim();
	const common: Record<string, unknown> = {};
	const refId = bout.fullRefId ?? bout.refId;
	if (refName) {
		common.referee = {
			...(refId ? { id: refId } : {}),
			name: refName,
			...(bout.refNat ? { nation: iocNation(bout.refNat) } : {})
		};
	}
	return {
		topic: topicFor(piste, 'software', 'fencers'),
		payload: JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq,
			ts,
			left: {
				fencer: {
					id: leftFencer.id,
					name: fencerName(leftFencer),
					nation: iocNation(leftFencer.nation)
				}
			},
			right: {
				fencer: {
					id: rightFencer.id,
					name: fencerName(rightFencer),
					nation: iocNation(rightFencer.nation)
				}
			},
			...(Object.keys(common).length ? { common } : {})
		}),
		qos: 1,
		retain: false
	};
}

/** Build `openpiste/{piste}/software/match` (OPP2 §16, QoS 1, not retained). */
export function softwareMatch(piste: string, bout: Bout, seq: number, ts: number): Opp2Publish {
	const round = bout.round ? Number.parseInt(bout.round, 10) : 1;
	return {
		topic: topicFor(piste, 'software', 'match'),
		payload: JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq,
			ts,
			weapon: bout.weapon || 'E',
			type: bout.type === 'E' ? 'T' : 'I',
			competition: level3CompetitionId(bout.eventId ?? bout.compe),
			phase_type: phaseTypeOf(bout),
			phase: bout.phase,
			poule: bout.poultab,
			match: matchNumberOf(bout),
			...(bout.team ? { periods: bout.team.totalLegs } : {}),
			round: Number.isInteger(round) && round > 0 ? round : 1
		}),
		qos: 1,
		retain: false
	};
}

/** Build `openpiste/{piste}/software/score` (OPP2 §13, QoS 1, not retained) for seeding scores. */
export function softwareScore(
	piste: string,
	bout: Bout,
	seq: number,
	ts: number,
	swapped = false
): Opp2Publish {
	const hits = bout.hits ?? bout.team?.priorHits ?? [0, 0];
	const rightScore = swapped ? hits[1] : hits[0];
	const leftScore = swapped ? hits[0] : hits[1];
	const statusOf = (side: 'right' | 'left') => {
		if (!bout.winner) return 'U';
		const logical = swapped ? (side === 'right' ? 'left' : 'right') : side;
		return bout.winner === logical ? 'V' : 'D';
	};
	// A bout put back up is sent the cards it ended with; any other has none.
	const cardsOf = (side: 'right' | 'left') => {
		const fencer = (swapped ? side === 'left' : side === 'right') ? bout.right : bout.left;
		const count = (colour: string) =>
			(bout.cards ?? []).filter((card) => card.fencer === fencer.id && card.colour === colour)
				.length;
		return {
			yellow_card: count('yellow') > 0,
			red_cards: count('red'),
			black_card: count('black') > 0
		};
	};
	return {
		topic: topicFor(piste, 'software', 'score'),
		payload: JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq,
			ts,
			right: {
				score: rightScore,
				status: statusOf('right'),
				...cardsOf('right')
			},
			left: {
				score: leftScore,
				status: statusOf('left'),
				...cardsOf('left')
			},
			priority:
				rightScore === leftScore && bout.winner ? (statusOf('right') === 'V' ? 'R' : 'L') : 'N'
		}),
		qos: 1,
		retain: false
	};
}

/** Format milliseconds per OPP2 §26.1 ("M:SS" at >= 10s, "M:SS.cc" below 10s). */
export function formatOpp2Time(timeMs: number): string {
	const clamped = Math.max(0, Math.trunc(timeMs));
	const totalCs = Math.trunc(clamped / 10);
	const totalSecs = Math.trunc(totalCs / 100);
	const cs = totalCs % 100;
	const minutes = Math.trunc(totalSecs / 60);
	const seconds = totalSecs % 60;
	const ss = String(seconds).padStart(2, '0');
	if (clamped < 10_000) {
		return `${minutes}:${ss}.${String(cs).padStart(2, '0')}`;
	}
	return `${minutes}:${ss}`;
}

/** Build `openpiste/{piste}/software/clock` (OPP2 §11, QoS 1, not retained) to seed a paused stopwatch. */
export function softwareClock(
	piste: string,
	seq: number,
	ts: number,
	timeMs = 180_000
): Opp2Publish {
	const clamped = Math.max(0, Math.trunc(timeMs));
	return {
		topic: topicFor(piste, 'software', 'clock'),
		payload: JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq,
			ts,
			running: false,
			time_ms: clamped,
			time: formatOpp2Time(clamped)
		}),
		qos: 1,
		retain: false
	};
}

/** Build `openpiste/{piste}/software/uw2f` (OPP2 §19, QoS 1, not retained) to seed/reset passivity timer & P-cards. */
export function softwareUw2f(
	piste: string,
	seq: number,
	ts: number,
	timeMs = 0,
	rightPCard = 0,
	leftPCard = 0
): Opp2Publish {
	const clamped = Math.max(0, Math.trunc(timeMs));
	return {
		topic: topicFor(piste, 'software', 'uw2f'),
		payload: JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq,
			ts,
			time_ms: clamped,
			time: formatOpp2Time(clamped),
			right: { p_card: Math.max(0, Math.trunc(rightPCard)) },
			left: { p_card: Math.max(0, Math.trunc(leftPCard)) }
		}),
		qos: 1,
		retain: false
	};
}

/** Build `openpiste/{piste}/software/record` (OPP2 §17, QoS 1, retained). */
export function softwareRecord(
	piste: string,
	slotId: string,
	slotBouts: Bout[],
	activeBoutId: number | null,
	seq: number,
	ts: number,
	swappedBoutKey?: string | ReadonlySet<string> | null
): Opp2Publish {
	const first = slotBouts[0];
	const refName = first && !first.referee.includes('@') ? first.referee.trim() : '';
	const refId = first?.fullRefId ?? first?.refId;
	const payload: Record<string, unknown> = {
		protocol: OPP2_PROTOCOL,
		version: OPP2_VERSION,
		seq,
		ts,
		slot_id: slotId,
		competition: first ? level3CompetitionId(first.eventId ?? first.compe) : '',
		phase_type: first ? phaseTypeOf(first) : 'pool',
		...(first ? { label: slotLabelOf(first) } : {}),
		...(activeBoutId !== null ? { active_bout: activeBoutId } : {}),
		...(refName
			? {
					referee: {
						...(refId ? { id: refId } : {}),
						name: refName,
						...(first?.refNat ? { nation: iocNation(first.refNat) } : {})
					}
				}
			: {}),
		bouts: slotBouts.map((bout, index) => {
			const id = matchNumberOf(bout) || index + 1;
			const isSwapped =
				typeof swappedBoutKey === 'string'
					? swappedBoutKey === boutKey(bout)
					: (swappedBoutKey?.has(boutKey(bout)) ?? false);
			const left = isSwapped ? bout.right : bout.left;
			const right = isSwapped ? bout.left : bout.right;
			const result =
				bout.hits && (bout.winner || bout.finished)
					? {
							left_score: isSwapped ? bout.hits[0] : bout.hits[1],
							right_score: isSwapped ? bout.hits[1] : bout.hits[0],
							left_status: bout.winner ? ((bout.winner === 'left') !== isSwapped ? 'V' : 'D') : 'U',
							right_status: bout.winner
								? (bout.winner === 'right') !== isSwapped
									? 'V'
									: 'D'
								: 'U'
						}
					: null;
			return {
				id,
				left: {
					id: left.id,
					name: fencerName(left),
					nation: iocNation(left.nation)
				},
				right: {
					id: right.id,
					name: fencerName(right),
					nation: iocNation(right.nation)
				},
				result
			};
		})
	};
	return {
		topic: topicFor(piste, 'software', 'record'),
		payload: JSON.stringify(payload),
		qos: 1,
		retain: true
	};
}

/** Build `openpiste/{piste}/software/control` ACK or NAK (OPP2 §24, QoS 1, not retained). */
export function softwareControl(
	piste: string,
	command: 'ACK' | 'NAK',
	seq: number,
	ts: number
): Opp2Publish {
	return {
		topic: topicFor(piste, 'software', 'control'),
		payload: JSON.stringify({
			protocol: OPP2_PROTOCOL,
			version: OPP2_VERSION,
			seq,
			ts,
			command
		}),
		qos: 1,
		retain: false
	};
}

/** Topics are delivered independently. A later clock must not suppress a valid score. */
export type SnapshotTimes = Partial<Record<'score' | 'clock' | 'fencers' | 'state', number>>;
export function isSnapshot(type: string): type is keyof SnapshotTimes {
	return type === 'score' || type === 'clock' || type === 'fencers' || type === 'state';
}

export function hasScore(side: unknown): side is Record<string, unknown> & { score: number } {
	return isRecord(side) && validHits(side.score);
}
function parseScoreSide(side: Record<string, unknown> & { score: number }): Opp2ScoreSide {
	return {
		score: side.score,
		status: asString(side.status, 'U').toUpperCase() || 'U',
		yellow_card: asBool(side.yellow_card, false),
		red_cards: Math.max(0, Math.min(9, Math.trunc(asNumber(side.red_cards, 0)))),
		black_card: asBool(side.black_card, false)
	};
}

function parseFencerIdentity(raw: unknown): Opp2FencerIdentity | undefined {
	if (!isRecord(raw)) return undefined;
	const id = asString(raw.id).trim();
	const name = asString(raw.name).trim();
	if (!id && !name) return undefined;
	return {
		id,
		name,
		nation: asString(raw.nation).trim(),
		...(typeof raw.club === 'string' ? { club: raw.club } : {}),
		...(typeof raw.club_abbr === 'string' ? { club_abbr: raw.club_abbr } : {})
	};
}

const pCardFromOrdinal = (count: number | undefined): PCardColour | null => {
	if (!count || count <= 0) return null;
	// §19 carries ordinals. Under FIE t.124 (2026–27) the first sanction is red.
	if (count === 1) return 'p-red';
	return 'p-black';
};

/** LiveSide also serves Cyrano, whose numeric codes are colours rather than ordinals. */
export function pCardDisplay(count: number | undefined): string {
	const card = pCardFromOrdinal(count);
	return card === 'p-red' ? 'R' : card === 'p-black' ? 'B' : '';
}

const endingSideOf = (
	id: string,
	sideScore: Opp2ScoreSide | undefined,
	pCardCount: number | undefined
): EndingSide => ({
	id,
	score: sideScore?.score ?? 0,
	status: sideScore?.status ?? 'U',
	yellow: sideScore?.yellow_card ?? false,
	red: sideScore?.red_cards ?? 0,
	black: sideScore?.black_card ?? false,
	pCard: pCardFromOrdinal(pCardCount),
	reserve: false
});

/** Build a typed EndingInput directly from accumulated OPP2 state (no Cyrano conversion). */
function toEndingInput(pisteState: Opp2PisteState, bout: Bout): EndingInput {
	const expectedRight = pisteState.swapped ? bout.left : bout.right;
	const expectedLeft = pisteState.swapped ? bout.right : bout.left;
	const rightId = pisteState.apparatusFencers?.right?.fencer?.id || expectedRight.id;
	const leftId = pisteState.apparatusFencers?.left?.fencer?.id || expectedLeft.id;
	// A team retains its P-red on the machine between legs. Only log a new sanction.
	const sanction = (count?: number) => (count === 1 && bout.team?.priorPCards ? 0 : count);
	const rawPriority = pisteState.score?.priority;
	const priority = rawPriority === 'R' ? 'right' : rawPriority === 'L' ? 'left' : null;
	return {
		right: endingSideOf(rightId, pisteState.score?.right, sanction(pisteState.uw2f?.right.p_card)),
		left: endingSideOf(leftId, pisteState.score?.left, sanction(pisteState.uw2f?.left.p_card)),
		priority
	};
}

const liveSideFrom = (
	fencer: Bout['right'] | null,
	appFencer: Opp2FencerIdentity | undefined,
	scoreSide: Opp2ScoreSide | undefined,
	light: boolean,
	white: boolean,
	pCard: number | undefined
): LiveSide => ({
	name: fencer?.hidden ? WITHHELD_NAME : appFencer?.name || (fencer ? fencerName(fencer) : ''),
	nation: appFencer?.nation || (fencer ? iocNation(fencer.nation) : ''),
	score: scoreSide !== undefined ? String(scoreSide.score) : '',
	status: scoreSide?.black_card ? 'E' : (scoreSide?.status ?? ''),
	yellow: scoreSide?.yellow_card ?? false,
	red: (scoreSide?.red_cards ?? 0) > 0,
	light,
	white,
	pcard: pCardDisplay(pCard)
});

/** Convert an OPP2 piste state into Fency's display-ready LivePiste snapshot. */
export function opp2ToLivePiste(pisteState: Opp2PisteState, bout?: Bout | null): LivePiste {
	const active = bout ?? pisteState.activeBout;
	const swapped = pisteState.swapped;
	const rightFencer = active ? (swapped ? active.left : active.right) : null;
	const leftFencer = active ? (swapped ? active.right : active.left) : null;

	const team: LiveTeam | undefined = active?.team
		? {
				leg: active.team.leg,
				totalLegs: active.team.totalLegs,
				target: active.target,
				rightTeam: swapped
					? active.team.leftTeamHidden
						? WITHHELD_NAME
						: active.team.leftTeam
					: active.team.rightTeamHidden
						? WITHHELD_NAME
						: active.team.rightTeam,
				leftTeam: swapped
					? active.team.rightTeamHidden
						? WITHHELD_NAME
						: active.team.rightTeam
					: active.team.leftTeamHidden
						? WITHHELD_NAME
						: active.team.leftTeam
			}
		: undefined;

	const context = active
		? active.poultab.startsWith('A')
			? `T${active.poultab.slice(1)}`
			: !active.isPool && active.poultab === '3'
				? '3rd'
				: `Pool ${active.poultab}${active.match ? ` · #${active.match}` : ''}`
		: '';

	return {
		piste: pisteState.piste,
		state: pisteState.state,
		weapon: active?.weapon || pisteState.apparatusWeapon || '',
		stopwatch: pisteState.clock?.time ?? '',
		priority: pisteState.score?.priority ?? 'N',
		context,
		right: liveSideFrom(
			rightFencer,
			pisteState.apparatusFencers?.right?.fencer,
			pisteState.score?.right,
			pisteState.lights?.right.green ?? false,
			pisteState.lights?.right.white ?? false,
			pisteState.uw2f?.right.p_card
		),
		left: liveSideFrom(
			leftFencer,
			pisteState.apparatusFencers?.left?.fencer,
			pisteState.score?.left,
			pisteState.lights?.left.red ?? false,
			pisteState.lights?.left.white ?? false,
			pisteState.uw2f?.left.p_card
		),
		...(team ? { team } : {}),
		source: 'machine',
		updatedAt: pisteState.updatedAt
	};
}

function matchesAssignment(json: Record<string, unknown>, active: Bout) {
	const rawComp = active.eventId ?? active.compe;
	const expectedComp = level3CompetitionId(rawComp);
	return (
		(json.competition === expectedComp || json.competition === rawComp) &&
		json.poule === active.poultab &&
		json.phase === active.phase &&
		json.match === matchNumberOf(active) &&
		json.round === Number(active.round || 1) &&
		json.phase_type === phaseTypeOf(active)
	);
}

const MAX_SEEN_SEQ = 256;

type SeenSeqWindow = {
	connection?: { seq: number; ts: number | null };
	set: Set<number>;
	order: number[];
	maxSeq: number;
	lastTs: number | null;
	lastWallAt: number;
};

/**
 * Stateful OpenPiste Level 2 (OPP2) session for competition management software.
 * Tracks per-piste accumulated MQTT state, QoS 1 sequence deduplication (§27),
 * fencer swap / mismatch validation (§15, §25.4), and bout control (§24, §25).
 */
export class Opp2Session {
	private seq = 0;
	private readonly pistes = new Map<string, Opp2PisteState>();
	private readonly slots = new Map<string, { slotId: string; swaps: Set<string> }>();
	private readonly seenSeq = new Map<string, SeenSeqWindow>();
	private swVersion: string;
	private readonly makeSlotId: () => string;

	constructor(options?: { swVersion?: string; makeSlotId?: () => string }) {
		this.swVersion = options?.swVersion ?? '0.1';
		this.makeSlotId =
			options?.makeSlotId ??
			(() =>
				typeof globalThis.crypto?.randomUUID === 'function'
					? globalThis.crypto.randomUUID()
					: `slot-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`);
	}

	/** Updates the advertised software version (e.g. once DesktopConfig loads the Tauri release version). */
	setSwVersion(version: string) {
		const trimmed = version.trim();
		if (trimmed) this.swVersion = trimmed;
	}

	private nextSeq() {
		this.seq = (this.seq + 1) >>> 0 || 1;
		return this.seq;
	}

	/** Reset competition-bound state (shown bouts, slots, swaps) when switching competitions. */
	resetCompetition() {
		this.slots.clear();
		for (const piste of this.pistes.values()) {
			piste.shown = null;
			piste.delivery = undefined;
			piste.activeBout = null;
			piste.swapped = false;
			piste.fencerMismatch = false;
			piste.slotId = null;
			piste.slotGroup = null;
			piste.lastEndedSeq = null;
			piste.confirmed = undefined;
			piste.apparatusFencers = undefined;
			piste.recoveryMatch = undefined;
			piste.liveScore = false;
			piste.snapshotUtc = undefined;
			piste.score = undefined;
			piste.uw2f = undefined;
		}
	}

	/** Current OPP2 state for all heard pistes. */
	allPistes(): Opp2PisteState[] {
		return [...this.pistes.values()];
	}

	/** Current OPP2 state for one piste, if heard. */
	getPiste(piste: string): Opp2PisteState | undefined {
		return this.pistes.get(piste);
	}

	/** Build offline software/connection messages for all announced pistes (for graceful disconnect). */
	offlineAnnouncements(now = Date.now()): Opp2Publish[] {
		const out: Opp2Publish[] = [];
		for (const piste of this.pistes.values()) {
			if (!piste.announced) continue;
			piste.announced = false;
			out.push(softwareConnection(piste.piste, false, this.nextSeq(), now, this.swVersion));
		}
		return out;
	}

	/**
	 * Build online software/connection messages for a list of pistes.
	 * Pass `{ force: false }` on routine state refreshes to announce only newly added pistes.
	 */
	announceOnline(
		pisteNames: string[],
		now = Date.now(),
		options?: { force?: boolean }
	): Opp2Publish[] {
		const force = options?.force ?? true;
		const out: Opp2Publish[] = [];
		for (const name of pisteNames) {
			const trimmed = name.trim();
			if (!trimmed) continue;
			const state = this.ensurePiste(trimmed, now);
			if (!force && state.announced) continue;
			state.announced = true;
			out.push(softwareConnection(trimmed, true, this.nextSeq(), now, this.swVersion));
		}
		return out;
	}

	private ensurePiste(piste: string, now: number): Opp2PisteState {
		let existing = this.pistes.get(piste);
		if (!existing) {
			existing = {
				piste,
				online: true,
				state: 'W',
				shown: null,
				activeBout: null,
				swapped: false,
				fencerMismatch: false,
				slotId: null,
				slotGroup: null,
				announced: false,
				lastEndedSeq: null,
				updatedAt: now
			};
			this.pistes.set(piste, existing);
		}
		return existing;
	}

	/**
	 * Deduplicate live QoS 1 messages per OPP2 §27.3-27.4.
	 * Uses a bounded seen-seq window rather than a strict cross-topic high-water mark so
	 * retained broker bursts (delivered in topic order) and concurrent device publish queues
	 * (e.g. control vs score) are never dropped as false duplicates.
	 */
	private isDuplicate(
		piste: string,
		publisher: Opp2Publisher,
		seq: number | null,
		ts: number | null,
		now: number,
		isReconnect: boolean,
		retained: boolean
	): boolean {
		if (seq === null || (retained && !isReconnect)) return false;
		const key = `${piste}/${publisher}`;
		const prev = this.seenSeq.get(key);
		const state = this.pistes.get(piste);
		// A retained online message can be the first notice of a reboot (§27.4).
		// Replaying the same announcement while online must not reopen a completed END.
		if (isReconnect && state?.online && prev?.connection?.seq === seq && prev.connection.ts === ts)
			return false;
		const reset = () => {
			if (publisher === 'apparatus' && state) {
				state.lastEndedSeq = null;
				if (isReconnect) {
					state.liveScore = false;
					state.recoveryMatch = undefined;
				}
			}
			this.seenSeq.set(key, {
				connection: isReconnect ? { seq, ts } : prev?.connection,
				set: new Set([seq]),
				order: [seq],
				maxSeq: seq,
				lastTs: ts,
				lastWallAt: now
			});
		};
		if (!prev || isReconnect) {
			reset();
			return false;
		}
		if (prev.maxSeq > 0xffff_ff00 && seq < 0x0000_0100) {
			reset();
			return false;
		}
		if (seq <= 5 && prev.maxSeq > 5) {
			const ntpAdvanced = ts !== null && prev.lastTs !== null && ts > prev.lastTs + 1000;
			const wallAdvanced = (ts === null || prev.lastTs === null) && now > prev.lastWallAt + 1000;
			if (ntpAdvanced || wallAdvanced) {
				reset();
				return false;
			}
		}
		if (prev.set.has(seq)) return true;
		prev.set.add(seq);
		prev.order.push(seq);
		if (prev.order.length > MAX_SEEN_SEQ) {
			const oldest = prev.order.shift();
			if (oldest !== undefined) prev.set.delete(oldest);
		}
		if (seq > prev.maxSeq) prev.maxSeq = seq;
		if (ts !== null) prev.lastTs = ts;
		prev.lastWallAt = now;
		return false;
	}

	private slotFor(pisteState: Opp2PisteState, bouts: Bout[], target: Bout) {
		const targetGroup = boutGroup(target);
		const slotBouts = bouts.filter(
			(b) =>
				b.eventId === target.eventId && b.drawId === target.drawId && boutGroup(b) === targetGroup
		);
		// A slot follows its draw and match range across pistes (§17). A split pool
		// has different match numbers on each piste. New relay legs share a match.
		const matches = [...new Set(slotBouts.map((b) => b.match))].toSorted();
		const key = JSON.stringify([target.eventId, target.drawId, targetGroup, matches]);
		const slot = this.slots.get(key) ?? { slotId: this.makeSlotId(), swaps: new Set<string>() };
		this.slots.set(key, slot);
		pisteState.slotGroup = targetGroup;
		pisteState.slotId = slot.slotId;
		return { ...slot, slotBouts };
	}

	/** A redraw can reuse a bout key for a different pair. */
	pendingBout(piste: string, bouts: Bout[]) {
		const state = this.pistes.get(piste);
		if (!state?.delivery) return;
		return this.assigned(state, bouts);
	}

	/** Replay only the identifying data. Never reseed scores, clocks or cards on a retry. */
	resendBout(piste: string, bouts: Bout[], now: number): Opp2Publish[] {
		const state = this.pistes.get(piste);
		if (!state?.online || state.state !== 'W' || !state.delivery) return [];
		const bout = this.pendingBout(piste, bouts);
		if (!bout) return [];
		state.delivery = { sentAt: now, failed: false };
		return [
			softwareFencers(piste, bout, this.nextSeq(), now, state.swapped),
			softwareMatch(piste, bout, this.nextSeq(), now)
		];
	}

	private publishBoutAssignment(
		pisteState: Opp2PisteState,
		bouts: Bout[],
		bout: Bout,
		now: number,
		includeActiveBout: boolean
	): Opp2Publish[] {
		const publish: Opp2Publish[] = [];
		pisteState.shown = boutKey(bout);
		pisteState.delivery = isBoutDone(bout) ? undefined : { sentAt: now, failed: false };
		pisteState.activeBout = bout;
		// §15 allows the apparatus to omit an identity echo on a fresh assignment.
		pisteState.apparatusFencers = undefined;
		pisteState.recoveryMatch = undefined;
		pisteState.confirmed = undefined;
		const { slotId, slotBouts, swaps } = this.slotFor(pisteState, bouts, bout);
		const swapped = swaps.has(boutKey(bout));
		pisteState.swapped = swapped;
		pisteState.fencerMismatch = false;
		pisteState.lastEndedSeq = null;
		pisteState.score = undefined;

		publish.push(
			softwareFencers(pisteState.piste, bout, this.nextSeq(), now, swapped),
			softwareMatch(pisteState.piste, bout, this.nextSeq(), now),
			softwareScore(pisteState.piste, bout, this.nextSeq(), now, swapped)
		);
		if (!bout.hits) publish.push(softwareClock(pisteState.piste, this.nextSeq(), now, 180_000));
		const ordinal = (id: string) => {
			if (bout.team)
				return bout.team.pCard === 'p-black'
					? 2
					: bout.team.pCard === 'p-red' || bout.team.priorPCards
						? 1
						: 0;
			const cards = bout.cards?.filter((c) => c.fencer === id);
			return cards?.some((c) => c.colour === 'p-black')
				? 2
				: cards?.some((c) => c.colour === 'p-red')
					? 1
					: 0;
		};
		const right = ordinal(swapped ? bout.left.id : bout.right.id),
			left = ordinal(swapped ? bout.right.id : bout.left.id);
		pisteState.uw2f =
			right || left ? { right: { p_card: right }, left: { p_card: left } } : undefined;
		publish.push(softwareUw2f(pisteState.piste, this.nextSeq(), now, 0, right, left));

		const activeId = includeActiveBout ? matchNumberOf(bout) : null;
		publish.push(
			softwareRecord(pisteState.piste, slotId, slotBouts, activeId, this.nextSeq(), now, swaps)
		);
		return publish;
	}

	/** Handle one incoming MQTT message on an `openpiste/...` topic. */
	onMessage(
		topic: string,
		rawPayload: string,
		bouts: Bout[],
		now = Date.now(),
		options?: { retained?: boolean }
	): Opp2Result {
		const empty: Opp2Result = {
			piste: null,
			publish: [],
			record: [],
			liveChanged: false,
			urgent: false
		};
		const parsedTopic = parseTopic(topic);
		if (!parsedTopic) return empty;
		if (parsedTopic.publisher === 'software' || parsedTopic.publisher.startsWith('x_'))
			return empty;
		// One-shot commands are never state to restore from a broker snapshot.
		if (options?.retained && parsedTopic.type === 'control') return empty;

		let json: unknown;
		try {
			json = JSON.parse(rawPayload);
		} catch {
			return empty;
		}
		if (!isRecord(json)) return empty;

		const isMinimalOffline =
			parsedTopic.type === 'connection' && json.online === false && json.protocol === undefined;
		if (!isMinimalOffline && json.protocol !== OPP2_PROTOCOL) return empty;

		const seq = typeof json.seq === 'number' && Number.isInteger(json.seq) ? json.seq : null;
		const tsInfo = timestampMs(json.ts);
		const ts = tsInfo?.kind === 'ntp' ? tsInfo.ms : null;

		// Reject pre-reboot retries before they can pollute the new sequence window
		// (including consuming a sequence number that belongs to a later END).
		const snapshot =
			parsedTopic.publisher === 'apparatus' && isSnapshot(parsedTopic.type)
				? parsedTopic.type
				: undefined;
		if (snapshot && ts !== null) {
			const previous = this.pistes.get(parsedTopic.piste)?.snapshotUtc?.[snapshot];
			if (previous !== undefined && ts < previous) return empty;
		}
		const isReconnect =
			parsedTopic.publisher === 'apparatus' &&
			parsedTopic.type === 'connection' &&
			json.online === true;

		if (
			this.isDuplicate(
				parsedTopic.piste,
				parsedTopic.publisher,
				seq,
				ts,
				now,
				isReconnect,
				Boolean(options?.retained)
			)
		) {
			return empty;
		}

		const pisteState = this.ensurePiste(parsedTopic.piste, now);
		if (snapshot === 'score' && options?.retained && pisteState.liveScore) return empty;
		if (snapshot && ts !== null) (pisteState.snapshotUtc ??= {})[snapshot] = ts;
		pisteState.updatedAt = now;
		const publish: Opp2Publish[] = [];
		const record: [string, unknown][] = [];
		let liveChanged = false;
		let urgent = false;
		let mismatchWarning: string | undefined;

		if (!pisteState.announced && parsedTopic.publisher === 'apparatus') {
			pisteState.announced = true;
			publish.push(softwareConnection(pisteState.piste, true, this.nextSeq(), now, this.swVersion));
		}

		if (parsedTopic.publisher === 'apparatus') {
			switch (parsedTopic.type) {
				case 'connection': {
					const online = asBool(json.online, false);
					const changed = pisteState.online !== online;
					pisteState.online = online;
					if (online) {
						if (typeof json.device === 'string') pisteState.device = json.device;
						if (typeof json.fw_version === 'string') pisteState.fwVersion = json.fw_version;
						pisteState.announced = true;
						if (!publish.length) {
							publish.push(
								softwareConnection(pisteState.piste, true, this.nextSeq(), now, this.swVersion)
							);
						}
					} else {
						pisteState.fencerMismatch = false;
					}
					liveChanged = changed;
					urgent = changed;
					break;
				}
				case 'match': {
					// §16: the machine echoes what it loaded. The same pair may meet again in DE.
					const active = pisteState.activeBout;
					if (active && !options?.retained && matchesAssignment(json, active))
						pisteState.delivery = undefined;
					if (!active && !pisteState.confirmed && pisteState.online) {
						pisteState.recoveryMatch = json;
						if (pisteState.apparatusFencers) {
							mismatchWarning = this.reconcileFencers(pisteState, bouts, now, publish);
							liveChanged = true;
							urgent = true;
						}
					}
					const weapon = asString(json.weapon).toUpperCase();
					if (weapon === 'F' || weapon === 'E' || weapon === 'S') {
						const changed = pisteState.apparatusWeapon !== weapon;
						pisteState.apparatusWeapon = weapon;
						liveChanged ||= changed;
					}
					break;
				}
				case 'lights': {
					const right = isRecord(json.right) ? json.right : {};
					const left = isRecord(json.left) ? json.left : {};
					const next: Opp2LightsPayload = {
						right: { green: asBool(right.green), white: asBool(right.white) },
						left: { red: asBool(left.red), white: asBool(left.white) },
						...(typeof json.ts === 'number' ? { ts: json.ts } : {})
					};
					const prev = pisteState.lights;
					const changed =
						!prev ||
						prev.right.green !== next.right.green ||
						prev.right.white !== next.right.white ||
						prev.left.red !== next.left.red ||
						prev.left.white !== next.left.white;
					pisteState.lights = next;
					liveChanged = true;
					urgent = changed;
					break;
				}
				case 'clock': {
					pisteState.clock = {
						running: asBool(json.running),
						time_ms: asNumber(json.time_ms),
						time: asString(json.time, '0:00'),
						...(typeof json.ts === 'number' ? { ts: json.ts } : {})
					};
					liveChanged = true;
					break;
				}
				case 'score': {
					if (!options?.retained) pisteState.liveScore = true;
					// Never commit the previous valid score after a malformed correction.
					if (!hasScore(json.right) || !hasScore(json.left)) {
						pisteState.score = undefined;
						liveChanged = true;
						urgent = true;
						break;
					}
					const next: Opp2ScorePayload = {
						right: parseScoreSide(json.right),
						left: parseScoreSide(json.left),
						priority: asString(json.priority, 'N').toUpperCase() || 'N'
					};
					const prev = pisteState.score;
					const changed =
						!prev ||
						prev.right.score !== next.right.score ||
						prev.left.score !== next.left.score ||
						prev.priority !== next.priority ||
						prev.right.yellow_card !== next.right.yellow_card ||
						prev.left.yellow_card !== next.left.yellow_card ||
						prev.right.red_cards !== next.right.red_cards ||
						prev.left.red_cards !== next.left.red_cards ||
						prev.right.black_card !== next.right.black_card ||
						prev.left.black_card !== next.left.black_card;
					pisteState.score = next;
					liveChanged = true;
					urgent = changed;
					break;
				}
				case 'uw2f': {
					const right = isRecord(json.right) ? json.right : {};
					const left = isRecord(json.left) ? json.left : {};
					pisteState.uw2f = {
						...(typeof json.time_ms === 'number' ? { time_ms: json.time_ms } : {}),
						...(typeof json.time === 'string' ? { time: json.time } : {}),
						right: { p_card: Math.max(0, Math.trunc(asNumber(right.p_card, 0))) },
						left: { p_card: Math.max(0, Math.trunc(asNumber(left.p_card, 0))) }
					};
					liveChanged = true;
					urgent = true;
					break;
				}
				case 'medical': {
					const side = json.side === 'left' || json.side === 'right' ? json.side : 'left';
					pisteState.medical = {
						active: asBool(json.active),
						side,
						...(typeof json.duration_ms === 'number' ? { duration_ms: json.duration_ms } : {}),
						...(typeof json.remaining_ms === 'number' ? { remaining_ms: json.remaining_ms } : {}),
						...(typeof json.remaining === 'string' ? { remaining: json.remaining } : {})
					};
					liveChanged = true;
					break;
				}
				case 'state': {
					const nextState = asString(json.state, 'W').toUpperCase() || 'W';
					const changed = pisteState.state !== nextState;
					pisteState.state = nextState;
					liveChanged = true;
					urgent = changed;
					break;
				}
				case 'fencers': {
					if (!pisteState.online) break;
					const leftObj = isRecord(json.left) ? parseFencerIdentity(json.left.fencer) : undefined;
					const rightObj = isRecord(json.right)
						? parseFencerIdentity(json.right.fencer)
						: undefined;
					pisteState.apparatusFencers = {
						...(leftObj ? { left: { fencer: leftObj } } : {}),
						...(rightObj ? { right: { fencer: rightObj } } : {})
					};
					if (!leftObj && !rightObj) break;

					// Identities cannot reopen an acknowledged bout. PREV is explicit.
					if (pisteState.confirmed) break;
					mismatchWarning = this.reconcileFencers(pisteState, bouts, now, publish);
					liveChanged = true;
					urgent = true;
					break;
				}
				case 'control': {
					const command = asString(json.command).toUpperCase();
					const side = json.side === 'left' || json.side === 'right' ? json.side : undefined;
					this.handleControl(pisteState, command, side, seq, bouts, now, publish, record);
					liveChanged = true;
					urgent = true;
					break;
				}
				default:
					break;
			}
		} else if (parsedTopic.publisher === 'scoresheet' && parsedTopic.type === 'control') {
			const command = asString(json.command).toUpperCase();
			const side = json.side === 'left' || json.side === 'right' ? json.side : undefined;
			if (command === 'RESERVE' && side) {
				this.handleReserve(pisteState, side, bouts, now, publish, record);
				liveChanged = true;
				urgent = true;
			}
		}

		return {
			piste: pisteState.piste,
			publish,
			record,
			liveChanged,
			urgent,
			...(mismatchWarning ? { mismatchWarning } : {})
		};
	}

	private reconcileFencers(
		pisteState: Opp2PisteState,
		bouts: Bout[],
		now: number,
		publish: Opp2Publish[]
	) {
		const leftObj = pisteState.apparatusFencers?.left?.fencer;
		const rightObj = pisteState.apparatusFencers?.right?.fencer;
		let mismatchWarning: string | undefined;
		let active = this.assigned(pisteState, bouts) ?? null;
		// After a software restart recover only an unfinished bout.
		if (!active && !pisteState.shown && leftObj?.id && rightObj?.id) {
			const theirs = bouts.filter(
				(b) =>
					(matchesFencerId(leftObj.id, b.left, b.team?.leftReserve) &&
						matchesFencerId(rightObj.id, b.right, b.team?.rightReserve)) ||
					(matchesFencerId(leftObj.id, b.right, b.team?.rightReserve) &&
						matchesFencerId(rightObj.id, b.left, b.team?.leftReserve))
			);
			const hint = pisteState.recoveryMatch;
			const candidates = theirs.filter(
				(b) => !isBoutDone(b) && (!hint || matchesAssignment(hint, b))
			);
			active = candidates.length === 1 ? (candidates[0] ?? null) : null;
			if (active) {
				pisteState.confirmed = undefined;
				pisteState.shown = boutKey(active);
				pisteState.activeBout = active;
			}
		}
		// A finished bout is still a bout: PREV puts one back up to correct.
		if (!active) {
			pisteState.fencerMismatch = true;
			return `Piste ${pisteState.piste}: unexpected fencer assignment from apparatus`;
		}
		const gotLeft = leftObj?.id ?? '';
		const gotRight = rightObj?.id ?? '';
		const matchesOriginal =
			matchesFencerId(gotLeft, active.left, active.team?.leftReserve) &&
			matchesFencerId(gotRight, active.right, active.team?.rightReserve);
		const matchesSwapped =
			matchesFencerId(gotLeft, active.right, active.team?.rightReserve) &&
			matchesFencerId(gotRight, active.left, active.team?.leftReserve);

		if (matchesOriginal && matchesSwapped) {
			pisteState.fencerMismatch = true;
			mismatchWarning = `Piste ${pisteState.piste}: ambiguous apparatus fencer IDs (${gotLeft}/${gotRight})`;
		} else if (matchesOriginal || matchesSwapped) {
			pisteState.fencerMismatch = false;
			if (pisteState.swapped !== matchesSwapped) {
				pisteState.swapped = matchesSwapped;
				const { slotId, slotBouts, swaps } = this.slotFor(pisteState, bouts, active);
				if (matchesSwapped) swaps.add(boutKey(active));
				else swaps.delete(boutKey(active));
				publish.push(
					softwareFencers(pisteState.piste, active, this.nextSeq(), now, matchesSwapped),
					softwareRecord(
						pisteState.piste,
						slotId,
						slotBouts,
						matchNumberOf(active),
						this.nextSeq(),
						now,
						swaps
					)
				);
			}
		} else {
			pisteState.fencerMismatch = true;
			mismatchWarning = `Piste ${pisteState.piste}: apparatus fencers (${gotLeft}/${gotRight}) do not match assigned bout`;
		}
		return mismatchWarning;
	}
	/** Cached bouts are for display. Only the current draw on this piste may receive writes. */
	private assigned(state: Opp2PisteState, bouts: Bout[]) {
		const active = state.activeBout;
		if (!active || !state.shown) return undefined;
		return bouts.find(
			(b) =>
				boutKey(b) === state.shown &&
				b.eventId === active.eventId &&
				b.drawId === active.drawId &&
				b.right.id === active.right.id &&
				b.left.id === active.left.id &&
				b.assignmentRevision !== null &&
				b.assignmentRevision === active.assignmentRevision &&
				b.resultRevision !== null &&
				b.resultRevision === active.resultRevision &&
				isBoutDone(b) === isBoutDone(active)
		);
	}

	private handleControl(
		pisteState: Opp2PisteState,
		command: string,
		side: 'left' | 'right' | undefined,
		seq: number | null,
		bouts: Bout[],
		now: number,
		publish: Opp2Publish[],
		record: [string, unknown][]
	) {
		const at = pisteState.shown ? bouts.findIndex((b) => boutKey(b) === pisteState.shown) : -1;
		const currentGroup = pisteState.activeBout ? boutGroup(pisteState.activeBout) : null;
		const nextUnfinished =
			(currentGroup
				? bouts.find((b) => !isBoutDone(b) && boutGroup(b) === currentGroup)
				: undefined) ??
			bouts.find((b) => !isBoutDone(b)) ??
			null;

		switch (command) {
			case 'NEXT': {
				// OPP2 §25. Only Waiting accepts a new assignment.
				if (pisteState.state !== 'W' || !pisteState.online) break;
				if (pisteState.delivery) {
					const retry = this.resendBout(pisteState.piste, bouts, now);
					if (retry.length) {
						publish.push(...retry);
						break;
					}
				}
				const reassigned =
					at >= 0 && bouts[at]?.assignmentRevision !== pisteState.activeBout?.assignmentRevision;
				const target =
					at < 0 || pisteState.delivery || reassigned ? nextUnfinished : (bouts[at + 1] ?? null);
				if (target) {
					publish.push(...this.publishBoutAssignment(pisteState, bouts, target, now, true));
				}
				break;
			}
			case 'PREV': {
				if (pisteState.state !== 'W' || !pisteState.online) break;
				const target =
					at < 0 ? (bouts.findLast((b) => isBoutDone(b)) ?? null) : (bouts[at - 1] ?? null);
				if (target) {
					publish.push(...this.publishBoutAssignment(pisteState, bouts, target, now, true));
				}
				break;
			}
			case 'END': {
				if (seq !== null && pisteState.lastEndedSeq === seq) break;
				pisteState.lastEndedSeq = seq;

				const bout = this.assigned(pisteState, bouts);
				if (!bout || !pisteState.score || pisteState.fencerMismatch) {
					const last = pisteState.activeBout;
					const retry =
						!pisteState.shown &&
						pisteState.score &&
						!pisteState.fencerMismatch &&
						last &&
						pisteState.confirmed === JSON.stringify(toEndingInput(pisteState, last)) &&
						bouts.some(
							(b) =>
								boutKey(b) === boutKey(last) &&
								b.eventId === last.eventId &&
								b.drawId === last.drawId &&
								b.assignmentRevision !== null &&
								b.assignmentRevision === last.assignmentRevision
						);
					publish.push(
						softwareControl(pisteState.piste, retry ? 'ACK' : 'NAK', this.nextSeq(), now)
					);
					break;
				}
				const input = toEndingInput(pisteState, bout);
				const result = validateEnding(input, bout);
				if (!result) {
					publish.push(softwareControl(pisteState.piste, 'NAK', this.nextSeq(), now));
					break;
				}
				record.push(
					...bout.record(result.hits, result.winner, result.out, {
						priority: result.priority,
						pCard: result.pCard,
						reserveRight: result.reserveRight,
						reserveLeft: result.reserveLeft,
						cards: result.cards
					})
				);
				publish.push(softwareControl(pisteState.piste, 'ACK', this.nextSeq(), now));

				const updatedBout: Bout = {
					...bout,
					hits: result.hits,
					winner: result.winner,
					finished: true
				};
				const slot = this.slotFor(pisteState, bouts, bout);
				const slotBouts = slot.slotBouts.map((b) =>
					boutKey(b) === boutKey(bout) ? updatedBout : b
				);
				publish.push(
					softwareRecord(
						pisteState.piste,
						slot.slotId,
						slotBouts,
						null,
						this.nextSeq(),
						now,
						slot.swaps
					)
				);
				pisteState.shown = null;
				pisteState.confirmed = JSON.stringify(input);
				pisteState.activeBout = updatedBout;
				pisteState.delivery = undefined;
				pisteState.fencerMismatch = false;
				break;
			}
			case 'RESERVE': {
				if (side) this.handleReserve(pisteState, side, bouts, now, publish, record);
				break;
			}
			default:
				break;
		}
	}

	private handleReserve(
		pisteState: Opp2PisteState,
		side: 'left' | 'right',
		bouts: Bout[],
		now: number,
		publish: Opp2Publish[],
		record: [string, unknown][]
	) {
		const bout = this.assigned(pisteState, bouts);
		if (!bout?.team || isBoutDone(bout)) return;
		const logicalSide: 'left' | 'right' = pisteState.swapped
			? side === 'left'
				? 'right'
				: 'left'
			: side;
		if (logicalSide === 'right' && bout.team.rightReserve) {
			record.push(...bout.team.recordReserve('right'));
			const refreshed: Bout = { ...bout, right: bout.team.rightReserve };
			pisteState.activeBout = refreshed;
			publish.push(
				softwareFencers(pisteState.piste, refreshed, this.nextSeq(), now, pisteState.swapped)
			);
		} else if (logicalSide === 'left' && bout.team.leftReserve) {
			record.push(...bout.team.recordReserve('left'));
			const refreshed: Bout = { ...bout, left: bout.team.leftReserve };
			pisteState.activeBout = refreshed;
			publish.push(
				softwareFencers(pisteState.piste, refreshed, this.nextSeq(), now, pisteState.swapped)
			);
		}
	}
}
