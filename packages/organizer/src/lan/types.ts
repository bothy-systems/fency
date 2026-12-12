// Shared types for Local Venue LAN Sync (fency.local).
import type { CaptainAllowlist, RefereeAllowlist } from '@fency/rules/permissions';

export type LanRole = 'organizer' | 'desk' | 'referee' | 'display' | 'captain';

export type LanAddress = {
	kind: 'cable' | 'wifi';
	network: string;
	ip: string;
};

export type LocalServerJoinCodes = {
	organizer: string;
	desk: string;
	display: string;
};

export type LocalServerPeerSession = {
	peerId: string;
	role: LanRole;
	label: string;
	officialId: string | null;
	teamEventId?: string | null;
	teamId?: string | null;
	devicePrefix: string;
	createdAt: string;
	lastSeenAt: string;
	entriesWritten: number;
	revoked: boolean;
	isHost: boolean;
};

export type PendingMetaOp = {
	id: string;
	kind: string;
	payload: Record<string, unknown>;
};

export type LocalServerStatus = {
	running: boolean;
	competitionId: string | null;
	competitionName: string | null;
	port: number;
	addresses: LanAddress[];
	mdnsHost: string | null;
	hostToken: string | null;
	hostDevicePrefix: string | null;
	joinCodes: LocalServerJoinCodes | null;
	refereeCodes: Record<string, string>;
	displayPublic: boolean;
	sessions: LocalServerPeerSession[];
	logCount: number;
	metaVersion: number;
	pendingMetaOps: PendingMetaOp[];
};

export type LocalServerMetaPayload = {
	competitionId: string;
	hostAccount: string;
	competition: unknown;
	events: unknown[];
	organisers: unknown[];
	referees: unknown[];
	payments?: unknown;
	screens?: unknown[];
	refereePermissions?: Record<string, RefereeAllowlist>;
	captainPermissions?: Record<string, CaptainAllowlist>;
};

/** Persisted client session when joined to a fency.local (from browser or secondary desktop app). */
export type LanClientSession = {
	/** Empty string when loaded directly from fency.local's own HTTP origin; `http://ip:port` from desktop app. */
	base: string;
	token: string;
	peerId: string;
	role: LanRole;
	competitionId: string;
	competitionName: string;
	devicePrefix: string;
	official: { id: string; label: string } | null;
};

export type UplinkState = {
	status: 'idle' | 'online' | 'offline' | 'auth_expired';
	syncing: boolean;
	pending: number;
	lastSyncedAt: number | null;
};
