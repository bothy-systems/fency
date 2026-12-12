<script lang="ts">
	// StripView (single piste) and multi-piste venue scoreboard display. Works both offline inside
	// the desktop app (from live Cyrano UDP or OpenPiste MQTT packets) and on any TV/browser via /live/<slug>/pistes.
	import { QrCode, acquireWakeLock } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { selectPistes, type LivePiste } from '@fency/piste/live';
	import PisteStrip from './PisteStrip.svelte';

	const PAGE_SIZE = 8;

	let {
		title = '',
		pistes,
		selected = [],
		mirror = false,
		kiosk = false,
		embedded = false,
		liveUrl = '',
		onselect,
		onmirror,
		backLabel,
		onback
	}: {
		title?: string;
		pistes: LivePiste[];
		/** Specific piste names to display; empty means all active pistes. */
		selected?: string[];
		mirror?: boolean;
		kiosk?: boolean;
		embedded?: boolean;
		liveUrl?: string;
		onselect?: (next: string[]) => void;
		onmirror?: (next: boolean) => void;
		backLabel?: string;
		onback?: () => void;
	} = $props();

	let chosenOverride = $state<string[]>();
	let mirroredOverride = $state<boolean>();
	let fullscreen = $state(false);
	let barRevealed = $state(false);
	let pageIndex = $state(0);
	let paused = $state(
		typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
	);
	let clock = $state('');
	let board: HTMLElement | undefined;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;

	const chosen = $derived(chosenOverride ?? selected);
	const mirrored = $derived(mirroredOverride ?? mirror);

	$effect(() => {
		void selected;
		chosenOverride = undefined;
		pageIndex = 0;
	});
	$effect(() => {
		void mirror;
		mirroredOverride = undefined;
	});

	$effect(() => acquireWakeLock());

	function formatClock() {
		const now = new Date();
		return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
	}

	$effect(() => {
		clock = formatClock();
		const timer = setInterval(() => {
			clock = formatClock();
		}, 15_000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		return () => {
			if (hideTimer) clearTimeout(hideTimer);
		};
	});

	const visible = $derived(selectPistes(pistes, chosen));
	const totalPages = $derived(Math.max(1, Math.ceil(visible.length / PAGE_SIZE)));
	const currentPage = $derived(Math.min(pageIndex, totalPages - 1));
	const shown = $derived(
		totalPages > 1 ? visible.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE) : visible
	);
	const single = $derived(shown.length === 1);
	const layout = $derived(
		shown.length <= 1
			? '1'
			: shown.length === 2
				? '2'
				: shown.length <= 4
					? '4'
					: shown.length <= 6
						? '6'
						: '8'
	);

	let pageProgress = $state(0);

	$effect(() => {
		const pages = totalPages;
		const activePage = currentPage;
		void activePage;
		if (pages <= 1) {
			pageProgress = 0;
			return;
		}
		const duration = 15_000;
		let elapsed = 0;
		let last = performance.now();
		let raf = 0;
		pageProgress = 0;

		const step = (now: number) => {
			const dt = Math.min(200, Math.max(0, now - last));
			last = now;
			if (!paused && document.visibilityState === 'visible') {
				elapsed += dt;
				pageProgress = Math.min(1, elapsed / duration);
				if (elapsed >= duration) {
					pageIndex = (activePage + 1) % pages;
					return;
				}
			}
			raf = requestAnimationFrame(step);
		};

		raf = requestAnimationFrame(step);
		return () => cancelAnimationFrame(raf);
	});

	function revealBar() {
		barRevealed = true;
		if (hideTimer) clearTimeout(hideTimer);
		hideTimer = setTimeout(() => {
			barRevealed = false;
		}, 5000);
	}

	function togglePiste(name: string) {
		const has = chosen.some((one) => one.toLowerCase() === name.toLowerCase());
		const next = has
			? chosen.filter((one) => one.toLowerCase() !== name.toLowerCase())
			: [...chosen, name];
		chosenOverride = next;
		pageIndex = 0;
		onselect?.(next);
	}

	function selectAll() {
		chosenOverride = [];
		pageIndex = 0;
		onselect?.([]);
	}

	function toggleMirror() {
		const next = !mirrored;
		mirroredOverride = next;
		onmirror?.(next);
	}

	async function toggleFullscreen() {
		if (!board) return;
		if (document.fullscreenElement) {
			await document.exitFullscreen().catch(() => {});
		} else {
			await board.requestFullscreen().catch(() => {});
		}
	}
