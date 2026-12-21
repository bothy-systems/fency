// App-wide desktop scoring-machine bridge composing Cyrano (UDP) and OpenPiste OPP2 (MQTT):
// runs once in Shell.svelte so scoring machines stay answered (NEXT, PREV, END, HELLO, live
// piste feeds) even while the organiser navigates to Pools, DE, Entries, Venues, or other screens.
import { getContext, setContext } from 'svelte';
import { displaySources } from './piste-monitor.ts';
import { answer as cyranoAnswer } from '@fency/cyrano/piste';
import { hello as cyranoHello, parse as parseCyrano, type Message } from '@fency/cyrano/protocol';
import { createEndResponder } from './opp2-ending.ts';
import { Level3Publisher } from '@fency/openpiste/level3';
import {
	OPP2_DEFAULT_HOST,
	OPP2_DEFAULT_PORT,
	Opp2Session,
	opp2ToLivePiste,
	parseTopic,
	type Opp2Publish
} from '@fency/openpiste/level2';
import { onPiste } from '@fency/piste/bout';
import { fromLog, mergeLive, type LivePiste } from '@fency/piste/live';
import type { CompetitionFormat, CompetitionParticipants } from '@fency/rules/events';
import { pistesGiven } from '@fency/rules/pistes';
import { attachCompetition, type CompetitionSession } from './coordinator.ts';
import { localServerPushPistes, setLivePisteOwner } from './lan.ts';
import {
	buildTournamentSnapshot,
	tournamentIdForCompetition,
	type ActivePisteBout
} from './opp3-publisher.ts';
import { desktopPushStripPistes, vaultConfigGet } from './vault.ts';
import {
	call,
	CHANGED,
	devicePrefixOf,
	localServerStreamOf,
	read,
	type Competition,
	type Organizer
} from './organizer.ts';
import type { useI18n } from './i18n/index.ts';

export type CyranoStatus = {
	port: number;
	listening: boolean;
	problem: string | null;
	sendProblem?: string | null;
	addresses: { kind: 'cable' | 'wifi'; network: string; ip: string }[];
};

export type Opp2Mode = 'broker' | 'client';

export type Opp2ClientInfo = {
	connId: number;
	apparatus?: boolean;
	clientId: string;
	username?: string | null;
	ip: string;
	piste: string | null;
	device: string | null;
	fwVersion: string | null;
	connectedAtMs: number;
	lastSeenMs: number;
};

export type Opp2Status = {
	mode: Opp2Mode;
	state: 'disconnected' | 'listening' | 'connecting' | 'connected';
	host: string;
	port: number;
	wsPort?: number | null;
	wsProblem?: string | null;
	retainedCount?: number;
	addresses: { kind: 'cable' | 'wifi'; network: string; ip: string }[];
	mdnsHost: string | null;
	clientCount: number;
	clients?: Opp2ClientInfo[];
	problem: string | null;
};

export type Opp2BridgeConfig = {
	url: string;
	country: string;
	startDate: string;
	tournamentId: string;
	forwardLevel2: boolean;
	username?: string;
	password?: string;
};

export type Opp2BridgeStatus = {
	state: 'disconnected' | 'connecting' | 'connected';
	url: string;
	prefix: string;
	forwardLevel2: boolean;
	relayedCount: number;
	problem: string | null;
};

export type Opp2Config = {
	host: string;
	port: number;
	username?: string;
	password?: string;
};

export type Opp2HostConfig = {
	port?: number;
	username?: string;
	password?: string;
};

export type MachinesCompetition = {
	competition: Competition;
	events: {
		id: string;
		weapon: string;
		participants?: CompetitionParticipants;
		format?: CompetitionFormat;
		category?: string;
		gender?: string;
	}[];
	referees?: {
		id?: string | null;
		account?: string | null;
		name?: string | null;
		email?: string | null;
		nation?: string | null;
		licence?: string | null;
	}[];
};

export type MachinesSnapshot = {
	competitionId: string;
	status: CyranoStatus | undefined;
	opp2Status: Opp2Status | undefined;
	opp2BridgeStatus?: Opp2BridgeStatus;
	opp3TopicCount?: number;
	data: MachinesCompetition | undefined;
	pistes: string[];
	idle: Record<string, boolean>;
	live: Record<string, Message>;
	heardAt: Record<string, number>;
	infoAt?: Record<string, number>;
	opp2Live: Record<string, LivePiste>;
	opp2HeardAt: Record<string, number>;
	opp2Warnings: Record<string, string>;
	endingBouts?: Record<string, LivePiste>;
	deliveries?: Record<string, { piste: string; failed: boolean; sentAt: number; pair: string }>;
	logBoard: LivePiste[];
};

export type BrokerUser = {
	username: string;
	role: 'machine' | 'scoresheet' | 'display' | 'admin' | 'software' | 'var' | 'remote';
	topics?: BrokerTopics;
	pistes: string[];
};
export type BrokerChange =
	| { type: 'create' | 'edit'; user: BrokerUser }
	| { type: 'rotate' | 'remove'; username: string }
	| { type: 'anonymous' };
export type BrokerTopics = { subscribe: string[]; publish: string[] };
export type BrokerPreset = {
	role: BrokerUser['role'];
	defaults: BrokerTopics;
	available: BrokerTopics;
};
export type BrokerSettings = {
	namespaces: [string, string[]][];
	presets: BrokerPreset[];
	anonymous: boolean;
	users: BrokerUser[];
	password: string | null;
};

