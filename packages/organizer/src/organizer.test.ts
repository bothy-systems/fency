import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDesktopGateway } from './data/desktop.ts';
import { canJoinAsReferee } from './lan/ipc.ts';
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

		await call(organizer, '/tournaments');
		expect(fetchSpy).toHaveBeenLastCalledWith(
			'https://fency.events/api/tournaments',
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
		await call(organizer, '/tournaments/c1');
		expect(fetchSpy).toHaveBeenLastCalledWith(
			'http://192.168.1.9:50180/api/tournaments/c1',
			expect.objectContaining({
				headers: expect.objectContaining({ authorization: 'Bearer lan-tok' })
			})
		);
	});

	it('updates the desktop Vault on an event roster edit without hosting or reopening the overview', async () => {
		storageMap.set(
			'fency-local',
			JSON.stringify([{ id: 'c1', name: 'Open', events: [{ id: 'event1' }], venue: '' }])
		);
		const desktop = { ...createDesktopGateway(false), available: true };
		const { organizer } = createStubOrganizer({ account: null, desktop });
		const sync = vi.spyOn(desktop.vault, 'syncMeta');
		const id = '11111111-1111-4111-8111-111111111111';
		const body = new FormData();
		body.set('action', 'add_roster_referee');
		body.set('id', id);
		body.set('name', 'Rae');
		const post = () => call(organizer, '/tournaments/c1', { method: 'POST', body });
		expect((await post()).ok).toBe(true);
		expect(sync).toHaveBeenLastCalledWith(
			'c1',
			expect.objectContaining({
				events: [expect.objectContaining({ id: 'event1' })],
				referees: [expect.objectContaining({ id, name: 'Rae' })]
			})
		);
		body.set('action', 'unreferee');
		body.set('account', id);
		expect((await post()).ok).toBe(true);
		expect(sync).toHaveBeenLastCalledWith('c1', expect.objectContaining({ referees: [] }));
	});

	it('publishes an offline host roster to joined desks and retries IPC without duplicating the add', async () => {
		storageMap.set(
			'fency-local',
			JSON.stringify([{ id: 'c1', name: 'Open', events: [], venue: '' }])
		);
		const { organizer } = createStubOrganizer({
			account: null,
			lan: {
				mode: 'host',
				base: 'http://127.0.0.1',
				token: 'host-token',
				competitionId: 'c1',
				devicePrefix: 'host'
			}
		});
		const publish = vi
			.spyOn(organizer.desktop.localServer, 'syncMeta')
			.mockRejectedValueOnce(new Error('busy'));
		const network = vi.fn(async () => Response.json({}));
		vi.stubGlobal('fetch', network);
		const id = '11111111-1111-4111-8111-111111111111';
		const path = '/tournaments/c1';
		const body = new FormData();
		body.set('action', 'add_roster_referee');
		body.set('id', id);
		body.set('name', 'Rae');
		expect((await call(organizer, path, { method: 'POST', body })).ok).toBe(true);
		expect(network).not.toHaveBeenCalled();
		await call(organizer, path);
		expect(publish).toHaveBeenCalledTimes(2);
		expect(publish).toHaveBeenLastCalledWith(
			'c1',
			expect.objectContaining({
				referees: [expect.objectContaining({ id, name: 'Rae', email: '' })]
			})
		);
		body.set('action', 'unreferee');
		body.set('account', id);
		await call(organizer, path, { method: 'POST', body });
		expect(publish).toHaveBeenLastCalledWith('c1', expect.objectContaining({ referees: [] }));
	});

	it('does not offer local scoring codes to roster names or desk workers', () => {
		expect(canJoinAsReferee({ email: 'ref@example.org' })).toBe(true);
		expect(canJoinAsReferee({ email: 'ref@example.org', desk: true })).toBe(false);
		expect(canJoinAsReferee({ email: '' })).toBe(false);
		expect(canJoinAsReferee({ email: 'ref@fie-xml.invalid' })).toBe(false);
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
		await call(organizer, '/tournaments/c1/log', { method: 'POST', body: '{}' });
		expect(fetchSpy).toHaveBeenLastCalledWith(
			'http://127.0.0.1:50180/api/tournaments/c1/log',
			expect.objectContaining({
				headers: expect.objectContaining({ authorization: 'Bearer host-tok' })
			})
		);

		// Signed-in GET prefers cloud, then falls back to loopback when offline.
		const loaded = await read<{ competition: { id: string; name: string } }>(
			organizer,
			'/tournaments/c1'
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

	it('falls back to legacy pre-5B /competitions/* cache keys when reading /tournaments/* offline', async () => {
		localStorage.setItem(
			'fency-api:u1:/competitions/c1',
			JSON.stringify({ competition: { id: 'c1', name: 'Pre-5B Cached Open' } })
		);
		localStorage.setItem(
			'fency-api:u1:/competitions/c1/events/e1',
			JSON.stringify({ event: { id: 'e1', weapon: 'foil' } })
		);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new Error('offline');
			})
		);

		const { organizer } = createStubOrganizer({
			account: { id: 'u1', email: 'a@example.com', name: 'Alice' },
			token: 'cloud-tok'
		});
		organizer.base = 'https://fency.events';

		const tournament = await read<{ competition: { id: string; name: string } }>(
			organizer,
			'/tournaments/c1'
		);
		expect(tournament.competition.name).toBe('Pre-5B Cached Open');

		const competition = await read<{ event: { id: string; weapon: string } }>(
			organizer,
			'/tournaments/c1/competitions/e1'
		);
		expect(competition.event.weapon).toBe('foil');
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
