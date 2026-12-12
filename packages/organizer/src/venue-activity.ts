import type { MachinesSnapshot } from './machines.ts';
import type { LocalServerPeerSession } from './lan.ts';

export function recent(at: number, now: number) {
	return at > 0 && at <= now && now - at <= 90_000;
}

export function joinedPeers(sessions: LocalServerPeerSession[]) {
	return sessions.filter((peer) => !peer.isHost && !peer.revoked);
}

const key = (p: string) => p.trim().toLowerCase();
/** Count distinct pistes, even if both protocols report the same one. Heartbeats aren't scores. */
export function pisteActivity(
	feed: Pick<
		MachinesSnapshot,
		'infoAt' | 'opp2Live' | 'heardAt' | 'opp2HeardAt' | 'opp2Status' | 'opp2Warnings'
	> | null,
	now: number
) {
	if (!feed) return [];
	const clients = (feed.opp2Status?.clients ?? []).filter((c) => c.apparatus !== false);

	const groups = new Map<string, Set<string>>();
	for (const name of [
		...Object.keys(feed.heardAt),
		...Object.keys(feed.opp2HeardAt),
		...Object.keys(feed.opp2Live),
		...Object.keys(feed.infoAt ?? {}),
		...clients.flatMap((c) => (c.piste ? [c.piste] : []))
	]) {
		if (!key(name)) continue;
		const aliases = groups.get(key(name)) ?? new Set<string>();
		aliases.add(name);
		groups.set(key(name), aliases);
	}
	return [...groups.values()]
		.map((group) => {
			const names = [...group];
			const piste = (names[0] ?? '').trim();
			const devices = clients.filter((c) => c.piste && key(c.piste) === key(piste));
			const latest = Math.max(
				0,
				...names.flatMap((n) => [feed.heardAt[n] ?? 0, feed.opp2HeardAt[n] ?? 0]),
				...devices.map((d) => d.lastSeenMs)
			);
			const info = Math.max(...names.map((n) => feed.infoAt?.[n] ?? 0));
			const opp = Math.max(...names.map((n) => feed.opp2Live[n]?.updatedAt ?? 0));
			const scoreAt = Math.max(info, opp);
			const dual = recent(info, now) && recent(opp, now);
			const conflict = dual || devices.length > 1;
			const warning = names.map((n) => feed.opp2Warnings[n]).find(Boolean);
			return {
				piste,
				devices,
				latest,
				connected: recent(latest, now),
				scoreAt,
				dual,
				conflict,
				active: recent(scoreAt, now) && !conflict && !warning,
				warning
			};
		})
		.toSorted((a, b) => a.piste.localeCompare(b.piste, undefined, { numeric: true }));
}

export const roleMessage = {
	organizer: 'local_server_role_organizer',
	desk: 'local_server_role_desk',
	referee: 'local_server_role_referee',
	display: 'local_server_role_display',
	captain: 'local_server_role_captain'
} as const;
