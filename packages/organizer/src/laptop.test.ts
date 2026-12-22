import { MAX_SYNC_BATCH } from '@fency/rules/sync';
import { Opp2Session, type Opp2Publish } from '@fency/openpiste/level2';
import type { Bout } from '@fency/piste/bout';
import { createEndResponder } from './opp2-ending.ts';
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

// OpenPiste §25.8, https://github.com/OpenPiste/protocols/blob/main/docs/level2.md
const fencer = (id: string) => ({ id, given: id, family: 'Test', nation: 'GBR', name: id });
async function ending(target: 5 | 15 = 15) {
	const session = await openCompetition('event', undefined, post);
	add.mockClear();
	const bout: Bout = {
		compe: 'open',
		phase: '1',
		poultab: target === 5 ? '1' : 'A2',
		isPool: target === 5,
		match: '1',
		weapon: 'E',
		referee: 'Ref',
		left: fencer('Bo'),
		right: fencer('Ada'),
		hits: null,
		winner: null,
		target,
		record: (hits, winner) => [['result', { hits, winner }]]
	};
	const opp = new Opp2Session();
	let seq = 0;
	const send = (type: string, body: object) =>
		opp.onMessage(
			'openpiste/7/apparatus/' + type,
			JSON.stringify({ protocol: 'OPP2', version: '1.0', seq: ++seq, ...body }),
			[bout]
		);
	send('control', { command: 'NEXT' });
	send('score', { right: { score: target }, left: { score: target - 4 } });
	send('state', { state: 'E' });
	const endings = createEndResponder(vi.fn());
	const publish = vi.fn<(messages: Opp2Publish[]) => Promise<boolean>>().mockResolvedValue(true);
	const end = (current = () => true) => {
		const res = send('control', { command: 'END' });
		const control = res.publish.find((m) => m.topic.endsWith('/control'));
		if (!control) throw Error('missing control');
		return endings.respond(
			res,
			control,
			opp.getPiste('7')?.activeBout ?? null,
			session,
			current,
			publish,
			() => opp.getPiste('7')?.state === 'E'
		);
	};
	const sent = () =>
		publish.mock.calls.flatMap(([messages]) =>
			messages.map((m) => JSON.parse(m.payload).command ?? m.topic)
		);
	return { session, end, publish, sent, send, endings, opp };
}

it('retries an append before ACK and never rewrites the result on a repeated END', async () => {
	const { session, end, sent } = await ending();
	add.mockRejectedValueOnce(failure);
	expect(await end()).toBe('accepted');
	expect(sent()).toEqual(['ACK', 'openpiste/7/software/record']);
	expect(add).toHaveBeenCalledTimes(2);
	expect(add.mock.calls[0]).toEqual(add.mock.calls[1]);
	expect(await end()).toBe('accepted');
	expect(session.log.entries).toHaveLength(1);
	expect(add).toHaveBeenCalledTimes(2);
	expect(post).not.toHaveBeenCalled();
});

it('refuses every END until the original result is durable', async () => {
	const { end, sent, session } = await ending();
	add.mockRejectedValue(failure);
	expect(await end()).toBe('save');
	expect(await end()).toBe('save');
	expect(sent()).toEqual(['NAK', 'NAK']);
	add.mockResolvedValue(undefined);
	expect(await end()).toBe('accepted');
	expect(sent()).toEqual(['NAK', 'NAK', 'ACK', 'openpiste/7/software/record']);
	expect(session.log.entries).toHaveLength(1);
	await session.write([['result', { hits: [11, 15] }]]);
	expect(await end()).toBe('save');
	expect(sent().at(-1)).toBe('NAK');
});

it('retries just the rejected control packet, and surfaces sustained failure', async () => {
	const { end, sent, publish, send } = await ending();
	publish.mockResolvedValueOnce(false);
	expect(await end()).toBe('accepted');
	expect(sent()).toEqual(['ACK', 'ACK', 'openpiste/7/software/record']);
	expect(publish.mock.calls[0]).toEqual(publish.mock.calls[1]);
	publish.mockResolvedValue(false);
	expect(await end()).toBe('send');
	send('score', { left: { score: 11 }, right: { score: 11 } });
	expect(await end()).toBe('send');
	expect(sent().slice(-4)).toEqual(['ACK', 'ACK', 'NAK', 'NAK']);
});
it('does not send a stale ACK after switching competitions during a save', async () => {
	const { end, sent } = await ending();
	let active = true;
	add.mockImplementationOnce(async () => {
		active = false;
	});
	await end(() => active);
	expect(sent()).toEqual([]);
});

it('keeps earlier scores but blocks new writes and retries without offline backoff after an account change', async () => {
	let locked = false;
	const session = await openCompetition('event', 'owner', post, {
		accountGate: { blocked: () => locked, onResume: () => () => {} }
	});
	await session.write([['score', 1]]);
	locked = true;
	await expect(session.write([['score', 2]])).rejects.toMatchObject({ kind: 'account_changed' });
	await expect(session.sync()).rejects.toMatchObject({ kind: 'account_changed' });
	expect(post).not.toHaveBeenCalled();
	expect(session.waiting()).toBe(1);
	locked = false;
	await session.sync();
	expect(session.waiting()).toBe(0);
	expect(session.log.entries.map((entry) => entry.value)).toEqual([1]);
});