</script>

<svelte:document onfullscreenchange={() => (fullscreen = !!document.fullscreenElement)} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="board"
	class:kiosk={kiosk || (fullscreen && !backLabel)}
	bind:this={board}
	onpointerdown={revealBar}
	onpointermove={revealBar}
>
	<header class="bar" class:revealed={barRevealed}>
		<div class="bar-left">
			{#if onback}
				<button type="button" class="chip" onclick={onback}
					>{backLabel ?? t('strip_view_back')}</button
				>
			{/if}
			{#if title}
				<h1>{title}</h1>
			{:else}
				<h1 class="sr-only">{t('live_pistes_title')}</h1>
			{/if}
		</div>
		<div class="picks" role="group" aria-label={t('live_pistes_title')}>
			<button
				type="button"
				class="chip"
				class:active={!chosen.length}
				aria-pressed={!chosen.length}
				onclick={selectAll}
			>
				{t('strip_view_all_pistes')}
			</button>
			{#each pistes as item (item.piste)}
				{@const picked = chosen.some((one) => one.toLowerCase() === item.piste.toLowerCase())}
				<button
					type="button"
					class="chip"
					class:active={picked}
					aria-pressed={picked}
					onclick={() => togglePiste(item.piste)}
				>
					{t('piste_value1_53dc37', { value1: item.piste })}
				</button>
			{/each}
		</div>
		<div class="bar-right">
			{#if totalPages > 1}
				<button
					type="button"
					class="chip"
					onclick={() => (pageIndex = (currentPage - 1 + totalPages) % totalPages)}
				>
					{t('screen_prev')}
				</button>
				<button type="button" class="chip" class:active={paused} onclick={() => (paused = !paused)}>
					{paused ? t('screen_resume') : t('screen_pause')} · {currentPage + 1}/{totalPages}
				</button>
				<button
					type="button"
					class="chip"
					onclick={() => (pageIndex = (currentPage + 1) % totalPages)}
				>
					{t('screen_next')}
				</button>
			{/if}
			<button
				type="button"
				class="chip"
				class:active={mirrored}
				aria-pressed={mirrored}
				onclick={toggleMirror}
			>
				{t('strip_view_mirror')}
			</button>
			<button type="button" class="chip" class:active={fullscreen} onclick={toggleFullscreen}>
				{fullscreen ? t('strip_view_exit_fullscreen') : t('strip_view_fullscreen')}
			</button>
		</div>
	</header>

	{#if shown.length}
		<svelte:element this={embedded ? 'div' : 'main'} class="grid" data-layout={layout}>
			{#each shown as item (item.piste)}
				<PisteStrip {item} {mirrored} {single} />
			{/each}
		</svelte:element>
		{#if totalPages > 1}
			<div class="pips" aria-hidden="true">
				{#each { length: totalPages }, index (index)}
					<span class="pip">
						<span
							class="pip-fill"
							style:transform={`scaleX(${index < currentPage ? 1 : index === currentPage ? pageProgress : 0})`}
						></span>
					</span>
				{/each}
			</div>
		{/if}
	{:else}
		<svelte:element this={embedded ? 'div' : 'main'} class="empty-main">
			<div class="standby">
				{#if title}<p class="standby-title">{title}</p>{/if}
				{#if clock}<p class="standby-clock">{clock}</p>{/if}
				<p class="empty">{t('strip_view_none')}</p>
				<p class="standby-hint">{t('strip_view_standby_hint')}</p>
				{#if liveUrl}
					<div class="standby-qr">
						<QrCode value={liveUrl} label={t('screen_scan_live')} decorative size={140} />
						<span>{t('screen_scan_live')}</span>
					</div>
				{/if}
			</div>
		</svelte:element>
	{/if}
</div>

<style>
	.board {
		--bg: var(--tv-bg);
		--card: var(--tv-surface);
		--card-border: var(--tv-border);
		--fg: var(--tv-fg);
		--muted: var(--tv-muted);
		--red: var(--tv-red);
		--green: var(--tv-green);
		--gold: var(--tv-gold);
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		height: 100dvh;
		min-height: 100dvh;
		overflow: hidden;
		padding: var(--space-2);
		gap: var(--space-2);
		background: var(--bg);
		color: var(--fg);
		font-variant-numeric: tabular-nums;
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-1) var(--space-2);
		background: var(--tv-bar-bg);
		border: 1px solid var(--card-border);
		border-radius: var(--radius);
		flex-shrink: 0;
	}
	.kiosk .bar {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 10;
		max-height: 45dvh;
		overflow-y: auto;
		border-radius: 0;
		opacity: 0;
		transition: opacity 0.2s ease;
	}
	.kiosk .bar:hover,
	.kiosk .bar:focus-within,
	.kiosk .bar.revealed {
		opacity: 1;
	}
	.bar-left,
	.bar-right,
	.picks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
	}
	.bar h1 {
		margin: 0;
		font-size: var(--text);
		color: var(--fg);
	}
	.chip {
		min-height: 2rem;
		padding: 0.35rem 0.7rem;
		border: 1px solid #708299;
		border-radius: var(--radius);
		background: transparent;
		color: var(--fg);
		font: inherit;
		font-size: var(--text-sm);
		white-space: nowrap;
		flex-shrink: 0;
		cursor: pointer;
	}
	.chip:hover {
		color: var(--fg);
		border-color: var(--fg);
	}
	.chip.active {
		background: var(--fg);
		color: var(--bg);
		border-color: var(--fg);
		font-weight: 700;
	}
	@media (max-width: 40rem) {
		.picks {
			flex-wrap: nowrap;
			overflow-x: auto;
			max-width: 100%;
			padding-bottom: 2px;
		}
		.chip {
			min-height: var(--target);
		}
	}
	@media (forced-colors: active) {
		.chip.active {
			border: 2px solid Highlight;
		}
	}
	.grid {
		flex: 1;
		min-height: 0;
		display: grid;
		gap: var(--space-2);
		align-content: stretch;
	}
	.grid[data-layout='1'] {
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
	}
	.grid[data-layout='2'] {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-template-rows: minmax(0, 1fr);
	}
	.grid[data-layout='4'] {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-template-rows: repeat(2, minmax(0, 1fr));
	}
	.grid[data-layout='6'] {
		grid-template-columns: repeat(3, minmax(0, 1fr));
		grid-template-rows: repeat(2, minmax(0, 1fr));
	}
	.grid[data-layout='8'] {
		grid-template-columns: repeat(4, minmax(0, 1fr));
		grid-template-rows: repeat(2, minmax(0, 1fr));
	}
	.pips {
		display: flex;
		gap: clamp(0.3rem, 0.5vw, 0.55rem);
		flex-shrink: 0;
	}
	.pip {
		position: relative;
		flex: 1;
		height: clamp(0.28rem, 0.5vh, 0.45rem);
		border-radius: 999px;
		background: #526580;
		overflow: hidden;
	}
	.pip-fill {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: inherit;
		background: var(--fg);
		transform-origin: left center;
		will-change: transform;
	}
	@media (max-width: 60rem) {
		.grid[data-layout='6'] {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			grid-template-rows: repeat(3, minmax(0, 1fr));
		}
		.grid[data-layout='8'] {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			grid-template-rows: repeat(4, minmax(0, 1fr));
		}
	}
	@media (max-width: 38rem) {
		.board {
			height: auto;
			overflow: visible;
		}
		.grid[data-layout='2'],
		.grid[data-layout='4'],
		.grid[data-layout='6'],
		.grid[data-layout='8'] {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: none;
			grid-auto-rows: auto;
		}
	}
	.board :focus-visible {
		outline: 3px solid var(--fg);
		outline-offset: 2px;
	}
	.empty-main {
		flex: 1;
		display: grid;
		place-items: center;
		padding: var(--space-4);
	}
	.standby {
		display: grid;
		justify-items: center;
		gap: var(--space-2);
		text-align: center;
		max-width: 38rem;
	}
	.standby-title {
		margin: 0;
		font-size: clamp(1.2rem, 2.2vw, 1.9rem);
		font-weight: 700;
		color: var(--muted);
	}
	.standby-clock {
		margin: 0;
		font-size: clamp(3rem, 8vw, 6.5rem);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.03em;
	}
	.empty {
		margin: 0;
		font-size: clamp(1.1rem, 1.8vw, 1.5rem);
		font-weight: 700;
		color: var(--fg);
	}
	.standby-hint {
		margin: 0;
		font-size: var(--text);
		color: var(--muted);
	}
	.standby-qr {
		display: grid;
		justify-items: center;
		gap: 0.5rem;
		margin-top: var(--space-2);
		padding: 0.75rem;
		border-radius: var(--radius);
		background: #fff;
		color: #111;
		font-size: var(--text-sm);
		font-weight: 700;
	}
</style>
