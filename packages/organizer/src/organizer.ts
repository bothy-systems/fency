// What the organiser's pages are given by the app they're in (apps/fency/events, the site, or
// apps/fency/desktop, the app): where fency.events' API is and how to reach it as whoever is
// signed in, who that is, and how to go to another page. Each page reads it with useOrganizer.
import { provideBook, refereeBook } from './referee-book.svelte.ts';
import { manageDeskDrafts } from './competition/desk-drafts.svelte.ts';
import { getContext, setContext } from 'svelte';
import {
	createOrganizerApi,
	organizerScope,
	type CompetitionDetailData,
	type OrganizerApi
} from './data/api.ts';
import { createDesktopGateway, type DesktopGateway } from './data/desktop.ts';
import { QueryCache } from './data/resource.svelte.ts';
import { useI18n } from './i18n/index.ts';
import { local } from './local.ts';
import { vaultCacheRead, vaultCacheWrite } from './vault.ts';

declare global {
	/** In the fency.events app (apps/fency/desktop): its scoring machines, over Cyrano. */
	interface Window {
		__TAURI__?: {
			core: { invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T> };
			event: {
				listen<T>(name: string, heard: (event: { payload: T }) => void): Promise<() => void>;
			};
		};
	}
}

export type Account = { id: string; email: string; name: string };

export type LanConnection = {
	mode: 'host' | 'client';
	base: string;
	token: string;
	competitionId: string;
	devicePrefix: string;
};

export type AccountGate = {
	blocked: () => boolean;
	onResume: (resume: () => void) => () => void;
};

export type Organizer = {
	accountGate?: AccountGate;
	/** fency.events' address: '' on the site itself, https://fency.events in the app. */
	base: string;
	/** The website binds cookie-authenticated requests to the page's account. */
	webRequest?: (url: string, init: RequestInit) => Promise<Response>;
	/** The app's token, sent as a bearer token; null on the site, which has its cookie. */
	token: () => string | null;
	account: () => Account | null;
	goto: (href: string) => Promise<void>;
	/** The page's path, as the app routes it: what the sidebar (Shell.svelte) marks as open. */
	path: () => string;
	/** Signing in, in the app; the site has its page for it (/sign-in). */
	signIn?: () => void;
	/** Whether paid entries & payout accounts are enabled for this signed-in organiser. */
	paidEntries?: () => boolean;
	/** Active local fency.local connection (either hosting on loopback or joined over venue LAN). */
	lan?: () => LanConnection | null;
	/** Host-to-cloud uplink status while hosting a fency.local. */
	uplink?: () => import('./lan.ts').UplinkState | null;
	/** Refresh the Host's fency.local status after start/stop/rotate/revoke. */
	refreshLocalServer?: () => Promise<void>;
	/** Disconnect a secondary desktop app or browser from a joined fency.local. */
	leaveLan?: () => void;
	/** Optional request-scoped query cache override (primarily for tests). */
	cache?: QueryCache;
	/** Optional desktop capability gateway override (primarily for tests). */
	desktop?: DesktopGateway;
	/** Optional typed API client override (primarily for tests). */
	api?: OrganizerApi;
};

/** In the fency.events app (apps/fency/desktop), not a browser. */
export const inApp = () => !!globalThis.window?.__TAURI__;

/** Said on the window when an action changed something, so what shows it reads it afresh. */
export const CHANGED = 'fency-changed';

const key = Symbol('organizer');
export type OrganizerClient = Organizer & { i18n: ReturnType<typeof useI18n> };
export type Provided = OrganizerClient & {
	cache: QueryCache;
	desktop: DesktopGateway;
	api: OrganizerApi;
};
/** Gives the pages their organiser: called where the pages' language is given already. */
export const provideOrganizer = (organizer: Organizer): Provided => {
	const cache = organizer.cache ?? new QueryCache();
	const desktop = organizer.desktop ?? createDesktopGateway();
	const client: OrganizerClient = { ...organizer, i18n: useI18n(), cache, desktop };
	const api =
		organizer.api ??
		createOrganizerApi({
			read: <T>(path: string) =>
				cache.dedup(`${organizerScope(client)}|${path}`, () => read<T>(client, path)),
			post: async <T>(
				path: string,
				body: FormData,
				tags?: readonly string[] | ((answer: T) => readonly string[])
			) => {
				const response = await call(client, path, { method: 'POST', body });
				const answer: T = await response.json();
				if (response.ok) {
					const resolved = typeof tags === 'function' ? tags(answer) : (tags ?? []);
					notifyChanged(client, ...resolved);
				}
				return { ok: response.ok, answer };
			},
			request: (path, init) => call(client, path, init)
		});
	const provided = { ...client, cache, desktop, api };
	manageDeskDrafts(provided);
	provideBook(refereeBook(provided));
	return setContext(key, provided);
};
export const useOrganizer = () => getContext<Provided>(key);

