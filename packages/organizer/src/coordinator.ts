// Single reference-counted CompetitionCoordinator per (competition, account, LAN binding) in a window.
// Replaces independent openCompetition() instances across Shell/machines, Competition, and EventPage
// with one shared Log, one 3s polling timer, one local-server SSE stream, and one unsynced reporter,
// plus a short grace period on refCount === 0 so rapid route transitions reuse the live session.
import type { Entry } from '@fency/rules/log';
import { subscribeLocalServerStream } from './lan.ts';
import { onLogEntries, openCompetition, type CompetitionSession } from './laptop.ts';
import { logOf } from './organizer.ts';
import { onLogRenamed } from './store.ts';
import { onVaultCompetitionDeleted } from './vault.ts';

export type { CompetitionSession };

/** Polling interval in ms; tests may lower it via `globalThis.fencySyncMs` to avoid 3s waits. */
export function syncIntervalMs(fallback = 3000): number {
	const override: unknown = Reflect.get(globalThis, 'fencySyncMs');
	return typeof override === 'number' && override >= 50 ? override : fallback;
}

type OrganizerContext = Parameters<typeof logOf>[0];
type MatchedLan = {
	mode: 'host' | 'client';
	base: string;
	token: string;
	devicePrefix: string;
};

export type CoordinatorCallbacks = {
	onOpen: (opened: CompetitionSession) => void;
	onSync: (immediate?: boolean) => void;
	onLocalMerge?: () => void;
	onError?: (error: unknown) => void;
};

type SubscriberRecord = {
	callbacks: CoordinatorCallbacks;
	detached: boolean;
	entry: CoordinatorEntry;
};

type CoordinatorEntry = {
	key: string;
	organizer: OrganizerContext;
	competitionId: string;
	accountId: string | undefined;
	matched: MatchedLan | null;
	session: CompetitionSession | undefined;
	opening: Promise<CompetitionSession>;
	lifetime: AbortController;
	subscribers: Set<SubscriberRecord>;
	resume: () => void;
	pause: () => void;
	stopLocalEntries: () => void;
	disposeTimer: ReturnType<typeof setTimeout> | undefined;
	disposed: boolean;
};

const GRACE_MS = 2000;
const coordinators = new Map<string, CoordinatorEntry>();

function disposeEntry(entry: CoordinatorEntry) {
	if (entry.disposed) return;
	entry.disposed = true;
	entry.lifetime.abort();
	if (entry.disposeTimer) {
		clearTimeout(entry.disposeTimer);
		entry.disposeTimer = undefined;
	}
	entry.pause();
	entry.stopLocalEntries();
	if (coordinators.get(entry.key) === entry) {
		coordinators.delete(entry.key);
	}
}

// Keep only the local log alive after the last page leaves. A returning page can
// reclaim it, but a delete, prefix rename or account switch must end the retries.
function retireWhenSaved(entry: CoordinatorEntry, delay = GRACE_MS) {
	entry.disposeTimer = setTimeout(() => {
		entry.disposeTimer = undefined;
		if (entry.disposed || entry.subscribers.size) return;
		entry.pause();
		if (!entry.session?.retryLocal || entry.organizer.account()?.id !== entry.accountId) {
			disposeEntry(entry);
			return;
		}
		const finish = (saved: boolean) => {
			if (entry.disposed || entry.subscribers.size || entry.disposeTimer) return;
			if (saved) disposeEntry(entry);
			else retireWhenSaved(entry, Math.min(delay * 2, 60_000));
		};
		void entry.session.retryLocal().then(finish, () => finish(false));
	}, delay);
}

function subscribeToOpening(entry: CoordinatorEntry, record: SubscriberRecord) {
	void entry.opening.then(
		(opened) => {
			if (record.detached || entry.disposed) return;
			record.callbacks.onOpen(opened);
			record.callbacks.onSync(true);
		},
		(error: unknown) => {
			if (record.detached || entry.disposed) return;
			record.callbacks.onError?.(error);
		}
	);
}

onVaultCompetitionDeleted((competitionId) => {
	for (const entry of coordinators.values()) {
		if (entry.competitionId === competitionId) disposeEntry(entry);
	}
});

onLogRenamed((competitionId) => {
	// After an in-place prefix rename (e.g. claiming `local.*` entries on sign-in),
	// dispose and transparently reopen any coordinator for that competition so in-memory
	// Logs reload the renamed entry IDs and upload them cleanly.
	for (const entry of Array.from(coordinators.values())) {
		if (entry.competitionId !== competitionId) continue;
		const active = Array.from(entry.subscribers).filter((sub) => !sub.detached);
		disposeEntry(entry);
		if (!active.length) continue;
		const next = createEntry(
			entry.key,
			entry.organizer,
			entry.competitionId,
			entry.accountId,
			entry.matched
		);
		for (const record of active) {
			record.entry = next;
			next.subscribers.add(record);
			subscribeToOpening(next, record);
		}
	}
});

