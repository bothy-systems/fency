// Client-side LAN session persistence, origin detection, join handshake, and SSE subscription.
import type { LanClientSession, LanRole, LocalServerStatus } from './types.ts';

export const LAN_SESSION_KEY = 'fency-lan-session';
export const LAN_CHANGED = 'fency-lan-changed';

const tauri = () => globalThis.window?.__TAURI__;

function isLanRole(value: unknown): value is LanRole {
	return value === 'organizer' || value === 'desk' || value === 'referee' || value === 'display';
}

export function readLanSession(): LanClientSession | null {
	try {
		const raw = localStorage.getItem(LAN_SESSION_KEY);
		if (!raw) return null;
		const parsed: Partial<LanClientSession> | null = JSON.parse(raw);
		if (
			!parsed ||
			typeof parsed.token !== 'string' ||
			typeof parsed.competitionId !== 'string' ||
			typeof parsed.devicePrefix !== 'string' ||
			!isLanRole(parsed.role)
		) {
			return null;
		}
		return {
			base: typeof parsed.base === 'string' ? parsed.base : '',
			token: parsed.token,
			peerId: typeof parsed.peerId === 'string' ? parsed.peerId : '',
			role: parsed.role,
			competitionId: parsed.competitionId,
			competitionName: typeof parsed.competitionName === 'string' ? parsed.competitionName : '',
			devicePrefix: parsed.devicePrefix,
			official:
				parsed.official &&
				typeof parsed.official.id === 'string' &&
				typeof parsed.official.label === 'string'
					? { id: parsed.official.id, label: parsed.official.label }
					: null
		};
	} catch {
		return null;
	}
}

export function writeLanSession(session: LanClientSession | null): void {
	try {
		if (session) localStorage.setItem(LAN_SESSION_KEY, JSON.stringify(session));
		else localStorage.removeItem(LAN_SESSION_KEY);
	} catch {
		// Private mode or quota error; session stays in memory until reload.
	}
	if (typeof window !== 'undefined') window.dispatchEvent(new Event(LAN_CHANGED));
}

function isLanHostname(hostname: string): boolean {
	return (
		hostname.endsWith('.local') ||
		/^192\.168\.\d+\.\d+$/.test(hostname) ||
		/^10\.\d+\.\d+\.\d+$/.test(hostname) ||
		/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(hostname) ||
		hostname === '127.0.0.1' ||
		hostname === 'localhost' ||
		hostname === '[::1]'
	);
}

/** True when `raw` is a clean `http://` LAN/loopback origin (blocks SSRF/token exfiltration). */
export function isAllowedLanBaseUrl(raw: string): boolean {
	if (!raw) return false;
	try {
		const url = new URL(raw);
		if (url.protocol !== 'http:') return false;
		if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
			return false;
		}
		return isLanHostname(url.hostname.toLowerCase());
	} catch {
		return false;
	}
}

/** True when this browser tab was served directly by a fency.local over the venue LAN (not Tauri). */
export function isLanOrigin(): boolean {
	if (typeof window === 'undefined' || tauri()) return false;
	const { protocol, hostname } = window.location;
	if (protocol !== 'http:') return false;
	return isLanHostname(hostname.toLowerCase());
}

/** Formats a 6-character join code cleanly as `K7M-4NP`. */
export function formatCode(code: string): string {
	const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
	return clean.length === 6 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}

/** Primary LAN HTTP origin for QR codes (prefers wired Ethernet over Wi-Fi). */
export function primaryLocalServerOrigin(
	status: Pick<LocalServerStatus, 'addresses' | 'port'>
): string | null {
	const first = status.addresses[0];
	if (!first) return null;
	return `http://${first.ip}:${status.port}`;
}

/** Joins a fency.local by base URL and 6-character code. */
export async function joinLocalServer(
	base: string,
	code: string,
	label: string
): Promise<{ ok: true; session: LanClientSession } | { ok: false; problem: string }> {
	const cleanBase = base.replace(/\/+$/, '');
	try {
		const res = await fetch(`${cleanBase}/api/lan/join`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ code, label })
		});
		const body: Partial<LanClientSession> & { problem?: string } = await res
			.json()
			.catch(() => ({}));
		if (!res.ok || !body.token || !body.competitionId || !body.devicePrefix || !body.role) {
			return { ok: false, problem: body.problem ?? `Local server answered ${res.status}` };
		}
		return {
			ok: true,
			session: {
				base: cleanBase,
				token: body.token,
				peerId: body.peerId ?? '',
				role: body.role,
				competitionId: body.competitionId,
				competitionName: body.competitionName ?? '',
				devicePrefix: body.devicePrefix,
				official: body.official ?? null
			}
		};
	} catch {
		return { ok: false, problem: 'Could not reach the local server on this network' };
	}
}

/**
 * Subscribes to a fency.local's SSE stream for sub-200ms log, metadata, and revocation updates.
 * Automatically closes on unmount; callers keep 3s polling as fallback.
 */
export function subscribeLocalServerStream(
	base: string,
	competitionId: string,
	token: string,
	handlers: {
		onLog?: (position: number) => void;
		onMeta?: (metaVersion: number) => void;
		onRevoked?: () => void;
	}
): () => void {
	if (typeof EventSource === 'undefined' || !token) return () => {};
	const cleanBase = base.replace(/\/+$/, '');
	const url = `${cleanBase}/api/lan/competitions/${competitionId}/stream?token=${encodeURIComponent(token)}`;
	const source = new EventSource(url);
	source.addEventListener('log', (ev) => {
		if (!(ev instanceof MessageEvent) || typeof ev.data !== 'string') return;
		try {
			const data: { position?: number } = JSON.parse(ev.data);
			if (typeof data.position === 'number') handlers.onLog?.(data.position);
		} catch {
			// Ignore malformed SSE payloads.
		}
	});
	source.addEventListener('meta', (ev) => {
		if (!(ev instanceof MessageEvent) || typeof ev.data !== 'string') return;
		try {
			const data: { metaVersion?: number } = JSON.parse(ev.data);
			if (typeof data.metaVersion === 'number') handlers.onMeta?.(data.metaVersion);
		} catch {
			// Ignore malformed SSE payloads.
		}
	});
	source.addEventListener('revoked', () => {
		handlers.onRevoked?.();
		source.close();
	});
	return () => source.close();
}
