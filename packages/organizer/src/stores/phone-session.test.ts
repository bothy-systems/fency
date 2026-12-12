import { Log } from '@fency/rules/log';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompetitionSession } from '../laptop.ts';
import { inRoot } from '../testing/harness.svelte.ts';
import { PhoneSessionStore } from './phone-session.svelte.ts';

const openCompetitionSpy = vi.fn<() => Promise<CompetitionSession>>();
const subscribeStreamSpy =
	vi.fn<
		(
			base: string,
			competitionId: string,
			token: string,
			handlers: { onLog?: () => void; onRevoked?: () => void }
		) => () => void
	>();

vi.mock('../laptop.ts', () => ({
	openCompetition: () => openCompetitionSpy()
}));

vi.mock('../lan.ts', () => ({
	subscribeLocalServerStream: (
		base: string,
		competitionId: string,
		token: string,
		handlers: { onLog?: () => void; onRevoked?: () => void }
	) => subscribeStreamSpy(base, competitionId, token, handlers)
}));

function makeSession(device = 'phone-1') {
	const log = new Log(device, []);
	const sync = vi.fn(async () => undefined);
	const write = vi.fn(async (sets: [string, unknown][]) => {
		for (const [key, value] of sets) log.write(key, value);
	});
	const session: CompetitionSession = {
		log,
		sync,
		write,
		mergeLocal: () => false,
		waiting: () => 0,
		delivery: () => 'pending' as const,
		refused: () => 0,
		authExpired: () => false,
		events: () => null
	};
	return { session, log, sync, write };
}

describe('PhoneSessionStore', () => {
	beforeEach(() => {
		openCompetitionSpy.mockReset();
		subscribeStreamSpy.mockReset();
		subscribeStreamSpy.mockReturnValue(() => undefined);
	});

	it('opens session, connects SSE wakeup stream, writes entries, and syncs', async () => {
		const fake = makeSession();
		fake.log.write('e1/p1', 5);
		openCompetitionSpy.mockResolvedValue(fake.session);

		const onRevoked = vi.fn();
		const { value: store, cleanup } = inRoot(
			() =>
				new PhoneSessionStore(() => ({
					competitionId: 'c1',
					actor: 'ref-1',
					postLog: vi.fn(),
					streamBase: 'http://192.168.1.5:50180',
					streamToken: 'tok-1',
					onRevoked
				}))
		);

		const stop = store.connect();
		await vi.waitFor(() => {
			expect(store.ready).toBe(true);
		});
		expect(store.log.get('e1/p1')?.[0]?.value).toBe(5);
		expect(subscribeStreamSpy).toHaveBeenCalledTimes(1);

		await store.write([['e1/p1', 10]]);
		expect(store.log.get('e1/p1')?.[0]?.value).toBe(10);
		expect(fake.sync).toHaveBeenCalled();

		stop();
		expect(store.ready).toBe(false);
		cleanup();
	});

	it('tracks the latest result by entry ID and withdraws the receipt when superseded', async () => {
		const fake = makeSession();
		const received = new Set<string>();
		fake.session.delivery = (id) => (received.has(id) ? 'received' : 'pending');
		openCompetitionSpy.mockResolvedValue(fake.session);
		const { value: store, cleanup } = inRoot(
			() => new PhoneSessionStore(() => ({ competitionId: 'c1', actor: 'ref', postLog: vi.fn() }))
		);
		const stop = store.connect();
		await vi.waitFor(() => expect(store.ready).toBe(true));
		await store.result(['first', 1], 'A');
		expect(store.receipt?.state).toBe('saved');
		received.add(store.receipt?.id ?? '');
		await store.result(['second', 2], 'B');
		expect(store.receipt).toMatchObject({ label: 'B', state: 'saved' });
		received.add(store.receipt?.id ?? '');
		await store.sync();
		expect(store.receipt?.state).toBe('received');
		fake.log.merge([new Log('other', []).write('second', 3)]);
		await store.sync();
		expect(store.receipt?.state).toBe('review');
		fake.log.write('second', 4);
		await store.sync();
		expect(store.receipt).toBeUndefined();
		fake.session.delivery = () => 'refused';
		await store.result(['third', 3], 'C');
		expect(store.receipt?.state).toBe('review');
		stop();
		cleanup();
	});

	it('never reports a failed device save as kept on the phone', async () => {
		const fake = makeSession();
		fake.write.mockImplementationOnce(async (sets) => {
			for (const [key, value] of sets) fake.log.write(key, value);
			throw new Error('storage full');
		});
		openCompetitionSpy.mockResolvedValue(fake.session);
		const { value: store, cleanup } = inRoot(
			() => new PhoneSessionStore(() => ({ competitionId: 'c1', actor: 'ref', postLog: vi.fn() }))
		);
		const stop = store.connect();
		await vi.waitFor(() => expect(store.ready).toBe(true));
		await store.result(['bout', 3], 'A');
		expect(store.receipt?.state).toBe('failed');
		await store.sync();
		expect(store.receipt?.state).toBe('failed');
		stop();
		cleanup();
	});

	it('ignores stale openCompetition resolution after connect teardown', async () => {
		let resolveOpen!: (session: CompetitionSession) => void;
		openCompetitionSpy.mockReturnValue(
			new Promise<CompetitionSession>((res) => {
				resolveOpen = res;
			})
		);

		const { value: store, cleanup } = inRoot(
			() =>
				new PhoneSessionStore(() => ({
					competitionId: 'c1',
					actor: 'captain-t1',
					postLog: vi.fn()
				}))
		);

		const stop = store.connect();
		stop();

		const fake = makeSession();
		fake.log.write('e1/stale', true);
		resolveOpen(fake.session);
		await Promise.resolve();

		expect(store.ready).toBe(false);
		expect(store.log.size).toBe(0);
		cleanup();
	});
});
