// A laptop's copy of a log:
// - In the desktop app (@fency/desktop), backed directly by the always-on pure-Rust Vault on disk
//   (CRC32-framed append-only journal + rolling snapshots + optional USB mirror), with automatic
//   one-time migration of any legacy IndexedDB entries.
// - In a web browser, kept in IndexedDB with navigator.storage.persist() requested so it survives
//   a closed tab, a restart, and a day with no connection.
import type { Entry } from '@fency/rules/log';
import { vaultLogAll, vaultLogAppend, vaultLogRename } from './vault.ts';

export type LogEntriesEventDetail = {
	id: string;
	from: string;
	entries: Entry[];
};

const localEntryListeners = new Set<(detail: LogEntriesEventDetail) => void>();
const localRenameListeners = new Set<(competitionId: string) => void>();

/** Subscribes to entries persisted locally into any competition store in this window. */
export function onLogEntries(listener: (detail: LogEntriesEventDetail) => void): () => void {
	localEntryListeners.add(listener);
	return () => localEntryListeners.delete(listener);
}

/** Subscribes to in-place entry prefix renames (e.g. claiming `local.*` after sign-in). */
export function onLogRenamed(listener: (competitionId: string) => void): () => void {
	localRenameListeners.add(listener);
	return () => localRenameListeners.delete(listener);
}

/** Broadcasts locally persisted entries to any open competition coordinator in this window. */
export function notifyLocalEntries(id: string, from: string, entries: Entry[]) {
	if (!entries.length) return;
	const detail: LogEntriesEventDetail = { id, from, entries };
	for (const listener of localEntryListeners) listener(detail);
}

/** Broadcasts an in-place prefix rename so open coordinators reload fresh entry IDs. */
export function notifyLocalRenamed(competitionId: string) {
	for (const listener of localRenameListeners) listener(competitionId);
}

let persistRequested = false;
const migratedVaults = new Set<string>();
const migratingVaults = new Map<string, Promise<boolean>>();

function requestPersistentStorage() {
	if (persistRequested || typeof navigator === 'undefined') return;
	persistRequested = true;
	void navigator.storage?.persist?.().catch(() => {});
}

const request = <T>(made: IDBRequest<T>) =>
	new Promise<T>((resolve, reject) => {
		made.addEventListener('success', () => resolve(made.result));
		made.addEventListener('error', () => reject(made.error));
	});

async function openIndexedDb(name: string, competitionId: string | null) {
	requestPersistentStorage();
	const opening = indexedDB.open(name, 1);
	opening.addEventListener('upgradeneeded', () =>
		opening.result.createObjectStore('entries', { keyPath: 'id' })
	);
	const database = await request(opening);
	const entries = (mode: IDBTransactionMode) =>
		database.transaction('entries', mode).objectStore('entries');

	/** Writes in one go, done once it's kept. */
	async function change(work: (store: IDBObjectStore) => void) {
		const store = entries('readwrite');
		work(store);
		const kept = new Promise((resolve, reject) => {
			store.transaction.addEventListener('complete', resolve);
			store.transaction.addEventListener('error', () => reject(store.transaction.error));
			store.transaction.addEventListener('abort', () => reject(store.transaction.error));
		});
		// Kept now, not when the browser next gets round to it: a reload straight after
		// typing would otherwise cut the write off.
		store.transaction.commit();
		await kept;
	}
	const all = () => request<Entry[]>(entries('readonly').getAll());

	return {
		all,
		add: async (added: Entry[], source = 'store') => {
			if (!added.length) return;
			await change((store) => added.forEach((entry) => store.put(entry)));
			if (competitionId) notifyLocalEntries(competitionId, source, added);
		},
		/** Gives the entries written under one name another: a device's, once it's an account's. */
		async rename(from: string, to: string) {
			const affected = (await all()).filter(
				(entry) => entry.id.startsWith(from) || entry.replaces.some((id) => id.startsWith(from))
			);
			if (!affected.length) return;
			await change((store) => {
				for (const entry of affected) {
					const nextId = entry.id.startsWith(from) ? to + entry.id.slice(from.length) : entry.id;
					const nextReplaces = entry.replaces.map((id) =>
						id.startsWith(from) ? to + id.slice(from.length) : id
					);
					if (nextId !== entry.id) store.delete(entry.id);
					store.put({ ...entry, id: nextId, replaces: nextReplaces });
				}
			});
			if (competitionId) notifyLocalRenamed(competitionId);
		}
	};
}

