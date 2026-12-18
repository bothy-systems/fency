// Reactive Svelte 5 controller for Machines.svelte (Cyrano UDP + OpenPiste OPP2 live scoring).
// Owns bridge subscription, web metadata fallback, local-server display URL resolution, merged
// live piste rows, and native strip-display window launch so Machines.svelte stays declarative.
import {
	monitor,
	displaySources,
	tvContacts,
	CYRANO_LABEL,
	OPENPISTE_LABEL
} from '../piste-monitor.ts';
import type { VenueScreen } from '@fency/rules/pistes';
import { mergeLive } from '@fency/piste/live';
import { primaryLocalServerOrigin, type LocalServerStatus } from '../lan.ts';
import type { MachinesBridge, MachinesCompetition, MachinesSnapshot } from '../machines.ts';
import { openOutside, type Provided, type Venue } from '../organizer.ts';

export type MachinesInput = {
	id: string;
	venuePistes: string[];
	screens?: VenueScreen[];
	venueHallUrl: string;
};

const EMPTY_SNAPSHOT: MachinesSnapshot = {
	competitionId: '',
	status: undefined,
	opp2Status: undefined,
	opp2BridgeStatus: undefined,
	opp3TopicCount: 0,
	data: undefined,
	pistes: [],
	idle: {},
	live: {},
	heardAt: {},
	opp2Live: {},
	opp2HeardAt: {},
	opp2Warnings: {},
	logBoard: []
};

