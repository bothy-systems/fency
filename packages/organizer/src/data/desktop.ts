// Typed desktop capability gateway for @fency/organizer controllers.
// Isolates Tauri IPC (Vault, Local Server, app chrome/updates, Cyrano, native file saving) behind
// an injectable interface so web browsers and unit tests run against a clean stub with zero direct
// IPC imports in .svelte files.
import {
	localServerRevokeSession,
	localServerRotateCodes,
	localServerStart,
	localServerStatus,
	localServerStop,
	localServerSyncMeta,
	localServerToggleDisplayPublic,
	onLocalServerChanged,
	primaryLocalServerOrigin,
	replayDeadLetterOpsDirect,
	syncHostLocalServerEvent
} from '../lan.ts';
import { save } from '../save.ts';
import {
	cyranoRetryBind,
	desktopCheckForUpdate,
	desktopInstallUpdate,
	desktopOpenStripWindow,
	desktopPendingUpdate,
	desktopPushStripPistes,
	desktopSetWindowTitle,
	onDesktopUpdateAvailable,
	onNetworkChanged,
	onVaultCompetitionDeleted,
	onVaultConfigChanged,
	triggerScopedPrint,
	vaultClearDeadLetterMetaOps,
	vaultClearMirrorDir,
	vaultConfigGet,
	vaultDeleteCompetition,
	vaultExportBackupFile,
	vaultExportDiagnostics,
	vaultImportArchive,
	vaultListDeadLetterMetaOps,
	vaultListSnapshots,
	vaultPickImportFile,
	vaultPickMirrorDir,
	vaultReadSnapshot,
	vaultRetryDeadLetterMetaOps,
	vaultSetTournamentLock,
	vaultSnapshotNow,
	vaultStatus,
	vaultSyncMeta,
	wireDesktopChromeActions
} from '../vault.ts';

export type DesktopGateway = {
	readonly available: boolean;
	readonly app: {
		setWindowTitle: typeof desktopSetWindowTitle;
		triggerScopedPrint: typeof triggerScopedPrint;
		wireChromeActions: typeof wireDesktopChromeActions;
		pendingUpdate: typeof desktopPendingUpdate;
		checkForUpdate: typeof desktopCheckForUpdate;
		installUpdate: typeof desktopInstallUpdate;
		onUpdateAvailable: typeof onDesktopUpdateAvailable;
		onNetworkChanged: typeof onNetworkChanged;
	};
	readonly vault: {
		status: typeof vaultStatus;
		syncMeta: typeof vaultSyncMeta;
		snapshotNow: typeof vaultSnapshotNow;
		listSnapshots: typeof vaultListSnapshots;
		readSnapshot: typeof vaultReadSnapshot;
		listDeadLetterMetaOps: typeof vaultListDeadLetterMetaOps;
		retryDeadLetterMetaOps: typeof vaultRetryDeadLetterMetaOps;
		clearDeadLetterMetaOps: typeof vaultClearDeadLetterMetaOps;
		exportBackupFile: typeof vaultExportBackupFile;
		pickImportFile: typeof vaultPickImportFile;
		importArchive: typeof vaultImportArchive;
		deleteCompetition: typeof vaultDeleteCompetition;
		configGet: typeof vaultConfigGet;
		setTournamentLock: typeof vaultSetTournamentLock;
		pickMirrorDir: typeof vaultPickMirrorDir;
		clearMirrorDir: typeof vaultClearMirrorDir;
		exportDiagnostics: typeof vaultExportDiagnostics;
		onConfigChanged: typeof onVaultConfigChanged;
		onCompetitionDeleted: typeof onVaultCompetitionDeleted;
	};
	readonly localServer: {
		status: typeof localServerStatus;
		start: typeof localServerStart;
		stop: typeof localServerStop;
		syncMeta: typeof localServerSyncMeta;
		rotateCodes: typeof localServerRotateCodes;
		revokeSession: typeof localServerRevokeSession;
		toggleDisplayPublic: typeof localServerToggleDisplayPublic;
		onChanged: typeof onLocalServerChanged;
		syncEvent: typeof syncHostLocalServerEvent;
		replayDeadLetterOpsDirect: typeof replayDeadLetterOpsDirect;
		primaryOrigin: typeof primaryLocalServerOrigin;
	};
	readonly machines: {
		cyranoRetryBind: typeof cyranoRetryBind;
	};
	readonly display: {
		openStripWindow: typeof desktopOpenStripWindow;
		pushStripPistes: typeof desktopPushStripPistes;
	};
	readonly files: {
		save(name: string, type: string, text: string): void;
	};
};

const noop = () => undefined;

