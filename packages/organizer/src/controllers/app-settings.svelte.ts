// Reactive Svelte 5 controller for AppSettings.svelte.
// Owns DesktopConfig state, USB mirror directory actions, Tournament Lock toggle, manual update
// checks/installs, and diagnostics export via DesktopGateway so AppSettings.svelte stays declarative.
import type { Provided } from '../organizer.ts';
import type { DesktopConfig, UpdateCheckResult } from '../vault.ts';

export function createAppSettingsController(organizer: Provided) {
	const desktop = organizer.desktop;
	const { t } = organizer.i18n;

	let config = $state<DesktopConfig | null>(null);
	let updateResult = $state<UpdateCheckResult | null>(null);
	let busy = $state(false);
	let notice = $state('');
	let problem = $state('');
	let refreshSeq = 0;

	const refresh = async (): Promise<void> => {
		const seq = ++refreshSeq;
		const next = await desktop.vault.configGet();
		if (seq !== refreshSeq) return;
		config = next;
	};

	const connect = (): (() => void) => {
		void refresh();
		void desktop.app.pendingUpdate().then((ver) => {
			if (ver && !updateResult) {
				updateResult = { available: true, version: ver, problem: null };
			}
		});
		const stop = desktop.vault.onConfigChanged(() => void refresh());
		return () => {
			refreshSeq++;
			stop();
		};
	};

	const chooseMirror = async (): Promise<void> => {
		busy = true;
		problem = '';
		try {
			const updated = await desktop.vault.pickMirrorDir();
			if (updated) config = updated;
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const clearMirror = async (): Promise<void> => {
		busy = true;
		problem = '';
		try {
			config = await desktop.vault.clearMirrorDir();
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const toggleTournamentLock = async (checked: boolean): Promise<void> => {
		problem = '';
		try {
			config = await desktop.vault.setTournamentLock(checked);
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		}
	};

	const checkUpdates = async (): Promise<void> => {
		busy = true;
		problem = '';
		try {
			updateResult = await desktop.app.checkForUpdate();
			if (updateResult?.problem) problem = updateResult.problem;
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const installUpdate = async (): Promise<void> => {
		busy = true;
		problem = '';
		try {
			await desktop.app.installUpdate();
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const exportDiagnostics = async (): Promise<void> => {
		busy = true;
		problem = '';
		notice = '';
		try {
			const res = await desktop.vault.exportDiagnostics();
			if (res.saved) notice = t('backups_diagnostics_saved');
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	return {
		get config() {
			return config;
		},
		get updateResult() {
			return updateResult;
		},
		get busy() {
			return busy;
		},
		get notice() {
			return notice;
		},
		get problem() {
			return problem;
		},
		connect,
		chooseMirror,
		clearMirror,
		toggleTournamentLock,
		checkUpdates,
		installUpdate,
		exportDiagnostics
	};
}

export type AppSettingsController = ReturnType<typeof createAppSettingsController>;
