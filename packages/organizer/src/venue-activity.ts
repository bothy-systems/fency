import type { MachinesSnapshot } from './machines.ts';
import type { LocalServerPeerSession } from './lan.ts';

export function recent(at: number, now: number) {
	return at > 0 && at <= now && now - at <= 90_000;
}

export function joinedPeers(sessions: LocalServerPeerSession[]) {
	return sessions.filter((peer) => !peer.isHost && !peer.revoked);
}

/** Count distinct pistes, even if both protocols report the same one. Heartbeats aren't scores. */
export function pisteActivity(
	feed: Pick<
		MachinesSnapshot,
		'infoAt' | 'opp2Live' | 'heardAt' | 'opp2HeardAt' | 'opp2Status' | 'opp2Warnings'
	> | null,
	now: number
) {
	if (!feed) return [];
	const clients = feed.opp2Status?.clients ?? [];
	const pistes = new Set([
		...Object.keys(feed.heardAt),
		...Object.keys(feed.opp2HeardAt),
		...clients.flatMap((c) => (c.piste ? [c.piste] : []))
	]);
	return [...pistes]
		.toSorted((a, b) => a.localeCompare(b, undefined, { numeric: true }))
		.map((piste) => {
			const devices = clients.filter((c) => c.piste === piste);
			const latest = Math.max(
				feed.heardAt[piste] ?? 0,
				feed.opp2HeardAt[piste] ?? 0,
				...devices.map((c) => c.lastSeenMs)
			);
			const scoreAt = Math.max(feed.infoAt?.[piste] ?? 0, feed.opp2Live[piste]?.updatedAt ?? 0);
			return {
				piste,
				devices,
				latest,
				scoreAt,
				active: recent(scoreAt, now),
				warning: feed.opp2Warnings[piste]
			};
		});
}

export const roleMessage = {
	organizer: 'local_server_role_organizer',
	desk: 'local_server_role_desk',
	referee: 'local_server_role_referee',
	display: 'local_server_role_display',
	captain: 'local_server_role_captain'
} as const;
