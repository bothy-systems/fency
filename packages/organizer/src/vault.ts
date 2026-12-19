// Typed Tauri IPC bridge to the always-on pure-Rust Vault, backup/mirror engine,
// tournament lock, crash diagnostics, and supervised runtime commands.
// Safe no-ops outside the desktop app so @fency/organizer stays 100% browser-compatible.
import type { Entry } from '@fency/rules/log';
import {
	normalizeBackupMeta,
	type FencyBackupArchive,
	type FencyBackupMetaInput
} from '@fency/rules/backup';

const tauri = () => globalThis.window?.__TAURI__;

export type MirrorHealth = {
	configured: boolean;
	path: string | null;
	ok: boolean;
	error: string | null;
	lastMirroredAt: string | null;
};

export type SnapshotInfo = {
	filename: string;
	createdAt: string;
	reason: string;
	entryCount: number;
	bytes: number;
	milestone: boolean;
};

export type VaultStatus = {
	competitionId: string;
	entryCount: number;
	snapshotCount: number;
	lastSnapshotAt: string | null;
	quarantinedCount: number;
	deadLetterMetaCount: number;
	mirror: MirrorHealth;
	recoveredFromCrash: boolean;
};

export type DesktopConfig = {
	mirrorDir: string | null;
	mirror: MirrorHealth;
	tournamentLock: boolean;
	recoveredFromCrash: boolean;
	appVersion: string;
	vaultDir: string;
};

export type UpdateCheckResult = {
	available: boolean;
	version: string | null;
	problem: string | null;
};

export type DeadLetterMetaOp = {
	op: {
		id: string;
		kind: string;
		payload: Record<string, unknown>;
	};
	reason: string;
	failedAt: string;
};

export async function vaultLogAll(competitionId: string): Promise<Entry[]> {
	const app = tauri();
	if (!app) return [];
	return await app.core.invoke<Entry[]>('vault_log_all', { competitionId });
}

export async function vaultLogAppend(competitionId: string, entries: Entry[]): Promise<number> {
	const app = tauri();
	if (!app || !entries.length) return 0;
	return await app.core.invoke<number>('vault_log_append', { competitionId, entries });
}

export async function vaultLogRename(
	competitionId: string,
	fromPrefix: string,
	toPrefix: string
): Promise<number> {
	const app = tauri();
	if (!app) return 0;
	return await app.core.invoke<number>('vault_log_rename', {
		competitionId,
		fromPrefix,
		toPrefix
	});
}

const deleteListeners = new Set<(competitionId: string) => void>();

export function onVaultCompetitionDeleted(listener: (competitionId: string) => void): () => void {
	deleteListeners.add(listener);
	return () => deleteListeners.delete(listener);
}

export async function vaultDeleteCompetition(competitionId: string): Promise<void> {
	const app = tauri();
	if (app) {
		await app.core.invoke('vault_delete_tournament', { tournamentId: competitionId });
	}
	for (const listener of deleteListeners) listener(competitionId);
}

export async function vaultListDeadLetterMetaOps(
	competitionId: string
): Promise<DeadLetterMetaOp[]> {
	const app = tauri();
	if (!app) return [];
	return await app.core
		.invoke<DeadLetterMetaOp[]>('vault_list_dead_letter_meta_ops', { competitionId })
		.catch(() => []);
}

export async function vaultRetryDeadLetterMetaOps(competitionId: string): Promise<number> {
	const app = tauri();
	if (!app) return 0;
	return await app.core.invoke<number>('vault_retry_dead_letter_meta_ops', { competitionId });
}

export async function vaultClearDeadLetterMetaOps(
	competitionId: string,
	reviewed: DeadLetterMetaOp[]
): Promise<number> {
	const app = tauri();
	if (!app) return 0;
	return await app.core.invoke<number>('vault_clear_dead_letter_meta_ops', {
		competitionId,
		reviewed: reviewed.map(({ op, failedAt }) => [op.id, failedAt])
	});
}

export async function vaultCacheRead(key: string): Promise<string | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<string | null>('vault_cache_read', { key }).catch(() => null);
}

export async function vaultCacheWrite(key: string, value: string): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('vault_cache_write', { key, value }).catch(() => {});
}

export async function vaultCacheClearPrefix(prefix: string): Promise<number> {
	const app = tauri();
	if (!app || !prefix) return 0;
	return await app.core.invoke<number>('vault_cache_clear_prefix', { prefix }).catch(() => 0);
}

