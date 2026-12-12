import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Log } from './log.ts';
import {
	canonicalJson,
	createBackupArchive,
	parseAndVerifyBackupArchive,
	planRollbackEntries,
	sha256Hex
} from './backup.ts';

describe('backup archive integrity and CRDT rollback', () => {
	it('computes standard SHA-256 matching FIPS test vectors', () => {
		assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
		assert.equal(
			sha256Hex('abc'),
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
		assert.equal(canonicalJson({ b: 2, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":2}');

		const cross = createBackupArchive({
			competitionId: 'comp-1',
			createdAt: '2026-12-06T09:00:00Z',
			reason: 'pre-pool-draw',
			appVersion: '0.1.0',
			meta: {
				competition: { id: 'comp-1', name: 'London Open' },
				events: [{ id: 'ev-1', weapon: 'foil' }]
			},
			entries: [
				{
					id: 'acc.d1/000001',
					key: 'event/ev-1/fencer/f1',
					value: { given: 'Alice', family: 'Smith' },
					replaces: [],
					at: '2026-12-06T09:00:00Z'
				}
			]
		});
		assert.equal(cross.sha256, 'd894c28f3c321ed67091427ba4f561c40de1329cf16d4eeda0f1a8692e88e9e8');
	});

	it('round-trips a .fency archive and rejects tampered contents', () => {
		const log = new Log('acc.d1');
		const e1 = log.write('event/ev1/fencer/f1', { given: 'Alice', family: 'Smith' });
		const e2 = log.write('event/ev1/present/f1', true);

		const archive = createBackupArchive({
			competitionId: '11111111-1111-4111-8111-111111111111',
			meta: {
				competition: { id: '11111111-1111-4111-8111-111111111111', name: 'London Open' },
				events: [{ id: 'ev1', weapon: 'foil', gender: 'women', category: 'Senior' }]
			},
			entries: [e1, e2],
			reason: 'pre-pool-draw',
			appVersion: '0.1.99'
		});

		const verified = parseAndVerifyBackupArchive(JSON.stringify(archive));
		assert.equal(verified.entryCount, 2);
		assert.equal(verified.reason, 'pre-pool-draw');

		// Tamper with a single field without updating sha256.
		const tampered = JSON.stringify({
			...archive,
			entries: [e1, { ...e2, value: false }]
		});
		assert.throws(() => parseAndVerifyBackupArchive(tampered), /checksum mismatch/i);
	});

	it('plans minimal superseding CRDT rollback entries so all peers converge', () => {
		const live = new Log('acc.host');
		const f1 = live.write('event/ev1/fencer/f1', { given: 'Alice' }, '2026-12-06T09:00:00Z');
		const p1 = live.write('event/ev1/present/f1', true, '2026-12-06T09:01:00Z');
		const snapshotEntries = [f1, p1];

		// Later, DT accidentally draws pools and edits f1.
		live.write('event/ev1/pools/1', { draw: 'bad-draw', pools: [['f1']] }, '2026-12-06T09:10:00Z');
		live.write('event/ev1/fencer/f1', { given: 'Alicia' }, '2026-12-06T09:11:00Z');

		const rollback = planRollbackEntries(
			live.entries,
			snapshotEntries,
			'acc.host',
			'2026-12-06T09:12:00Z'
		);

		// Should revert fencer/f1 and tombstone pools/1, leaving untouched present/f1 alone.
		assert.equal(rollback.length, 2);
		const byKey = new Map(rollback.map((e) => [e.key, e]));
		assert.deepEqual(byKey.get('event/ev1/fencer/f1')?.value, { given: 'Alice' });
		assert.equal(byKey.get('event/ev1/pools/1')?.value, null);

		// Merging rollback on a second peer converges to exact snapshot state.
		const peer = new Log('acc.peer2', [...live.entries, ...rollback]);
		const state = peer.read();
		assert.deepEqual(state.get('event/ev1/fencer/f1')?.[0]?.value, { given: 'Alice' });
		assert.equal(state.get('event/ev1/present/f1')?.[0]?.value, true);
		assert.equal(state.get('event/ev1/pools/1')?.[0]?.value, null);
	});
});
