// This laptop's copy of a competition: its log, kept in the browser (./store.ts), and passed to
// and from the server whenever there's a connection.
import { randomId } from '@fency/rules/id';
import { cleanEntry, Log, type Entry } from '@fency/rules/log';
import type { AccountGate } from './organizer.ts';
import {
	advanceSync,
	initialSync,
	classifySyncError,
	exchangeLogChunked,
	SyncError
} from '@fency/rules/sync';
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
	options.signal?.throwIfAborted();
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
	let state = initialSync();
	options.signal?.addEventListener(
		'abort',
		() => {
			state = advanceSync(state, { type: 'retire' });
		},
		{ once: true }
	);
	const ours = (entry: Entry) => entry.id.startsWith(prefix) && !state.delivery.has(entry.id);
	const reportUnsynced = () => {
		if (!options.isLanHost) void vaultSetUnsyncedCount(id, log.entries.filter(ours).length);
	};
	reportUnsynced();
	let syncing: Promise<void> | undefined;
	let queuedSync: Promise<void> | undefined;

	function requireOwner() {
		options.signal?.throwIfAborted();
		if (options.accountGate?.blocked()) throw new SyncError('account_changed', 'Account changed');
	}

	async function exchange(attempt: number) {
		// Retry failed local appends independently of the network. Unsent edits
		// can still reach the server while the local store is unavailable.
		if (unsaved.size) await retryLocal();
		requireOwner();
		const result = await exchangeLogChunked({
			after: state.cursor,
			entries: log.entries.filter(ours),
			post: (init) => {
				requireOwner();
				return post({ ...init, signal: options.signal });
			},
			onChunkAck: async ({ sent, received, next, refused }) => {
				requireOwner();
				const fresh = log.merge(received);
				if (fresh.length) await persist(fresh);
				requireOwner();
				// A redelivery can already be in memory after a failed append.
				// Do not checkpoint past it until its local retry has succeeded.
				if (received.some((entry) => unsaved.has(entry.id)))
					throw new Error('Waiting to save the received log');
				state = advanceSync(state, {
					type: 'checkpoint',
					attempt,
					next,
					sent: sent.map((entry) => entry.id),
					refused
				});
				reportUnsynced();
			}
		});
		requireOwner();
		return result.events;
	}

	async function runAttempt(attempt: number) {
		try {
			const events = await exchange(attempt);
			requireOwner();
			state = advanceSync(state, { type: 'success', attempt, events });
			reportUnsynced();
		} catch (error) {
			state = advanceSync(state, {
				type: 'failure',
				attempt,
				reason: classifySyncError(error),
				now: Date.now()
			});
			throw error;
		} finally {
			syncing = undefined;
		}
	}

	function runSync(immediate = false): Promise<void> {
		state = advanceSync(state, { type: 'request', now: Date.now(), immediate });
		if (state.phase.kind === 'retired') return Promise.reject(options.signal?.reason);
		if (state.phase.kind === 'backoff') {
			return retryLocal().then(() => {
				requireOwner();
				throw new Error('Waiting to retry the log');
			});
		}
		if (syncing) {
			if (!immediate || state.phase.kind !== 'queued') return syncing;
			// All immediate requests in this exchange share one follow-up.
			return (queuedSync ??= syncing
				.catch(() => {})
				.then(() => {
					queuedSync = undefined;
					return runSync(true);
				}));
		}
		return (syncing = runAttempt(state.attempt));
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
		events: () => state.events,
		/** True when the server returned 401/403 so the UI can prompt re-sign-in instead of claiming offline. */
		authExpired: () => state.authExpired,
		/** How many of this laptop's entries the server wouldn't take: a bout no longer theirs to score. */
		delivery: (entryId: string): 'refused' | 'received' | 'pending' =>
			state.delivery.get(entryId) ?? 'pending',
		refused: () =>
			[...log.read().values()].flat().filter((entry) => state.delivery.get(entry.id) === 'refused')
				.length,
		/** How many of this laptop's entries the server hasn't had. */
		waiting: () => log.entries.filter(ours).length
	};
}