it.each([5, 15] as const)(
	'rechecks the local revision before retrying a rejected ACK at %i hits',
	async (target) => {
		const { session, end, publish, sent } = await ending(target);
		publish.mockImplementationOnce(async () => {
			await session.write([['result', { hits: [target - 4, target] }]]);
			return false;
		});
		expect(await end()).toBe('save');
		expect(sent()).toEqual(['ACK', 'NAK']);
		expect(await end()).toBe('save');
		expect(sent()).toEqual(['ACK', 'NAK', 'NAK']);
	}
);

it('suppresses an obsolete retained record after a correction during ACK publication', async () => {
	const { session, end, publish, sent } = await ending();
	publish.mockImplementationOnce(async () => {
		await session.write([['result', { hits: [11, 15] }]]);
		return true;
	});
	await end();
	expect(sent()).toEqual(['ACK']);
	expect(await end()).toBe('save');
	expect(sent()).toEqual(['ACK', 'NAK']);
});

it('keeps the original record for a fresh END without duplicating a durable result', async () => {
	const { session, end, publish, sent } = await ending();
	publish.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
	expect(await end()).toBe('accepted');
	expect(sent()).toEqual(['ACK', 'openpiste/7/software/record']);
	expect(await end()).toBe('accepted');
	expect(await end()).toBe('accepted');
	expect(sent()).toEqual([
		'ACK',
		'openpiste/7/software/record',
		'ACK',
		'openpiste/7/software/record',
		'ACK'
	]);
	expect(session.log.entries).toHaveLength(1);
});

it('drops pending effects on a competition switch during the broker request', async () => {
	const { end, publish, sent, endings } = await ending();
	const reply = Promise.withResolvers<boolean>();
	publish.mockReturnValueOnce(reply.promise);
	const response = end();
	await vi.waitFor(() => expect(sent()).toEqual(['ACK']));
	endings.clear();
	reply.resolve(false);
	await response;
	expect(sent()).toEqual(['ACK']);
	expect(endings.warnings().size).toBe(0);
});

it('only the latest END can time out, and the timer never publishes a command', async () => {
	const { end, endings, sent, opp } = await ending();
	vi.useFakeTimers();
	try {
		await end();
		vi.advanceTimersByTime(2000);
		await end();
		vi.advanceTimersByTime(1000);
		expect(endings.warnings().size).toBe(0);
		vi.advanceTimersByTime(2000);
		expect(endings.warnings().get('7')).toBe('opp2_end_send');
		expect(sent()).toEqual(['ACK', 'openpiste/7/software/record', 'ACK']);
		endings.observe('7', opp.getPiste('7')?.activeBout ?? null, 'W');
		expect(endings.warnings().size).toBe(0);
		await end();
		endings.observe('7', null);
		vi.advanceTimersByTime(3000);
		expect(endings.warnings().size).toBe(0);
	} finally {
		endings.clear();
		vi.useRealTimers();
	}
});

it('a duplicate END during the first append cannot start a second save or send an early ACK', async () => {
	const { session, end, sent } = await ending(5);
	const disk = Promise.withResolvers<void>();
	add.mockReturnValueOnce(disk.promise);
	const first = end();
	await end();
	expect(sent()).toEqual([]);
	expect(add).toHaveBeenCalledTimes(1);
	disk.resolve();
	expect(await first).toBe('accepted');
	expect(session.log.entries).toHaveLength(1);
	expect(sent()).toEqual(['ACK', 'openpiste/7/software/record']);
});

it('retains a remote checkpoint until a failed disk write is actually durable', async () => {
	const session = await openCompetition('event', 'owner', post);
	const remote = new Log('peer').write('score', 5);
	const after: number[] = [];
	post.mockImplementation(async (init) => {
		const body = JSON.parse(String(init.body));
		after.push(body.after);
		return Response.json({ entries: body.after ? [] : [remote], next: 1 });
	});
	add.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
	await expect(session.sync()).rejects.toBe(failure);
	await expect(session.sync(true)).rejects.toThrow();
	await session.sync(true);
	await session.sync();
	expect(after).toEqual([0, 0, 0, 1]);
	expect(session.log.entries).toEqual([remote]);
	expect(session.hasUnsaved()).toBe(false);
});

it('rejects a late reply when the account is locked, retaining the batch for its owner', async () => {
	let locked = false;
	const session = await openCompetition('event', 'owner', post, {
		accountGate: { blocked: () => locked, onResume: () => () => {} }
	});
	await session.write([['score', 1]]);
	const reply = Promise.withResolvers<Response>();
	post.mockReturnValueOnce(reply.promise);
	const attempt = session.sync();
	locked = true;
	reply.resolve(Response.json({ entries: [new Log('other').write('score', 4)], next: 1 }));
	await expect(attempt).rejects.toMatchObject({ kind: 'account_changed' });
	expect(session.log.entries).toHaveLength(1);
	expect(session.waiting()).toBe(1);
	locked = false;
	await session.sync();
	expect(session.waiting()).toBe(0);
});

