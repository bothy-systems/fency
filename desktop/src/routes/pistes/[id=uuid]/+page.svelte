<script lang="ts">
	// Offline fency.local TV / StripView display route served to venue screens over LAN,
	// joined secondary desktop display clients, and the Host desktop's external display window.
	// Uses instant SSE push from the Host's Cyrano + log feed with 1s HTTP polling fallback,
	// or direct Tauri events when opened as a multi-window StripView without Local Server.
	import type { ComponentProps } from 'svelte';
	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { useI18n } from '@fency/organizer/i18n';
	import LivePisteBoard from '@fency/organizer/LivePisteBoard.svelte';
	import {
		isAllowedLanBaseUrl,
		isLanOrigin,
		LAN_CHANGED,
		readLanSession,
		writeLanSession,
		type LanClientSession
	} from '@fency/organizer/lan';
	import { inApp } from '@fency/organizer/organizer';
	import { onStripViewEvent, stripviewGetPistes } from '@fency/organizer/vault';

	type LivePiste = ComponentProps<typeof LivePisteBoard>['initialPistes'][number];

	const { t } = useI18n();
	const app = inApp();
	const isMac =
		typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
	const competitionId = $derived(page.params.id ?? '');
	const selected = $derived.by(() => {
		const raw = page.url.searchParams.get('pistes') ?? page.url.searchParams.get('piste') ?? '';
		return raw
			.split(',')
			.map((p) => p.trim())
			.filter(Boolean);
	});
	const mirror = $derived(page.url.searchParams.has('mirror'));
	const kiosk = $derived(page.url.searchParams.has('kiosk'));
	const forceDirect = $derived(app && page.url.searchParams.has('direct'));
	const queryBase = $derived.by(() => {
		if (forceDirect) return '';
		const raw = page.url.searchParams.get('base') ?? '';
		return raw && isAllowedLanBaseUrl(raw) ? raw.replace(/\/+$/, '') : '';
	});
	let session = $state<LanClientSession | null>(readLanSession());
	const syncSession = () => {
		session = readLanSession();
	};
	$effect(() => {
		window.addEventListener(LAN_CHANGED, syncSession);
		return () => window.removeEventListener(LAN_CHANGED, syncSession);
	});
	const matchedSession = $derived(
		!forceDirect && session && session.competitionId === competitionId ? session : null
	);
	const base = $derived(
		forceDirect
			? ''
			: queryBase
				? queryBase
				: isLanOrigin()
					? ''
					: matchedSession?.base && isAllowedLanBaseUrl(matchedSession.base)
						? matchedSession.base.replace(/\/+$/, '')
						: ''
	);
	const directDesktop = $derived(forceDirect || (app && !base));
	const desktopDisplayClient = $derived(
		app && !directDesktop && matchedSession?.role === 'display'
	);
	const token = $derived(
		forceDirect ? '' : (page.url.searchParams.get('token') ?? matchedSession?.token ?? '')
	);
	const tokenQuery = $derived(token ? `?token=${encodeURIComponent(token)}` : '');

	let directTitle = $state('');
	let directPistes = $state<LivePiste[]>([]);

	$effect(() => {
		const compId = competitionId;
		directTitle = '';
		directPistes = [];
		if (!directDesktop || !compId) return;
		let cancelled = false;
		void stripviewGetPistes(compId).then((snapshot) => {
			if (cancelled || !snapshot || snapshot.competitionId !== compId) return;
			directTitle = snapshot.title;
			directPistes = snapshot.pistes as LivePiste[];
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() =>
		onStripViewEvent({
			onPistes: (payload) => {
				if (!directDesktop || payload.competitionId !== competitionId) return;
				if (typeof payload.title === 'string') directTitle = payload.title;
				if (Array.isArray(payload.pistes)) directPistes = payload.pistes as LivePiste[];
			},
			onNavigate: (url) => {
				if (
					(url.startsWith('/pistes/') || url === '/opp3' || url.startsWith('/opp3?')) &&
					!url.includes('..')
				) {
					void goto(url);
				}
			}
		})
	);

	function updateQuery(nextSelected: string[], nextMirror: boolean) {
		const url = new URL(page.url.href);
		url.searchParams.delete('piste');
		if (nextSelected.length) url.searchParams.set('pistes', nextSelected.join(','));
		else url.searchParams.delete('pistes');
		if (nextMirror) url.searchParams.set('mirror', '');
		else url.searchParams.delete('mirror');
		replaceState(url, page.state);
	}

	function leaveDisplay() {
		writeLanSession(null);
		void goto('/join');
	}
</script>

{#if desktopDisplayClient && isMac}
	<div class="mac-drag" data-tauri-drag-region></div>
{/if}
<LivePisteBoard
	initialTitle={directTitle || t('live_pistes_title')}
	initialPistes={directPistes}
	initialSelected={selected}
	initialMirror={mirror}
	kiosk={desktopDisplayClient ? false : kiosk}
	feedUrl={directDesktop ? '' : `${base}/api/lan/competitions/${competitionId}/pistes${tokenQuery}`}
	streamUrl={directDesktop
		? ''
		: `${base}/api/lan/competitions/${competitionId}/pistes/stream${tokenQuery}`}
	onurlchange={updateQuery}
	onback={desktopDisplayClient ? leaveDisplay : undefined}
/>

<style>
	.mac-drag {
		position: fixed;
		inset: 0 0 auto;
		height: 1.5rem;
		z-index: 30;
	}
</style>
