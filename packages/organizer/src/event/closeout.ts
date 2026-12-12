import type { State } from '@fency/rules/kept';
import type { DesktopGateway } from '../data/desktop.ts';

/** A poll replaces the map even when no results changed. Other events must not invalidate exports. */
export function eventRevision(log: State, event: string) {
	const prefix = 'event/' + event + '/';
	const ids: string[] = [];
	for (const [key, heads] of log) {
		if (key.startsWith(prefix)) for (const entry of heads) ids.push(entry.id);
	}
	return ids.join('|');
}

/** Reuse a current copy. Automatic copies follow the vault's bounded rolling retention. */
export async function finalBackup(
	vault: DesktopGateway['vault'],
	id: string,
	active: () => boolean
) {
	const status = await vault.status(id);
	if (!status || !active()) return null;
	if (status.lastSnapshotAt) {
		const snapshots = await vault.listSnapshots(id);
		const latest = snapshots.find((snapshot) => snapshot.createdAt === status.lastSnapshotAt);
		if (latest && latest.entryCount === status.entryCount) return latest.createdAt;
	}
	if (!active()) return null;
	return (await vault.snapshotNow(id, 'auto'))?.createdAt ?? null;
}
