import { createContext } from 'svelte';
import { joinedPeers, pisteActivity, recent } from '../venue-activity.ts';
// Reactive Svelte 5 controller for StatusBar.svelte.
// Owns desktop Local Server, Vault, pending update, online/offline, and machines status tracking
// with sequence-guarded refreshes so StatusBar.svelte stays purely presentational.
import type { LocalServerStatus } from '../lan.ts';
import type { MachinesBridge, MachinesSnapshot } from '../machines.ts';
import type { Provided } from '../organizer.ts';
import type { DesktopConfig, VaultStatus } from '../vault.ts';

export type StatusBarInput = {
	openCompetitionId: string;
	openVenueId: string;
};

export function createStatusBarController(
	getInput: () => StatusBarInput,
	organizer: Provided,
	getBridge: () => MachinesBridge | null
) {
	const desktop = organizer.desktop;
	const { path: pagePath } = organizer.i18n;

	const input = $derived(getInput());
	const openCompetitionId = $derived(input.openCompetitionId);
	const openVenueId = $derived(input.openVenueId);

	let localServer = $state<LocalServerStatus | null>(null);
	let config = $state<DesktopConfig | null>(null);
	let vStatus = $state<VaultStatus | null>(null);
	let machines = $state<MachinesSnapshot | null>(null);
	let pendingUpdate = $state<string | null>(null);
	let online = $state(typeof navigator === 'undefined' ? true : navigator.onLine);
	let now = $state(Date.now());

	let globalSeq = 0;
	let vaultSeq = 0;

	const uplink = $derived(organizer.uplink?.() ?? null);
	const lan = $derived(organizer.lan?.() ?? null);
	const account = $derived(organizer.account());

	const refreshGlobal = async (): Promise<void> => {
		const seq = ++globalSeq;
		const [ls, cfg] = await Promise.all([
			desktop.localServer.status().catch(() => null),
			desktop.vault.configGet()
		]);
		if (seq !== globalSeq) return;
		now = Date.now();
		localServer = ls;
		config = cfg;
	};

	const refreshVault = async (compId: string): Promise<void> => {
		const seq = ++vaultSeq;
		const next = compId ? await desktop.vault.status(compId).catch(() => null) : null;
		if (seq !== vaultSeq) return;
		vStatus = next;
	};

	const connectVault = (): (() => void) => {
		const compId = openCompetitionId;
		void refreshVault(compId);
		return () => {
			vaultSeq++;
		};
	};

	const connectGlobal = (): (() => void) => {
		void refreshGlobal();
		void desktop.app.pendingUpdate().then((ver) => {
			pendingUpdate = ver;
		});
		const onTick = () => {
			void refreshGlobal();
			void refreshVault(openCompetitionId);
		};
		const stopLan = desktop.localServer.onChanged(onTick);
		const stopCfg = desktop.vault.onConfigChanged(onTick);
		const stopNet = desktop.app.onNetworkChanged(onTick);
		const stopUpd = desktop.app.onUpdateAvailable((ver) => {
			pendingUpdate = ver;
		});
		const timer = setInterval(onTick, 30_000);
		return () => {
			globalSeq++;
			stopLan();
			stopCfg();
			stopNet();
			stopUpd();
			clearInterval(timer);
		};
	};

	const onOnline = (): void => {
		online = true;
	};
	const onOffline = (): void => {
		online = false;
	};

	const connectClock = (): (() => void) => {
		if (typeof window !== 'undefined') {
			window.addEventListener('online', onOnline);
			window.addEventListener('offline', onOffline);
		}
		const tick = setInterval(() => {
			now = Date.now();
		}, 10_000);
		return () => {
			if (typeof window !== 'undefined') {
				window.removeEventListener('online', onOnline);
				window.removeEventListener('offline', onOffline);
			}
			clearInterval(tick);
		};
	};

	const connectMachines = (): (() => void) | undefined => {
		const bridge = getBridge();
		if (!bridge) {
			machines = null;
			return undefined;
		}
		return bridge.subscribe((next) => {
			now = Date.now();
			machines = next;
		});
	};

	const peers = $derived(localServer?.running ? joinedPeers(localServer.sessions) : []);
	const peerCount = $derived(peers.length);
	const activePeers = $derived(
		peers.filter((peer) => recent(Date.parse(peer.lastSeenAt), now)).length
	);
	const activity = $derived(pisteActivity(machines, now));
	const activePisteCount = $derived(activity.filter((p) => p.active).length);
	const stalePiste = $derived(activity.some((p) => p.conflict || (p.scoreAt > 0 && !p.active)));
	const machinesOk = $derived(
		Boolean(
			machines?.status?.listening ||
			machines?.opp2Status?.state === 'connected' ||
			machines?.opp2Status?.state === 'listening'
		)
	);
	const machinesErr = $derived(
		Boolean(!machinesOk && (machines?.status?.problem || machines?.opp2Status?.problem))
	);
	const machinesWarn = $derived(
		Boolean(
			!machinesErr &&
			(stalePiste ||
				Boolean(machines?.status?.problem || machines?.status?.sendProblem) ||
				(machines?.opp2Warnings && Object.keys(machines.opp2Warnings).length > 0) ||
				Boolean(machines?.opp2Status?.problem))
		)
	);
	const targetCompId = $derived(
		openCompetitionId || localServer?.competitionId || lan?.competitionId || ''
	);
	const localServerCompId = $derived(localServer?.competitionId || targetCompId);
	const machinesCompId = $derived(machines?.competitionId || targetCompId);
	const mirrorConfigured = $derived(Boolean(config?.mirror.configured));
	const mirrorOk = $derived(config ? config.mirror.ok : true);

	const jumpToCompHash = (ev: MouseEvent, compId: string, hash: string): void => {
		if (!compId || typeof window === 'undefined') return;
		const expectedPath = pagePath(`/competitions/${compId}`);
		if (organizer.path() === expectedPath) {
			ev.preventDefault();
			if (window.location.hash !== hash) {
				window.location.hash = hash;
			} else {
				window.dispatchEvent(new HashChangeEvent('hashchange'));
			}
		}
	};

	return {
		get openVenueId() {
			return openVenueId;
		},
		get localServer() {
			return localServer;
		},
		get config() {
			return config;
		},
		get vStatus() {
			return vStatus;
		},
		get machines() {
			return machines;
		},
		get pendingUpdate() {
			return pendingUpdate;
		},
		get online() {
			return online;
		},
		get uplink() {
			return uplink;
		},
		get lan() {
			return lan;
		},
		get account() {
			return account;
		},
		get now() {
			return now;
		},
		get activity() {
			return activity;
		},
		get activePeers() {
			return activePeers;
		},
		get peerCount() {
			return peerCount;
		},
		get activePisteCount() {
			return activePisteCount;
		},
		get machinesOk() {
			return machinesOk;
		},
		get machinesErr() {
			return machinesErr;
		},
		get machinesWarn() {
			return machinesWarn;
		},
		get targetCompId() {
			return targetCompId;
		},
		get localServerCompId() {
			return localServerCompId;
		},
		get machinesCompId() {
			return machinesCompId;
		},
		get mirrorConfigured() {
			return mirrorConfigured;
		},
		get mirrorOk() {
			return mirrorOk;
		},
		connectVault,
		connectGlobal,
		connectClock,
		connectMachines,
		jumpToCompHash
	};
}

export type StatusBarController = ReturnType<typeof createStatusBarController>;

export const [useDeskStatus, provideDeskStatus] = createContext<StatusBarController>();
