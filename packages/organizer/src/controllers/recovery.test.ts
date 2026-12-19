import { saveWithReceipt } from '../save.ts';
import { createBackupArchive } from '@fency/rules/backup';
import { Log } from '@fency/rules/log';
import { expect, it, vi } from 'vitest';
import { createDesktopGateway } from '../data/desktop.ts';
import { createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { eventRevision, finalBackup } from '../competition/closeout.ts';
import { createBackupsController, snapshotAge } from './backups.svelte.ts';
import { tabFromHash } from '../tournament-tab.ts';

const createdAt = '2026-05-01T13:00:00Z';
const snap = {
	filename: 'sample.fency',
	entryCount: 1,
	createdAt,
	reason: 'auto',
	bytes: 510,
	milestone: false
};
const competition = {
	id: 'c1',
	name: 'Open',
	slug: 'open',
	starts: '2026-05-01',
	ends: '2026-05-01',
	venue: '',
	country: 'GBR',
	published: true,
	test: false
};
const live = new Log('desk');
const add = vi.fn(async () => {});
vi.mock('../store.ts', () => ({ open: async () => ({ all: async () => [...live.entries], add }) }));

it('reviews the actual rollback, preserves current entries and refuses stale or unsafe restores', async () => {
	const key = 'event/foil/bout/draw/a:b';
	live.write(key, { hits: [5, 1], winner: 0 });
	const input = {
		competition,
		events: [{ id: 'foil' }, { id: 'sabre' }],
		organisers: [],
		referees: [],
		screens: []
	};
	const archive = createBackupArchive({
		competitionId: 'c1',
		meta: input,
		entries: [...live.entries],
		createdAt
	});
	const base = createDesktopGateway(false);
	const snapshotNow = vi.fn(async (): Promise<typeof snap | null> => ({
		...snap,
		entryCount: live.entries.length
	}));
	const vault = { ...base.vault, snapshotNow, readSnapshot: async () => archive };
	const { organizer } = createStubOrganizer({ desktop: { ...base, available: true, vault } });
	const { value: ctrl, cleanup } = inRoot(() => createBackupsController(() => input, organizer));
	const confirm = vi.fn(async (_title: string, _lines: string[]) => true);
	await ctrl.restoreSnapshot(snap, confirm);
	expect(confirm).not.toHaveBeenCalled();
	live.write(key, { hits: [4, 5], winner: 1 });
	live.write(key, { hits: [3, 5], winner: 1 });
	confirm.mockResolvedValueOnce(false);
	await ctrl.restoreSnapshot(snap, confirm);
	expect(confirm.mock.calls[0]?.[1].join(' ')).toContain(
		'Competitions in snapshot · 2. Competitions affected · 1. Changes to undo · 1'
	);
	expect(snapshotNow).not.toHaveBeenCalled();
	snapshotNow.mockResolvedValueOnce(null);
	await ctrl.restoreSnapshot(snap, confirm);
	expect(ctrl.problem).toContain('safety copy');
	expect(add).not.toHaveBeenCalled();
	confirm.mockImplementationOnce(async () => {
		live.write('event/sabre/present/f1', true);
		return true;
	});
	await ctrl.restoreSnapshot(snap, confirm);
	expect(ctrl.problem).toContain('changed');
	expect(add).not.toHaveBeenCalled();
	await ctrl.restoreSnapshot(snap, confirm);
	expect(snapshotNow).toHaveBeenCalledWith('c1', 'pre-restore');
	expect(add).toHaveBeenCalledWith(
		expect.arrayContaining([expect.objectContaining({ key, value: { hits: [5, 1], winner: 0 } })]),
		expect.any(String)
	);
	expect(snapshotNow).toHaveBeenLastCalledWith('c1', 'post-restore');
	expect(ctrl.notice).toContain('Restored');
	cleanup();
});

it('reuses a current snapshot and only takes a new one for a changed vault', async () => {
	const status = {
		competitionId: 'c1',
		entryCount: 1,
		snapshotCount: 1,
		lastSnapshotAt: createdAt,
		quarantinedCount: 0,
		deadLetterMetaCount: 0,
		mirror: { configured: false, path: null, ok: true, error: null, lastMirroredAt: null },
		recoveredFromCrash: false
	};
	const snapshotNow = vi.fn(async () => ({ ...snap, createdAt: '2026-05-01T14:00:00Z' }));
	const vault = {
		...createDesktopGateway(false).vault,
		status: async () => status,
		listSnapshots: async () => [snap],
		snapshotNow
	};
	expect(await finalBackup(vault, 'c1', () => true)).toBe(createdAt);
	status.entryCount++;
	await finalBackup(vault, 'c1', () => false);
	expect(snapshotNow).not.toHaveBeenCalled();
	await finalBackup(vault, 'c1', () => true);
	expect(snapshotNow).toHaveBeenCalledWith('c1', 'auto');
	expect(snapshotAge(createdAt, 'en', Date.parse('2026-05-01T15:00:00Z'))).toBe('2 hours ago');
	expect(tabFromHash('#competition-backups')).toBe('settings');
});

it('keeps export receipts through polls and unrelated events but invalidates corrected scores', () => {
	const log = new Log('desk');
	log.write('event/foil/de/a/b', 1);
	const version = eventRevision(log.read(), 'foil');
	log.write('event/sabre/de/b/a', 1);
	expect(eventRevision(log.read(), 'foil')).toBe(version);
	log.write('event/foil/de/a/b', 2);
	expect(eventRevision(log.read(), 'foil')).not.toBe(version);
});

it('only acknowledges files actually saved by the native dialog', async () => {
	const invoke = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
	vi.stubGlobal('window', { __TAURI__: { core: { invoke } } });
	try {
		expect(await saveWithReceipt('foil.csv', 'text/csv', 'results')).toBeNull();
		expect(await saveWithReceipt('foil.csv', 'text/csv', 'results')).toBe('saved');
	} finally {
		vi.unstubAllGlobals();
	}
});