const LOCAL_SERVER_HOST_ACTIONS = new Set(['add', 'rename']);
const pendingRosters = new WeakMap<OrganizerClient, string>();
const ROSTER_ACTIONS = new Set([
	'add_roster_referee',
	'referee',
	'unreferee',
	'update_referee',
	'import_referees'
]);

/** Local roster IDs belong to the host's offline competition or to the cloud.
 * Never allocate a second set on the LAN. Publish the authoritative roster
 * before invalidating the event so a signed-out host reads back its own edit. */
async function publishRoster(client: OrganizerClient, lan: LanConnection | null, path: string) {
	const response = client.account()
		? await routeRequest(client, path, {})
		: await local(path, {}, client.i18n);
	if (!response.ok) return;
	const { competition, events, organisers, referees }: CompetitionDetailData =
		await response.json();
	if (!lan) {
		// Event pages can take a pre-draw Vault snapshot before the overview
		// mounts again. Keep the roster current before committing the assignment.
		if (competition?.id && isTournamentRootPath(competition.id, path) && Array.isArray(referees))
			await client.desktop?.vault.syncMeta(competition.id, {
				competition,
				events,
				organisers,
				referees
			});
		return;
	}
	if (!Array.isArray(referees) || client.lan?.()?.token !== lan.token) return;
	// Leave competition details and pending offline event edits untouched.
	await client.desktop?.localServer.syncMeta(lan.competitionId, {
		competitionId: lan.competitionId,
		hostAccount: '',
		competition: null,
		events: [],
		organisers: [],
		referees
	});
	pendingRosters.delete(client);
}

function isTournamentRootPath(competitionId: string, path: string): boolean {
	return path === `/tournaments/${competitionId}` || path === `/competitions/${competitionId}`;
}

function isHostLogRoute(competitionId: string, path: string): boolean {
	return (
		path === `/tournaments/${competitionId}/log` || path === `/competitions/${competitionId}/log`
	);
}

function isHostOfflineGetRoute(competitionId: string, path: string): boolean {
	if (isTournamentRootPath(competitionId, path)) return true;
	for (const eventPrefix of [
		`/tournaments/${competitionId}/competitions/`,
		`/competitions/${competitionId}/events/`
	]) {
		if (path.startsWith(eventPrefix) && !path.slice(eventPrefix.length).includes('/')) return true;
	}
	return false;
}

function isHostOfflinePostRoute(competitionId: string, path: string, init?: RequestInit): boolean {
	const method = (init?.method ?? 'GET').toUpperCase();
	if (method !== 'POST' || !isTournamentRootPath(competitionId, path)) return false;
	if (!(init?.body instanceof FormData)) return false;
	const action = init.body.get('action');
	return typeof action === 'string' && LOCAL_SERVER_HOST_ACTIONS.has(action);
}

function lanTarget(
	organizer: OrganizerClient,
	path: string,
	init?: RequestInit
): LanConnection | null {
	const lan = organizer.lan?.() ?? null;
	if (!lan) return null;
	if (lan.mode === 'client') return lan;
	// While hosting a fency.local, always send the hosted competition's CRDT log through loopback
	// (startHostUplink bridges it to cloud). When signed out, also serve offline GET/add/rename
	// directly from loopback; when signed in, prefer cloud and fall back to loopback when offline.
	if (isHostLogRoute(lan.competitionId, path)) return lan;
	if (!organizer.account()) {
		const method = (init?.method ?? 'GET').toUpperCase();
		if (method === 'GET' && isHostOfflineGetRoute(lan.competitionId, path)) return lan;
		if (isHostOfflinePostRoute(lan.competitionId, path, init)) return lan;
	}
	return null;
}

