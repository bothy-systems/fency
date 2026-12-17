import { Log, type Entry } from '@fency/rules/log';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompetitionSession } from './laptop.ts';
import { createStubOrganizer } from './testing/harness.svelte.ts';

const mocks = vi.hoisted(() => ({
	logEntriesListener: null as
		| ((detail: { id: string; from: string; entries: Entry[] }) => void)
		| null,
	vaultDeletedListener: null as ((competitionId: string) => void) | null,
	logRenamedListener: null as ((competitionId: string) => void) | null,
	streamHandlers: null as {
		onLog?: () => void;
		onMeta?: () => void;
		onRevoked?: () => void;
	} | null,
	openCompetitionSpy: vi.fn<() => Promise<CompetitionSession>>(),
	stopStreamSpy: vi.fn()
}));

vi.mock('./laptop.ts', () => ({
	openCompetition: () => mocks.openCompetitionSpy(),
	onLogEntries: (cb: (detail: { id: string; from: string; entries: Entry[] }) => void) => {
		mocks.logEntriesListener = cb;
		return () => {
			if (mocks.logEntriesListener === cb) mocks.logEntriesListener = null;
		};
	}
}));

vi.mock('./lan.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./lan.ts')>();
	return {
		...actual,
		subscribeLocalServerStream: (
			_base: string,
			_compId: string,
			_token: string,
			handlers: { onLog?: () => void; onMeta?: () => void; onRevoked?: () => void }
		) => {
			mocks.streamHandlers = handlers;
			return mocks.stopStreamSpy;
		}
	};
});

vi.mock('./store.ts', () => ({
	onLogRenamed: (cb: (competitionId: string) => void) => {
		mocks.logRenamedListener = cb;
		return () => undefined;
	}
}));

vi.mock('./vault.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./vault.ts')>();
	return {
		...actual,
		onVaultCompetitionDeleted: (cb: (competitionId: string) => void) => {
			mocks.vaultDeletedListener = cb;
			return () => undefined;
		}
	};
});

import { attachCompetition } from './coordinator.ts';

function makeSession(device = 'dev-a') {
	const log = new Log(device, []);
	const mergeLocal = vi.fn((incoming: Entry[]) => log.merge(incoming).length > 0);
	const session: CompetitionSession = {
		log,
		write: async (sets) => {
			for (const [k, v] of sets) log.write(k, v);
		},
		mergeLocal,
		sync: async () => undefined,
		events: () => null,
		authExpired: () => false,
		delivery: () => 'pending' as const,
		refused: () => 0,
		waiting: () => 0
	};
	return { session, log, mergeLocal };
}

