import { afterEach, expect, it, vi } from 'vitest';
import { claimLocal, hasLocal, local, upsertLocalCompetition } from './local.ts';
import { createStubOrganizer } from './testing/harness.svelte.ts';

const writes = vi.hoisted(() => vi.fn<(entries: unknown[]) => void>());
const rename = vi.hoisted(() => vi.fn<(from: string, to: string) => void>());
vi.mock('./store.ts', () => ({
	open: async () => ({
		all: async () => [
			{ id: 'local.test/000001', key: 'event/original/fencer/ada', replaces: [] },
			{
				id: 'local.other/000001',
				key: 'event/original/where/final',
				replaces: [],
				value: { referee: 'Dee', official: '00000000-0000-4000-8000-000000000002' }
			},
			{
				id: 'local.test/000002',
				key: 'event/original/where/final',
				replaces: [],
				value: {
					referee: 'Rae',
					official: '00000000-0000-4000-8000-000000000001',
					assistants: [
						{ role: 'V', referee: 'Dee', official: '00000000-0000-4000-8000-000000000002' }
					]
				}
			}
		],
		add: writes,
		rename
	})
}));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

it('restores the removed event at its original address only for the same local event', async () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value)
	});
	const { organizer } = createStubOrganizer();
	const path = '/tournaments/open';
	const post = async (action: string, fields: Record<string, string>) => {
		const body = new FormData();
		for (const [key, value] of Object.entries({ action, ...fields })) body.set(key, value);
		return local(path, { method: 'POST', body }, organizer.i18n);
	};
	const event = { weapon: 'foil', gender: 'men', category: 'Under 12' };
	upsertLocalCompetition({ id: 'open' }, [{ id: 'original', ...event, category: 'Senior' }]);
	expect((await post('rename', { id: 'original', category: event.category })).ok).toBe(true);
	const prompt = await post('remove', { id: 'original' });
	expect(prompt.status).toBe(200);
	expect(await prompt.json()).toEqual({ removing: 'original' });
	expect((await post('remove', { id: 'original', sure: 'yes' })).ok).toBe(true);
	const address = path + '/competitions/original';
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

it('keeps local referees until sign-in succeeds and relinks the whole crew', async () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value)
	});
	upsertLocalCompetition(
		{ id: 'open' },
		[{ id: 'original', weapon: 'foil', gender: 'men', category: 'Senior' }],
		[
			{
				id: '00000000-0000-4000-8000-000000000001',
				name: 'Rae',
				email: 'fie-ref+123@fie-xml.invalid',
				club: 'Club A',
				nation: 'BEL',
				licence: '200',
				weapons: 'E',
				category: 'B'
			},
			{ id: '00000000-0000-4000-8000-000000000002', name: 'Dee', email: '' },
			{ id: 'phone', name: 'Phone', email: 'person@example.test' },
			{ id: 'desk', name: 'Desk', email: 'desk@fie-xml.invalid', desk: true }
		]
	);
	const { organizer } = createStubOrganizer();
	const address = '/tournaments/open/competitions/original';
	const { referees } = await (await local(address, {}, organizer.i18n)).json();
	expect(referees).toEqual([
		{
			id: '00000000-0000-4000-8000-000000000001',
			label: 'Rae',
			club: 'Club A',
			nation: 'BEL',
			licence: '200',
			weapons: 'E',
			category: 'B',
			here: true,
			rosterOnly: true
		},
		{
			id: '00000000-0000-4000-8000-000000000002',
			label: 'Dee',
			club: '',
			here: true,
			rosterOnly: true
		}
	]);
	await claimLocal('owner', async () => new Response(null, { status: 503 }));
	expect(hasLocal()).toBe(true);
	expect(rename).not.toHaveBeenCalled();
	// Even a server that doesn't support roster claims must receive the scores.
	await claimLocal('owner', async () => Response.json({ id: 'open' }));
	expect(rename).toHaveBeenCalledWith('local.', 'owner.');
	expect(hasLocal()).toBe(true);
	const post = vi.fn<(path: string, body: FormData) => Promise<Response>>(async () =>
		Response.json({
			id: 'open',
			refereeIds: {
				'00000000-0000-4000-8000-000000000001': 'new-Rae',
				'00000000-0000-4000-8000-000000000002': 'new-Dee'
			}
		})
	);
	await claimLocal('owner', post);
	expect(post).toHaveBeenCalledTimes(1);
	const [path, body] = post.mock.calls[0]!;
	expect(path).toBe('/tournaments');
	expect(JSON.parse(String(body.get('roster')))).toEqual([
		{
			id: '00000000-0000-4000-8000-000000000001',
			name: 'Rae',
			club: 'Club A',
			nation: 'BEL',
			licence: '200',
			weapons: 'E',
			category: 'B'
		},
		{ id: '00000000-0000-4000-8000-000000000002', name: 'Dee', club: '' }
	]);
	expect(hasLocal()).toBe(false);
	expect(writes).toHaveBeenCalledWith([
		expect.objectContaining({
			replaces: ['local.other/000001'],
			value: { referee: 'Dee', official: 'new-Dee' }
		}),
		expect.objectContaining({
			replaces: ['local.test/000002'],
			key: 'event/original/where/final',
			value: {
				referee: 'Rae',
				official: 'new-Rae',
				assistants: [{ role: 'V', referee: 'Dee', official: 'new-Dee' }]
			}
		})
	]);
});

