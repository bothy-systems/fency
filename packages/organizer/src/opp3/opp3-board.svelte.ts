// Reactive Svelte 5 controller for Opp3Board: manages the MQTT-over-WebSockets Level 3 + Level 2
// feed, monotonic interpolated clock ticks only while an online clock is running, and §19 live piste joins.
import { untrack } from 'svelte';
import type { Level3CompetitionView, Level3TournamentView } from '@fency/openpiste/level3';
import {
	Level3LiveFeed,
	buildRefereeIndex,
	buildRosterIndex,
	isValidWsBrokerUrl,
	joinMatchWithLivePiste,
	parsePrefixInput,
	remainingClockMs,
	stripBrokerUrlQuery,
	telemetryToLivePiste,
	type CompetitionRosterIndex,
	type JoinedLiveMatch
} from '@fency/openpiste/feed';
import type { MqttWsState } from '@fency/openpiste/mqtt-ws';
import type { LivePiste } from '@fency/piste/live';

export type Opp3ViewTab = 'live' | 'pools' | 'tableau' | 'ranking' | 'roster';

export type Opp3LiveCard = {
	piste: string;
	strip: LivePiste;
	refereeName: string | null;
	competitionTitle: string;
};

const BROKER_STORAGE_KEY = 'fency-opp3-broker';

const monotonicNow = (): number =>
	typeof performance !== 'undefined' && typeof performance.now === 'function'
		? performance.now()
		: Date.now();

function readStoredBroker(): string {
	try {
		return globalThis.localStorage?.getItem(BROKER_STORAGE_KEY) ?? '';
	} catch {
		return '';
	}
}

function saveStoredBroker(url: string): void {
	const clean = stripBrokerUrlQuery(url);
	if (!clean) return;
	try {
		globalThis.localStorage?.setItem(BROKER_STORAGE_KEY, clean);
	} catch {
		// Storage unavailable (private mode / iframe).
	}
}

function isVenueLanOrigin(): boolean {
	if (typeof window === 'undefined') return false;
	const { protocol, hostname } = window.location;
	return protocol === 'http:' && Boolean(hostname) && hostname !== 'tauri.localhost';
}

export function resolveInitialBrokerUrl(initialBroker: string): string {
	if (initialBroker.trim()) return initialBroker.trim();
	// On an HTTP venue LAN origin (fency.local / laptop IP), always prefer the current host's :9001
	// broker over a potentially stale localStorage entry from a previous venue.
	if (isVenueLanOrigin()) {
		return `ws://${window.location.hostname}:9001`;
	}
	const stored = readStoredBroker();
	if (stored && isValidWsBrokerUrl(stored)) return stored;
	return 'ws://openpiste.local:9001';
}

export type Opp3UrlParams = {
	broker: string;
	prefix: string;
	competition: string;
	view: Opp3ViewTab;
	piste: string;
	mirror: boolean;
};

export type Opp3BoardOptions = {
	initialBroker: string;
	initialPrefix: string;
	initialCompetition: string;
	initialView: Opp3ViewTab;
	initialPiste: string;
	initialMirror: boolean;
	overlay: boolean;
	invalidBrokerMessage: () => string;
	invalidPrefixMessage: () => string;
	onurlchange?: (params: Opp3UrlParams) => void;
};