function createEntry(
	key: string,
	organizer: OrganizerContext,
	competitionId: string,
	accountId: string | undefined,
	matched: MatchedLan | null
): CoordinatorEntry {
	// Immediately retire any idle (grace-period) coordinator for the same competition under an
	// old account/LAN key so two sessions never overlap during login or LAN transitions.
	for (const existing of coordinators.values()) {
		if (
			existing.competitionId === competitionId &&
			existing.key !== key &&
			existing.subscribers.size === 0
		) {
			disposeEntry(existing);
		}
	}

	const subscribers = new Set<SubscriberRecord>();
	const bufferedLocalEntries: Entry[] = [];

	const notifySync = (immediate: boolean) => {
		if (!entry.session || entry.disposed) return;
		for (const sub of subscribers) {
			if (!sub.detached) sub.callbacks.onSync(immediate);
		}
	};

	const notifyLocalMerge = () => {
		if (!entry.session || entry.disposed) return;
		for (const sub of subscribers) {
			if (!sub.detached) sub.callbacks.onLocalMerge?.();
		}
	};

	const lifetime = new AbortController();
	const opening = openCompetition(competitionId, accountId, logOf(organizer, competitionId), {
		signal: lifetime.signal,
		accountGate: organizer.accountGate,
		devicePrefix: matched?.devicePrefix,
		isLanHost: matched?.mode === 'host'
	});

	const stopLocalEntries = onLogEntries((detail) => {
		if (entry.disposed || detail.id !== competitionId) return;
		if (!entry.session) {
			bufferedLocalEntries.push(...detail.entries);
			return;
		}
		if (detail.from === entry.session.log.device) {
			// A subscriber wrote directly to the shared Log; fan out local change to all other subscribers.
			notifyLocalMerge();
			return;
		}
		if (entry.session.mergeLocal(detail.entries)) {
			notifyLocalMerge();
			notifySync(true);
		}
	});

	let timer: ReturnType<typeof setInterval> | undefined;
	let stopStream: (() => void) | undefined;
	let stopResume: (() => void) | undefined;
	function resume() {
		if (timer !== undefined) return;
		stopResume = organizer.accountGate?.onResume(() => notifySync(true));
		timer = setInterval(() => notifySync(false), syncIntervalMs(3000));
		if (matched)
			stopStream = subscribeLocalServerStream(matched.base, competitionId, matched.token, {
				onLog: () => notifySync(true),
				// Hosts publish their own metadata. Only a joined desk needs to
				// refetch on receipt, or a refresh would feed back into itself.
				onMeta: () => {
					if (matched.mode === 'client')
						organizer.cache?.invalidate(`competition:${competitionId}`);
				},
				onRevoked: () => organizer.leaveLan?.()
			});
	}
	function pause() {
		stopResume?.();
		clearInterval(timer);
		timer = undefined;
		stopStream?.();
		stopStream = undefined;
	}

	const entry: CoordinatorEntry = {
		key,
		organizer,
		competitionId,
		accountId,
		matched,
		session: undefined,
		opening,
		lifetime,
		subscribers,
		resume,
		pause,
		stopLocalEntries,
		disposeTimer: undefined,
		disposed: false
	};
	resume();

	void opening.then(
		(opened) => {
			if (entry.disposed) return;
			entry.session = opened;
			if (bufferedLocalEntries.length) {
				const pending = bufferedLocalEntries.splice(0);
				if (opened.mergeLocal(pending)) {
					notifyLocalMerge();
					notifySync(true);
				}
			}
		},
		() => {
			disposeEntry(entry);
		}
	);

	coordinators.set(key, entry);
	return entry;
}

/**
 * Attaches a page or background bridge (e.g. scoring machines) to the single shared
 * CompetitionCoordinator for `competitionId`, returning a detach function.
 */
export function attachCompetition(
	organizer: OrganizerContext,
	competitionId: string,
	callbacks: CoordinatorCallbacks
): () => void {
	const lan = organizer.lan?.();
	const matched: MatchedLan | null = lan && lan.competitionId === competitionId ? lan : null;
	const accountId = organizer.account()?.id;
	const key = `${competitionId}|${accountId ?? ''}|${matched?.mode ?? ''}|${matched?.devicePrefix ?? ''}|${matched?.base ?? ''}|${matched?.token ?? ''}`;

	let entry = coordinators.get(key);
	if (!entry || entry.disposed) {
		entry = createEntry(key, organizer, competitionId, accountId, matched);
	} else {
		clearTimeout(entry.disposeTimer);
		entry.disposeTimer = undefined;
		entry.resume();
	}

	const record: SubscriberRecord = { callbacks, detached: false, entry };
	entry.subscribers.add(record);
	subscribeToOpening(entry, record);

	return () => {
		if (record.detached) return;
		record.detached = true;
		const current = record.entry;
		current.subscribers.delete(record);
		if (current.subscribers.size === 0 && !current.disposed) {
			retireWhenSaved(current);
		}
	};
}
