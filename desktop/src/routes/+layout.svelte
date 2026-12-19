<script lang="ts">
	// The fency.events app: the organiser's pages (@fency/organizer), plus its embedded fency.local
	// for zero-internet multi-device venue sync. When served directly from a Host laptop's local
	// server to a secondary browser, phone, or venue TV, this same SPA runs in LAN client mode.
	import '@fency/design/fency.css';
	import '@fency/design/controls.css';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { directionOf, localeOf, regionalLocaleOf } from '@fency/i18n/i18n';
	import { provideOrganizerI18n } from '@fency/organizer/i18n';
	import {
		call,
		inApp,
		notifyChanged,
		openOutside,
		provideOrganizer,
		type Account,
		type LanConnection
	} from '@fency/organizer/organizer';
	import {
		localServerStatus,
		localServerStop,
		isLanOrigin,
		LAN_CHANGED,
		onLocalServerChanged,
		readLanSession,
		startHostUplink,
		syncHostPermissionsFromVault,
		writeLanSession,
		type LocalServerStatus,
		type LanClientSession,
		type UplinkState
	} from '@fency/organizer/lan';
	import { vaultCacheClearPrefix } from '@fency/organizer/vault';
	import Shell from '@fency/organizer/Shell.svelte';
	import SignIn from '@fency/organizer/SignIn.svelte';

	let { children } = $props();
	const app = inApp();
	const servedFromLocalServer = isLanOrigin();
	const cloudBase = import.meta.env.VITE_FENCY ?? 'https://fency.events';

	const kept = (key: string) => {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	};
	const keep = (key: string, value: string | null) => {
		try {
			if (value === null) localStorage.removeItem(key);
			else localStorage.setItem(key, value);
		} catch {
			// Not kept: signed in until the app closes.
		}
	};

	const keptJson = <T>(key: string): T | null => {
		const raw = kept(key);
		if (!raw) return null;
		try {
			return JSON.parse(raw) as T;
		} catch {
			keep(key, null);
			return null;
		}
	};

	let token = $state(kept('fency-token'));
	let signing = $state(false);
	let account = $state<Account | null>(keptJson<Account>('fency-account'));
	let paidEntries = $state(false);
	let localServer = $state<LocalServerStatus | null>(null);
	let lanClient = $state<LanClientSession | null>(readLanSession());
	let uplink = $state<UplinkState | null>(null);

	// Standalone routes (StripView display window, referee/captain views, or browser LAN /join)
	// render without the organizer Shell and must never invoke host-only IPCs.
	const standaloneRoute = $derived(
		page.url.pathname.startsWith('/referee/') ||
			page.url.pathname.startsWith('/captain/') ||
			page.url.pathname.startsWith('/pistes/') ||
			page.url.pathname.startsWith('/opp3') ||
			(servedFromLocalServer && page.url.pathname.startsWith('/join'))
	);
	// Inside the desktop app, /join overlays the mounted Shell so scoring-machine listeners stay alive.
	const joinOverlay = $derived(
		app && !servedFromLocalServer && page.url.pathname.startsWith('/join')
	);

	const activeLan = $derived.by((): LanConnection | null => {
		if (
			localServer?.running &&
			localServer.competitionId &&
			localServer.hostToken &&
			localServer.hostDevicePrefix
		) {
			return {
				mode: 'host',
				base: `http://127.0.0.1:${localServer.port}`,
				token: localServer.hostToken,
				competitionId: localServer.competitionId,
				devicePrefix: localServer.hostDevicePrefix
			};
		}
		if (lanClient && lanClient.role === 'organizer') {
			return {
				mode: 'client',
				base: lanClient.base,
				token: lanClient.token,
				competitionId: lanClient.competitionId,
				devicePrefix: lanClient.devicePrefix
			};
		}
		return null;
	});

	async function refreshLocalServer() {
		if (!app || standaloneRoute) return;
		localServer = await localServerStatus().catch(() => null);
	}

	function leaveLan() {
		writeLanSession(null);
		lanClient = null;
		void goto(servedFromLocalServer ? '/join' : '/tournaments');
	}

	function onLanChanged() {
		lanClient = readLanSession();
	}

	$effect(() => {
		if (standaloneRoute) return;
		let unlisten: (() => void) | undefined;
		if (app) {
			void refreshLocalServer();
			unlisten = onLocalServerChanged(
				(kind) => {
					if (
						kind === 'started' ||
						kind === 'stopped' ||
						kind === 'auto-resumed' ||
						kind === 'renamed' ||
						!localServer?.running
					) {
						void refreshLocalServer();
					}
				},
				() => void refreshLocalServer()
			);
		}
		window.addEventListener(LAN_CHANGED, onLanChanged);
		return () => {
			unlisten?.();
			window.removeEventListener(LAN_CHANGED, onLanChanged);
		};
	});

	// Keep fency.local referee + captain ACLs fresh on every log/meta change regardless of which
	// route the host laptop currently has open (covers backup DT draws, referee DE progression,
	// and crash auto-resume).
	$effect(() => {
		if (
			standaloneRoute ||
			!app ||
			!localServer?.running ||
			!localServer.competitionId ||
			!localServer.hostToken
		) {
			return;
		}
		const compId = localServer.competitionId;
		const port = localServer.port;
		const hostToken = localServer.hostToken;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const schedule = () => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => {
				timer = undefined;
				void syncHostPermissionsFromVault(compId, port, hostToken);
			}, 250);
		};
		void syncHostPermissionsFromVault(compId, port, hostToken);
		const stop = onLocalServerChanged((kind) => {
			if (kind === 'log' || kind === 'meta' || kind === 'renamed') schedule();
		});
		return () => {
			if (timer) clearTimeout(timer);
			stop();
		};
	});

	// While hosting a fency.local and signed in, run the background local server <-> fency.events cloud bridge.
	$effect(() => {
		if (
			standaloneRoute ||
			!app ||
			!localServer?.running ||
			!localServer.competitionId ||
			!localServer.hostToken ||
			!account?.id ||
			!token
		) {
			uplink = null;
			return;
		}
		return startHostUplink({
			competitionId: localServer.competitionId,
			hostAccount: account.id,
			hubPort: localServer.port,
			hubToken: localServer.hostToken,
			cloudBase,
			cloudToken: token,
			onState: (next) => {
				uplink = next;
			}
		});
	});

	// When a plain LAN browser opens fency.local root without a session yet, send them to /join.
	$effect(() => {
		if (!servedFromLocalServer || standaloneRoute) return;
		if (!lanClient) {
			void goto('/join');
		} else if (lanClient.role === 'desk' || lanClient.role === 'referee') {
			void goto(`/referee/${lanClient.competitionId}`);
		} else if (lanClient.role === 'display') {
			void goto(`/pistes/${lanClient.competitionId}?kiosk=1`);
		}
	});

	const runtimeLocale = localeOf(navigator.language.slice(0, 2));
	const runtimeRegionalLocale = regionalLocaleOf(runtimeLocale, navigator.language);
	provideOrganizerI18n(
		() => runtimeLocale,
		() => runtimeRegionalLocale
	);
	$effect(() => {
		document.documentElement.lang = runtimeRegionalLocale;
		document.documentElement.dir = directionOf(runtimeLocale);
	});
	const organizer = provideOrganizer({
		base: servedFromLocalServer ? '' : cloudBase,
		token: () => token,
		account: () => account,
		goto: (href) => goto(href),
		path: () => page.url.pathname,
		signIn: () => (signing = true),
		paidEntries: () => paidEntries,
		lan: () => activeLan,
		uplink: () => uplink,
		refreshLocalServer,
		leaveLan
	});

	$effect(() => {
		if (standaloneRoute || servedFromLocalServer || !account || !token) {
			paidEntries = false;
			return;
		}
		void call(organizer, '/me')
			.then((res) => (res.ok ? (res.json() as Promise<{ paidEntries?: boolean }>) : null))
			.then((me) => {
				if (me) paidEntries = Boolean(me.paidEntries);
			})
			.catch(() => {});
	});

	function signedIn(given: string, who: Account) {
		[token, account] = [given, who];
		keep('fency-token', given);
		keep('fency-account', JSON.stringify(who));
		signing = false;
		if (
			!page.url.pathname.startsWith('/tournaments/') &&
			!page.url.pathname.startsWith('/competitions/')
		) {
			void goto('/tournaments');
		}
	}
	async function signOut() {
		const prevAccountId = account?.id ?? '';
		await call(organizer, '/sign-out', { method: 'POST' }).catch(() => {});
		if (app && localServer?.running) {
			await localServerStop().catch(() => {});
			await refreshLocalServer();
		}
		[token, account, paidEntries, uplink] = [null, null, false, null];
		keep('fency-token', null);
		keep('fency-account', null);
		if (prevAccountId) {
			const prefix = `fency-api:${prevAccountId}:`;
			try {
				for (const key of Object.keys(localStorage)) {
					if (key.startsWith(prefix)) localStorage.removeItem(key);
				}
			} catch {
				// Ignore storage cleanup errors.
			}
			if (app) {
				await vaultCacheClearPrefix(prefix).catch(() => {});
			}
		}
		await goto('/tournaments');
		keep('fency-machines-competition', null);
		keep('fency-cyrano-competition', null);
		notifyChanged(organizer);
	}

	// A link off the app (the live results, a referee's page) opens in the browser.
	function outward(event: MouseEvent) {
		if (!app) return;
		const link = event.target instanceof Element ? event.target.closest('a') : null;
		if (!link || new URL(link.href).origin === location.origin) return;
		event.preventDefault();
		void openOutside(link.href);
	}
</script>

<svelte:document onclick={outward} />

{#if standaloneRoute}
	{@render children()}
{:else}
	<div inert={signing || joinOverlay || undefined}>
		<Shell signOut={!servedFromLocalServer && token && account ? signOut : undefined}>
			{#if !joinOverlay}
				{@render children()}
			{/if}
		</Shell>
	</div>
	{#if joinOverlay}
		<div class="join-overlay" role="dialog" aria-modal="true">
			{@render children()}
		</div>
	{/if}
	{#if signing}
		<div class="signin-overlay" role="dialog" aria-modal="true">
			<SignIn {signedIn} back={() => (signing = false)} />
		</div>
	{/if}
{/if}

<style>
	/* A window, not a page: it doesn't bounce past its edges. */
	:global(html) {
		overscroll-behavior: none;
	}
	.join-overlay {
		position: fixed;
		inset: 0;
		z-index: 65;
		background: var(--paper);
		overflow-y: auto;
	}
	.signin-overlay {
		position: fixed;
		inset: 0;
		z-index: 70;
		background: var(--paper);
		overflow-y: auto;
	}
</style>
