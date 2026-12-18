// Reactive Svelte 5 controller for Opp3Board: manages the MQTT-over-WebSockets Level 3 + Level 2
// feed, 200ms interpolated clock ticks while any clock is running, and §19 live piste joins.
import type { Level3CompetitionView, Level3TournamentView } from '@fency/opp2/level3';
import {
	Level3LiveFeed,
	isValidWsBrokerUrl,
	joinMatchWithLivePiste,
	telemetryToLivePiste,
	type JoinedLiveMatch
} from '@fency/opp2/level3-feed';
import type { MqttWsState } from '@fency/opp2/mqtt-ws';
import type { LivePiste } from '@fency/piste/live';

export type Opp3ViewTab = 'live' | 'pools' | 'tableau' | 'ranking' | 'roster';

export type Opp3LiveCard = {
	piste: string;
	strip: LivePiste;
	refereeName: string | null;
	competitionTitle: string;
};

const BROKER_STORAGE_KEY = 'fency-opp3-broker';

function readStoredBroker(): string {
	try {
		return globalThis.localStorage?.getItem(BROKER_STORAGE_KEY) ?? '';
	} catch {
		return '';
	}
}

function saveStoredBroker(url: string): void {
	try {
		globalThis.localStorage?.setItem(BROKER_STORAGE_KEY, url);
	} catch {
		// Storage unavailable (private mode / iframe).
	}
}

export function resolveInitialBrokerUrl(initialBroker: string): string {
	if (initialBroker.trim()) return initialBroker.trim();
	const stored = readStoredBroker();
	if (stored && isValidWsBrokerUrl(stored)) return stored;
	if (typeof window !== 'undefined') {
		const { protocol, hostname } = window.location;
		if (protocol === 'http:' && hostname) return `ws://${hostname}:9001`;
	}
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
	onurlchange?: (params: Opp3UrlParams) => void;
};

export function createOpp3BoardController(getOptions: () => Opp3BoardOptions) {
	const init = getOptions();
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
	let nowMs = $state(Date.now());

	function syncUrl() {
		getOptions().onurlchange?.({
			broker: activeBroker || brokerInput.trim(),
			prefix: activePrefix || prefixInput.trim(),
			competition: pickedCompetitionId,
			view,
			piste: pickedPiste,
			mirror
		});
	}

	function connect() {
		const opts = getOptions();
		const trimmed = brokerInput.trim();
		if (!isValidWsBrokerUrl(trimmed)) {
			formError = opts.invalidBrokerMessage();
			return;
		}
		formError = '';
		feed?.close();
		activeBroker = trimmed;
		activePrefix = prefixInput.trim();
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
			version += 1;
		});
		connState = 'connecting';
		connError = null;
		version += 1;
		nextFeed.connect();
		syncUrl();
	}

	function disconnect() {
		feed?.close();
		feed = null;
		connState = 'disconnected';
		connError = null;
		version += 1;
	}

	function mount(): () => void {
		const opts = getOptions();
		const shouldAuto =
			Boolean(opts.initialBroker.trim()) ||
			(typeof window !== 'undefined' && window.location.protocol === 'http:');
		if (shouldAuto && isValidWsBrokerUrl(brokerInput)) {
			connect();
		}
		return () => {
			feed?.close();
			feed = null;
		};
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

	const joinedByMatchId = $derived.by(() => {
		const f = activeFeed();
		const map = new Map<string, JoinedLiveMatch>();
		if (!tournament || !f) return map;
		for (const match of tournament.matches.values()) {
			const tele = match.piste ? f.getPisteTelemetry(match.piste, tournament.cloud) : undefined;
			map.set(match.match_id, joinMatchWithLivePiste(match, tournament, tele, nowMs));
		}
		return map;
	});

	const livePisteCards = $derived.by((): Opp3LiveCard[] => {
		const f = activeFeed();
		const byPiste = new Map<string, Opp3LiveCard>();
		for (const joined of joinedByMatchId.values()) {
			if (joined.match.status !== 'R' || !joined.match.piste) continue;
			byPiste.set(joined.match.piste, {
				piste: joined.match.piste,
				strip: joined.piste,
				refereeName: joined.refereeName,
				competitionTitle: joined.competitionTitle
			});
		}
		if (f) {
			for (const tele of f.getAllPisteTelemetry(tournament?.cloud)) {
				if (!byPiste.has(tele.piste) && (tele.online || tele.score || tele.fencers)) {
					byPiste.set(tele.piste, {
						piste: tele.piste,
						strip: telemetryToLivePiste(tele, nowMs),
						refereeName: tele.fencers?.referee?.name ?? null,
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

	const anyClockRunning = $derived.by(() => {
		const f = activeFeed();
		if (!f) return false;
		return f.getAllPisteTelemetry(tournament?.cloud).some((p) => Boolean(p.clock?.running));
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
			feed?.setWatchAllPistes(v === 'live' && !getOptions().overlay);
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
		get anyClockRunning() {
			return anyClockRunning;
		},
		tickClock() {
			nowMs = Date.now();
		},
		connect,
		disconnect,
		mount
	};
}
