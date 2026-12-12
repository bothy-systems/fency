// Request-scoped query cache and Svelte 5 reactive resource primitive for organizer metadata.
// Always instantiate QueryCache per organizer context (never as a module-level singleton) so
// server-side rendering in apps/fency/events never shares state across requests.
import { untrack } from 'svelte';

/** Lightweight tag-based invalidation bus and in-flight GET deduplicator for organizer API resources. */
export class QueryCache {
	private listeners = new Map<string, Set<() => void>>();
	private inflight = new Map<string, Promise<unknown>>();

	/** Shares one in-flight request across concurrent callers with the same key (cleared on invalidation). */
	dedup<T>(key: string, load: () => Promise<T>): Promise<T> {
		const existing = this.inflight.get(key);
		if (existing) {
			// Callers sharing the same route+scope key expect the same response payload T.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			return existing as Promise<T>;
		}
		const run = load().finally(() => {
			if (this.inflight.get(key) === run) this.inflight.delete(key);
		});
		this.inflight.set(key, run);
		return run;
	}

	subscribe(tag: string, listener: () => void): () => void {
		let bucket = this.listeners.get(tag);
		if (!bucket) {
			bucket = new Set();
			this.listeners.set(tag, bucket);
		}
		bucket.add(listener);
		return () => {
			bucket.delete(listener);
			if (bucket.size === 0 && this.listeners.get(tag) === bucket) this.listeners.delete(tag);
		};
	}

	invalidate(...tags: string[]) {
		this.inflight.clear();
		const seen = new Set<() => void>();
		for (const tag of tags) {
			for (const listener of this.listeners.get(tag) ?? []) {
				if (seen.has(listener)) continue;
				seen.add(listener);
				listener();
			}
		}
	}

	invalidateAll() {
		this.inflight.clear();
		const seen = new Set<() => void>();
		for (const bucket of this.listeners.values()) {
			for (const listener of bucket) {
				if (seen.has(listener)) continue;
				seen.add(listener);
				listener();
			}
		}
	}
}

/**
 * Reactive async resource with race-safe reloads, tag-based invalidation, and internal key
 * memoization. Instantiate once per component/controller with reactive key & tag getters so
 * upstream object-identity churn never recreates the resource or unmounts views.
 */
export class Resource<T> {
	data = $state.raw<T | undefined>(undefined);
	status = $state<'loading' | 'ready' | 'error'>('loading');
	error = $state<string | null>(null);
	private version = 0;
	private inflight: Promise<T | undefined> | null = null;
	private lastKey: string | undefined = undefined;
	private readonly currentKey: string;
	private readonly currentTagKey: string;

	constructor(
		private readonly loadFn: () => Promise<T>,
		private readonly cache: QueryCache,
		tagsSource: readonly string[] | (() => readonly string[]) = [],
		keySource: string | (() => string) = ''
	) {
		this.currentKey = $derived(typeof keySource === 'function' ? keySource() : keySource);
		this.currentTagKey = $derived(
			(typeof tagsSource === 'function' ? tagsSource() : tagsSource).join('\0')
		);
	}

	get loading(): boolean {
		return this.status === 'loading';
	}

	get failed(): boolean {
		return this.status === 'error';
	}

	/** Resolves once all in-flight refreshes finish (or immediately with current data). */
	settled(): Promise<T | undefined> {
		const pending = this.inflight;
		if (!pending) return Promise.resolve(untrack(() => this.data));
		return pending.then(() => this.settled());
	}

	refresh(): Promise<T | undefined> {
		const seq = ++this.version;
		untrack(() => {
			if (this.data === undefined) this.status = 'loading';
		});
		const run = (async (): Promise<T | undefined> => {
			try {
				const next = await this.loadFn();
				if (seq !== this.version) return this.data;
				this.data = next;
				this.status = 'ready';
				this.error = null;
				return next;
			} catch (failure) {
				if (seq !== this.version) return this.data;
				this.status = 'error';
				this.error = failure instanceof Error ? failure.message : 'Failed to load';
				return undefined;
			} finally {
				if (seq === this.version) this.inflight = null;
			}
		})();
		this.inflight = run;
		return run;
	}

	/**
	 * Loads immediately, clears stale data whenever the memoized key changes, and subscribes to
	 * cache invalidation tags. Return teardown directly from `$effect(() => resource.connect())`.
	 */
	connect(): () => void {
		const key = this.currentKey;
		const tagKey = this.currentTagKey;
		const tags = tagKey ? tagKey.split('\0') : [];
		untrack(() => {
			if (this.lastKey !== undefined && this.lastKey !== key) {
				this.data = undefined;
				this.status = 'loading';
				this.error = null;
			}
			this.lastKey = key;
			void this.refresh();
		});
		const reload = () => void this.refresh();
		const stops = tags.map((tag) => this.cache.subscribe(tag, reload));
		return () => {
			this.version++;
			this.inflight = null;
			for (const stop of stops) stop();
		};
	}
}