describe('CompetitionCoordinator (attachCompetition)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		mocks.openCompetitionSpy.mockReset();
		mocks.stopStreamSpy.mockReset();
		mocks.streamHandlers = null;
	});

	afterEach(() => {
		vi.advanceTimersByTime(5000);
		vi.useRealTimers();
	});

	it('retries only local saves after detaching, stopping the stream and disposing once saved', async () => {
		const { session } = makeSession();
		const retry = vi
			.fn<() => Promise<boolean>>()
			.mockResolvedValueOnce(false)
			.mockResolvedValue(true);
		session.retryLocal = retry;
		session.sync = vi.fn(async () => {});
		mocks.openCompetitionSpy.mockResolvedValue(session);
		const { organizer } = createStubOrganizer({
			lan: {
				mode: 'client',
				base: 'http://localhost',
				token: 'tok',
				devicePrefix: 'desk',
				competitionId: 'retry'
			}
		});
		const callbacks = { onOpen: vi.fn(), onSync: vi.fn() };
		const detach = attachCompetition(organizer, 'retry', callbacks);
		await Promise.resolve();
		detach();
		await vi.advanceTimersByTimeAsync(2000);
		expect(mocks.stopStreamSpy).toHaveBeenCalledTimes(1);
		expect(mocks.logEntriesListener).not.toBeNull();
		expect(retry).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(10000);
		expect(retry).toHaveBeenCalledTimes(2);
		expect(session.sync).not.toHaveBeenCalled();
		expect(callbacks.onSync).toHaveBeenCalledTimes(1);
		expect(mocks.logEntriesListener).toBeNull();
	});

	it('reclaims the live log and resumes polling during a background save', async () => {
		const { session } = makeSession();
		const saving = Promise.withResolvers<boolean>();
		session.retryLocal = vi
			.fn<() => Promise<boolean>>()
			.mockReturnValueOnce(saving.promise)
			.mockResolvedValue(true);
		mocks.openCompetitionSpy.mockResolvedValue(session);
		const { organizer } = createStubOrganizer();
		const callbacks = { onOpen: vi.fn(), onSync: vi.fn() };
		const detach = attachCompetition(organizer, 'reclaim', callbacks);
		await Promise.resolve();
		detach();
		await vi.advanceTimersByTimeAsync(2000);
		const again = attachCompetition(organizer, 'reclaim', callbacks);
		saving.resolve(true);
		await vi.advanceTimersByTimeAsync(3000);
		expect(mocks.openCompetitionSpy).toHaveBeenCalledTimes(1);
		expect(callbacks.onOpen).toHaveBeenCalledTimes(2);
		expect(callbacks.onSync).toHaveBeenLastCalledWith(false);
		again();
		await vi.advanceTimersByTimeAsync(2000);
		expect(mocks.logEntriesListener).toBeNull();
	});

	it.each(['delete', 'rename', 'switch account'])(
		'cancels detached retries on %s',
		async (transition) => {
			const { session } = makeSession();
			session.retryLocal = vi.fn(async () => false);
			mocks.openCompetitionSpy.mockResolvedValue(session);
			const { organizer, signals } = createStubOrganizer();
			const detach = attachCompetition(organizer, 'abandoned', {
				onOpen: vi.fn(),
				onSync: vi.fn()
			});
			await Promise.resolve();
			detach();
			await vi.advanceTimersByTimeAsync(2000);
			if (transition === 'delete') mocks.vaultDeletedListener?.('abandoned');
			else if (transition === 'rename') mocks.logRenamedListener?.('abandoned');
			else signals.account.value = { id: 'other', name: '', email: '' };
			await vi.advanceTimersByTimeAsync(30000);
			expect(session.retryLocal).toHaveBeenCalledTimes(1);
			expect(mocks.logEntriesListener).toBeNull();
		}
	);

	it('shares one openCompetition session across subscribers and reuses it within the grace period', async () => {
		const fake = makeSession();
		mocks.openCompetitionSpy.mockResolvedValue(fake.session);
		const { organizer } = createStubOrganizer();

		const subA = { onOpen: vi.fn(), onSync: vi.fn() };
		const subB = { onOpen: vi.fn(), onSync: vi.fn() };

		const detachA = attachCompetition(organizer, 'comp-shared', subA);
		const detachB = attachCompetition(organizer, 'comp-shared', subB);
		await Promise.resolve();

		expect(mocks.openCompetitionSpy).toHaveBeenCalledTimes(1);
		expect(subA.onOpen).toHaveBeenCalledWith(fake.session);
		expect(subB.onOpen).toHaveBeenCalledWith(fake.session);

		// Detach both, then reattach before 2000ms grace period expires: reuses live session.
		detachA();
		detachB();
		vi.advanceTimersByTime(1000);

		const subC = { onOpen: vi.fn(), onSync: vi.fn() };
		const detachC = attachCompetition(organizer, 'comp-shared', subC);
		await Promise.resolve();
		expect(mocks.openCompetitionSpy).toHaveBeenCalledTimes(1);
		expect(subC.onOpen).toHaveBeenCalledWith(fake.session);

		// Detach and let grace period expire -> next attach opens a fresh session.
		detachC();
		vi.advanceTimersByTime(2500);
		const detachD = attachCompetition(organizer, 'comp-shared', {
			onOpen: vi.fn(),
			onSync: vi.fn()
		});
		await Promise.resolve();
		expect(mocks.openCompetitionSpy).toHaveBeenCalledTimes(2);
		detachD();
	});

	it('wires LAN SSE wakeups, handles revocation, and buffers local entries arriving during open', async () => {
		let resolveOpen!: (s: CompetitionSession) => void;
		mocks.openCompetitionSpy.mockReturnValue(
			new Promise<CompetitionSession>((res) => {
				resolveOpen = res;
			})
		);
		const leaveLan = vi.fn();
		const { organizer } = createStubOrganizer({
			leaveLan,
			lan: {
				mode: 'client',
				base: 'http://192.168.1.5:50180',
				token: 'tok',
				competitionId: 'comp-lan',
				devicePrefix: 'desk-1'
			}
		});

		const onOpen = vi.fn();
		const onSync = vi.fn();
		const onLocalMerge = vi.fn();
		const detach = attachCompetition(organizer, 'comp-lan', { onOpen, onSync, onLocalMerge });

		// Emit a local entry from another tab BEFORE openCompetition resolves.
		const bufferedEntry: Entry = {
			id: 'other/000001',
			key: 'e1/score',
			value: 7,
			replaces: [],
			at: '2026-05-01T10:00:00Z'
		};
		mocks.logEntriesListener?.({ id: 'comp-lan', from: 'other', entries: [bufferedEntry] });

		const fake = makeSession('dev-lan');
		resolveOpen(fake.session);
		await Promise.resolve();
		await Promise.resolve();

		expect(fake.mergeLocal).toHaveBeenCalledWith([bufferedEntry]);
		expect(onLocalMerge).toHaveBeenCalledTimes(1);

		onSync.mockClear();
		mocks.streamHandlers?.onLog?.();
		expect(onSync).toHaveBeenCalledWith(true);

		const refresh = vi.fn();
		const stop = organizer.cache.subscribe('competition:comp-lan', refresh);
		mocks.streamHandlers?.onMeta?.();
		expect(refresh).toHaveBeenCalledTimes(1);
		stop();
		mocks.streamHandlers?.onRevoked?.();
		expect(leaveLan).toHaveBeenCalledTimes(1);

		detach();
	});

	it('reopens subscribers on log rename and disposes on Vault competition deletion', async () => {
		const first = makeSession('local-1');
		const second = makeSession('acct-1');
		mocks.openCompetitionSpy
			.mockResolvedValueOnce(first.session)
			.mockResolvedValueOnce(second.session);
		const { organizer } = createStubOrganizer();

		const sub = { onOpen: vi.fn(), onSync: vi.fn() };
		const detach = attachCompetition(organizer, 'comp-rename', sub);
		await Promise.resolve();
		expect(sub.onOpen).toHaveBeenLastCalledWith(first.session);

		// Log prefix rename transparently reopens the active subscriber on a fresh session.
		mocks.logRenamedListener?.('comp-rename');
		await Promise.resolve();
		expect(mocks.openCompetitionSpy).toHaveBeenCalledTimes(2);
		expect(sub.onOpen).toHaveBeenLastCalledWith(second.session);

		// Vault deletion disposes the coordinator immediately.
		mocks.vaultDeletedListener?.('comp-rename');
		mocks.openCompetitionSpy.mockResolvedValueOnce(makeSession('fresh').session);
		const detach2 = attachCompetition(organizer, 'comp-rename', {
			onOpen: vi.fn(),
			onSync: vi.fn()
		});
		await Promise.resolve();
		expect(mocks.openCompetitionSpy).toHaveBeenCalledTimes(3);

		detach();
		detach2();
	});
});
