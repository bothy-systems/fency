// This laptop's copy of a competition: its log, kept in the browser (./store.ts), and passed to
// and from the server whenever there's a connection.
import { randomId } from '@fency/rules/id';
import { cleanEntry, Log, type Entry } from '@fency/rules/log';
import type { AccountGate } from './organizer.ts';
import { classifySyncError, exchangeLogChunked, SyncError } from '@fency/rules/sync';
import { LOCAL } from './local.ts';
import { notifyLocalEntries, onLogEntries, open, type LogEntriesEventDetail } from './store.ts';
import { vaultSetUnsyncedCount } from './vault.ts';

export { notifyLocalEntries, onLogEntries, type LogEntriesEventDetail };

export type OpenOptions = {
	accountGate?: AccountGate;
	/** Ends a retired coordinator's exchanges, including responses still in flight. */
	signal?: AbortSignal;
	/**
	 * Optional LAN device prefix issued by a fency.local (e.g. `<hostAccount>.d-k7m4np`).
	 * When set, entries are written under `<devicePrefix>-<tab8>/000001` and `ours` matches
	 * `<devicePrefix>-`, keeping IDs under the Host's account prefix for cloud uplink.
	 */
	devicePrefix?: string;
	/**
	 * True when this desktop is actively hosting the local server for this competition, so
	 * `startHostUplink` already reports the authoritative unsynced count to the Rust close-guard.
	 */
	isLanHost?: boolean;
};

export type CompetitionSession = Omit<
	Awaited<ReturnType<typeof openCompetition>>,
	'hasUnsaved' | 'retryLocal'
> & {
	hasUnsaved?: () => boolean;
	retryLocal?: () => Promise<boolean>;
};

/**
 * Opens a competition on this page as `account` (or this device, before anyone signs in: ./local.ts),
 * under a name of its own each time: two tabs
 * never write the same ids (#226). The server takes ids only under the sender's account, and a
 * page sends all of its account's that it hasn't, earlier pages' included. `post` passes its log
 * to and fro: to the organiser's API (./organizer.ts), a fency.local, or a referee's endpoint.
 */
