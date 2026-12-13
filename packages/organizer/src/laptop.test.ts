import { Log, type Entry } from '@fency/rules/log';
import { beforeEach, expect, it, vi } from 'vitest';
import { openCompetition } from './laptop.ts';

const add = vi.hoisted(() => vi.fn<(entries: Entry[], device: string) => Promise<void>>());
vi.mock('./store.ts', () => ({
	open: async () => ({ all: async () => [], add }),
	notifyLocalEntries: vi.fn(),
	onLogEntries: vi.fn()
}));
vi.mock('./local.ts', () => ({ LOCAL: 'local' }));
vi.mock('./vault.ts', () => ({ vaultSetUnsyncedCount: vi.fn() }));

const failure = new Error('disk full');
const post = vi.fn<(init: RequestInit) => Promise<Response>>();
beforeEach(() => {
	add.mockReset().mockResolvedValue(undefined);
	post.mockReset().mockImplementation(async () => Response.json({ entries: [], next: 0 }));
});

it('retries exact local revisions even during network backoff, without writing new IDs', async () => {
	const session = await openCompetition('event', undefined, post);
	post.mockRejectedValue(new Error('offline'));
	await expect(session.sync()).rejects.toThrow('offline');
	add.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
	await expect(session.write([['score', 1]])).rejects.toBe(failure);
	await expect(session.write([['score', 2]])).rejects.toBe(failure);
	const original = session.log.entries;
	expect(original[1]?.replaces).toEqual([original[0]?.id]);
	expect(session.hasUnsaved()).toBe(true);
	await expect(session.sync()).rejects.toThrow('Waiting to retry');
	expect(add).toHaveBeenLastCalledWith(original, session.log.device);
	expect(session.hasUnsaved()).toBe(false);
	expect(session.log.entries).toEqual(original);
	expect(session.waiting()).toBe(2);
	expect(post).toHaveBeenCalledTimes(1);
});

it('persists a failed remote merge before polling and deduplicates repeated server entries', async () => {
	const session = await openCompetition('event', 'account', post);
	const remote = new Log('another').write('score', 3);
	post.mockImplementation(async () => Response.json({ entries: [remote, remote], next: 2 }));
	add.mockClear().mockRejectedValueOnce(failure);
	await expect(session.sync()).rejects.toBe(failure);
	expect(session.hasUnsaved()).toBe(true);
	expect(session.log.entries).toEqual([remote]);
	await session.sync(true);
	expect(session.hasUnsaved()).toBe(false);
	expect(add).toHaveBeenCalledTimes(2);
	expect(add).toHaveBeenLastCalledWith([remote], session.log.device);
	expect(add.mock.invocationCallOrder[1]).toBeLessThan(post.mock.invocationCallOrder[1]!);
	await session.sync();
	expect(add).toHaveBeenCalledTimes(2);
});

it('keeps a failed retry pending after cloud delivery and accepts a local persistence notification', async () => {
	const session = await openCompetition('event', 'account', post);
	add.mockClear().mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
	await expect(session.write([['score', 5]])).rejects.toBe(failure);
	await session.sync();
	expect(session.waiting()).toBe(0);
	expect(session.hasUnsaved()).toBe(true);
	expect(session.mergeLocal(session.log.entries)).toBe(false);
	expect(session.hasUnsaved()).toBe(false);
	await session.sync();
	expect(add).toHaveBeenCalledTimes(2);
});

it('keeps a concurrent failed write when an earlier retry completes', async () => {
	const session = await openCompetition('event', 'account', post);
	const retry = Promise.withResolvers<void>();
	add
		.mockRejectedValueOnce(failure)
		.mockReturnValueOnce(retry.promise)
		.mockRejectedValueOnce(failure);
	await expect(session.write([['first', 2]])).rejects.toBe(failure);
	const syncing = session.sync();
	await expect(session.write([['second', 4]])).rejects.toBe(failure);
	retry.resolve();
	await syncing;
	expect(session.hasUnsaved()).toBe(true);
	await session.sync();
	expect(add).toHaveBeenLastCalledWith(session.log.entries.slice(1), session.log.device);
	expect(session.hasUnsaved()).toBe(false);
});

it('retries locally without a network exchange and shares a pending append', async () => {
	const session = await openCompetition('event', undefined, post);
	const first = Promise.withResolvers<void>();
	const retry = Promise.withResolvers<void>();
	add
		.mockClear()
		.mockReturnValueOnce(first.promise)
		.mockRejectedValueOnce(failure)
		.mockReturnValueOnce(retry.promise);
	const writing = session.write([['score', 3]]);
	expect(await session.retryLocal()).toBe(false);
	first.reject(failure);
	await expect(writing).rejects.toBe(failure);
	expect(await session.retryLocal()).toBe(false);
	const pending = session.retryLocal();
	const shared = session.retryLocal();
	retry.resolve();
	expect(await pending).toBe(true);
	expect(await shared).toBe(true);
	expect(add).toHaveBeenCalledTimes(3);
	expect(add).toHaveBeenLastCalledWith(session.log.entries, session.log.device);
	expect(session.hasUnsaved()).toBe(false);
	expect(post).not.toHaveBeenCalled();
});

it('ignores a late server response after the coordinator is disposed', async () => {
	const lifetime = new AbortController();
	const session = await openCompetition('event', 'account', post, { signal: lifetime.signal });
	const reply = Promise.withResolvers<Response>();
	post.mockReturnValueOnce(reply.promise);
	add.mockClear();
	const syncing = session.sync();
	lifetime.abort();
	reply.resolve(Response.json({ entries: [new Log('other').write('score', 3)], next: 1 }));
	await expect(syncing).rejects.toMatchObject({ name: 'AbortError' });
	expect(add).not.toHaveBeenCalled();
	expect(session.log.entries).toEqual([]);
});
