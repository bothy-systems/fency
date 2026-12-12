// Background bidirectional bridge on the Host desktop laptop syncing fency.local <-> fency.events.
import type { Entry } from '@fency/rules/log';
import { classifySyncError, exchangeLogChunked } from '@fency/rules/sync';
import { vaultSetUnsyncedCount } from '../vault.ts';
import { localServerAckMetaOps, localServerStatus, onLocalServerChanged } from './ipc.ts';
import { buildMetaOpForm } from './meta.ts';
import { subscribeLocalServerStream } from './session.ts';
import type { PendingMetaOp, UplinkState } from './types.ts';

const tauri = () => globalThis.window?.__TAURI__;

/**
 * Background bidirectional bridge running on the Host desktop laptop while a fency.local is active.
 * Syncs local server entries (including entries authored by other organizers after failover) and
 * offline-queued metadata operations up to fency.events whenever internet is available, and merges
 * remote cloud entries back into fency.local.
 */
export function startHostUplink(config: {
	competitionId: string;
	hostAccount: string;
	hubPort: number;
	hubToken: string;
	cloudBase: string;
	cloudToken: string;
	onState: (state: UplinkState) => void;
}): () => void {
	let stopped = false;
	let inFlight = false;
	let cursorLoaded = false;
	let cloudRead = 0;
	let hubRead = 0;
	let lastPersistedCloudRead = -1;
	let lastPersistedUploadedCount = -1;
	const uploadedIds = new Set<string>();
	const refusedIds = new Set<string>();
	const cloudKnownIds = new Set<string>();
	const localEntries: Entry[] = [];
	const localSeen = new Set<string>();
	const hubUrl = `http://127.0.0.1:${config.hubPort}/api/competitions/${config.competitionId}/log`;
	const cloudUrl = `${config.cloudBase.replace(/\/+$/, '')}/api/competitions/${config.competitionId}/log`;
	const cloudMetaUrl = `${config.cloudBase.replace(/\/+$/, '')}/api/competitions/${config.competitionId}`;
	let lastSyncedAt: number | null = null;

	const shouldUpload = (entry: Entry) =>
		!entry.id.startsWith('local.') &&
		!uploadedIds.has(entry.id) &&
		!refusedIds.has(entry.id) &&
		!cloudKnownIds.has(entry.id);

	const pendingCount = () => localEntries.filter(shouldUpload).length;

	async function loadPersistedCursor() {
		if (cursorLoaded) return;
		cursorLoaded = true;
		const app = tauri();
		if (!app) return;
		try {
			const saved = await app.core.invoke<{
				cloudRead?: number;
				uploadedIds?: string[];
			}>('vault_sync_cursor_get', { competitionId: config.competitionId });
			if (typeof saved?.cloudRead === 'number' && saved.cloudRead >= 0) {
				cloudRead = saved.cloudRead;
			}
			for (const id of saved?.uploadedIds ?? []) uploadedIds.add(id);
			lastPersistedCloudRead = cloudRead;
			lastPersistedUploadedCount = uploadedIds.size;
		} catch {
			// Fresh competition or older host without cursor command; start from 0.
		}
	}

	async function persistCursor() {
		if (cloudRead === lastPersistedCloudRead && uploadedIds.size === lastPersistedUploadedCount) {
			return;
		}
		const app = tauri();
		if (!app) return;
		try {
			await app.core.invoke('vault_sync_cursor_set', {
				competitionId: config.competitionId,
				cloudRead,
				uploadedIds: [...uploadedIds]
			});
			lastPersistedCloudRead = cloudRead;
			lastPersistedUploadedCount = uploadedIds.size;
		} catch {
			// Best-effort cursor save; log entries themselves are already durable on disk.
		}
	}

	let lastSettled: UplinkState['status'] = 'idle';
	let pendingTrigger = false;

	async function replayPendingMeta() {
		const status = await localServerStatus();
		if (!status?.running || status.competitionId !== config.competitionId) return;
		const app = tauri();
		const ops = status.pendingMetaOps;
		const acked: string[] = [];
		const failedEventIds = new Set<string>();

		async function recordDeadLetter(op: PendingMetaOp, reason: string): Promise<void> {
			if (!app) throw new Error('Desktop vault unavailable for dead-letter persistence');
			await app.core.invoke('vault_dead_letter_meta_op', {
				competitionId: config.competitionId,
				op,
				reason
			});
			acked.push(op.id);
		}

		async function replayOne(op: PendingMetaOp): Promise<void> {
			const form = buildMetaOpForm(op);
			if (!form) {
				acked.push(op.id);
				return;
			}
			// If an earlier `add_event` in this batch failed with 400, do not send a dependent
			// `rename_event` (which cloud would treat as a 200 no-op and silently drop).
			if (op.kind === 'rename_event') {
				const targetId = typeof op.payload.id === 'string' ? op.payload.id : '';
				if (targetId && failedEventIds.has(targetId)) {
					await recordDeadLetter(op, 'Skipped because its parent event could not be added');
					return;
				}
			}
			const res = await fetch(cloudMetaUrl, {
				method: 'POST',
				headers: { authorization: `Bearer ${config.cloudToken}` },
				body: form
			});
			if (res.ok) {
				acked.push(op.id);
			} else if (res.status === 401 || res.status === 403) {
				throw new Error(`Auth expired (${res.status})`);
			} else if (res.status === 400) {
				// Preserve rejected ops in dead-letter storage; only ack after persistence succeeds.
				const body: { problem?: string } = await res.json().catch(() => ({}));
				if (op.kind === 'add_event' && typeof op.payload.id === 'string') {
					failedEventIds.add(op.payload.id);
				}
				await recordDeadLetter(op, body.problem ?? 'Rejected by server (400)');
			} else {
				// Halt sequential replay on 429/5xx so dependent ops (e.g. rename_event after add_event)
				// do not execute out of order and get falsely dead-lettered.
				throw new Error(`Metadata replay failed (${res.status})`);
			}
		}

		async function replayFrom(index: number): Promise<void> {
			const op = ops[index];
			if (!op) return;
			await replayOne(op);
			await replayFrom(index + 1);
		}

		try {
			await replayFrom(0);
		} finally {
			if (acked.length) await localServerAckMetaOps(config.competitionId, acked).catch(() => {});
		}
	}

	const postHub = (init: RequestInit) =>
		fetch(hubUrl, {
			...init,
			headers: { ...init.headers, authorization: `Bearer ${config.hubToken}` }
		});
	const postCloud = (init: RequestInit) =>
		fetch(cloudUrl, {
			...init,
			headers: { ...init.headers, authorization: `Bearer ${config.cloudToken}` }
		});

	async function tick() {
		if (stopped) return;
		if (inFlight) {
			pendingTrigger = true;
			return;
		}
		inFlight = true;
		let needsFollowUp = false;
		try {
			await loadPersistedCursor();

			// 1. Pull latest entries from local server.
			const pulled = await exchangeLogChunked({
				after: hubRead,
				entries: [],
				post: postHub
			});
			for (const entry of pulled.entries) {
				if (!localSeen.has(entry.id)) {
					localSeen.add(entry.id);
					localEntries.push(entry);
				}
			}
			hubRead = pulled.next;

			const toUpload = localEntries.filter(shouldUpload);
			config.onState({
				status: lastSettled,
				syncing: true,
				pending: toUpload.length,
				lastSyncedAt
			});
			void vaultSetUnsyncedCount(config.competitionId, toUpload.length);

			// 2. Replay any offline-added events before uploading entries referencing them.
			await replayPendingMeta();

			// 3. Exchange with fency.events cloud API in bounded chunks (<= 2000 entries/request).
			const remoteNew: Entry[] = [];
			const cloudResult = await exchangeLogChunked({
				after: cloudRead,
				entries: toUpload,
				post: postCloud,
				onChunkAck: ({ sent, received, next, refused }) => {
					const chunkRefused = new Set(refused);
					for (const id of chunkRefused) refusedIds.add(id);
					for (const entry of sent) {
						if (!chunkRefused.has(entry.id)) uploadedIds.add(entry.id);
					}
					for (const entry of received) {
						cloudKnownIds.add(entry.id);
						if (!localSeen.has(entry.id)) {
							localSeen.add(entry.id);
							localEntries.push(entry);
							remoteNew.push(entry);
						}
					}
					cloudRead = next;
				}
			});
			cloudRead = cloudResult.next;

			// 4. Push any remote cloud-origin entries back into the local server (also bounded),
			//    and ingest any concurrent LAN peer writes that arrived during step 3.
			if (remoteNew.length) {
				const pushed = await exchangeLogChunked({
					after: hubRead,
					entries: remoteNew,
					post: postHub
				});
				for (const entry of pushed.entries) {
					if (!localSeen.has(entry.id)) {
						localSeen.add(entry.id);
						localEntries.push(entry);
						if (shouldUpload(entry)) needsFollowUp = true;
					}
				}
				hubRead = pushed.next;
			}

			await persistCursor();
			lastSyncedAt = Date.now();
			lastSettled = 'online';
			const remaining = pendingCount();
			void vaultSetUnsyncedCount(config.competitionId, remaining);
			config.onState({ status: 'online', syncing: false, pending: remaining, lastSyncedAt });
		} catch (error) {
			const kind = classifySyncError(error);
			const isAuth =
				kind === 'auth_expired' ||
				(error instanceof Error && error.message.startsWith('Auth expired'));
			lastSettled = isAuth ? 'auth_expired' : 'offline';
			const remaining = pendingCount();
			void vaultSetUnsyncedCount(config.competitionId, remaining);
			config.onState({
				status: lastSettled,
				syncing: false,
				pending: remaining,
				lastSyncedAt
			});
		} finally {
			inFlight = false;
			if ((needsFollowUp || pendingTrigger) && !stopped) {
				pendingTrigger = false;
				queueMicrotask(() => void tick());
			}
		}
	}

	const stopStream = subscribeLocalServerStream(
		`http://127.0.0.1:${config.hubPort}`,
		config.competitionId,
		config.hubToken,
		{
			onLog: () => void tick(),
			onMeta: () => void tick()
		}
	);
	const stopRenameWatch = onLocalServerChanged((kind) => {
		if (kind !== 'renamed') return;
		// After in-place vault_log_rename (e.g. claiming local.* entries), rewind hubRead so
		// renamed entries at 0..N are re-read and uploaded instead of stranded.
		hubRead = 0;
		localSeen.clear();
		localEntries.length = 0;
		void tick();
	});
	const onOnline = () => void tick();
	if (typeof window !== 'undefined') window.addEventListener('online', onOnline);
	const timer = setInterval(() => void tick(), 5000);
	void tick();

	return () => {
		stopped = true;
		stopStream();
		stopRenameWatch();
		if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
		clearInterval(timer);
	};
}
