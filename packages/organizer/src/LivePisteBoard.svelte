<script lang="ts">
	// Shared StripView / multi-piste venue display wrapper used by /live/[competition]/pistes,
	// permanent venue TV URLs (/live/venue/[slug]/pistes), offline fency.local TVs (/pistes/[id]),
	// and the desktop app's external StripView display window.
	// Supports instant SSE push (streamUrl) with automatic 1s HTTP polling fallback (feedUrl).
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import BroadcastOverlay from './BroadcastOverlay.svelte';
	import PisteBoard from './PisteBoard.svelte';
	import { selectPistes, type LivePiste } from '@fency/piste/live';

	let {
		initialTitle,
		initialPistes,
		initialSelected,
		initialMirror,
		kiosk,
		overlay = false,
		overlayPosition = 'bottom',
		feedUrl,
		streamUrl = '',
		liveUrl = '',
		onurlchange,
		onback
	}: {
		initialTitle: string;
		initialPistes: LivePiste[];
		initialSelected: string[];
		initialMirror: boolean;
		kiosk: boolean;
		overlay?: boolean;
		overlayPosition?: 'bottom' | 'top';
		feedUrl: string;
		streamUrl?: string;
		liveUrl?: string;
		onurlchange?: (selected: string[], mirror: boolean) => void;
		onback?: () => void;
	} = $props();

	let polledTitle = $state<string>();
	let polledPistes = $state<LivePiste[]>();
	let pickedSelected = $state<string[]>();
	let pickedMirror = $state<boolean>();
	let disconnected = $state(false);

	const title = $derived(polledTitle ?? initialTitle);
	const pistes = $derived(polledPistes ?? initialPistes);
	const selected = $derived(pickedSelected ?? initialSelected);
	const mirror = $derived(pickedMirror ?? initialMirror);
	const overlayPiste = $derived(selectPistes(pistes, selected)[0] ?? pistes[0] ?? null);

	$effect(() => {
		void feedUrl;
		void streamUrl;
		polledTitle = undefined;
		polledPistes = undefined;
		disconnected = false;
	});

	$effect(() => {
		void initialSelected;
		pickedSelected = undefined;
	});

	$effect(() => {
		void initialMirror;
		pickedMirror = undefined;
	});

	$effect(() => {
		const endpoint = feedUrl;
		const sse = streamUrl;
		if (!endpoint && !sse) return;
		let active = true;
		let sseLive = false;
		let failures = 0;
		let source: EventSource | null = null;

		const apply = (body: { title?: string; pistes?: LivePiste[] }) => {
			if (!active) return;
			failures = 0;
			disconnected = false;
			if (typeof body.title === 'string') polledTitle = body.title;
			if (Array.isArray(body.pistes)) polledPistes = body.pistes;
		};

		const markFailure = () => {
			if (!active) return;
			failures += 1;
			if (failures >= 5) disconnected = true;
		};

		const refresh = async () => {
			if (!active || document.visibilityState === 'hidden') return;
			if (sseLive) return;
			try {
				const response = await fetch(endpoint, { cache: 'no-store' });
				if (!active) return;
				if (!response.ok) {
					markFailure();
					return;
				}
				const body: { title?: string; pistes?: LivePiste[] } = await response.json();
				apply(body);
			} catch {
				// Transient network hiccup: keep last shown state and surface indicator after 5s.
				markFailure();
			}
		};

		if (sse && typeof EventSource !== 'undefined') {
			source = new EventSource(sse);
			source.addEventListener('pistes', (event) => {
				sseLive = true;
				if (!(event instanceof MessageEvent) || typeof event.data !== 'string') return;
				try {
					const payload: { title?: string; pistes?: LivePiste[] } = JSON.parse(event.data);
					apply(payload);
				} catch {
					// Ignore malformed SSE payload.
				}
			});
			source.addEventListener('error', () => {
				sseLive = false;
				markFailure();
			});
		}

		void refresh();
		const timer = setInterval(() => void refresh(), 1000);
		return () => {
			active = false;
			source?.close();
			clearInterval(timer);
		};
	});
</script>

<svelte:head>
	<title>{t('live_pistes_title')} · {title}</title>
</svelte:head>

{#if overlay}
	<BroadcastOverlay item={overlayPiste} {title} mirrored={mirror} position={overlayPosition} />
{:else}
	<PisteBoard
		{title}
		{pistes}
		{selected}
		{mirror}
		{kiosk}
		{liveUrl}
		{onback}
		onselect={(next) => {
			pickedSelected = next;
			onurlchange?.(next, mirror);
		}}
		onmirror={(next) => {
			pickedMirror = next;
			onurlchange?.(selected, next);
		}}
	/>
{/if}

{#if disconnected && !overlay}
	<div class="reconnecting" role="status" aria-live="polite">
		<span class="dot" aria-hidden="true"></span>
		{t('local_server_tv_reconnecting')}
	</div>
{/if}

<style>
	.reconnecting {
		position: fixed;
		right: max(0.75rem, env(safe-area-inset-right));
		bottom: max(0.75rem, env(safe-area-inset-bottom));
		max-width: calc(100vw - 1.5rem);
		z-index: 20;
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.35rem 0.7rem;
		border-radius: 999px;
		background: var(--tv-overlay);
		border: 1px solid var(--tv-warn-border);
		color: var(--tv-warn-fg);
		font-size: 0.8rem;
		font-weight: 600;
		letter-spacing: 0.02em;
	}
	.dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--tv-warn-dot);
	}
</style>
