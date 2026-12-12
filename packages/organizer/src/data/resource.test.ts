import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { QueryCache, Resource } from './resource.svelte.ts';
import { createSignal, inRoot, mountEffect } from '../testing/harness.svelte.ts';

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe('QueryCache', () => {
	it('notifies subscribers for matching tags and deduplicates across multiple tags', () => {
		const cache = new QueryCache();
		const listener = vi.fn();
		const other = vi.fn();

		const stopA = cache.subscribe('competitions', listener);
		const stopB = cache.subscribe('competition:c1', listener);
		cache.subscribe('venues', other);

		cache.invalidate('competitions', 'competition:c1');
		expect(listener).toHaveBeenCalledTimes(1);
		expect(other).not.toHaveBeenCalled();

		// Double unsubscribe is safe and does not disturb remaining subscriptions.
		stopA();
		stopA();
		cache.invalidate('competitions');
		expect(listener).toHaveBeenCalledTimes(1);

		cache.invalidate('competition:c1');
		expect(listener).toHaveBeenCalledTimes(2);

		stopB();
		cache.invalidateAll();
		expect(listener).toHaveBeenCalledTimes(2);
		expect(other).toHaveBeenCalledTimes(1);
	});

	it('deduplicates concurrent in-flight loads and clears stale in-flight entries on invalidation', async () => {
		const cache = new QueryCache();
		const first = deferred<string>();
		const second = deferred<string>();
		const loader = vi
			.fn<() => Promise<string>>()
			.mockImplementationOnce(() => first.promise)
			.mockImplementationOnce(() => second.promise);

		// Concurrent callers with same key share one load.
		const a = cache.dedup('scope|/competitions/c1', loader);
		const b = cache.dedup('scope|/competitions/c1', loader);
		expect(loader).toHaveBeenCalledTimes(1);

		// Invalidation clears in-flight map so post-mutation refresh starts a fresh load.
		cache.invalidate('competition:c1');
		const c = cache.dedup('scope|/competitions/c1', loader);
		expect(loader).toHaveBeenCalledTimes(2);

		first.resolve('old');
		second.resolve('fresh');
		expect(await Promise.all([a, b, c])).toEqual(['old', 'old', 'fresh']);
	});
});

describe('Resource', () => {
	it('loads immediately on connect, updates status, and reloads on tag invalidation', async () => {
		const cache = new QueryCache();
		let calls = 0;
		const { value: resource, cleanup } = inRoot(
			() => new Resource(async () => ({ count: ++calls }), cache, ['competitions'], 'scope-1')
		);

		const stop = mountEffect(() => resource.connect());
		expect(resource.loading).toBe(true);
		await resource.settled();

		expect(resource.status).toBe('ready');
		expect(resource.data).toEqual({ count: 1 });
		expect(resource.error).toBeNull();

		cache.invalidate('competitions');
		await resource.settled();
		expect(resource.data).toEqual({ count: 2 });

		stop();
		cleanup();
	});

	it('ignores stale earlier responses when a newer refresh finishes first', async () => {
		const cache = new QueryCache();
		const first = deferred<string>();
		const second = deferred<string>();
		let n = 0;
		const { value: resource, cleanup } = inRoot(
			() => new Resource(() => (++n === 1 ? first.promise : second.promise), cache)
		);

		const p1 = resource.refresh();
		const p2 = resource.refresh();

		second.resolve('fresh');
		await p2;
		expect(resource.data).toBe('fresh');

		first.resolve('stale');
		await p1;
		expect(resource.data).toBe('fresh');
		expect(resource.status).toBe('ready');

		cleanup();
	});

	it('chains settled() across overlapping refreshes', async () => {
		const cache = new QueryCache();
		const first = deferred<string>();
		const second = deferred<string>();
		let n = 0;
		const { value: resource, cleanup } = inRoot(
			() => new Resource(() => (++n === 1 ? first.promise : second.promise), cache)
		);

		void resource.refresh();
		const settledPromise = resource.settled();
		void resource.refresh();

		first.resolve('first');
		await Promise.resolve();
		second.resolve('second');

		const result = await settledPromise;
		expect(result).toBe('second');
		expect(resource.data).toBe('second');

		cleanup();
	});

	it('records error state on failure and recovers on subsequent refresh', async () => {
		const cache = new QueryCache();
		let fail = true;
		const { value: resource, cleanup } = inRoot(
			() =>
				new Resource(async () => {
					if (fail) throw new Error('Network down');
					return 'recovered';
				}, cache)
		);

		await resource.refresh();
		expect(resource.failed).toBe(true);
		expect(resource.error).toBe('Network down');

		fail = false;
		await resource.refresh();
		expect(resource.status).toBe('ready');
		expect(resource.data).toBe('recovered');
		expect(resource.error).toBeNull();

		cleanup();
	});

	it('clears stale data only when the memoized key changes and ignores same-key upstream churn', async () => {
		const cache = new QueryCache();
		const parent = createSignal<{ id: string; rev: number }>({ id: 'c1', rev: 1 });
		const loader = vi.fn(async () => `loaded:${parent.value.id}`);

		const { value: resource, cleanup } = inRoot(
			() =>
				new Resource(
					loader,
					cache,
					() => [`entries:${parent.value.id}`],
					() => parent.value.id
				)
		);

		const stop = mountEffect(() => resource.connect());
		await resource.settled();
		expect(loader).toHaveBeenCalledTimes(1);
		expect(resource.data).toBe('loaded:c1');

		// Parent object identity changes, but primitive key ('c1') is identical: must NOT reload or clear data.
		parent.value = { id: 'c1', rev: 2 };
		flushSync();
		await resource.settled();
		expect(loader).toHaveBeenCalledTimes(1);
		expect(resource.data).toBe('loaded:c1');
		expect(resource.status).toBe('ready');

		// Primitive key actually changes to 'c2': must clear stale data and reload under new tag.
		const nextLoad = deferred<string>();
		loader.mockImplementationOnce(() => nextLoad.promise);
		parent.value = { id: 'c2', rev: 1 };
		flushSync();
		expect(resource.data).toBeUndefined();
		expect(resource.loading).toBe(true);

		nextLoad.resolve('loaded:c2');
		await resource.settled();
		expect(loader).toHaveBeenCalledTimes(2);
		expect(resource.data).toBe('loaded:c2');

		// Old tag no longer triggers reloads; new tag does.
		cache.invalidate('entries:c1');
		await resource.settled();
		expect(loader).toHaveBeenCalledTimes(2);

		cache.invalidate('entries:c2');
		await resource.settled();
		expect(loader).toHaveBeenCalledTimes(3);

		stop();
		cleanup();
	});
});
