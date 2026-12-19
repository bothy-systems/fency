// Typed Tauri IPC wrappers for managing the embedded fency.local host server.
import { Log, type Entry } from '@fency/rules/log';
import {
	allCaptainPermissions,
	allRefereePermissions,
	type CaptainAllowlist,
	type RefereeAllowlist
} from '@fency/rules/permissions';
import { fromLog, type LivePiste } from '@fency/piste/live';
import { vaultLogAll } from '../vault.ts';
import type { LocalServerMetaPayload, LocalServerStatus } from './types.ts';

/** Only phone-capable accounts get LAN join codes and scoring permissions. */
export function canJoinAsReferee(ref: { desk?: boolean; email?: string; rosterOnly?: boolean }) {
	return !ref.desk && !ref.rosterOnly && !!ref.email?.trim() && !ref.email.endsWith('.invalid');
}
const tauri = () => globalThis.window?.__TAURI__;

let livePisteOwner = '';

/** Marks a competition as owned by the live scoring-machine bridge so log-only pushes don't clobber live frames. */
export function setLivePisteOwner(competitionId: string): void {
	livePisteOwner = competitionId;
}

export async function localServerStatus(): Promise<LocalServerStatus | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<LocalServerStatus>('local_server_status');
}

/** Subscribes to Rust `local-server-changed` lifecycle/data events in the desktop app. */
export function onLocalServerChanged(
	handler: (kind: string) => void,
	onReady?: () => void
): () => void {
	const app = tauri();
	if (!app) return () => {};
	let disposed = false;
	let unlisten: (() => void) | undefined;
	void app.event
		.listen<string>('local-server-changed', (ev) => handler(ev.payload))
		.then((stop) => {
			if (disposed) stop();
			else {
				unlisten = stop;
				onReady?.();
			}
		});
	return () => {
		disposed = true;
		unlisten?.();
	};
}

/** Recomputes all referee + captain ACLs from the authoritative Vault log regardless of active route. */
export async function syncHostPermissionsFromVault(
	competitionId: string,
	port: number,
	hostToken: string
): Promise<void> {
	const app = tauri();
	if (!app) return;
	try {
		const [res, entries] = await Promise.all([
			fetch(`http://127.0.0.1:${port}/api/tournaments/${competitionId}`, {
				headers: { authorization: `Bearer ${hostToken}` }
			}),
			vaultLogAll(competitionId)
		]);
		if (!res.ok || !Array.isArray(entries)) return;
		const body: {
			events?: { id?: string }[];
			referees?: { id?: string; email?: string; desk?: boolean; rosterOnly?: boolean }[];
		} = await res.json();
		const eventIds = (body.events ?? [])
			.map((e) => e.id)
			.filter((id): id is string => typeof id === 'string' && id.length > 0);
		if (!eventIds.length) return;
		const refereeIds = (body.referees ?? [])
			.filter(canJoinAsReferee)
			.map((r) => r.id)
			.filter((id): id is string => typeof id === 'string' && id.length > 0);
		const state = new Log('host', entries).read();
		const refereePerms = refereeIds.length
			? allRefereePermissions(state, eventIds, refereeIds)
			: {};
		const captainPerms = allCaptainPermissions(state, eventIds);
		await localServerSetPermissions(competitionId, refereePerms, captainPerms);
	} catch {
		// Best-effort refresh; next log/meta event or EventPage sync will retry.
	}
}

export async function localServerStart(args: {
	competitionId: string;
	hostAccount: string;
	port?: number;
	meta: LocalServerMetaPayload;
	initialEntries: Entry[];
}): Promise<LocalServerStatus> {
	const app = tauri();
	if (!app) throw new Error('Local server requires the desktop app');
	return await app.core.invoke<LocalServerStatus>('local_server_start', { args });
}

export async function localServerStop(): Promise<LocalServerStatus | null> {
	const app = tauri();
	if (!app) return null;
	return await app.core.invoke<LocalServerStatus>('local_server_stop');
}

export async function localServerSyncMeta(
	competitionId: string,
	meta: LocalServerMetaPayload
): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('local_server_sync_meta', { competitionId, meta });
}

export async function localServerSetPermissions(
	competitionId: string,
	permissions: Record<string, RefereeAllowlist>,
	captainPermissions?: Record<string, CaptainAllowlist>
): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('local_server_set_permissions', {
		competitionId,
		permissions,
		...(captainPermissions ? { captainPermissions } : {})
	});
}

export async function localServerPushPistes(
	competitionId: string,
	title: string,
	pistes: LivePiste[]
): Promise<void> {
	const app = tauri();
	if (!app) return;
	await app.core.invoke('local_server_push_pistes', { competitionId, title, pistes });
}

export async function localServerRotateCodes(
	role?: 'organizer' | 'desk' | 'display' | 'referee' | 'all',
	officialId?: string
): Promise<LocalServerStatus> {
	const app = tauri();
	if (!app) throw new Error('Local server requires the desktop app');
	return await app.core.invoke<LocalServerStatus>('local_server_rotate_codes', {
		role,
		officialId
	});
}

export async function localServerRevokeSession(peerId: string): Promise<LocalServerStatus> {
	const app = tauri();
	if (!app) throw new Error('Local server requires the desktop app');
	return await app.core.invoke<LocalServerStatus>('local_server_revoke_session', { peerId });
}

export async function localServerToggleDisplayPublic(
	isPublic: boolean
): Promise<LocalServerStatus> {
	const app = tauri();
	if (!app) throw new Error('Local server requires the desktop app');
	return await app.core.invoke<LocalServerStatus>('local_server_toggle_display_public', {
		public: isPublic
	});
}

export async function localServerAckMetaOps(competitionId: string, ids: string[]): Promise<void> {
	const app = tauri();
	if (!app || !ids.length) return;
	await app.core.invoke('local_server_ack_meta_ops', { competitionId, ids });
}

/** Pushes updated referee + captain ACLs and log-derived piste boards to the local fency.local when hosting. */
export function syncHostLocalServerEvent(
	organizer: {
		lan?: () => { mode: string; competitionId: string } | null;
	},
	data: {
		competition: { id: string; name: string };
		event: {
			id: string;
			weapon: string;
			participants?: import('@fency/rules/events').CompetitionParticipants;
			format?: import('@fency/rules/events').CompetitionFormat;
			category?: string;
			gender?: string;
		};
		events?: {
			id: string;
			weapon: string;
			participants?: import('@fency/rules/events').CompetitionParticipants;
			format?: import('@fency/rules/events').CompetitionFormat;
			category?: string;
			gender?: string;
		}[];
		referees: { id: string; rosterOnly?: boolean }[];
	},
	log: import('@fency/rules/kept').State
): void {
	const lan = organizer.lan?.();
	if (lan?.mode !== 'host' || lan.competitionId !== data.competition.id) return;
	const events = data.events ?? [data.event];
	const eventIds = events.map((e) => e.id);
	const ids = data.referees
		.filter((person) => !person.rosterOnly)
		.map((one) => one.id)
		.filter(Boolean);
	const refereePerms = ids.length ? allRefereePermissions(log, eventIds, ids) : {};
	const captainPerms = allCaptainPermissions(log, eventIds);
	void localServerSetPermissions(data.competition.id, refereePerms, captainPerms).catch(() => {});
	// When the desktop Cyrano bridge is attached to this competition, it already publishes the
	// merged live-machine + log board (so don't clobber live clocks/lights with log-only state).
	if (livePisteOwner === data.competition.id) return;
	void localServerPushPistes(
		data.competition.id,
		data.competition.name,
		fromLog(log, events)
	).catch(() => {});
}