export function createMachinesController(
	getInput: () => MachinesInput,
	organizer: Provided,
	getBridge: () => MachinesBridge | null
) {
	const desktop = organizer.desktop;
	const { t, locale, path: pagePath } = organizer.i18n;

	const input = $derived(getInput());
	const competitionId = $derived(getInput().id);
	const bridge = $derived(getBridge());
	const app = $derived(desktop.available || Boolean(bridge));

	let localServer = $state<LocalServerStatus | null>(null);
	let snapshot = $state<MachinesSnapshot>({ ...EMPTY_SNAPSHOT });
	let webData = $state<MachinesCompetition>();
	let stripView = $state(false);
	let now = $state(Date.now());
	let protocolTab = $state<'cyrano' | 'opp2'>('cyrano');
	let userToggledSetup = $state<boolean | null>(null);
	let webSeq = 0;
	let lsSeq = 0;

	const states: Record<string, string> = {
		F: t('fencing_be3454'),
		H: t('machine_halt'),
		P: t('machine_pause'),
		E: t('machine_ending'),
		W: t('machine_waiting')
	};

	const protocolTabs = [
		{ value: 'cyrano' as const, label: CYRANO_LABEL },
		{ value: 'opp2' as const, label: OPENPISTE_LABEL }
	];

	const data = $derived(bridge ? snapshot.data : webData);
	const status = $derived(snapshot.status);
	const opp2Status = $derived(snapshot.opp2Status);
	const opp2BridgeStatus = $derived(snapshot.opp2BridgeStatus);
	const opp3TopicCount = $derived(snapshot.opp3TopicCount ?? 0);
	const idle = $derived(snapshot.idle);
	const displayPistes = $derived(snapshot.pistes.length ? snapshot.pistes : input.venuePistes);
	const activeCompId = $derived(input.id || snapshot.competitionId || data?.competition.id || '');
	const addresses = $derived(
		status?.addresses?.length ? status.addresses : (opp2Status?.addresses ?? [])
	);

	let linked = $state<Venue>();
	const screens = $derived(
		input.screens ?? (linked?.id === data?.competition.place ? linked?.screens : undefined) ?? []
	);
	const connectVenue = () => {
		const place = data?.competition.place;
		if (!place || input.screens) return;
		let disposed = false;
		void organizer.api.venues.get(place).then(
			(result) => {
				if (!disposed) linked = result.venue;
			},
			() => {
				if (!disposed) linked = undefined;
			}
		);
		return () => {
			disposed = true;
		};
	};
	const saved = $derived(
		input.venuePistes.length ? input.venuePistes : (data?.competition.pistes ?? [])
	);
	const machineRows = $derived(monitor(snapshot, saved, screens, Math.max(now, Date.now())));
	const tvs = $derived(tvContacts(localServer, activeCompId, Math.max(now, Date.now())));
	const issues = $derived({
		cyrano: status?.problem || status?.sendProblem,
		opp2: opp2Status?.problem || opp2Status?.wsProblem || opp2BridgeStatus?.problem
	});
	const needsReview = $derived(Boolean(issues.cyrano || issues.opp2));
	const setupOpen = $derived(
		userToggledSetup !== null
			? userToggledSetup
			: machineRows.length === 0 || Boolean(status && !status.listening) || needsReview
	);

	const boardPistes = $derived(
		mergeLive(displaySources(snapshot, Math.max(now, Date.now())), snapshot.logBoard, now)
	);

	const lanHallUrl = $derived.by(() => {
		if (!localServer?.running || !activeCompId || localServer.competitionId !== activeCompId) {
			return '';
		}
		const origin = primaryLocalServerOrigin(localServer);
		if (!origin) return '';
		if (localServer.displayPublic) {
			return `${origin}/pistes/${activeCompId}?kiosk=1`;
		}
		return localServer.joinCodes?.display
			? `${origin}/join?code=${encodeURIComponent(localServer.joinCodes.display)}`
			: '';
	});

	const hallUrl = $derived(
		input.venueHallUrl ||
			(data?.competition.published && data.competition.slug
				? `${organizer.base}${pagePath(`/live/${data.competition.slug}/pistes`)}`
				: lanHallUrl)
	);

	const ago = (at: number): string => {
		// `now` ticks every five seconds, so a machine can have been heard since: never in the future.
		const seconds = Math.max(0, Math.round((now - at) / 1000));
		const say = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
		return seconds < 60
			? say.format(-seconds, 'second')
			: say.format(-Math.round(seconds / 60), 'minute');
	};

	const by = (kind: 'cable' | 'wifi'): string =>
		kind === 'cable' ? t('machines_cable') : t('machines_wifi');

	const stateLabel = (code: string): string => states[code] ?? '';

	const connectBridge = (): (() => void) | undefined => {
		const activeBridge = bridge;
		const activeId = competitionId;
		if (activeBridge) {
			if (activeId) activeBridge.attach(activeId);
			const unsub = activeBridge.subscribe((next) => {
				snapshot = next;
			});
			const ticking = setInterval(() => {
				now = Date.now();
			}, 5000);
			return () => {
				unsub();
				clearInterval(ticking);
			};
		}
		// Browser fallback (fency.events website): load competition metadata for the venue TV link.
		webData = undefined;
		const seq = ++webSeq;
		if (activeId) {
			void organizer.api.competitions.get(activeId).then(
				(loaded) => {
					if (seq === webSeq) webData = loaded;
				},
				() => {}
			);
		}
		return () => {
			webSeq++;
		};
	};

	const connectLocalServer = (): (() => void) | undefined => {
		if (!desktop.available) return undefined;
		const refresh = () => {
			const seq = ++lsSeq;
			void desktop.localServer.status().then(
				(ls) => {
					if (seq === lsSeq) localServer = ls;
				},
				() => {}
			);
		};
		refresh();
		const stop = desktop.localServer.onChanged(refresh);
		const timer = setInterval(refresh, 15000);
		return () => {
			lsSeq++;
			clearInterval(timer);
			stop();
		};
	};

	const toggleSetup = (): void => {
		userToggledSetup = !setupOpen;
	};

	const openDisplayWindow = async (): Promise<void> => {
		if (!activeCompId) return;
		const compTitle = data?.competition.name ?? '';
		const windowTitle = compTitle
			? `${compTitle} · ${t('live_pistes_title')}`
			: t('live_pistes_title');
		await desktop.display.pushStripPistes(activeCompId, compTitle, boardPistes);
		await desktop.display
			.openStripWindow(`/pistes/${activeCompId}?direct=1`, windowTitle)
			.catch(() => {});
	};

	const openOpp3Board = async (wsEndpoint: string): Promise<void> => {
		const path = `/opp3?broker=${encodeURIComponent(wsEndpoint)}`;
		if (localServer?.running) {
			const origin = primaryLocalServerOrigin(localServer);
			if (origin) {
				await openOutside(`${origin}${path}`);
				return;
			}
		}
		await desktop.display.openStripWindow(path, t('opp3_board_title')).catch(() => {});
	};

	return {
		get protocolTabs() {
			return protocolTabs.map((item) =>
				issues[item.value] ? { ...item, label: item.label + ' · ' + t('ux_review') } : item
			);
		},
		get needsReview() {
			return needsReview;
		},
		ago,
		by,
		stateLabel,
		get bridge() {
			return bridge;
		},
		get app() {
			return app;
		},
		get data() {
			return data;
		},
		get status() {
			return status;
		},
		get opp2Status() {
			return opp2Status;
		},
		get opp2BridgeStatus() {
			return opp2BridgeStatus;
		},
		get opp3TopicCount() {
			return opp3TopicCount;
		},
		get idle() {
			return idle;
		},
		get displayPistes() {
			return displayPistes;
		},
		get activeCompId() {
			return activeCompId;
		},
		get addresses() {
			return addresses;
		},
		get tvs() {
			return tvs;
		},
		get screens() {
			return screens;
		},
		get saved() {
			return saved;
		},
		get machineRows() {
			return machineRows;
		},
		get setupOpen() {
			return setupOpen;
		},
		get boardPistes() {
			return boardPistes;
		},
		get hallUrl() {
			return hallUrl;
		},
		get stripView() {
			return stripView;
		},
		set stripView(value: boolean) {
			stripView = value;
		},
		get protocolTab() {
			return protocolTab;
		},
		set protocolTab(value: 'cyrano' | 'opp2') {
			protocolTab = value;
		},
		connectVenue,
		connectBridge,
		connectLocalServer,
		toggleSetup,
		openDisplayWindow,
		openOpp3Board
	};
}

export type MachinesController = ReturnType<typeof createMachinesController>;
