// The desktop's scoring-machine bridge: its Level 3 publishing survives a snapshot that fails.
import { Log } from '@fency/rules/log';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { attachCompetition, CoordinatorCallbacks } from './coordinator.ts';
import { createMachinesBridge } from './machines.ts';
import { buildTournamentSnapshot } from './opp3-publisher.ts';
import { createStubOrganizer } from './testing/harness.svelte.ts';

const attached = vi.hoisted(() => ({ callbacks: [] as unknown[] }));

vi.mock('./coordinator.ts', () => ({
	attachCompetition: (...[, , callbacks]: Parameters<typeof attachCompetition>) => {
		attached.callbacks.push(callbacks);
		return () => {};
	}
}));
vi.mock('./opp3-publisher.ts', { spy: true });
vi.mock('./organizer.ts', async (original) => ({
	...(await original<typeof import('./organizer.ts')>()),
	read: async () => ({
		competition: {
			id: 'comp-1',
			name: 'Paris Open',
			slug: 'paris-open',
			starts: '2026-01-16',
			ends: '2026-01-18',
			venue: '',
			country: 'FRA',
			published: true,
			pistes: ['1']
		},
		events: [],
		referees: []
	})
}));

beforeEach(() => {
	vi.useFakeTimers();
	attached.callbacks.length = 0;
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

test('a tournament snapshot that fails is reported, and the next one is still published', async () => {
	const answers: Record<string, unknown> = {
		opp2_status: {
			mode: 'broker',
			state: 'listening',
			host: '',
			port: 1883,
			addresses: [],
			mdnsHost: null,
			clientCount: 0,
			problem: null
		}
	};
	const invoke = vi.fn(async (command: string) => answers[command] ?? null);
	const reported = vi.fn();
	vi.stubGlobal('reportError', reported);
	vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
	vi.stubGlobal('window', {
		__TAURI__: { core: { invoke }, event: { listen: async () => () => {} } },
		addEventListener() {},
		removeEventListener() {}
	});
	const published = () =>
		invoke.mock.calls.filter(([command]) => command === 'opp2_publish_batch').length;

	const bridge = createMachinesBridge(createStubOrganizer().organizer);
	if (!bridge) throw new Error('No bridge in the desktop app');
	await vi.advanceTimersByTimeAsync(10);
	bridge.attach('comp-1');
	await vi.advanceTimersByTimeAsync(10);

	const failure = new Error('A snapshot that cannot be built');
	vi.mocked(buildTournamentSnapshot).mockImplementationOnce(() => {
		throw failure;
	});
	const callbacks = attached.callbacks[0] as CoordinatorCallbacks;
	callbacks.onOpen({
		log: new Log('desk'),
		sync: async () => {},
		write: async () => {}
	} as unknown as Parameters<CoordinatorCallbacks['onOpen']>[0]);
	await vi.advanceTimersByTimeAsync(200);
	expect(reported).toHaveBeenCalledExactlyOnceWith(failure);
	expect(bridge.snapshot().opp3TopicCount).toBe(0);
	const before = published();

	callbacks.onLocalMerge?.();
	await vi.advanceTimersByTimeAsync(200);
	expect(published()).toBeGreaterThan(before);
	expect(bridge.snapshot().opp3TopicCount).toBeGreaterThan(0);
	bridge.stop();
});
