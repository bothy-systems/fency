import { afterEach, expect, it, vi } from 'vitest';
import { local, upsertLocalCompetition } from './local.ts';
import { createStubOrganizer } from './testing/harness.svelte.ts';

const writes = vi.hoisted(() => vi.fn());
vi.mock('./store.ts', () => ({
	open: async () => ({ all: async () => [{ key: 'event/original/fencer/ada' }], add: writes })
}));

afterEach(() => vi.unstubAllGlobals());

it('restores the removed event at its original address only for the same local event', async () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value)
	});
	const { organizer } = createStubOrganizer();
	const path = '/competitions/open';
	const post = async (action: string, fields: Record<string, string>) => {
		const body = new FormData();
		for (const [key, value] of Object.entries({ action, ...fields })) body.set(key, value);
		return local(path, { method: 'POST', body }, organizer.i18n);
	};
	const event = { weapon: 'foil', gender: 'men', category: 'Under 12' };
	upsertLocalCompetition({ id: 'open' }, [{ id: 'original', ...event, category: 'Senior' }]);
	expect((await post('rename', { id: 'original', category: event.category })).ok).toBe(true);
	expect(await (await post('remove', { id: 'original' })).json()).toEqual({ removing: 'original' });
	expect((await post('remove', { id: 'original', sure: 'yes' })).ok).toBe(true);
	const address = path + '/events/original';
	expect((await local(address, {}, organizer.i18n)).status).toBe(404);
	expect(await (await local(path, {}, organizer.i18n)).json()).toMatchObject({ events: [] });

	const other = await post('add', { ...event, category: 'Senior' });
	const { id } = await other.json();
	expect(id).not.toBe('original');
	expect((await post('rename', { id, category: event.category })).status).toBe(400);
	expect(await (await post('add', { ...event, format: 'sparring' })).json()).not.toMatchObject({
		id: 'original'
	});

	expect(await (await post('add', { ...event, mode: 'seated' })).json()).toMatchObject({
		id: 'original'
	});
	expect(await (await local(address, {}, organizer.i18n)).json()).toMatchObject({
		event: { ...event, id: 'original', mode: 'seated' }
	});
	expect(writes).not.toHaveBeenCalled();
	expect((await post('add', event)).status).toBe(400);
});