export type MachinesBridge = {
	brokerUsers: (change?: BrokerChange) => Promise<BrokerSettings>;
	snapshot: () => MachinesSnapshot;
	subscribe: (listener: (snapshot: MachinesSnapshot) => void) => () => void;
	/** Attach the background machine handler to `competitionId` (idempotent when unchanged). */
	attach: (competitionId: string) => void;
	/** Re-sync the active competition binding when account or local server settings change. */
	refresh: () => void;
	/** Reload the active competition's metadata (e.g. after slug or date changes). */
	reloadMeta?: () => void;
	resendBout: (piste: string) => void;
	/** Start or rebind the Cyrano UDP listener on `port` (default 50100). */
	startCyrano: (port?: number) => Promise<void>;
	/** Stop the Cyrano UDP listener cleanly. */
	stopCyrano: () => Promise<void>;
	/** Start the built-in OpenPiste (OPP2) MQTT broker on this laptop. */
	hostOpp2: (config?: Opp2HostConfig) => Promise<void>;
	/** Connect to an external OpenPiste (OPP2) MQTT broker on the venue network. */
	connectOpp2: (config: Opp2Config) => Promise<void>;
	/** Stop the built-in broker or disconnect cleanly from an external OpenPiste broker. */
	disconnectOpp2: () => Promise<void>;
	/** Start the §20 Federation Cloud Bridge relaying local Level 3/2 topics upstream. */
	startOpp2Bridge: (config: Opp2BridgeConfig) => Promise<void>;
	/** Stop the §20 Federation Cloud Bridge cleanly. */
	stopOpp2Bridge: () => Promise<void>;
	/** Cleanly stop all timers, streams, and listeners on app teardown. */
	stop: () => void;
};

type ProvidedOrganizer = Organizer & { i18n: ReturnType<typeof useI18n> };

export type SavedOpp2Settings = {
	mode: Opp2Mode;
	enabled: boolean;
	host: string;
	brokerPort: number;
	clientPort: number;
	username: string;
};

const OPP2_STORAGE_KEY = 'fency-opp2-broker';

function validPort(value: unknown): number {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 65535
		? value
		: OPP2_DEFAULT_PORT;
}

export function loadOpp2Settings(): SavedOpp2Settings | null {
	try {
		const raw = localStorage.getItem(OPP2_STORAGE_KEY);
		if (!raw) return null;
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
		const rec = new Map<string, unknown>(Object.entries(parsed));
		const rawMode = rec.get('mode');
		const enabled = rec.get('enabled') === true;
		const host = rec.get('host');
		const legacyPort = validPort(rec.get('port'));
		const brokerPort = rec.has('brokerPort') ? validPort(rec.get('brokerPort')) : legacyPort;
		const clientPort = rec.has('clientPort') ? validPort(rec.get('clientPort')) : legacyPort;
		const username = rec.get('username');
		const mode: Opp2Mode =
			rawMode === 'broker' || rawMode === 'client' ? rawMode : enabled ? 'client' : 'broker';
		return {
			mode,
			enabled,
			host: typeof host === 'string' && host.trim() ? host.trim() : OPP2_DEFAULT_HOST,
			brokerPort,
			clientPort,
			username: typeof username === 'string' ? username : ''
		};
	} catch {
		return null;
	}
}

function saveOpp2Settings(settings: SavedOpp2Settings) {
	try {
		localStorage.setItem(OPP2_STORAGE_KEY, JSON.stringify(settings));
	} catch {
		// Ignore private-mode storage failures.
	}
}

const MACHINES_COMP_KEY = 'fency-machines-competition';
const LEGACY_CYRANO_COMP_KEY = 'fency-cyrano-competition';

export function readRememberedCompetition(): string {
	try {
		return (
			localStorage.getItem(MACHINES_COMP_KEY) ?? localStorage.getItem(LEGACY_CYRANO_COMP_KEY) ?? ''
		);
	} catch {
		return '';
	}
}

export function writeRememberedCompetition(id: string) {
	try {
		localStorage.setItem(MACHINES_COMP_KEY, id);
	} catch {
		// Ignore storage errors.
	}
}

const machinesContextKey = Symbol('machines');

/** Provides the app-wide scoring-machine bridge to descendant views (e.g. Machines.svelte). */
export const provideMachines = (get: () => MachinesBridge | null) =>
	setContext(machinesContextKey, get);

/** Reads the app-wide scoring-machine bridge provided by Shell.svelte, if running in the desktop app. */
export const useMachines = () =>
	getContext<(() => MachinesBridge | null) | undefined>(machinesContextKey);

/**
 * Starts the desktop app's single background Cyrano + OpenPiste (OPP2) listener and state store.
 * Returns `null` outside the Tauri desktop app.
 */
