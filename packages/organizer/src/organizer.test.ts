import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, read } from './organizer.ts';
import { createStubOrganizer } from './testing/harness.svelte.ts';

describe('organizer call() and read() routing', () => {
	const storageMap = new Map<string, string>();

	beforeEach(() => {
		storageMap.clear();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => storageMap.get(key) ?? null,
			setItem: (key: string, value: string) => {
				storageMap.set(key, value);
			},
			removeItem: (key: string) => {
				storageMap.delete(key);
			}
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sends bearer token to cloud API when signed in and routes LAN client requests to fency.local', async () => {
		const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
		vi.stubGlobal('fetch', fetchSpy);

		const { organizer, signals } = createStubOrganizer({
			account: { id: 'u1', email: 'a@example.com', name: 'Alice' },
			token: 'cloud-tok'
		});
		organizer.base = 'https://fency.events';

		await call(organizer, '/competitions');
		expect(fetchSpy).toHaveBeenLastCalledWith(
			'https://fency.events/api/competitions',
			expect.objectContaining({
				headers: expect.objectContaining({ authorization: 'Bearer cloud-tok' })
			})
		);

		signals.lan.value = {
			mode: 'client',
			base: 'http://192.168.1.9:50180',
			token: 'lan-tok',
			competitionId: 'c1',
			devicePrefix: 'desk-1'
		};
		await call(organizer, '/competitions/c1');
		expect(fetchSpy).toHaveBeenLastCalledWith(
			'http://192.168.1.9:50180/api/competitions/c1',
			expect.objectContaining({
				headers: expect.objectContaining({ authorization: 'Bearer lan-tok' })
			})
		);
	});

	it('routes host log to loopback and falls back to loopback when signed-in cloud GET fails', async () => {
		const fetchSpy = vi.fn(async (input: string | URL | Request) => {
			const url = String(input);
			if (url.startsWith('https://fency.events/')) {
				throw new Error('offline');
			}
			return new Response(JSON.stringify({ competition: { id: 'c1', name: 'Local Copy' } }), {
				status: 200
			});
		});
		vi.stubGlobal('fetch', fetchSpy);

		const { organizer } = createStubOrganizer({
			account: { id: 'u1', email: 'a@example.com', name: 'Alice' },
			token: 'cloud-tok',
			lan: {
				mode: 'host',
				base: 'http://127.0.0.1:50180',
				token: 'host-tok',
				competitionId: 'c1',
				devicePrefix: 'host'
			}
		});
		organizer.base = 'https://fency.events';

		// CRDT log always goes directly to host loopback.
		await call(organizer, '/competitions/c1/log', { method: 'POST', body: '{}' });
		expect(fetchSpy).toHaveBeenLastCalledWith(
			'http://127.0.0.1:50180/api/competitions/c1/log',
			expect.objectContaining({
				headers: expect.objectContaining({ authorization: 'Bearer host-tok' })
			})
		);

		// Signed-in GET prefers cloud, then falls back to loopback when offline.
		const loaded = await read<{ competition: { id: string; name: string } }>(
			organizer,
			'/competitions/c1'
		);
		expect(loaded.competition.name).toBe('Local Copy');
	});

	it('caches successful signed-in read() responses and serves them offline when cloud fails', async () => {
		let online = true;
		const fetchSpy = vi.fn(async () => {
			if (!online) throw new Error('network down');
			return new Response(JSON.stringify({ venues: [{ id: 'v1', name: 'Main Arena' }] }), {
				status: 200
			});
		});
		vi.stubGlobal('fetch', fetchSpy);

		const { organizer } = createStubOrganizer({
			account: { id: 'u1', email: 'a@example.com', name: 'Alice' },
			token: 'cloud-tok'
		});
		organizer.base = 'https://fency.events';

		const live = await read<{ venues: { id: string; name: string }[] }>(organizer, '/venues');
		expect(live.venues[0]?.name).toBe('Main Arena');

		online = false;
		const cached = await read<{ venues: { id: string; name: string }[] }>(organizer, '/venues');
		expect(cached.venues[0]?.name).toBe('Main Arena');
	});

	it('handles valid, empty, error, null, and non-JSON responses in api.lookup.clubs', async () => {
		const { organizer: noRequest } = createStubOrganizer();
		expect(await noRequest.api.lookup.clubs('GBR')).toBeNull();

		const request = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ clubs: ['London FC', 42, 'Bristol FC'] }), { status: 200 })
			)
			.mockResolvedValueOnce(new Response(JSON.stringify({ clubs: [] }), { status: 200 }))
			.mockResolvedValueOnce(new Response('server error', { status: 500 }))
			.mockResolvedValueOnce(new Response('null', { status: 200 }))
			.mockResolvedValueOnce(new Response('<html>captive portal</html>', { status: 200 }));

		const { organizer } = createStubOrganizer({ transport: { request } });

		expect(await organizer.api.lookup.clubs('GBR')).toEqual(['London FC', 'Bristol FC']);
		expect(request).toHaveBeenNthCalledWith(1, '/lookup/clubs?nation=GBR');
		expect(await organizer.api.lookup.clubs('ISL')).toEqual([]);
		expect(await organizer.api.lookup.clubs('FRA')).toBeNull();
		expect(await organizer.api.lookup.clubs('DEU')).toBeNull();
		expect(await organizer.api.lookup.clubs('ITA')).toBeNull();
	});
});