it('coalesces writes during a poll and only acknowledges the batch actually sent', async () => {
	const session = await openCompetition('event', 'owner', post);
	const first = Promise.withResolvers<Response>();
	post.mockReturnValueOnce(first.promise);
	const poll = session.sync();
	await session.write([['score', 1]]);
	const next = session.sync(true);
	await session.write([['score', 2]]);
	const also = session.sync(true);
	expect(post).toHaveBeenCalledTimes(1);
	first.resolve(Response.json({ entries: [], next: 6 }));
	await Promise.all([poll, next, also]);
	expect(post).toHaveBeenCalledTimes(2);
	expect(JSON.parse(String(post.mock.calls[1]?.[0].body))).toEqual({
		after: 6,
		entries: session.log.entries
	});
	expect(session.waiting()).toBe(0);
});

it('converges three offline laptops through a lost reply, a review and a late third score', async () => {
	const server = new Log('server');
	let drop = true;
	const transport = async (init: RequestInit) => {
		const { entries, after } = JSON.parse(String(init.body));
		server.merge(entries);
		if (drop) {
			drop = false;
			throw new Error('lost reply');
		}
		return Response.json({ entries: server.entries.slice(after), next: server.entries.length });
	};
	const left = await openCompetition('event', 'a', transport);
	const right = await openCompetition('event', 'b', transport);
	const third = await openCompetition('event', 'c', transport);
	const desks = [left, right, third];
	await Promise.all(desks.map((desk, index) => desk.write([['score', index + 1]])));
	await expect(left.sync()).rejects.toThrow('lost reply');
	expect(left.waiting()).toBe(1);
	await right.sync();
	await left.sync(true);
	expect(server.entries).toHaveLength(2);
	const heads = left.log.read().get('score')!;
	expect(heads.map((e) => e.value)).toEqual([1, 2]);
	await left.write([['score', heads[0]!.value]]);
	await left.sync();
	await third.sync();
	await right.sync();
	await left.sync();
	for (const desk of desks)
		expect(
			desk.log
				.read()
				.get('score')
				?.map((e) => e.value)
		).toEqual([1, 3]);
	await right.write([['score', 3]]);
	await right.sync();
	await Promise.all(desks.map((desk) => desk.sync()));
	for (const desk of desks) {
		expect(desk.waiting()).toBe(0);
		expect(desk.log.read()).toEqual(server.read());
		expect(desk.log.entries).toHaveLength(5);
	}
	expect(
		server
			.read()
			.get('score')
			?.map((e) => e.value)
	).toEqual([3]);
});

it('resumes at the last acknowledged chunk and keeps refused scores visible after disconnect', async () => {
	const session = await openCompetition('event', 'owner', post);
	await session.write(Array.from({ length: MAX_SYNC_BATCH + 1 }, (_, i) => ['bout/' + i, i]));
	const entries = session.log.entries;
	const refused = entries[0]!;
	const last = entries.at(-1)!;
	post
		.mockResolvedValueOnce(Response.json({ entries: [], next: 17, refused: [refused.id] }))
		.mockRejectedValueOnce(new Error('offline'));
	await expect(session.sync()).rejects.toThrow('offline');
	expect(session.waiting()).toBe(1);
	expect(session.delivery(refused.id)).toBe('refused');
	expect(session.delivery(last.id)).toBe('pending');
	expect(session.refused()).toBe(1);
	post.mockResolvedValueOnce(Response.json({ entries: [], next: 18 }));
	await session.sync(true);
	expect(JSON.parse(String(post.mock.calls.at(-1)?.[0].body))).toEqual({
		after: 17,
		entries: [last]
	});
	expect(session.delivery(last.id)).toBe('received');
	await session.write([[refused.key, 'reviewed']]);
	expect(session.refused()).toBe(0);
	expect(session.waiting()).toBe(1);
});

it('rechecks ownership before posting another chunk after a disk wait', async () => {
	let blocked = false;
	const session = await openCompetition('event', 'owner', post, {
		accountGate: { blocked: () => blocked, onResume: () => () => {} }
	});
	await session.write(Array.from({ length: MAX_SYNC_BATCH + 1 }, (_, i) => ['bout/' + i, i]));
	post.mockResolvedValueOnce(
		Response.json({ entries: [new Log('remote').write('remote', 1)], next: 9 })
	);
	add.mockImplementationOnce(async () => {
		blocked = true;
	});
	await expect(session.sync()).rejects.toMatchObject({ kind: 'account_changed' });
	expect(post).toHaveBeenCalledTimes(1);
	expect(session.waiting()).toBe(MAX_SYNC_BATCH + 1);
});