export function createMachinesBridge(organizer: ProvidedOrganizer): MachinesBridge | null {
	const app = globalThis.window?.__TAURI__;
	if (!app) return null;

	let competitionId = '';
	let bindingKey = '';
	let status: CyranoStatus | undefined;
	let opp2Status: Opp2Status | undefined;
	let opp2BridgeStatus: Opp2BridgeStatus | undefined;
	let opp3TopicCount = 0;
	let appVersion: string | undefined;
	let data: MachinesCompetition | undefined;
	let pistes: string[] = [];
	let idle: Record<string, boolean> = {};
	let live: Record<string, Message> = {};
	let infoAt: Record<string, number> = {};
	let heardAt: Record<string, number> = {};
	let opp2Live: Record<string, LivePiste> = {};
	let opp2HeardAt: Record<string, number> = {};
	let opp2Warnings: Record<string, string> = {};
	let logBoard: LivePiste[] = [];
	let laptop: CompetitionSession | undefined;

	const shown = new Map<string, string | null>();
	const spoken = new Map<string, string>();
	const replied = new Map<string, { reply: string; at: number }>();
	const opp2 = new Opp2Session();
	const respondToEnd = createEndResponder();
	const endWarnings = new Map<string, 'opp2_end_send' | 'opp2_end_save'>();
	const awaitingExit = new Map<string, ReturnType<typeof setTimeout>>();
	function cancelExitCheck(piste: string) {
		clearTimeout(awaitingExit.get(piste));
		awaitingExit.delete(piste);
	}
	function clearEndChecks() {
		for (const timer of awaitingExit.values()) clearTimeout(timer);
		awaitingExit.clear();
		endWarnings.clear();
	}
	const level3 = new Level3Publisher();
	const listeners = new Set<(snap: MachinesSnapshot) => void>();

	let queue: Promise<void> = Promise.resolve();
	let lastPush = 0;
	let pushTimer: ReturnType<typeof setTimeout> | undefined;
	let opp3Timer: ReturnType<typeof setTimeout> | undefined;
	let detachCompetition: (() => void) | undefined;
	let stopped = false;

	const snapshot = (): MachinesSnapshot => ({
		competitionId,
		status,
		opp2Status,
		opp2BridgeStatus,
		opp3TopicCount,
		data,
		pistes,
		idle,
		live,
		heardAt,
		infoAt,
		opp2Live,
		opp2HeardAt,
		opp2Warnings: {
			...opp2Warnings,
			...Object.fromEntries(
				[...endWarnings].map(([piste, message]) => [piste, organizer.i18n.t(message)])
			)
		},
		endingBouts: Object.fromEntries(
			[...endWarnings.keys()].flatMap((piste) => {
				const machine = opp2Live[piste];
				return machine && !opp2Warnings[piste] ? [[piste.toLowerCase(), machine] as const] : [];
			})
		),
		deliveries: Object.fromEntries(
			opp2.allPistes().flatMap((s) => {
				if (!s.delivery || !s.online || s.state !== 'W' || !laptop || !isOpp2Ready(opp2Status))
					return [];
				const bout = s.activeBout;
				if (!bout) return [];
				return [
					[
						s.piste.toLowerCase(),
						{ piste: s.piste, ...s.delivery, pair: [bout.right.name, bout.left.name].join(' · ') }
					] as const
				];
			})
		),
		logBoard
	});

	function emit() {
		const snap = snapshot();
		for (const listener of listeners) listener(snap);
	}

	const sendCyrano = (piste: string, text: string) =>
		app.core.invoke('cyrano_send', { piste, text }).catch(() => {});

	const BATCH_CHUNK_SIZE = 256;

	const publishOpp2Strict = async (messages: Opp2Publish[]): Promise<boolean> => {
		if (!messages.length) return true;
		const sendChunk = async (offset: number): Promise<boolean> => {
			if (offset >= messages.length) return true;
			const chunk = messages.slice(offset, offset + BATCH_CHUNK_SIZE).map((msg) => ({
				topic: msg.topic,
				payload: msg.payload,
				qos: msg.qos,
				retain: msg.retain
			}));
			try {
				await app.core.invoke('opp2_publish_batch', { messages: chunk });
			} catch {
				return false;
			}
			return sendChunk(offset + BATCH_CHUNK_SIZE);
		};
		return sendChunk(0);
	};

	const publishOpp2 = (messages: Opp2Publish[]) => publishOpp2Strict(messages).then(() => {});

	function activeOpp2PisteBouts(): ActivePisteBout[] {
		const out: ActivePisteBout[] = [];
		for (const piste of Object.keys(opp2Live)) {
			const st = opp2.getPiste(piste);
			const bout = st?.activeBout;
			if (!st?.online || !bout) continue;
			out.push({
				piste,
				...(bout.eventId ? { eventId: bout.eventId } : {}),
				leftId: bout.left.id,
				rightId: bout.right.id,
				...(bout.team?.leftTeam ? { leftTeam: bout.team.leftTeam } : {}),
				...(bout.team?.rightTeam ? { rightTeam: bout.team.rightTeam } : {}),
				swapped: st.swapped
			});
		}
		return out;
	}

	function allMachineSnapshots() {
		return displaySources(snapshot(), Date.now());
	}

	function pushLocalServerPistes() {
		if (!competitionId) return;
		const now = Date.now();
		const title = data?.competition.name ?? '';
		const board = mergeLive(allMachineSnapshots(), logBoard, now);
		void desktopPushStripPistes(competitionId, title, board);
		const lan = organizer.lan?.();
		if (lan?.mode !== 'host' || lan.competitionId !== competitionId) return;
		void localServerPushPistes(competitionId, title, board).catch(() => {});
	}

	const isOpp2Ready = (s: Opp2Status | undefined) =>
		s?.state === 'connected' || s?.state === 'listening';

	let opp3Queue: Promise<void> = Promise.resolve();
	let opp3RetryTimer: ReturnType<typeof setTimeout> | undefined;

	function clearOpp3Timers() {
		if (opp3Timer) {
			clearTimeout(opp3Timer);
			opp3Timer = undefined;
		}
		if (opp3RetryTimer) {
			clearTimeout(opp3RetryTimer);
			opp3RetryTimer = undefined;
		}
	}

	function flushOpp3() {
		opp3Timer = undefined;
		opp3Queue = opp3Queue.then(async () => {
			if (stopped || !isOpp2Ready(opp2Status) || !laptop || !data) return;
			const activeCompId = competitionId;
			const now = Date.now();
			const livePistes = mergeLive(allMachineSnapshots(), logBoard, now);
			const snap = buildTournamentSnapshot({
				data,
				state: laptop.log.read(),
				livePistes,
				activePisteBouts: activeOpp2PisteBouts(),
				liveBaseUrl: organizer.base || 'https://fency.events',
				appVersion
			});
			const frames = level3.publish(snap, now);
			if (!frames.length) {
				const count = level3.topicCount();
				if (count !== opp3TopicCount) {
					opp3TopicCount = count;
					emit();
				}
				return;
			}
			const ok = await publishOpp2Strict(frames);
			if (stopped || competitionId !== activeCompId) return;
			if (ok) {
				const nextCount = level3.topicCount();
				if (nextCount !== opp3TopicCount) {
					opp3TopicCount = nextCount;
					emit();
				}
			} else {
				// Publish failed (e.g. external queue full or transient disconnect): reset diff state
				// so no dropped topics are silently assumed published, and retry once ready.
				level3.reset();
				if (opp3TopicCount !== 0) {
					opp3TopicCount = 0;
					emit();
				}
				if (isOpp2Ready(opp2Status) && !opp3RetryTimer) {
					opp3RetryTimer = setTimeout(() => {
						opp3RetryTimer = undefined;
						scheduleOpp3Publish(true);
					}, 1_000);
				}
			}
		});
	}

	function scheduleOpp3Publish(immediate = false) {
		if (stopped || !isOpp2Ready(opp2Status) || !laptop || !data) return;
		if (immediate) {
			if (opp3Timer) {
				clearTimeout(opp3Timer);
				opp3Timer = undefined;
			}
			flushOpp3();
			return;
		}
		if (!opp3Timer) {
			opp3Timer = setTimeout(flushOpp3, 150);
		}
	}

	function announceOpp2Pistes(force = false) {
		if (!isOpp2Ready(opp2Status) || !pistes.length) return;
		const announcements = opp2.announceOnline(pistes, Date.now(), { force });
		if (announcements.length) void publishOpp2(announcements);
	}

	const replayRetainedOpp2 = () => {
		void app.core
			.invoke<{ topic: string; payload: string; retained: boolean }[]>('opp2_replay_retained')
			.then((messages) => {
				if (stopped || !Array.isArray(messages)) return;
				for (const msg of messages) {
					if (msg && typeof msg.topic === 'string') {
						queue = queue.then(() => heardOpp2(msg.topic, msg.payload, true)).catch(() => {});
					}
				}
			})
			.catch(() => {});
	};

	function given() {
		if (!laptop) return;
		const state = laptop.log.read();
		// Revalidate on draw changes, not on every clock tick across every machine.
		for (const machine of opp2.allPistes()) {
			if (!machine.delivery || !data) continue;
			const bouts = onPiste(state, data.events, machine.piste, data.referees);
			if (!opp2.pendingBout(machine.piste, bouts)) {
				machine.delivery = undefined;
				machine.shown = null;
				machine.activeBout = null;
			}
		}
		pistes = pistesGiven(state);
		logBoard = fromLog(state, data?.events ?? []);
		emit();
		pushLocalServerPistes();
		announceOpp2Pistes(false);
		scheduleOpp3Publish(false);
	}

	function pushCloudLive(urgent = false) {
		if (!organizer.account() || !competitionId) return;
		const activeId = competitionId;
		const publish = () => {
			lastPush = Date.now();
			pushTimer = undefined;
			const snapshots = allMachineSnapshots();
			if (!snapshots.length) return;
			void call(organizer, `/tournaments/${activeId}/machines`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ pistes: snapshots })
			}).catch(() => {});
		};
		const wait = urgent ? 0 : Math.max(0, 500 - (Date.now() - lastPush));
		if (wait === 0) {
			if (pushTimer) clearTimeout(pushTimer);
			publish();
		} else if (!pushTimer) {
			pushTimer = setTimeout(publish, wait);
		}
	}

	// A machine that speaks both protocols is served over OpenPiste alone: over both, every press
	// was taken twice. It's no longer greeted, and gives Cyrano up within the minute.
	const onOpenPiste = (piste: string) =>
		// Announcing the software creates an online session for every scheduled piste.
		// Only an incoming apparatus packet establishes ownership of this piste.
		isOpp2Ready(opp2Status) &&
		Object.hasOwn(opp2Live, piste) &&
		Boolean(opp2.getPiste(piste)?.online);

	async function heardCyrano(piste: string, text: string) {
		if (stopped || onOpenPiste(piste)) return;
		const message = parseCyrano(text);
		if (!message) return;
		heardAt = { ...heardAt, [piste]: Date.now() };
		spoken.set(piste, message.protocol);
		if (message.command === 'INFO') {
			infoAt = { ...infoAt, [piste]: Date.now() };
			const previous = live[piste];
			live = { ...live, [piste]: message };
			const changed =
				!previous ||
				previous.state !== message.state ||
				previous.right.score !== message.right.score ||
				previous.left.score !== message.left.score ||
				previous.right.light !== message.right.light ||
				previous.left.light !== message.left.light ||
				previous.right.white !== message.right.white ||
				previous.left.white !== message.left.white;
			emit();
			pushLocalServerPistes();
			pushCloudLive(changed);
			if (changed) scheduleOpp3Publish(false);
		} else {
			emit();
		}
		if (!laptop) return;
		// A running bout's every second needs no answer (unless a team reserve swap R11/L11 was signalled).
		const reserveSignal =
			message.right.reserve.toUpperCase() === 'R' || message.left.reserve.toUpperCase() === 'R';
		if (message.command === 'INFO' && !['E', 'W'].includes(message.state) && !reserveSignal) return;
		const bouts = onPiste(laptop.log.read(), data?.events ?? [], piste, data?.referees);
		idle = { ...idle, [piste]: !bouts.length };
		given();
		const said = cyranoAnswer(bouts, message, shown.get(piste) ?? null);
		shown.set(piste, said.shown);
		// Some machines answer a reply at once with the message that drew it, thirty times a second:
		// the same reply goes to a piste once every two seconds.
		const sending = said.send.join('');
		const last = replied.get(piste);
		if (sending && last?.reply === sending && Date.now() - last.at < 2000) return;
		if (sending) replied.set(piste, { reply: sending, at: Date.now() });
		// Kept on this laptop before the machine is told it's taken.
		if (said.record.length) {
			await laptop.write(said.record);
			void laptop.sync(true).catch(() => {});
		}
		await Promise.all(said.send.map((reply) => sendCyrano(piste, reply)));
	}

	async function publishReply(piste: string, messages: Opp2Publish[]) {
		const state = opp2.getPiste(piste);
		const target = state?.activeBout;
		const ok = await publishOpp2Strict(messages);
		if (
			!ok &&
			state?.delivery &&
			state.activeBout === target &&
			messages.some((m) => m.topic.endsWith('/software/match'))
		)
			state.delivery.failed = true;
	}

	async function heardOpp2(topic: string, payload: string, retained = false) {
		if (stopped) return;
		const parsed = parseTopic(topic);
		if (!parsed) return;
		const bouts = laptop
			? onPiste(laptop.log.read(), data?.events ?? [], parsed.piste, data?.referees)
			: [];
		const now = Date.now();
		const res = opp2.onMessage(topic, payload, bouts, now, { retained });
		if (!res.piste) return;

		const piste = res.piste;
		const pisteState = opp2.getPiste(piste);
		if (pisteState && !retained && parsed.publisher === 'apparatus') {
			opp2HeardAt = { ...opp2HeardAt, [piste]: now };
			// A dual-protocol machine has just handed over. Its earlier INFO isn't a second device.
			if (pisteState.online && infoAt[piste]) infoAt = { ...infoAt, [piste]: 0 };
			// Connection packets and retained replay are not evidence of a live bout.
			const last = opp2Live[piste]?.updatedAt ?? 0;
			const at =
				parsed.type === 'connection'
					? pisteState.online
						? last
						: 0
					: ['score', 'clock', 'state', 'lights'].includes(parsed.type)
						? now
						: last;
			opp2Live = { ...opp2Live, [piste]: { ...opp2ToLivePiste(pisteState), updatedAt: at } };
			if (laptop) idle = { ...idle, [piste]: !bouts.length };
		}
		if (res.mismatchWarning) {
			opp2Warnings = { ...opp2Warnings, [piste]: res.mismatchWarning };
		} else if (pisteState && !pisteState.fencerMismatch && opp2Warnings[piste]) {
			const rest = { ...opp2Warnings };
			delete rest[piste];
			opp2Warnings = rest;
		}

		const control = res.publish.find((m) => m.topic.endsWith('/software/control'));
		if (control && pisteState) {
			cancelExitCheck(piste);
			const bound = laptop;
			const key = bindingKey;
			const current = () => !stopped && bindingKey === key && bound === laptop;
			const outcome = await respondToEnd(
				res,
				control,
				pisteState.activeBout,
				bound,
				current,
				publishOpp2Strict
			);
			if (!current()) return;
			if (outcome === 'save') endWarnings.set(piste, 'opp2_end_save');
			else if (outcome === 'send') endWarnings.set(piste, 'opp2_end_send');
			else {
				endWarnings.delete(piste);
				// §25.8: broker acceptance doesn't prove the apparatus left Ending.
				// Never replay a late ACK automatically: it has no bout identifier.
				awaitingExit.set(
					piste,
					setTimeout(() => {
						awaitingExit.delete(piste);
						if (!current() || pisteState.state !== 'E') return;
						endWarnings.set(piste, 'opp2_end_send');
						emit();
					}, 3000)
				);
			}
			if (outcome === 'accepted' || res.record.length) {
				if (outcome !== 'save') void bound?.sync(true).catch(() => {});
				given();
			}
			const announcements = res.publish.filter((m) => m.topic.endsWith('/software/connection'));
			if (announcements.length) await publishOpp2(announcements);
		} else {
			if (
				parsed.publisher === 'apparatus' &&
				!retained &&
				parsed.type === 'state' &&
				pisteState?.state !== 'E'
			) {
				cancelExitCheck(piste);
				if (pisteState?.state === 'W' || endWarnings.get(piste) === 'opp2_end_send')
					endWarnings.delete(piste);
			}
			if (laptop && res.record.length) {
				await laptop.write(res.record);
				void laptop.sync(true).catch(() => {});
				given();
			}
			if (res.publish.length) await publishReply(piste, res.publish);
		}
		emit();
		if (res.liveChanged) {
			pushLocalServerPistes();
			pushCloudLive(res.urgent);
			scheduleOpp3Publish(false);
		}
	}

	function bridgeTournamentId(bridgeStatus: Opp2BridgeStatus | undefined): string {
		if (!bridgeStatus || bridgeStatus.state === 'disconnected') return '';
		const parts = bridgeStatus.prefix.replace(/\/+$/, '').split('/');
		return parts.length === 6 && parts[0] === 'openpiste' ? (parts[5] ?? '') : '';
	}

	function loadCompetitionMeta(activeId: string) {
		void read<MachinesCompetition>(organizer, `/tournaments/${activeId}`).then(
			(loaded) => {
				if (stopped || competitionId !== activeId) return;
				const nextTid = tournamentIdForCompetition(loaded.competition);
				const activeBridgeTid = bridgeTournamentId(opp2BridgeStatus);
				if (activeBridgeTid && activeBridgeTid !== nextTid) {
					// Stop the active Cloud Bridge BEFORE scheduleOpp3Publish() emits old-ID retained clears
					// so publishing/renaming a tournament slug never wipes the remote cloud feed.
					clearOpp3Timers();
					const core = app?.core;
					opp3Queue = opp3Queue.then(async () => {
						if (core) {
							await core
								.invoke<Opp2BridgeStatus>('opp2_bridge_stop')
								.then(applyOpp2BridgeStatus, () => {});
						}
					});
				}
				data = loaded;
				given();
				emit();
			},
			() => {}
		);
	}

	function teardownCompetition() {
		detachCompetition?.();
		detachCompetition = undefined;
		if (pushTimer) {
			clearTimeout(pushTimer);
			pushTimer = undefined;
		}
		clearOpp3Timers();
	}

	function bindCompetition(activeId: string) {
		const lanPrefix = activeId ? (devicePrefixOf(organizer, activeId) ?? '') : '';
		const stream = activeId ? localServerStreamOf(organizer, activeId) : null;
		const accountId = organizer.account()?.id ?? '';
		const nextKey = `${activeId}|${accountId}|${lanPrefix}|${stream?.base ?? ''}|${stream?.token ?? ''}`;
		if (nextKey === bindingKey) return;

		const changedCompetition = activeId !== competitionId;
		bindingKey = nextKey;
		competitionId = activeId;
		setLivePisteOwner(activeId);
		teardownCompetition();
		clearEndChecks();
		laptop = undefined;

		if (changedCompetition) {
			// Stop any active Cloud Bridge BEFORE clearing old local Level 3 topics so switching
			// competitions never deletes the previous tournament remotely or leaks pistes into it.
			const hadBridge = Boolean(opp2BridgeStatus && opp2BridgeStatus.state !== 'disconnected');
			const hadLevel3 = isOpp2Ready(opp2Status) && level3.topicCount() > 0;
			const clears = hadLevel3 ? level3.clearAll() : [];
			if (!hadLevel3) level3.reset();
			opp3TopicCount = 0;
			if (hadBridge || clears.length) {
				const core = app?.core;
				opp3Queue = opp3Queue.then(async () => {
					if (hadBridge && core) {
						await core
							.invoke<Opp2BridgeStatus>('opp2_bridge_stop')
							.then(applyOpp2BridgeStatus, () => {});
					}
					if (clears.length) await publishOpp2(clears);
				});
			}
			live = {};
			infoAt = {};
			opp2Live = {};
			data = undefined;
			pistes = [];
			idle = {};
			opp2Warnings = {};
			logBoard = [];
			shown.clear();
			opp2.resetCompetition();
		}
		emit();

		if (!activeId) return;

		loadCompetitionMeta(activeId);
		const openingKey = nextKey;
		detachCompetition = attachCompetition(organizer, activeId, {
			onOpen: (opened) => {
				if (stopped || bindingKey !== openingKey) return;
				laptop = opened;
				given();
			},
			onSync: (immediate) => {
				if (stopped || bindingKey !== openingKey) return;
				void laptop?.sync(immediate).then(
					() => {
						if (!stopped && bindingKey === openingKey) given();
					},
					() => {}
				);
			},
			onLocalMerge: () => {
				if (stopped || bindingKey !== openingKey) return;
				given();
			}
		});
	}

	const onChanged = () => {
		if (competitionId) loadCompetitionMeta(competitionId);
	};
	window.addEventListener(CHANGED, onChanged);

	const applyOpp2BridgeStatus = (next: Opp2BridgeStatus, fromInvokeReturn = false) => {
		if (stopped || !next || typeof next !== 'object' || !('state' in next)) return;
		// Guard against fast LAN/localhost brokers emitting `connected` before `opp2_bridge_start` resolves.
		if (
			fromInvokeReturn &&
			next.state === 'connecting' &&
			opp2BridgeStatus?.state === 'connected' &&
			opp2BridgeStatus.url === next.url &&
			opp2BridgeStatus.prefix === next.prefix
		) {
			return;
		}
		opp2BridgeStatus = next;
		emit();
	};

	const applyOpp2Status = (next: Opp2Status, fromInvokeReturn = false) => {
		if (stopped || !next || typeof next !== 'object' || !('state' in next)) return;
		// Guard against fast LAN/localhost brokers emitting `connected` before `opp2_connect` resolves.
		if (
			fromInvokeReturn &&
			next.state === 'connecting' &&
			opp2Status?.mode === next.mode &&
			opp2Status.state === 'connected' &&
			opp2Status.host === next.host &&
			opp2Status.port === next.port
		) {
			return;
		}
		const becameReady = !isOpp2Ready(opp2Status) && isOpp2Ready(next);
		opp2Status = next;
		if (!isOpp2Ready(next) && opp3TopicCount !== 0) {
			level3.reset();
			opp3TopicCount = 0;
		}
		emit();
		if (becameReady) {
			announceOpp2Pistes(true);
			level3.reset();
			scheduleOpp3Publish(true);
			if (next.mode === 'broker' && next.state === 'listening') replayRetainedOpp2();
		}
	};

	const unlistenOpp2 = app.event.listen<{ topic: string; payload: string; retained: boolean }>(
		'opp2',
		({ payload }) => {
			if (!payload || typeof payload.topic !== 'string') return;
			queue = queue
				.then(() => heardOpp2(payload.topic, payload.payload, Boolean(payload.retained)))
				.catch(() => {});
		}
	);

	const unlistenOpp2Status = app.event.listen<Opp2Status>('opp2-status', ({ payload }) => {
		applyOpp2Status(payload);
	});

	const unlistenOpp2Bridge = app.event.listen<Opp2BridgeStatus>(
		'opp2-bridge-status',
		({ payload }) => {
			applyOpp2BridgeStatus(payload);
		}
	);

	const unlistenCyrano = app.event.listen<{ piste: string; text: string }>(
		'cyrano',
		({ payload }) => {
			// A score that couldn't be kept goes unanswered: the referee presses END again.
			queue = queue.then(() => heardCyrano(payload.piste, payload.text)).catch(() => {});
		}
	);

	const unlistenNetwork = app.event.listen('network-changed', () => {
		if (stopped) return;
		void app.core.invoke<CyranoStatus>('cyrano_status').then(
			(said) => {
				if (stopped) return;
				status = said;
				emit();
			},
			() => {}
		);
	});

	// Register event listeners and load the runtime desktop version BEFORE querying status or
	// starting the embedded broker so no initial messages or status transitions are missed.
	void Promise.all([
		unlistenOpp2.catch(() => {}),
		unlistenOpp2Status.catch(() => {}),
		unlistenOpp2Bridge.catch(() => {}),
		unlistenCyrano.catch(() => {}),
		unlistenNetwork.catch(() => {}),
		vaultConfigGet()
			.then((cfg) => {
				if (!stopped && cfg?.appVersion) {
					appVersion = cfg.appVersion;
					opp2.setSwVersion(cfg.appVersion);
					scheduleOpp3Publish(false);
				}
			})
			.catch(() => {})
	]).then(() => {
		if (stopped) return;

		void app.core.invoke<CyranoStatus>('cyrano_status').then(
			(said) => {
				if (stopped) return;
				status = said;
				emit();
			},
			() => {}
		);

		void app.core.invoke<Opp2BridgeStatus>('opp2_bridge_status').then(
			(said) => applyOpp2BridgeStatus(said),
			() => {}
		);

		void app.core.invoke<Opp2Status>('opp2_status').then(
			(said) => {
				if (stopped || !said || typeof said !== 'object' || !('state' in said)) return;
				applyOpp2Status(said);
				const saved = loadOpp2Settings();
				if (said.state === 'disconnected') {
					if (!saved || (saved.enabled && saved.mode === 'broker')) {
						void app.core
							.invoke<Opp2Status>('opp2_host', {
								port: saved?.brokerPort ?? OPP2_DEFAULT_PORT,
								username: null,
								password: null
							})
							.then(
								(res) => applyOpp2Status(res, true),
								() => {}
							);
					} else if (saved.enabled && saved.mode === 'client') {
						void app.core
							.invoke<Opp2Status>('opp2_connect', {
								host: saved.host,
								port: saved.clientPort,
								username: saved.username || null,
								password: null
							})
							.then(
								(res) => applyOpp2Status(res, true),
								() => {}
							);
					}
				}
			},
			() => {}
		);
	});

	// Every 15 seconds (the Cyrano protocol's HELLO): a machine shows it's connected meanwhile.
	const greetingTimer = setInterval(() => {
		// A piste not heard yet is greeted too (the desktop sends it to each address of the network):
		// the protocol has the software speak first, and some machines stay silent until it does.
		const greetings = [...new Set([...pistes, ...spoken.keys()])]
			.filter((piste) => !onOpenPiste(piste))
			.map((piste) => sendCyrano(piste, cyranoHello(piste, spoken.get(piste) ?? 'EFP1.1')));
		void Promise.all(greetings).then(() => bridge.refresh());
	}, 15_000);

	const bridge: MachinesBridge = {
		snapshot,
		subscribe(listener) {
			listeners.add(listener);
			listener(snapshot());
			return () => listeners.delete(listener);
		},
		attach(id) {
			bindCompetition(id);
		},
		refresh() {
			void app.core.invoke<CyranoStatus>('cyrano_status').then(
				(said) => {
					if (stopped) return;
					status = said;
					emit();
				},
				() => {}
			);
			void app.core.invoke<Opp2Status>('opp2_status').then(
				(said) => applyOpp2Status(said),
				() => {}
			);
			void app.core.invoke<Opp2BridgeStatus>('opp2_bridge_status').then(
				(said) => applyOpp2BridgeStatus(said),
				() => {}
			);
			if (competitionId) bindCompetition(competitionId);
			else pushLocalServerPistes();
		},
		reloadMeta() {
			if (competitionId) loadCompetitionMeta(competitionId);
		},
		resendBout(piste) {
			const active = opp2.getPiste(piste)?.activeBout;
			const bound = laptop;
			queue = queue
				.then(async () => {
					if (
						stopped ||
						!bound ||
						bound !== laptop ||
						!onOpenPiste(piste) ||
						!active ||
						opp2.getPiste(piste)?.activeBout !== active
					)
						return;
					const bouts = onPiste(bound.log.read(), data?.events ?? [], piste, data?.referees);
					const messages = opp2.resendBout(piste, bouts, Date.now());
					if (messages.length) await publishReply(piste, messages);
					emit();
				})
				.catch(() => {});
		},
		async startCyrano(port?: number) {
			const target = port && Number.isInteger(port) && port > 0 && port <= 65535 ? port : undefined;
			const next = await app.core.invoke<CyranoStatus>('cyrano_start', {
				port: target ?? null
			});
			if (!stopped && next && typeof next === 'object') {
				status = next;
				emit();
			}
		},
		async stopCyrano() {
			const next = await app.core.invoke<CyranoStatus>('cyrano_stop');
			if (!stopped && next && typeof next === 'object') {
				status = next;
				emit();
			}
		},
		brokerUsers: (change) =>
			app.core.invoke<BrokerSettings>('opp2_users', { change: change ?? null }),
		async hostOpp2(config = {}) {
			const port =
				config.port && Number.isInteger(config.port) && config.port > 0
					? config.port
					: OPP2_DEFAULT_PORT;
			const username = config.username?.trim() ?? '';
			const current = loadOpp2Settings();
			saveOpp2Settings({
				mode: 'broker',
				enabled: true,
				host: current?.host ?? OPP2_DEFAULT_HOST,
				brokerPort: port,
				clientPort: current?.clientPort ?? OPP2_DEFAULT_PORT,
				username
			});
			const wasReady = isOpp2Ready(opp2Status);
			if (wasReady) {
				const offlines = opp2.offlineAnnouncements();
				if (offlines.length) await publishOpp2(offlines);
			}
			await app.core.invoke<Opp2BridgeStatus>('opp2_bridge_stop').then(
				(said) => applyOpp2BridgeStatus(said),
				() => {}
			);
			const next = await app.core.invoke<Opp2Status>('opp2_host', {
				port,
				username: username || null,
				password: config.password || null
			});
			if (!stopped) {
				const becameReady = !isOpp2Ready(opp2Status) && isOpp2Ready(next);
				applyOpp2Status(next, true);
				if (!becameReady && wasReady && isOpp2Ready(next)) {
					announceOpp2Pistes(false);
					level3.reset();
					scheduleOpp3Publish(true);
					if (next.mode === 'broker' && next.state === 'listening') replayRetainedOpp2();
				}
			}
		},
		async connectOpp2(config) {
			const host = config.host.trim() || OPP2_DEFAULT_HOST;
			const port =
				Number.isInteger(config.port) && config.port > 0 ? config.port : OPP2_DEFAULT_PORT;
			const username = config.username?.trim() ?? '';
			const current = loadOpp2Settings();
			saveOpp2Settings({
				mode: 'client',
				enabled: true,
				host,
				brokerPort: current?.brokerPort ?? OPP2_DEFAULT_PORT,
				clientPort: port,
				username
			});
			const wasReady = isOpp2Ready(opp2Status);
			if (wasReady) {
				const offlines = opp2.offlineAnnouncements();
				if (offlines.length) await publishOpp2(offlines);
			}
			await app.core.invoke<Opp2BridgeStatus>('opp2_bridge_stop').then(
				(said) => applyOpp2BridgeStatus(said),
				() => {}
			);
			const next = await app.core.invoke<Opp2Status>('opp2_connect', {
				host,
				port,
				username: username || null,
				password: config.password || null
			});
			if (!stopped) {
				const becameReady = !isOpp2Ready(opp2Status) && isOpp2Ready(next);
				applyOpp2Status(next, true);
				if (!becameReady && wasReady && isOpp2Ready(next)) {
					announceOpp2Pistes(false);
					level3.reset();
					scheduleOpp3Publish(true);
				}
			}
		},
		async disconnectOpp2() {
			const current = loadOpp2Settings();
			saveOpp2Settings({
				mode: opp2Status?.mode ?? current?.mode ?? 'broker',
				enabled: false,
				host: current?.host ?? opp2Status?.host ?? OPP2_DEFAULT_HOST,
				brokerPort: current?.brokerPort ?? OPP2_DEFAULT_PORT,
				clientPort: current?.clientPort ?? OPP2_DEFAULT_PORT,
				username: current?.username ?? ''
			});
			await app.core.invoke<Opp2BridgeStatus>('opp2_bridge_stop').then(
				(said) => applyOpp2BridgeStatus(said),
				() => {}
			);
			const offlines = opp2.offlineAnnouncements();
			if (offlines.length) await publishOpp2(offlines);
			const next = await app.core.invoke<Opp2Status>('opp2_disconnect');
			if (!stopped) {
				level3.reset();
				opp3TopicCount = 0;
				applyOpp2Status(next);
			}
		},
		async startOpp2Bridge(config) {
			const next = await app.core.invoke<Opp2BridgeStatus>('opp2_bridge_start', {
				config: {
					url: config.url.trim(),
					country: config.country.trim().toUpperCase(),
					startDate: config.startDate.trim(),
					tournamentId: config.tournamentId.trim(),
					forwardLevel2: config.forwardLevel2,
					username: config.username?.trim() || null,
					password: config.password || null
				}
			});
			applyOpp2BridgeStatus(next, true);
		},
		async stopOpp2Bridge() {
			const next = await app.core.invoke<Opp2BridgeStatus>('opp2_bridge_stop');
			applyOpp2BridgeStatus(next);
		},
		stop() {
			stopped = true;
			clearEndChecks();
			setLivePisteOwner('');
			teardownCompetition();
			clearInterval(greetingTimer);
			window.removeEventListener(CHANGED, onChanged);
			void unlistenCyrano.then((stop) => stop()).catch(() => {});
			void unlistenOpp2.then((stop) => stop()).catch(() => {});
			void unlistenOpp2Status.then((stop) => stop()).catch(() => {});
			void unlistenOpp2Bridge.then((stop) => stop()).catch(() => {});
			void unlistenNetwork.then((stop) => stop()).catch(() => {});
			listeners.clear();
		}
	};
	return bridge;
}
