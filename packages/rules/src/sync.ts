// Unified bounded log-exchange protocol for fency.events (cloud API and fency.local).
// Structurally prevents exceeding the server's 5,000-entry batch cap and separates
// authentication expiry (401/403) from network offline and schema rejection (400).
import type { Entry } from './log.ts';

/** Hard per-request batch ceiling (strictly below the 5,000-entry server limit). */
export const MAX_SYNC_BATCH = 2000;

export type SyncErrorKind =
	| 'account_changed'
	| 'auth_expired'
	| 'offline'
	| 'rejected'
	| 'server_error';

export class SyncError extends Error {
	readonly kind: SyncErrorKind;
	readonly status?: number;

	constructor(kind: SyncErrorKind, message: string, status?: number) {
		super(message);
		this.name = 'SyncError';
		this.kind = kind;
		this.status = status;
	}
}

export function classifyHttpStatus(status: number): SyncErrorKind {
	if (status === 401 || status === 403) return 'auth_expired';
	if (status === 429 || status >= 500) return 'server_error';
	return 'rejected';
}

export function classifySyncError(error: unknown): SyncErrorKind {
	if (error instanceof SyncError) return error.kind;
	return 'offline';
}

export type ExchangeResponse = {
	entries: Entry[];
	next: number;
	refused?: string[];
	events?: string[];
};

export type ChunkedExchangeOptions = {
	after: number;
	entries: Entry[];
	post: (init: RequestInit) => Promise<Response>;
	/** Defaults to MAX_SYNC_BATCH (2000); clamped so callers can never exceed MAX_SYNC_BATCH. */
	batchSize?: number;
	/** Called after each acknowledged chunk so partial progress survives mid-sync disconnects. */
	onChunkAck?: (ack: {
		sent: Entry[];
		received: Entry[];
		next: number;
		refused: string[];
	}) => void | Promise<void>;
};

export type ChunkedExchangeResult = {
	entries: Entry[];
	next: number;
	refused: string[];
	events: string[] | null;
	chunks: number;
};

/**
 * Exchanges unsent entries in bounded chunks (<= MAX_SYNC_BATCH) and pulls any new remote entries.
 * Even when `entries` is empty, performs one pull request from `after`.
 */
export async function exchangeLogChunked(
	options: ChunkedExchangeOptions
): Promise<ChunkedExchangeResult> {
	const limit = Math.max(1, Math.min(options.batchSize ?? MAX_SYNC_BATCH, MAX_SYNC_BATCH));
	let cursor = options.after;
	const received: Entry[] = [];
	const seen = new Set<string>();
	const refused: string[] = [];
	let events: string[] | null = null;
	let chunks = 0;

	const total = options.entries.length;

	async function sendFrom(offset: number): Promise<void> {
		const batch = options.entries.slice(offset, offset + limit);
		let response: Response;
		try {
			response = await options.post({
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ after: cursor, entries: batch })
			});
		} catch (cause) {
			if (cause instanceof SyncError) throw cause;
			const message = cause instanceof Error ? cause.message : 'Network error';
			throw new SyncError('offline', message);
		}

		if (!response.ok) {
			const kind = classifyHttpStatus(response.status);
			throw new SyncError(kind, `The log answered ${response.status}`, response.status);
		}

		const answer: ExchangeResponse = await response.json();
		const chunkReceived: Entry[] = [];
		for (const entry of answer.entries ?? []) {
			if (!seen.has(entry.id)) {
				seen.add(entry.id);
				received.push(entry);
				chunkReceived.push(entry);
			}
		}
		const chunkRefused = answer.refused ?? [];
		refused.push(...chunkRefused);
		cursor = typeof answer.next === 'number' ? answer.next : cursor;
		if (Array.isArray(answer.events)) events = answer.events;
		chunks++;

		if (options.onChunkAck) {
			await options.onChunkAck({
				sent: batch,
				received: chunkReceived,
				next: cursor,
				refused: chunkRefused
			});
		}

		const nextOffset = offset + batch.length;
		if (nextOffset < total) await sendFrom(nextOffset);
	}

	await sendFrom(0);

	return { entries: received, next: cursor, refused, events, chunks };
}

type Delivery = 'received' | 'refused';
type ExchangePhase =
	| { kind: 'ready' | 'exchanging' | 'queued' | 'blocked' | 'retired' }
	| { kind: 'backoff'; reason: Exclude<SyncErrorKind, 'account_changed'>; retryAt: number };
export type SyncState = {
	phase: ExchangePhase;
	attempt: number;
	cursor: number;
	delivery: ReadonlyMap<string, Delivery>;
	delay: number;
	authExpired: boolean;
	events: string[] | null;
};
const FIRST_DELAY = 1500;
const MAX_DELAY = 60000;
export const initialSync = (): SyncState => ({
	phase: { kind: 'ready' },
	attempt: 0,
	cursor: 0,
	delivery: new Map(),
	delay: FIRST_DELAY,
	authExpired: false,
	events: null
});
type SyncEvent =
	| { type: 'request'; immediate: boolean; now: number }
	| { type: 'retire' }
	| {
			type: 'checkpoint';
			attempt: number;
			next: number;
			sent: readonly string[];
			refused: readonly string[];
	  }
	| { type: 'success'; attempt: number; events: string[] | null }
	| { type: 'failure'; attempt: number; reason: SyncErrorKind; now: number };

/** One active exchange per laptop. Each durable chunk is a checkpoint, so
 * losing the next reply never rolls back previous acknowledgements. */
export function advanceSync(state: SyncState, event: SyncEvent): SyncState {
	const { phase } = state;
	if (phase.kind === 'retired') return state;
	if (event.type === 'retire') return { ...state, phase: { kind: 'retired' } };
	if (event.type === 'request') {
		if (phase.kind === 'queued') return state;
		if (phase.kind === 'exchanging')
			return event.immediate ? { ...state, phase: { kind: 'queued' } } : state;
		if (phase.kind === 'backoff' && !event.immediate && event.now < phase.retryAt) return state;
		return { ...state, phase: { kind: 'exchanging' }, attempt: state.attempt + 1 };
	}
	if (event.attempt !== state.attempt || (phase.kind !== 'exchanging' && phase.kind !== 'queued'))
		return state;
	switch (event.type) {
		case 'checkpoint': {
			if (!event.sent.length) return { ...state, cursor: event.next };
			const delivery = new Map(state.delivery);
			const refused = new Set(event.refused);
			for (const id of event.sent) delivery.set(id, refused.has(id) ? 'refused' : 'received');
			return { ...state, cursor: event.next, delivery };
		}
		case 'success':
			return {
				...state,
				phase: { kind: 'ready' },
				events: event.events ?? state.events,
				authExpired: false,
				delay: FIRST_DELAY
			};
		case 'failure': {
			if (event.reason === 'account_changed') return { ...state, phase: { kind: 'blocked' } };
			const expired = event.reason === 'auth_expired';
			const delay = expired ? MAX_DELAY : Math.min(MAX_DELAY, state.delay * 2);
			return {
				...state,
				phase: { kind: 'backoff', reason: event.reason, retryAt: event.now + delay },
				delay,
				authExpired: expired || state.authExpired
			};
		}
	}
}