function fetchLan(lan: LanConnection, path: string, init: RequestInit = {}) {
	return fetch(`${lan.base}/api${path}`, {
		...init,
		headers: { authorization: `Bearer ${lan.token}`, ...init.headers }
	});
}

/**
 * A request to fency.events' API (apps/fency/events/src/routes/api) as whoever is signed in,
 * to the active local fency.local when hosting/joined over LAN, or answered locally before sign-in.
 */
export async function call(
	organizer: OrganizerClient,
	path: string,
	init: RequestInit = {}
): Promise<Response> {
	const host = organizer.lan?.();
	if (
		host?.mode === 'host' &&
		pendingRosters.get(organizer) === host.token &&
		(init.method ?? 'GET') === 'GET' &&
		isHostOfflineGetRoute(host.competitionId, path)
	) {
		await publishRoster(organizer, host, '/tournaments/' + host.competitionId).catch(() => {});
	}
	const response = await routeRequest(organizer, path, init);
	if (
		response.ok &&
		host?.mode !== 'client' &&
		/^\/(?:tournaments|competitions)\/[^/]+$/.test(path) &&
		init.body instanceof FormData &&
		ROSTER_ACTIONS.has(String(init.body.get('action')))
	) {
		// A transport failure here must not cause a second POST. Event refresh
		// detects stale choices, and opening the local server resyncs metadata.
		const activeHost = host && isTournamentRootPath(host.competitionId, path) ? host : null;
		if (activeHost) pendingRosters.set(organizer, activeHost.token);
		if (activeHost || organizer.desktop?.available)
			await publishRoster(organizer, activeHost, path).catch(() => {});
	}
	return response;
}

function routeRequest(organizer: OrganizerClient, path: string, init: RequestInit) {
	const lan = lanTarget(organizer, path, init);
	if (lan) return fetchLan(lan, path, init);
	if (
		!organizer.account() &&
		(path.startsWith('/tournaments') ||
			path.startsWith('/competitions') ||
			path.startsWith('/venues'))
	)
		return local(path, init, organizer.i18n);
	const token = organizer.token();
	const request = (organizer.webRequest ?? fetch)(`${organizer.base}/api${path}`, {
		...init,
		headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers }
	});
	// If a signed-in host is offline when adding/renaming an event, queue it in local server.
	const activeLan = organizer.lan?.() ?? null;
	if (activeLan?.mode === 'host' && isHostOfflinePostRoute(activeLan.competitionId, path, init)) {
		return request.catch(() => fetchLan(activeLan, path, init));
	}
	return request;
}

/**
 * What the API says at `path`, kept on this laptop each time it's read, so a page opens with no
 * connection as it last was. Throws if it's never been read here and can't be now.
 */
export async function read<T>(organizer: OrganizerClient, path: string): Promise<T> {
	const lan = lanTarget(organizer, path);
	// What this device answers itself before anyone signs in is never kept as fency.events'.
	if (!lan && !organizer.account()) {
		const response = await call(organizer, path);
		if (!response.ok) throw new Error(`This device answered ${response.status}`);
		const answer: T = await response.json();
		return answer;
	}
	const scope = lan ? `lan:${lan.competitionId}` : (organizer.account()?.id ?? 'local');
	const kept = `fency-api:${scope}:${path}`;
	try {
		const response = await call(organizer, path);
		if (!response.ok) throw new Error(`fency.events answered ${response.status}`);
		const text = await response.text();
		try {
			localStorage.setItem(kept, text);
		} catch {
			// Full, or not allowed: Rust Vault still keeps a copy on desktop.
		}
		if (inApp()) void vaultCacheWrite(kept, text);
		const answer: T = JSON.parse(text);
		return answer;
	} catch (failure) {
		// When hosting while signed in and cloud is unreachable, fall back to live loopback
		// local server metadata (which includes offline-added events) before stale API cache.
		const activeLan = organizer.lan?.() ?? null;
		if (
			!lan &&
			activeLan?.mode === 'host' &&
			isHostOfflineGetRoute(activeLan.competitionId, path)
		) {
			try {
				const fallback = await fetchLan(activeLan, path);
				if (fallback.ok) {
					const answer: T = await fallback.json();
					return answer;
				}
			} catch {
				// Fall through to cached copy below.
			}
		}
		const legacyPath =
			path === '/tournaments'
				? '/competitions'
				: path.startsWith('/tournaments/')
					? path
							.replace(
								/^\/tournaments\/([^/]+)\/competitions\/([^/]+)/,
								'/competitions/$1/events/$2'
							)
							.replace(/^\/tournaments\//, '/competitions/')
					: null;
		const legacyKey = legacyPath ? `fency-api:${scope}:${legacyPath}` : null;
		const cacheKeys = legacyKey ? [kept, legacyKey] : [kept];
		let text: string | null = null;
		for (const cacheKey of cacheKeys) {
			try {
				text = localStorage.getItem(cacheKey);
			} catch {
				text = null;
			}
			if (text !== null) break;
		}
		if (text === null && inApp()) {
			text = (await vaultCacheRead(kept)) ?? (legacyKey ? await vaultCacheRead(legacyKey) : null);
		}
		if (text === null) throw failure;
		const stored: T = JSON.parse(text);
		return stored;
	}
}

/** Invalidates the organizer query cache (all tags if none given) and notifies CHANGED listeners. */
export function notifyChanged(organizer: OrganizerClient, ...tags: string[]) {
	if (tags.length) organizer.cache?.invalidate(...tags);
	else organizer.cache?.invalidateAll();
	if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));
}

