// Reactive Svelte 5 controller for Machines.svelte (Cyrano UDP + OpenPiste OPP2 live scoring).
// Owns bridge subscription, web metadata fallback, local-server display URL resolution, merged
// live piste rows, and native strip-display window launch so Machines.svelte stays declarative.
import { fromMessage } from '@fency/cyrano/live';
import { mergeLive, type LivePiste } from '@fency/piste/live';
import { primaryLocalServerOrigin, type LocalServerStatus } from '../lan.ts';
import type { MachinesBridge, MachinesCompetition, MachinesSnapshot } from '../machines.ts';
import type { Provided } from '../organizer.ts';

export const CYRANO_LABEL = 'Cyrano';
export const OPENPISTE_LABEL = 'OpenPiste';

export type MachineRow = {
	piste: string;
	protocol: string;
	machine: LivePiste;
	heard: number;
	warning: string;
};

export type MachinesInput = {
	id: string;
	venuePistes: string[];
	venueHallUrl: string;
};

const EMPTY_SNAPSHOT: MachinesSnapshot = {
	competitionId: '',
	status: undefined,
	opp2Status: undefined,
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
	const live = $derived(snapshot.live);
	const heardAt = $derived(snapshot.heardAt);
	const opp2Live = $derived(snapshot.opp2Live);
	const opp2HeardAt = $derived(snapshot.opp2HeardAt);
	const opp2Warnings = $derived(snapshot.opp2Warnings);
	const idle = $derived(snapshot.idle);
	const displayPistes = $derived(snapshot.pistes.length ? snapshot.pistes : input.venuePistes);
	const activeCompId = $derived(input.id || snapshot.competitionId || data?.competition.id || '');
	const addresses = $derived(
		status?.addresses?.length ? status.addresses : (opp2Status?.addresses ?? [])
	);

	const machineRows = $derived.by(() => {
		const byPiste = new Map<string, MachineRow>();
		for (const [piste, message] of Object.entries(live)) {
			const at = heardAt[piste] ?? now;
			byPiste.set(piste, {
				piste,
				protocol: CYRANO_LABEL,
				machine: fromMessage(message, at),
				heard: at,
				warning: ''
			});
		}
		for (const [piste, snap] of Object.entries(opp2Live)) {
			const at = opp2HeardAt[piste] ?? snap.updatedAt;
			const existing = byPiste.get(piste);
			if (!existing || at >= existing.heard) {
				byPiste.set(piste, {
					piste,
					protocol: OPENPISTE_LABEL,
					machine: snap,
					heard: at,
					warning: opp2Warnings[piste] ?? ''
				});
			}
		}
		return [...byPiste.values()].toSorted((a, b) =>
			a.piste.localeCompare(b.piste, undefined, { numeric: true })
		);
	});

	const setupOpen = $derived(
		userToggledSetup !== null
			? userToggledSetup
			: machineRows.length === 0 ||
					Boolean(status && !status.listening) ||
					Boolean(opp2Status?.problem)
	);

	const boardPistes = $derived(
		mergeLive(
			machineRows.map((row) => row.machine),
			snapshot.logBoard,
			now
		)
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
		return () => {
			lsSeq++;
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

	return {
		protocolTabs,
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
		connectBridge,
		connectLocalServer,
		toggleSetup,
		openDisplayWindow
	};
}

export type MachinesController = ReturnType<typeof createMachinesController>;