async function migrateAndDeleteLegacyIndexedDb(
	name: string,
	competitionId: string
): Promise<{ ok: boolean; migratedCount: number }> {
	if (typeof indexedDB === 'undefined') return { ok: true, migratedCount: 0 };
	// Avoid creating an empty IndexedDB when `indexedDB.databases()` confirms none exists.
	if (typeof indexedDB.databases === 'function') {
		try {
			const dbs = await indexedDB.databases();
			if (!dbs.some((db) => db.name === name)) return { ok: true, migratedCount: 0 };
		} catch {
			// Fall through to open check if databases() is unsupported in this webview.
		}
	}
	let database: IDBDatabase | undefined;
	let createdEmpty = false;
	let migratedCount = 0;
	try {
		const opening = indexedDB.open(name, 1);
		opening.addEventListener('upgradeneeded', () => {
			createdEmpty = true;
			opening.result.createObjectStore('entries', { keyPath: 'id' });
		});
		database = await request(opening);
		if (!createdEmpty) {
			const oldEntries = await request<Entry[]>(
				database.transaction('entries', 'readonly').objectStore('entries').getAll()
			);
			if (oldEntries.length) {
				await vaultLogAppend(competitionId, oldEntries);
				migratedCount = oldEntries.length;
			}
		}
		database.close();
		database = undefined;
		// Delete legacy IndexedDB once all entries are durably in the Rust Vault so renamed
		// `local.*` entries can never resurrect on a future restart.
		const deleted = await new Promise<boolean>((resolve) => {
			const deleting = indexedDB.deleteDatabase(name);
			deleting.addEventListener('success', () => resolve(true));
			deleting.addEventListener('error', () => resolve(false));
			deleting.addEventListener('blocked', () => resolve(false));
		});
		return { ok: deleted, migratedCount };
	} catch {
		database?.close();
		return { ok: false, migratedCount };
	}
}

async function ensureLegacyMigrated(name: string, competitionId: string): Promise<boolean> {
	if (migratedVaults.has(competitionId)) return false;
	let inFlight = migratingVaults.get(competitionId);
	if (!inFlight) {
		inFlight = migrateAndDeleteLegacyIndexedDb(name, competitionId)
			.then(({ ok, migratedCount }) => {
				if (ok) migratedVaults.add(competitionId);
				return migratedCount > 0;
			})
			.finally(() => {
				migratingVaults.delete(competitionId);
			});
		migratingVaults.set(competitionId, inFlight);
	}
	return await inFlight;
}

export async function open(name: string) {
	const competitionId = name.startsWith('competition-') ? name.slice('competition-'.length) : null;
	if (competitionId && globalThis.window?.__TAURI__) {
		// On desktop, the pure-Rust Vault is strictly authoritative: verify access instead of
		// silently falling back to IndexedDB (which would split-brain writes across stores).
		let initialEntries: Entry[] | null = await vaultLogAll(competitionId);
		const importedLegacy = await ensureLegacyMigrated(name, competitionId);
		if (importedLegacy) initialEntries = null;
		return {
			all: () => {
				if (initialEntries !== null) {
					const cached = initialEntries;
					initialEntries = null;
					return Promise.resolve(cached);
				}
				return vaultLogAll(competitionId);
			},
			add: async (added: Entry[], source = 'store') => {
				if (!added.length) return;
				initialEntries = null;
				await vaultLogAppend(competitionId, added);
				notifyLocalEntries(competitionId, source, added);
			},
			rename: async (from: string, to: string) => {
				initialEntries = null;
				await vaultLogRename(competitionId, from, to);
				notifyLocalRenamed(competitionId);
			}
		};
	}
	return openIndexedDb(name, competitionId);
}