const hasTauriRuntime = () => Boolean(globalThis.window?.__TAURI__);

/** Creates the live Tauri-backed gateway in the desktop app, or a safe no-op stub on web. */
export function createDesktopGateway(available = hasTauriRuntime()): DesktopGateway {
	if (!available) {
		return {
			available: false,
			app: {
				setWindowTitle: async () => undefined,
				triggerScopedPrint,
				wireChromeActions: () => noop,
				pendingUpdate: async () => null,
				checkForUpdate: async () => ({ available: false, version: null, problem: null }),
				installUpdate: async () => undefined,
				onUpdateAvailable: () => noop,
				onNetworkChanged: () => noop
			},
			vault: {
				status: async () => null,
				syncMeta: async () => undefined,
				snapshotNow: async () => null,
				listSnapshots: async () => [],
				readSnapshot: async () => null,
				listDeadLetterMetaOps: async () => [],
				retryDeadLetterMetaOps: async () => 0,
				clearDeadLetterMetaOps: async () => 0,
				exportBackupFile: async () => ({ saved: false, path: null }),
				pickImportFile: async () => null,
				importArchive: async () => {
					throw new Error('Archive import is only available in the desktop app');
				},
				deleteCompetition: async () => undefined,
				configGet: async () => null,
				setTournamentLock: async () => null,
				pickMirrorDir: async () => null,
				clearMirrorDir: async () => null,
				exportDiagnostics: async () => ({ saved: false, path: null }),
				onConfigChanged: () => noop,
				onCompetitionDeleted: () => noop
			},
			localServer: {
				status: async () => null,
				start: async () => {
					throw new Error('Local server is only available in the desktop app');
				},
				stop: async () => null,
				syncMeta: async () => undefined,
				rotateCodes: async () => {
					throw new Error('Local server is only available in the desktop app');
				},
				revokeSession: async () => {
					throw new Error('Local server is only available in the desktop app');
				},
				toggleDisplayPublic: async () => {
					throw new Error('Local server is only available in the desktop app');
				},
				onChanged: () => noop,
				syncEvent: noop,
				replayDeadLetterOpsDirect: async () => ({ succeeded: 0, remaining: 0, problem: null }),
				primaryOrigin: primaryLocalServerOrigin
			},
			machines: {
				cyranoRetryBind: async () => undefined
			},
			display: {
				openStripWindow: async () => undefined,
				pushStripPistes: async () => undefined
			},
			files: { save }
		};
	}

	return {
		available: true,
		app: {
			setWindowTitle: desktopSetWindowTitle,
			triggerScopedPrint,
			wireChromeActions: wireDesktopChromeActions,
			pendingUpdate: desktopPendingUpdate,
			checkForUpdate: desktopCheckForUpdate,
			installUpdate: desktopInstallUpdate,
			onUpdateAvailable: onDesktopUpdateAvailable,
			onNetworkChanged
		},
		vault: {
			status: vaultStatus,
			syncMeta: vaultSyncMeta,
			snapshotNow: vaultSnapshotNow,
			listSnapshots: vaultListSnapshots,
			readSnapshot: vaultReadSnapshot,
			listDeadLetterMetaOps: vaultListDeadLetterMetaOps,
			retryDeadLetterMetaOps: vaultRetryDeadLetterMetaOps,
			clearDeadLetterMetaOps: vaultClearDeadLetterMetaOps,
			exportBackupFile: vaultExportBackupFile,
			pickImportFile: vaultPickImportFile,
			importArchive: vaultImportArchive,
			deleteCompetition: vaultDeleteCompetition,
			configGet: vaultConfigGet,
			setTournamentLock: vaultSetTournamentLock,
			pickMirrorDir: vaultPickMirrorDir,
			clearMirrorDir: vaultClearMirrorDir,
			exportDiagnostics: vaultExportDiagnostics,
			onConfigChanged: onVaultConfigChanged,
			onCompetitionDeleted: onVaultCompetitionDeleted
		},
		localServer: {
			status: localServerStatus,
			start: localServerStart,
			stop: localServerStop,
			syncMeta: localServerSyncMeta,
			rotateCodes: localServerRotateCodes,
			revokeSession: localServerRevokeSession,
			toggleDisplayPublic: localServerToggleDisplayPublic,
			onChanged: onLocalServerChanged,
			syncEvent: syncHostLocalServerEvent,
			replayDeadLetterOpsDirect,
			primaryOrigin: primaryLocalServerOrigin
		},
		machines: {
			cyranoRetryBind
		},
		display: {
			openStripWindow: desktopOpenStripWindow,
			pushStripPistes: desktopPushStripPistes
		},
		files: { save }
	};
}