export async function openCompetition(
	id: string,
	signedIn: string | undefined,
	post: (init: RequestInit) => Promise<Response>,
	options: OpenOptions = {}
) {
	const account = signedIn ?? LOCAL;
	const prefix = options.devicePrefix ? `${options.devicePrefix}-` : `${account}.`;
	const device = options.devicePrefix
		? `${options.devicePrefix}-${randomId().slice(0, 8)}`
		: `${account}.${randomId().slice(0, 8)}`;
	const store = await open(`competition-${id}`);
	const entries = await store.all();
	const cleaned = entries.map(cleanEntry);
	options.signal?.throwIfAborted();
	await store.add(
		cleaned.filter((entry, index) => entry !== entries[index]),
		device
	);
	const log = new Log(device, cleaned);
	// A failed append is already in the in-memory log. Merging its ID again won't
	// recover it, and writing the key again would change its replacement links.
	const unsaved = new Map<string, Entry>();
	let saving = 0;
	async function persist(batch: Entry[]) {
		saving++;
		try {
			await store.add(batch, device);
		} catch (error) {
			for (const entry of batch) unsaved.set(entry.id, entry);
			throw error;
		} finally {
			saving--;
		}
	}
	function persisted(batch: Entry[]) {
		for (const entry of batch) unsaved.delete(entry.id);
	}
	// A returning page may start a sync during a background retry. Share that
	// append and only retire its snapshot, preserving concurrent failed writes.
	let retrying: Promise<void> | undefined;
	async function retryLocal() {
		options.signal?.throwIfAborted();
		if (unsaved.size && !retrying) {
			const batch = [...unsaved.values()];
			retrying = store
				.add(batch, device)
				.then(
					() => persisted(batch),
					() => {}
				)
				.finally(() => {
					retrying = undefined;
				});
		}
		if (retrying) await retrying;
		return !saving && !unsaved.size;
	}
	const sent = new Set<string>();
	const ours = (entry: Entry) => entry.id.startsWith(prefix) && !sent.has(entry.id);
	const reportUnsynced = () => {
		if (!options.isLanHost) void vaultSetUnsyncedCount(id, log.entries.filter(ours).length);
	};
	reportUnsynced();
	let read = 0;
	const refused = new Set<string>();
	let events: string[] | null = null;
	let authExpired = false;
	let syncing: Promise<void> | undefined;
	let queuedSync: Promise<void> | undefined;
	let pendingImmediate = false;
	let retryAt = 0;
	let delay = 1500;

	function requireOwner() {
		if (options.accountGate?.blocked()) throw new SyncError('account_changed', 'Account changed');
	}

	async function sync() {
		// Keep cloud backup available even if local storage is still unavailable.
		if (unsaved.size) await retryLocal();
		options.signal?.throwIfAborted();
		requireOwner();
		if (Date.now() < retryAt) throw new Error('Waiting to retry the log');
		const mine = log.entries.filter(ours);
		const result = await exchangeLogChunked({
			after: read,
			entries: mine,
			post: (init) => post({ ...init, signal: options.signal }),
			onChunkAck: async ({ sent: batch, received, next, refused: chunkRefused }) => {
				// A deleted or renamed competition must not be recreated by a late reply.
				options.signal?.throwIfAborted();
				const fresh = log.merge(received);
				if (fresh.length) {
					await persist(fresh);
				}
				// Refused entries remain on this laptop, but must not hold up the rest.
				for (const entry of batch) sent.add(entry.id);
				for (const rejected of chunkRefused) refused.add(rejected);
				read = next;
				reportUnsynced();
			}
		});
		if (result.events !== null) events = result.events;
		authExpired = false;
		delay = 1500;
		retryAt = 0;
		reportUnsynced();
	}

	function runSync(immediate = false): Promise<void> {
		if (immediate) retryAt = 0;
		// Writes and the polling timer share one exchange. If an immediate sync arrives mid-flight
		// (e.g. a new score saved during a poll), schedule one coalesced follow-up immediately
		// instead of waiting 3s for the next poll.
		if (syncing) {
			if (!immediate) return syncing;
			pendingImmediate = true;
			return (queuedSync ??= syncing
				.catch(() => {})
				.then(() => {
					queuedSync = undefined;
					if (!pendingImmediate) return;
					pendingImmediate = false;
					return runSync(true);
				}));
		}
		return (syncing = sync()
			.catch((error: unknown) => {
				const kind = classifySyncError(error);
				if (kind === 'account_changed') throw error;
				if (kind === 'auth_expired') {
					authExpired = true;
					delay = 60_000;
					retryAt = Date.now() + delay;
				} else if (Date.now() >= retryAt) {
					delay = Math.min(delay * 2, 60_000);
					retryAt = Date.now() + delay;
				}
				throw error;
			})
			.finally(() => {
				syncing = undefined;
			}));
	}

	return {
		log,
		/**
		 * Sets keys on this laptop: in the log at once, and kept in the browser when this resolves.
		 * Values are plain data by the time they're written: what a screen hands over can be a
		 * live object the browser's store refuses.
		 */
		write: async (sets: [key: string, value: unknown][]) => {
			requireOwner();
			const added = sets.map(([key, value]) =>
				log.write(key, cleanEntry({ value: JSON.parse(JSON.stringify(value)) }).value)
			);
			try {
				await persist(added);
			} finally {
				reportUnsynced();
			}
		},
		/** True while this session has entries that failed to save on this device. */
		hasUnsaved: () => unsaved.size > 0,
		/** Retry without contacting the server. True once all local appends are durable. */
		retryLocal,
		/** Merges entries already persisted by another controller in the same window (e.g. snapshot restore). */
		mergeLocal: (incoming: Entry[]) => {
			persisted(incoming);
			const merged = log.merge(incoming).length > 0;
			if (merged) reportUnsynced();
			return merged;
		},
		/** Sends what the server hasn't had and takes what it has. Throws with no connection. */
		sync: runSync,
		/** The competition's events as the server last said, or null before it has. */
		events: () => events,
		/** True when the server returned 401/403 so the UI can prompt re-sign-in instead of claiming offline. */
		authExpired: () => authExpired,
		/** How many of this laptop's entries the server wouldn't take: a bout no longer theirs to score. */
		delivery: (entryId: string): 'refused' | 'received' | 'pending' =>
			refused.has(entryId) ? 'refused' : sent.has(entryId) ? 'received' : 'pending',
		refused: () => [...log.read().values()].flat().filter((entry) => refused.has(entry.id)).length,
		/** How many of this laptop's entries the server hasn't had. */
		waiting: () => log.entries.filter(ours).length
	};
}