export function createOpp3BoardController(getOptions: () => Opp3BoardOptions) {
	const init = untrack(getOptions);
	let brokerInput = $state(resolveInitialBrokerUrl(init.initialBroker));
	let prefixInput = $state(init.initialPrefix);
	let username = $state('');
	let password = $state('');
	let activeBroker = $state('');
	let activePrefix = $state('');

	let view = $state<Opp3ViewTab>(init.initialView);
	let pickedCompetitionId = $state(init.initialCompetition);
	let pickedPiste = $state(init.initialPiste);
	let mirror = $state(init.initialMirror);

	let feed: Level3LiveFeed | null = null;
	let connState = $state<MqttWsState>('disconnected');
	let connError = $state<string | null>(null);
	let formError = $state('');
	let version = $state(0);
	let nowMs = $state(monotonicNow());

	// Track last applied URL props so client-side navigation updates state without clobbering edits.
	let lastPropBroker = init.initialBroker;
	let lastPropPrefix = init.initialPrefix;
	let lastPropComp = init.initialCompetition;
	let lastPropView = init.initialView;
	let lastPropPiste = init.initialPiste;
	let lastPropMirror = init.initialMirror;
	let lastPropOverlay = init.overlay;

	function syncUrl() {
		untrack(getOptions).onurlchange?.({
			broker: activeBroker,
			prefix: activePrefix,
			competition: pickedCompetitionId,
			view,
			piste: pickedPiste,
			mirror
		});
	}

	function connect(sync = true) {
		const opts = untrack(getOptions);
		const trimmed = brokerInput.trim();
		if (!isValidWsBrokerUrl(trimmed)) {
			formError = opts.invalidBrokerMessage();
			return;
		}
		const rawPrefix = prefixInput.trim();
		if (rawPrefix && !parsePrefixInput(rawPrefix)) {
			formError = opts.invalidPrefixMessage();
			return;
		}
		formError = '';
		feed?.close();
		activeBroker = trimmed;
		activePrefix = rawPrefix;
		saveStoredBroker(trimmed);

		const nextFeed = new Level3LiveFeed({
			url: trimmed,
			...(activePrefix ? { prefix: activePrefix } : {}),
			...(username.trim() ? { username: username.trim() } : {}),
			...(username.trim() && password ? { password } : {}),
			watchAllPistes: view === 'live' && !opts.overlay,
			pinnedPiste: pickedPiste || null
		});
		feed = nextFeed;
		nextFeed.onChange(() => {
			if (feed !== nextFeed) return;
			connState = nextFeed.getState();
			connError = nextFeed.getError();
			nowMs = monotonicNow();
			version += 1;
		});
		connState = 'connecting';
		connError = null;
		version += 1;
		nextFeed.connect();
		if (sync) syncUrl();
	}

	function disconnect() {
		feed?.close();
		feed = null;
		connState = 'disconnected';
		connError = null;
		version += 1;
	}

	function mount(): () => void {
		untrack(() => {
			const opts = getOptions();
			const shouldAuto = Boolean(opts.initialBroker.trim()) || isVenueLanOrigin();
			if (shouldAuto && isValidWsBrokerUrl(brokerInput)) {
				// Do not invoke replaceState synchronously during initial mount before router hydration.
				connect(false);
			}
		});
		return () => {
			feed?.close();
			feed = null;
		};
	}

	function syncFromProps(next: {
		broker: string;
		prefix: string;
		competition: string;
		view: Opp3ViewTab;
		piste: string;
		mirror: boolean;
		overlay: boolean;
	}) {
		untrack(() => {
			let reconnectNeeded = false;
			if (next.broker !== lastPropBroker) {
				lastPropBroker = next.broker;
				if (next.broker.trim() && next.broker.trim() !== activeBroker) {
					brokerInput = next.broker.trim();
					reconnectNeeded = true;
				}
			}
			if (next.prefix !== lastPropPrefix) {
				lastPropPrefix = next.prefix;
				if (next.prefix.trim() !== activePrefix) {
					prefixInput = next.prefix.trim();
					reconnectNeeded = true;
				}
			}
			if (next.competition !== lastPropComp) {
				lastPropComp = next.competition;
				pickedCompetitionId = next.competition;
			}
			if (next.view !== lastPropView) {
				lastPropView = next.view;
				view = next.view;
			}
			if (next.piste !== lastPropPiste) {
				lastPropPiste = next.piste;
				pickedPiste = next.piste;
			}
			if (next.mirror !== lastPropMirror) {
				lastPropMirror = next.mirror;
				mirror = next.mirror;
			}
			if (next.overlay !== lastPropOverlay) {
				lastPropOverlay = next.overlay;
			}
			if (reconnectNeeded && isValidWsBrokerUrl(brokerInput)) {
				connect(false);
			} else {
				feed?.setWatchAllPistes(view === 'live' && !next.overlay);
				feed?.setPinnedPiste(pickedPiste || null);
			}
		});
	}

	const activeFeed = () => (version >= 0 ? feed : null);

	const tournaments = $derived.by((): { key: string; view: Level3TournamentView }[] => {
		const f = activeFeed();
		return f ? f.getTournaments() : [];
	});

	const tournament = $derived.by((): Level3TournamentView | null => {
		const f = activeFeed();
		return f ? f.getSelectedTournament() : null;
	});

	const selectedTournamentKey = $derived.by((): string | null => {
		const f = activeFeed();
		return f ? f.getSelectedTournamentKey() : null;
	});

	const competitions = $derived.by((): { id: string; comp: Level3CompetitionView }[] => {
		if (!activeFeed() || !tournament) return [];
		return [...tournament.competitions.entries()]
			.map(([id, comp]) => ({ id, comp }))
			.toSorted((a, b) => (a.comp.meta?.title || a.id).localeCompare(b.comp.meta?.title || b.id));
	});

	const activeCompetitionId = $derived.by(() => {
		if (pickedCompetitionId && tournament?.competitions.has(pickedCompetitionId)) {
			return pickedCompetitionId;
		}
		return competitions[0]?.id ?? '';
	});

	const activeCompetition = $derived(
		activeCompetitionId ? (tournament?.competitions.get(activeCompetitionId) ?? null) : null
	);

	// Pre-index roster & referees only when MQTT state changes (never on clock ticks).
	const lookupIndexes = $derived.by(() => {
		const rosterByComp = new Map<string, CompetitionRosterIndex>();
		if (!activeFeed() || !tournament) {
			return { rosterByComp, referees: new Map<string, string>() };
		}
		for (const [id, comp] of tournament.competitions.entries()) {
			rosterByComp.set(id, buildRosterIndex(comp));
		}
		return { rosterByComp, referees: buildRefereeIndex(tournament) };
	});

	// Deterministically select the authoritative running match per piste using (ts, seq) tie-breaking.
	const runningByPiste = $derived.by(() => {
		const f = activeFeed();
		if (!f || !selectedTournamentKey) return new Map<string, string>();
		const winners = f.store.runningMatchesByPiste(selectedTournamentKey);
		const map = new Map<string, string>();
		for (const [piste, match] of winners.entries()) map.set(piste, match.match_id);
		return map;
	});

	// Only running matches depend on `nowMs` clock ticks -> O(runningMatches) instead of O(M * A).
	const joinedByMatchId = $derived.by(() => {
		const f = activeFeed();
		const map = new Map<string, JoinedLiveMatch>();
		if (!tournament || !f) return map;
		const { rosterByComp, referees } = lookupIndexes;
		for (const match of tournament.matches.values()) {
			if (match.status !== 'R') continue;
			const isPisteOwner = match.piste ? runningByPiste.get(match.piste) === match.match_id : false;
			const tele =
				isPisteOwner && match.piste
					? f.getPisteTelemetry(match.piste, tournament.cloud)
					: undefined;
			map.set(
				match.match_id,
				joinMatchWithLivePiste(match, tournament, tele, nowMs, {
					roster: rosterByComp.get(match.competition_id),
					referees
				})
			);
		}
		return map;
	});

	const livePisteCards = $derived.by((): Opp3LiveCard[] => {
		const f = activeFeed();
		const byPiste = new Map<string, Opp3LiveCard>();
		for (const [piste, matchId] of runningByPiste.entries()) {
			const joined = joinedByMatchId.get(matchId);
			if (!joined) continue;
			byPiste.set(piste, {
				piste,
				strip: joined.piste,
				refereeName: joined.refereeName,
				competitionTitle: joined.competitionTitle
			});
		}
		if (f) {
			for (const tele of f.getAllPisteTelemetry(f.getActiveCloud())) {
				if (!byPiste.has(tele.piste) && tele.online) {
					byPiste.set(tele.piste, {
						piste: tele.piste,
						strip: telemetryToLivePiste(tele, nowMs),
						refereeName:
							tele.apparatusFencers?.referee?.name ?? tele.fencers?.referee?.name ?? null,
						competitionTitle: tele.match?.competition ?? ''
					});
				}
			}
		}
		return [...byPiste.values()].toSorted((a, b) =>
			a.piste.localeCompare(b.piste, undefined, { numeric: true })
		);
	});

	const runningCountByComp = $derived.by(() => {
		const counts = new Map<string, number>();
		if (!activeFeed() || !tournament) return counts;
		for (const m of tournament.matches.values()) {
			if (m.status === 'R') {
				counts.set(m.competition_id, (counts.get(m.competition_id) ?? 0) + 1);
			}
		}
		return counts;
	});

	// Dynamic tick interval: 0ms when disconnected/offline/at 0:00, 50ms under 10s (m.42.8 and m.42.10), else 200ms.
	const clockTickMs = $derived.by((): number => {
		const f = activeFeed();
		if (!f || connState !== 'connected') return 0;
		let minRemaining = Number.POSITIVE_INFINITY;
		for (const tele of f.getAllPisteTelemetry(f.getActiveCloud())) {
			if (!tele.online || !tele.clock?.running) continue;
			const rem = remainingClockMs(tele.clock, tele.clockReceivedAt, nowMs);
			if (rem > 0 && rem < minRemaining) minRemaining = rem;
		}
		if (!Number.isFinite(minRemaining)) return 0;
		return minRemaining < 10_000 ? 50 : 200;
	});

	return {
		get brokerInput() {
			return brokerInput;
		},
		set brokerInput(v: string) {
			brokerInput = v;
		},
		get prefixInput() {
			return prefixInput;
		},
		set prefixInput(v: string) {
			prefixInput = v;
		},
		get username() {
			return username;
		},
		set username(v: string) {
			username = v;
		},
		get password() {
			return password;
		},
		set password(v: string) {
			password = v;
		},
		get activeBroker() {
			return activeBroker;
		},
		get activePrefix() {
			return activePrefix;
		},
		get view() {
			return view;
		},
		set view(v: Opp3ViewTab) {
			view = v;
			feed?.setWatchAllPistes(v === 'live' && !untrack(getOptions).overlay);
			syncUrl();
		},
		get pickedPiste() {
			return pickedPiste;
		},
		set pickedPiste(v: string) {
			pickedPiste = v;
			feed?.setPinnedPiste(v || null);
			syncUrl();
		},
		get mirror() {
			return mirror;
		},
		toggleMirror() {
			mirror = !mirror;
			syncUrl();
		},
		selectTournament(key: string) {
			feed?.setTournament(key);
			pickedCompetitionId = '';
			syncUrl();
		},
		selectCompetition(id: string) {
			pickedCompetitionId = id;
			syncUrl();
		},
		get connState() {
			return connState;
		},
		get error() {
			return formError || connError || '';
		},
		get tournaments() {
			return tournaments;
		},
		get tournament() {
			return tournament;
		},
		get selectedTournamentKey() {
			return selectedTournamentKey;
		},
		get competitions() {
			return competitions;
		},
		get activeCompetitionId() {
			return activeCompetitionId;
		},
		get activeCompetition() {
			return activeCompetition;
		},
		get joinedByMatchId() {
			return joinedByMatchId;
		},
		get livePisteCards() {
			return livePisteCards;
		},
		get runningCountByComp() {
			return runningCountByComp;
		},
		get clockTickMs() {
			return clockTickMs;
		},
		get overlayShareUrl() {
			if (typeof window === 'undefined' || !activeBroker) return '';
			const { protocol, hostname, origin, pathname } = window.location;
			if ((protocol !== 'http:' && protocol !== 'https:') || hostname === 'tauri.localhost') {
				return '';
			}
			const u = new URL(pathname, origin);
			u.searchParams.set('broker', activeBroker);
			if (activePrefix) u.searchParams.set('prefix', activePrefix);
			if (pickedPiste) u.searchParams.set('piste', pickedPiste);
			if (mirror) u.searchParams.set('mirror', '');
			u.searchParams.set('overlay', '');
			return u.href;
		},
		tickClock() {
			nowMs = monotonicNow();
		},
		connect: () => connect(true),
		disconnect,
		mount,
		syncFromProps
	};
}