it('stores two local officials with the same name and retries each add by ID', async () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value)
	});
	const { organizer } = createStubOrganizer();
	upsertLocalCompetition({ id: 'open' }, []);
	const path = '/tournaments/open';
	const add = async (id: string, club: string) => {
		const body = new FormData();
		body.set('action', 'add_roster_referee');
		body.set('id', id);
		body.set('name', 'Rae');
		body.set('club', club);
		body.set('licence', 'FIE-' + club);
		body.set('weapons', 'E');
		return (await local(path, { method: 'POST', body }, organizer.i18n)).json();
	};
	const first = crypto.randomUUID();
	const second = crypto.randomUUID();
	expect(await add(first, 'First')).toMatchObject({ id: first });
	expect(await add(second, 'Second')).toMatchObject({ id: second });
	expect(await add(first, 'Cannot overwrite')).toMatchObject({ id: first });
	expect(await (await local(path, {}, organizer.i18n)).json()).toMatchObject({
		referees: [
			{ id: first, club: 'First', licence: 'FIE-First', weapons: 'E' },
			{ id: second, club: 'Second' }
		]
	});
});

it('retries a large roster with legacy IDs in bounded batches after scores are released', async () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value)
	});
	const roster = Array.from({ length: 501 }, (_, i) => ({
		id: i === 0 ? 'legacy' : crypto.randomUUID(),
		name: 'Rae ' + i
	}));
	upsertLocalCompetition({ id: 'open' }, [], [...roster, roster[0]!]);
	const attempts: string[][] = [];
	await claimLocal('owner', async (_path, body) => {
		const people: { id: string }[] = JSON.parse(String(body.get('roster')));
		const ids = people.map((person) => person.id);
		attempts.push(ids);
		if (attempts.length === 2) return new Response(null, { status: 503 });
		return Response.json({ refereeIds: Object.fromEntries(ids.map((id) => [id, id])) });
	});
	expect(rename).toHaveBeenCalledWith('local.', 'owner.');
	expect(hasLocal()).toBe(true);
	await claimLocal('owner', async (_path, body) => {
		const people: { id: string }[] = JSON.parse(String(body.get('roster')));
		const ids = people.map((person) => person.id);
		attempts.push(ids);
		return Response.json({ refereeIds: Object.fromEntries(ids.map((id) => [id, id])) });
	});
	expect(hasLocal()).toBe(false);
	expect(attempts.map((batch) => batch.length)).toEqual([500, 1, 500, 1]);
	expect(attempts[0]).toEqual(attempts[2]);
	expect(attempts[0]?.[0]).not.toBe('legacy');
});

it('starts each team format on its own default rounds', async () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value)
	});
	const { organizer } = createStubOrganizer();
	upsertLocalCompetition({ id: 'teams' }, []);
	const rounds = async (format: string) => {
		writes.mockClear();
		const body = new FormData();
		const fields = { weapon: 'foil', gender: 'men', category: 'Senior', participants: 'team' };
		for (const [key, value] of Object.entries({ action: 'add', format, ...fields }))
			body.set(key, value);
		const added = await local('/tournaments/teams', { method: 'POST', body }, organizer.i18n);
		expect(added.ok).toBe(true);
		return (writes.mock.calls[0] as [{ value: unknown }[]] | undefined)?.[0][0]?.value;
	};
	const relay = await rounds('relay');
	expect(relay).toMatchObject([{ kind: 'de', hits: 45 }]);
	expect(relay).not.toMatchObject([{ regulations: { tacticalReturn: true } }]);
	expect(await rounds('best_of_9')).toMatchObject([
		{ kind: 'de', hits: 9, regulations: { tacticalReturn: true } }
	]);
});