export async function vaultSyncMeta(
	competitionId: string,
	meta: FencyBackupMetaInput
): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core
		.invoke('vault_sync_meta', { competitionId, meta: normalizeBackupMeta(meta) })
		.catch(() => {});
}

export async function vaultStatus(competitionId: string): Promise<VaultStatus | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<VaultStatus>('vault_status', { competitionId }).catch(() => null);
}

export async function vaultSnapshotNow(
	competitionId: string,
	reason: string
): Promise<SnapshotInfo | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core
		.invoke<SnapshotInfo>('vault_snapshot_now', { competitionId, reason })
		.catch(() => null);
}

export async function vaultListSnapshots(competitionId: string): Promise<SnapshotInfo[]> {
	const app = tauri();
	if (!app) return [];
	return await app.core
		.invoke<SnapshotInfo[]>('vault_list_snapshots', { competitionId })
		.catch(() => []);
}

export async function vaultReadSnapshot(
	competitionId: string,
	filename: string
): Promise<FencyBackupArchive | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<FencyBackupArchive>('vault_read_snapshot', {
		competitionId,
		filename
	});
}

export async function vaultExportBackupFile(
	competitionId: string,
	suggestedName: string
): Promise<{ saved: boolean; path: string | null }> {
	const app = tauri();
	if (!app) return { saved: false, path: null };
	return await app.core.invoke<{ saved: boolean; path: string | null }>(
		'vault_export_backup_file',
		{ competitionId, suggestedName }
	);
}

export async function vaultPickImportFile(): Promise<FencyBackupArchive | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<FencyBackupArchive | null>('vault_pick_import_file');
}

export async function vaultImportArchive(
	archive: FencyBackupArchive
): Promise<{ competitionId: string; addedEntries: number }> {
	const app = tauri();
	if (!app) throw new Error('Desktop vault is not available');
	return await app.core.invoke<{ competitionId: string; addedEntries: number }>(
		'vault_import_archive',
		{ archive }
	);
}

const configListeners = new Set<() => void>();

export function onVaultConfigChanged(listener: () => void): () => void {
	configListeners.add(listener);
	return () => configListeners.delete(listener);
}

function notifyVaultConfigChanged() {
	for (const listener of configListeners) listener();
}

export async function vaultConfigGet(): Promise<DesktopConfig | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<DesktopConfig>('vault_config_get').catch(() => null);
}

export async function vaultSetTournamentLock(locked: boolean): Promise<DesktopConfig | null> {
	const app = tauri();
	if (!app) return null;
	const updated = await app.core.invoke<DesktopConfig>('vault_set_tournament_lock', { locked });
	notifyVaultConfigChanged();
	return updated;
}

export async function vaultPickMirrorDir(): Promise<DesktopConfig | null> {
	const app = tauri();
	if (!app) return null;
	const updated = await app.core.invoke<DesktopConfig | null>('vault_pick_mirror_dir');
	if (updated) notifyVaultConfigChanged();
	return updated;
}

export async function vaultClearMirrorDir(): Promise<DesktopConfig | null> {
	const app = tauri();
	if (!app) return null;
	const updated = await app.core.invoke<DesktopConfig>('vault_clear_mirror_dir');
	notifyVaultConfigChanged();
	return updated;
}

export async function vaultExportDiagnostics(): Promise<{ saved: boolean; path: string | null }> {
	const app = tauri();
	if (!app) return { saved: false, path: null };
	return await app.core.invoke<{ saved: boolean; path: string | null }>('vault_export_diagnostics');
}

export async function desktopCheckForUpdate(): Promise<UpdateCheckResult | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<UpdateCheckResult>('desktop_check_for_update');
}

export async function desktopInstallUpdate(): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('desktop_install_update');
}

export async function desktopPendingUpdate(): Promise<string | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<string | null>('desktop_pending_update').catch(() => null);
}

export function onDesktopUpdateAvailable(cb: (version: string | null) => void): () => void {
	const app = tauri();
	if (!app) return () => {};
	let disposed = false;
	let stop: (() => void) | undefined;
	void app.event
		.listen<string | null>('desktop-update-available', ({ payload }) => {
			if (disposed) return;
			cb(typeof payload === 'string' && payload ? payload : null);
		})
		.then((unlisten) => {
			if (disposed) unlisten();
			else stop = unlisten;
		});
	return () => {
		disposed = true;
		stop?.();
	};
}