/** Passes a competition's log to and fro (./laptop.ts), as its organiser. */
export const logOf = (organizer: OrganizerClient, competition: string) => (init: RequestInit) =>
	call(organizer, `/tournaments/${competition}/log`, init);

/** Active LAN devicePrefix for `competition`, if connected to or hosting a fency.local. */
export function devicePrefixOf(
	organizer: OrganizerClient,
	competition: string
): string | undefined {
	const lan = organizer.lan?.();
	return lan && lan.competitionId === competition ? lan.devicePrefix : undefined;
}

/** Active LAN SSE stream credentials for `competition`, if connected to or hosting a fency.local. */
export function localServerStreamOf(
	organizer: OrganizerClient,
	competition: string
): { base: string; token: string } | null {
	const lan = organizer.lan?.();
	return lan && lan.competitionId === competition ? { base: lan.base, token: lan.token } : null;
}

/** A competition as the organiser's pages show it (apps/fency/events' competitions table). */
export type Competition = {
	id: string;
	name: string;
	slug: string;
	starts: string;
	ends: string;
	venue: string;
	/** Linked saved venue id, if the competition is at one of the organiser's venues. */
	place?: string | null;
	/** Linked canonical club id, if hosted by a club. */
	club?: string | null;
	/** Its three letters (GBR), where it's said: the country its fencers come from first. */
	country: string | null;
	/** Optional canonical sporting jurisdiction ID (e.g. `gbr:eng:london`, `gbr:sco`, `usa:r3`). */
	jurisdiction?: string | null;
	published: boolean;
	test: boolean;
	scope?: import('@fency/rules/events').TournamentScope;
	/** Its venue's pistes, where the organiser has saved them. */
	pistes?: string[];
};

/** A saved venue as the organiser's pages show it (apps/fency/events' venues table). */
export type Venue = {
	id: string;
	name: string;
	country: string | null;
	jurisdiction?: string | null;
	slug: string | null;
	pistes: string[];
	screens: import('@fency/rules/pistes').VenueScreen[];
};

/** A Stripe Connect v2 payout account owned by an organiser. */
export type PayoutAccount = {
	id: string;
	name: string;
	country: string;
	currency: string;
	stripeAccount: string | null;
	stripeReady: boolean;
	created: string;
};

/** One organiser or referee row on a competition page. */
export type CompetitionPerson = {
	id: string;
	name: string;
	email: string;
	club?: string;
	division?: string;
	nation?: string;
	licence?: string;
	category?: string;
	weapons?: string;
	desk?: boolean;
	lost: boolean;
};

/** How far an event has got, as the laptops last sent it. */
export type CompetitionProgress = {
	entered: number;
	here: number;
	pools: { round: number; fenced: number; bouts: number } | null;
	ready: number | null;
	over: boolean;
	sparringBouts?: number;
};

/** Opens an address in the browser, from the fency.events app (its opener plugin). */
export const openOutside = (url: string) =>
	window.__TAURI__?.core.invoke('plugin:opener|open_url', { url });
