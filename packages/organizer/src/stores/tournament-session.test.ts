import { Log } from '@fency/rules/log';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompetitionSession, CoordinatorCallbacks } from '../coordinator.ts';
import { createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { CompetitionSessionStore } from './tournament-session.svelte.ts';

let capturedHandlers: CoordinatorCallbacks | null = null;
const detachSpy = vi.fn();
const defaultSyncImpl = async () => undefined;

vi.mock('../coordinator.ts', () => ({
	attachCompetition: (
		_organizer: unknown,
		_competitionId: string,
		handlers: CoordinatorCallbacks
	) => {
		capturedHandlers = handlers;
		return detachSpy;
	}
}));

function makeFakeSession(device = 'dev-1') {
	const log = new Log(device, []);
	let waiting = 0;
	let refused = 0;
	let authExpired = false;
	let serverEvents: string[] | null = ['e1', 'e2'];
	let syncImpl: (immediate?: boolean) => Promise<void> = defaultSyncImpl;
	let writeImpl: (sets: [string, unknown][]) => Promise<void> = async (sets) => {
		for (const [key, value] of sets) log.write(key, value);
	};

	const session: CompetitionSession = {
		log,
		sync: (immediate) => syncImpl(immediate),
		write: (sets) => writeImpl(sets),
		mergeLocal: () => false,
		waiting: () => waiting,
		delivery: () => 'pending' as const,
		refused: () => refused,
		authExpired: () => authExpired,
		events: () => serverEvents
	};

	return {
		session,
		log,
		setWaiting: (n: number) => {
			waiting = n;
		},
		setRefused: (n: number) => {
			refused = n;
		},
		setAuthExpired: (flag: boolean) => {
			authExpired = flag;
		},
		setServerEvents: (next: string[] | null) => {
			serverEvents = next;
		},
		setSyncImpl: (fn: (immediate?: boolean) => Promise<void>) => {
			syncImpl = fn;
		},
		setWriteImpl: (fn: (sets: [string, unknown][]) => Promise<void>) => {
			writeImpl = fn;
		}
	};
}

describe('CompetitionSessionStore', () => {
	beforeEach(() => {
		capturedHandlers = null;
		detachSpy.mockReset();
	});

	it('refreshes a stale review instead of replacing a third laptop’s unseen score', async () => {
		const { organizer } = createStubOrganizer();
		const { value: store, cleanup } = inRoot(
			() => new CompetitionSessionStore(organizer, 'comp-1')
		);
		const stop = store.connect();
		try {
			const desk = makeFakeSession('A');
			const key = 'score';
			const first = desk.log.write(key, 1);
			desk.log.merge([new Log('B').write(key, 2)]);
			capturedHandlers?.onOpen(desk.session);
			const shown = store.log.get(key)!.map((entry) => entry.id);
			desk.log.merge([new Log('C').write(key, 3)]);
			await store.resolveConflict(key, shown, first.id);
			expect(desk.log.entries).toHaveLength(3);
			const refreshed = store.log.get(key)!.map((entry) => entry.id);
			expect(refreshed).toHaveLength(3);
			await store.resolveConflict(key, refreshed, first.id);
			expect(
				desk.log
					.read()
					.get(key)
					?.map((entry) => entry.value)
			).toEqual([1]);
			expect(desk.log.entries.at(-1)?.replaces).toEqual(refreshed);
		} finally {
			stop();
			cleanup();
		}
	});
	it('connects, updates reactive state on open/sync/local-merge/error, and detaches cleanly', async () => {
		const { organizer } = createStubOrganizer();
		const { value: store, cleanup } = inRoot(
			() => new CompetitionSessionStore(organizer, 'comp-1')
		);

		const stop = store.connect();
		expect(capturedHandlers).not.toBeNull();
		expect(store.ready).toBe(false);

		const fake = makeFakeSession('laptop-a');
		fake.log.write('e1/title', 'Men Foil');
		capturedHandlers?.onOpen(fake.session);

		expect(store.ready).toBe(true);
		expect(store.device).toBe('laptop-a');
		expect(store.log.get('e1/title')?.[0]?.value).toBe('Men Foil');

		fake.setWaiting(3);
		fake.setRefused(1);
		fake.setAuthExpired(true);
		fake.setServerEvents(['e1']);
		await store.sync(true);

		expect(store.connected).toBe(true);
		expect(store.waiting).toBe(3);
		expect(store.unsent).toBe(1);
		expect(store.lastSyncedAt).toBeNull();
		expect(store.authExpired).toBe(true);
		expect(store.isEventRemoved('e1')).toBe(false);
		expect(store.isEventRemoved('e2')).toBe(true);

		fake.setAuthExpired(false);
		fake.setWaiting(0);
		fake.setRefused(0);
		await store.sync(true);
		expect(store.lastSyncedAt).toEqual(expect.any(Number));
		fake.log.write('e1/status', 'pools');
		fake.setWaiting(4);
		capturedHandlers?.onLocalMerge?.();
		expect(store.log.get('e1/status')?.[0]?.value).toBe('pools');
		expect(store.waiting).toBe(4);

		capturedHandlers?.onError?.(new Error('disk full'));
		expect(store.unsaved).toBe(true);

		stop();
		expect(detachSpy).toHaveBeenCalledTimes(1);
		expect(store.ready).toBe(false);
		cleanup();
	});

	it('ignores stale sync completion after detach', async () => {
		const { organizer } = createStubOrganizer();
		const { value: store, cleanup } = inRoot(
			() => new CompetitionSessionStore(organizer, 'comp-1')
		);
		const stop = store.connect();
		const fake = makeFakeSession();

		let resolveSync!: () => void;
		fake.setSyncImpl(
			() =>
				new Promise<void>((res) => {
					resolveSync = res;
				})
		);
		capturedHandlers?.onOpen(fake.session);

		const pending = store.sync(true);
		stop();
		fake.setWaiting(99);
		resolveSync();
		await pending;

		expect(store.waiting).toBe(0);
		cleanup();
	});

	it('records undo snapshots on write and restores previous values on undo', async () => {
		const { organizer } = createStubOrganizer();
		const { value: store, cleanup } = inRoot(
			() => new CompetitionSessionStore(organizer, 'comp-1')
		);
		const stop = store.connect();
		const fake = makeFakeSession();
		fake.log.write('e1/score', 3);
		capturedHandlers?.onOpen(fake.session);

		await store.write([['e1/score', 5]]);
		expect(store.log.get('e1/score')?.[0]?.value).toBe(5);
		expect(store.canUndo).toBe(true);
		expect(store.lastChange).toEqual([['e1/score', 3]]);
		expect(store.saving).toBe(0);

		await store.write([['e1/score', 7]]);
		store.undo();
		expect(store.log.get('e1/score')?.[0]?.value).toBe(5);
		store.undo();
		await Promise.resolve();
		expect(store.canUndo).toBe(false);
		expect(store.log.get('e1/score')?.[0]?.value).toBe(3);
		await store.write([['e1/score', 5]]);
		fake.log.write('e1/score', 9);
		store.undo();
		expect(fake.log.read().get('e1/score')?.[0]?.value).toBe(9);

		stop();
		cleanup();
	});

	it('replays atomic changes across remounts, isolates events and invalidates redo on a new branch', async () => {
		const { organizer } = createStubOrganizer();
		const fake = makeFakeSession();
		function mount(event: string) {
			const store = new CompetitionSessionStore(organizer, 'comp-1', event);
			const stop = store.connect();
			capturedHandlers?.onOpen(fake.session);
			return { store, stop };
		}
		const first = mount('foil');
		await first.store.write([
			['a', 1],
			['b', 2]
		]);
		await first.store.write([['b', 3]]);
		first.store.undo();
		first.store.undo();
		expect(fake.log.read().get('b')?.[0]?.value).toBeNull();
		first.stop();
		const other = mount('sabre');
		expect(other.store.nextChange).toBeUndefined();
		other.stop();
		const { store, stop } = mount('foil');
		store.redo();
		expect(store.log.get('a')?.[0]?.value).toBe(1);
		expect(store.log.get('b')?.[0]?.value).toBe(2);
		store.redo();
		expect(store.log.get('b')?.[0]?.value).toBe(3);
		store.undo();
		await store.write([['a', 4]]);
		expect(store.nextChange).toBeUndefined();
		store.undo();
		store.undo();
		expect(store.log.get('a')?.[0]?.value).toBeNull();
		stop();
	});

	it('never redoes part of a batch after a different desk edits one of the restored keys', async () => {
		const { organizer } = createStubOrganizer();
		const store = new CompetitionSessionStore(organizer, 'comp-1');
		const stop = store.connect();
		const fake = makeFakeSession();
		capturedHandlers?.onOpen(fake.session);
		await store.write([
			['a', 1],
			['b', 2]
		]);
		store.undo();
		fake.log.write('b', 9);
		store.redo();
		expect(fake.log.read().get('b')?.[0]?.value).toBe(9);
		expect(fake.log.read().get('a')?.[0]?.value).toBeNull();
		capturedHandlers?.onLocalMerge?.();
		expect(store.nextChange).toBeUndefined();
		stop();
	});
});