export function onDesktopMenuAction(cb: (action: string) => void): () => void {
	const app = tauri();
	if (!app) return () => {};
	let disposed = false;
	let stop: (() => void) | undefined;
	void app.event
		.listen<string>('desktop-menu-action', ({ payload }) => {
			if (!disposed && typeof payload === 'string') cb(payload);
		})
		.then((unlisten) => {
			if (disposed) unlisten();
			else stop = unlisten;
		});
	return () => {
		disposed = true;
		stop?.();
	};
}

export function onNetworkChanged(cb: () => void): () => void {
	const app = tauri();
	if (!app) return () => {};
	let disposed = false;
	let stop: (() => void) | undefined;
	void app.event
		.listen('network-changed', () => {
			if (!disposed) cb();
		})
		.then((unlisten) => {
			if (disposed) unlisten();
			else stop = unlisten;
		});
	return () => {
		disposed = true;
		stop?.();
	};
}

export const FENCY_PRINT_EVENT = 'fency-print';

/** Dispatches a cancelable scoped-print event so the active organizer view can print its sheet. */
export function triggerScopedPrint(): boolean {
	const ev = new CustomEvent(FENCY_PRINT_EVENT, { cancelable: true });
	window.dispatchEvent(ev);
	return ev.defaultPrevented;
}

/** Wires native macOS menu and system tray actions to the organizer shell. */
export function wireDesktopChromeActions(handlers: {
	openSettings: (autoCheckUpdates?: boolean) => void;
	getTargetCompetition: () => { id: string; name?: string } | null;
	onBackupDone: () => void;
}): () => void {
	return onDesktopMenuAction((action) => {
		if (action === 'settings') {
			handlers.openSettings(false);
		} else if (action === 'check-updates') {
			handlers.openSettings(true);
		} else if (action === 'export-diagnostics') {
			void vaultExportDiagnostics().catch(() => {});
		} else if (action === 'backup-done') {
			handlers.onBackupDone();
		} else if (action === 'open-stripview') {
			const target = handlers.getTargetCompetition();
			if (target?.id) {
				void desktopOpenStripWindow(
					`/pistes/${target.id}?direct=1`,
					target.name ? `${target.name} · fency.events` : 'fency.events'
				).catch(() => {});
			}
		}
	});
}

export async function desktopOpenStripWindow(url: string, title: string): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('desktop_open_strip_window', { url, title });
}

export async function desktopPushStripPistes(
	competitionId: string,
	title: string,
	pistes: unknown
): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core
		.invoke('desktop_push_strip_pistes', { competitionId, title, pistes })
		.catch(() => {});
}

export async function stripviewGetPistes(
	competitionId: string
): Promise<{ competitionId: string; title: string; pistes: unknown[] } | null> {
	const app = tauri();
	if (!app || !competitionId) return null;
	return await app.core
		.invoke<{ competitionId: string; title: string; pistes: unknown[] } | null>(
			'stripview_get_pistes',
			{ competitionId }
		)
		.catch(() => null);
}

export async function desktopSetWindowTitle(title: string): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('desktop_set_window_title', { title }).catch(() => {});
}

export function onStripViewEvent(handlers: {
	onPistes?: (payload: { competitionId?: string; title?: string; pistes?: unknown[] }) => void;
	onNavigate?: (url: string) => void;
}): () => void {
	const app = tauri();
	if (!app) return () => {};
	let disposed = false;
	const stops: (() => void)[] = [];
	if (handlers.onPistes) {
		const cb = handlers.onPistes;
		void app.event
			.listen<{
				competitionId?: string;
				title?: string;
				pistes?: unknown[];
			}>('stripview-pistes', ({ payload }) => {
				if (!disposed && payload) cb(payload);
			})
			.then((stop) => {
				if (disposed) stop();
				else stops.push(stop);
			});
	}
	if (handlers.onNavigate) {
		const cb = handlers.onNavigate;
		void app.event
			.listen<string>('stripview-navigate', ({ payload }) => {
				if (!disposed && typeof payload === 'string') cb(payload);
			})
			.then((stop) => {
				if (disposed) stop();
				else stops.push(stop);
			});
	}
	return () => {
		disposed = true;
		for (const stop of stops) stop();
	};
}

export async function vaultSetUnsyncedCount(competitionId: string, count: number): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('vault_set_unsynced_count', { competitionId, count }).catch(() => {});
}

export async function cyranoRetryBind(): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('cyrano_retry_bind');
}
