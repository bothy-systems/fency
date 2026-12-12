import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Entry } from './log.ts';
import { classifySyncError, exchangeLogChunked, MAX_SYNC_BATCH, SyncError } from './sync.ts';

function makeEntries(count: number, prefix = 'acc.d1'): Entry[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `${prefix}/${String(i + 1).padStart(6, '0')}`,
		key: `event/ev1/bout/1/f${i}:g${i}`,
		value: { hits: [5, i % 5], winner: 'right' },
		replaces: [],
		at: '2026-12-06T10:00:00Z'
	}));
}

describe('exchangeLogChunked', () => {
	it('chunks 12,500 offline entries into <= MAX_SYNC_BATCH requests and preserves partial acks', async () => {
		const entries = makeEntries(12_500);
		const batchSizes: number[] = [];
		const ackedIds: string[] = [];
		let serverLog: Entry[] = [];

		const result = await exchangeLogChunked({
			after: 0,
			entries,
			post: async (init) => {
				const body = JSON.parse(String(init.body)) as { after: number; entries: Entry[] };
				assert.ok(
					body.entries.length <= MAX_SYNC_BATCH,
					`batch exceeded cap: ${body.entries.length}`
				);
				batchSizes.push(body.entries.length);
				serverLog.push(...body.entries);
				const out = serverLog.slice(body.after);
				return Response.json({ entries: out, next: serverLog.length, events: ['ev1'] });
			},
			onChunkAck: ({ sent }) => {
				for (const item of sent) ackedIds.push(item.id);
			}
		});

		assert.deepEqual(batchSizes, [2000, 2000, 2000, 2000, 2000, 2000, 500]);
		assert.equal(result.chunks, 7);
		assert.equal(result.next, 12_500);
		assert.equal(ackedIds.length, 12_500);
		assert.deepEqual(result.events, ['ev1']);
	});

	it('clamps caller batchSize above MAX_SYNC_BATCH so callers cannot exceed server cap', async () => {
		const entries = makeEntries(2500);
		const batchSizes: number[] = [];
		await exchangeLogChunked({
			after: 0,
			entries,
			batchSize: 9999,
			post: async (init) => {
				const body = JSON.parse(String(init.body)) as { entries: Entry[] };
				batchSizes.push(body.entries.length);
				return Response.json({ entries: [], next: batchSizes.length });
			}
		});
		assert.deepEqual(batchSizes, [2000, 500]);
	});

	it('preserves earlier chunk acks when a later chunk drops offline', async () => {
		const entries = makeEntries(4500);
		const acked: string[] = [];
		let calls = 0;

		await assert.rejects(
			() =>
				exchangeLogChunked({
					after: 0,
					entries,
					post: async (init) => {
						calls++;
						if (calls === 2) throw new TypeError('Failed to fetch');
						const body = JSON.parse(String(init.body)) as { entries: Entry[] };
						return Response.json({ entries: [], next: body.entries.length });
					},
					onChunkAck: ({ sent }) => {
						for (const item of sent) acked.push(item.id);
					}
				}),
			(err: unknown) => err instanceof SyncError && err.kind === 'offline'
		);

		assert.equal(acked.length, 2000);
	});

	it('distinguishes 401 auth_expired from offline and 400 rejected', async () => {
		await assert.rejects(
			() =>
				exchangeLogChunked({
					after: 0,
					entries: [],
					post: async () => new Response('{}', { status: 401 })
				}),
			(err: unknown) =>
				err instanceof SyncError && err.kind === 'auth_expired' && err.status === 401
		);

		await assert.rejects(
			() =>
				exchangeLogChunked({
					after: 0,
					entries: [],
					post: async () => new Response('{}', { status: 400 })
				}),
			(err: unknown) => err instanceof SyncError && err.kind === 'rejected' && err.status === 400
		);

		assert.equal(classifySyncError(new Error('network down')), 'offline');
	});
});
