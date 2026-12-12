<script lang="ts">
	// Unified big-screen / projector shell for venue displays (?screen on live events, competitions,
	// and piste schedules). Provides dark/light broadcast theme, scannable QR code, live wall clock,
	// live countdown progress bar, slow auto-scroll for overflowing lists/tableaus, hover/tap-to-reveal
	// toolbar (Fullscreen, Theme, Prev/Pause/Next, Exit), and Screen Wake Lock.
	import type { Snippet } from 'svelte';
	import QrCode from './QrCode.svelte';
	import { acquireWakeLock } from './print.ts';

	const TOP_DWELL_MS = 3_000;
	const BOTTOM_DWELL_MS = 3_500;
	const USER_SCROLL_COOLDOWN_MS = 4_000;

	let {
		eyebrow = '',
		title,
		meta = '',
		qrUrl = '',
		qrCaption = '',
		exitHref = '',
		prevHref = '',
		nextHref = '',
		onprev,
		onnext,
		slideNumber = 0,
		slideCount = 0,
		slideKey,
		advanceMs = 15_000,
		onadvance,
		autoScroll = true,
		paused = false,
		onpause,
		initialTheme = 'dark',
		ontheme,
		labels,
		children
	}: {
		eyebrow?: string;
		title: string;
		meta?: string;
		qrUrl?: string;
		qrCaption?: string;
		exitHref?: string;
		prevHref?: string;
		nextHref?: string;
		onprev?: () => void;
		onnext?: () => void;
		slideNumber?: number;
		slideCount?: number;
		slideKey?: string | number;
		/** Minimum duration per slide before advancing (extended automatically while auto-scrolling). */
		advanceMs?: number;
		/** Called when the current slide completes its dwell/scroll cycle. */
		onadvance?: () => void;
		/** Slowly scroll overflowing vertical content so long lists and tableaus never get cut off. */
		autoScroll?: boolean;
		paused?: boolean;
		onpause?: () => void;
		initialTheme?: 'dark' | 'light';
		ontheme?: (theme: 'dark' | 'light') => void;
		labels: {
			dark: string;
			light: string;
			fullscreen: string;
			exitFullscreen: string;
			exit: string;
			pause?: string;
			resume?: string;
			prev?: string;
			next?: string;
			scan?: string;
		};
		children: Snippet;
	} = $props();

	let themeOverride = $state<'dark' | 'light'>();
	const theme = $derived(themeOverride ?? initialTheme);
	let fullscreen = $state(false);
	let controlsRevealed = $state(false);
	let clock = $state('');
	let progress = $state(0);
	let overflowing = $state(false);
	let root: HTMLElement | undefined;
	let bodyEl: HTMLElement | undefined;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let userScrollUntil = 0;

	const activeKey = $derived(slideKey ?? slideNumber);
	const hasSlideshow = $derived(slideCount > 1);
	const showProgress = $derived(hasSlideshow || (autoScroll && overflowing));

	$effect(() => {
		void initialTheme;
		themeOverride = undefined;
	});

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

	$effect(() => acquireWakeLock());

	$effect(() => {
		return () => {
			if (hideTimer) clearTimeout(hideTimer);
		};
	});

	function noteManualScroll() {
		userScrollUntil = performance.now() + USER_SCROLL_COOLDOWN_MS;
	}

	// Unified smooth auto-scroll + slideshow countdown timer.
	// When content overflows vertically, dwells at top, slowly scrolls to bottom, and dwells at
	// bottom before advancing (or looping cleanly on a single-slide screen).
	$effect(() => {
		const body = bodyEl;
		void activeKey;
		const canAdvance = hasSlideshow && typeof onadvance === 'function';
		const minDuration = Math.max(3_000, advanceMs);
		if (!body) return;

		body.scrollTop = 0;
		progress = 0;

		const reduced =
			typeof window !== 'undefined' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches;

		let raf = 0;
		let elapsed = 0;
		let lastTime = performance.now();
		let advanced = false;

		const step = (now: number) => {
			const dt = Math.min(200, Math.max(0, now - lastTime));
			lastTime = now;

			const maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
			const hasOverflow = autoScroll && maxScroll > 6;
			if (overflowing !== hasOverflow) overflowing = hasOverflow;

			const active = !paused && !document.hidden && !reduced;
			const userScrolling = now < userScrollUntil;

			if (active && !userScrolling && (canAdvance || hasOverflow)) {
				const speedPxPerSec = Math.max(32, body.clientHeight * 0.042);
				const scrollMs = hasOverflow ? (maxScroll / speedPxPerSec) * 1000 : 0;
				const naturalMs = hasOverflow ? TOP_DWELL_MS + scrollMs + BOTTOM_DWELL_MS : minDuration;
				const totalMs = Math.max(minDuration, naturalMs);
				const extraDwell = hasOverflow ? (totalMs - naturalMs) / 2 : 0;
				const topDwell = TOP_DWELL_MS + extraDwell;

				elapsed += dt;
				const ratio = Math.min(1, elapsed / totalMs);
				progress = ratio;

				if (hasOverflow) {
					if (elapsed <= topDwell) {
						body.scrollTop = 0;
					} else if (elapsed < topDwell + scrollMs) {
						body.scrollTop = maxScroll * ((elapsed - topDwell) / scrollMs);
					} else {
						body.scrollTop = maxScroll;
					}
				}

				if (elapsed >= totalMs) {
					if (canAdvance && !advanced) {
						advanced = true;
						onadvance?.();
						return;
					}
					if (!canAdvance && hasOverflow) {
						elapsed = 0;
						progress = 0;
						body.scrollTop = 0;
					}
				}
			}

			raf = requestAnimationFrame(step);
		};

		raf = requestAnimationFrame(step);
		return () => cancelAnimationFrame(raf);
	});

	function revealTemporarily() {
		controlsRevealed = true;
		if (hideTimer) clearTimeout(hideTimer);
		hideTimer = setTimeout(() => {
			controlsRevealed = false;
		}, 4000);
	}

	async function toggleFullscreen() {
		if (!root) return;
		if (document.fullscreenElement) {
			await document.exitFullscreen().catch(() => {});
		} else {
			await root.requestFullscreen().catch(() => {});
		}
	}

	function toggleTheme() {
		const next = theme === 'dark' ? 'light' : 'dark';
		themeOverride = next;
		ontheme?.(next);
	}
</script>

<svelte:document onfullscreenchange={() => (fullscreen = !!document.fullscreenElement)} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="screen-frame"
	data-screen-theme={theme}
	bind:this={root}
	onpointerdown={revealTemporarily}
	onpointermove={revealTemporarily}
>
	<header class="screen-head">
		<div class="screen-title-group">
			{#if eyebrow}<p class="screen-eyebrow">{eyebrow}</p>{/if}
			<h1>{title}</h1>
		</div>
		<div class="screen-meta-group">
			{#if meta || clock}
				<div class="screen-status">
					{#if meta}<p class="screen-meta">{meta}</p>{/if}
					{#if clock}<p class="screen-clock">{clock}</p>{/if}
				</div>
			{/if}
			{#if qrUrl}
				<div class="screen-qr">
					<QrCode
						value={qrUrl}
						label={labels.scan ?? title}
						decorative={Boolean(qrCaption)}
						size={120}
					/>
					{#if qrCaption}<span class="qr-caption">{qrCaption}</span>{/if}
				</div>
			{/if}
		</div>
	</header>

	<div
		class="screen-body"
		bind:this={bodyEl}
		onwheel={noteManualScroll}
		ontouchstart={noteManualScroll}
	>
		{@render children()}
	</div>

	{#if showProgress}
		<div class="screen-progress" aria-hidden="true">
			{#if hasSlideshow}
				{#each { length: slideCount }, index (index)}
					{@const done = index + 1 < slideNumber}
					{@const current = index + 1 === slideNumber}
					<span class="pip">
						<span
							class="pip-fill"
							style:transform={`scaleX(${done ? 1 : current ? (onadvance ? progress : 1) : 0})`}
						></span>
					</span>
				{/each}
			{:else}
				<span class="pip">
					<span class="pip-fill" style:transform={`scaleX(${progress})`}></span>
				</span>
			{/if}
		</div>
	{/if}

	<div
		class="screen-toolbar no-print"
		class:revealed={controlsRevealed}
		role="toolbar"
		aria-label={title}
	>
		{#if hasSlideshow}
			{#if prevHref}
				<a class="chip" href={prevHref}>{labels.prev ?? 'Previous'}</a>
			{:else if onprev}
				<button type="button" class="chip" onclick={onprev}>{labels.prev ?? 'Previous'}</button>
			{/if}
			{#if onpause}
				<button type="button" class="chip" class:active={paused} onclick={onpause}>
					{paused ? (labels.resume ?? 'Resume') : (labels.pause ?? 'Pause')}
				</button>
			{/if}
			{#if nextHref}
				<a class="chip" href={nextHref}>{labels.next ?? 'Next'}</a>
			{:else if onnext}
				<button type="button" class="chip" onclick={onnext}>{labels.next ?? 'Next'}</button>
			{/if}
		{:else if onpause && overflowing}
			<button type="button" class="chip" class:active={paused} onclick={onpause}>
				{paused ? (labels.resume ?? 'Resume') : (labels.pause ?? 'Pause')}
			</button>
		{/if}
		<button type="button" class="chip" onclick={toggleTheme}>
			{theme === 'dark' ? labels.light : labels.dark}
		</button>
		<button type="button" class="chip" class:active={fullscreen} onclick={toggleFullscreen}>
			{fullscreen ? labels.exitFullscreen : labels.fullscreen}
		</button>
		{#if exitHref}
			<a class="chip" href={exitHref}>{labels.exit}</a>
		{/if}
	</div>
</div>

<style>
	.screen-frame {
		box-sizing: border-box;
		position: relative;
		display: flex;
		flex-direction: column;
		height: 100dvh;
		min-height: 100dvh;
		overflow: hidden;
		padding: clamp(0.65rem, 1.6vh, 1.5rem) clamp(0.9rem, 2.2vw, 2.25rem);
		gap: clamp(0.5rem, 1.3vh, 1.1rem);
		font-size: clamp(1rem, min(1.4vw, 2.4vh), 2.2rem);
	}
	.screen-toolbar {
		position: fixed;
		bottom: 1rem;
		right: 1rem;
		z-index: 30;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		padding: 0.35rem 0.5rem;
		border-radius: 999px;
		background: var(--tv-overlay);
		border: 1px solid #708299;
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.2s ease;
	}
	.screen-toolbar:hover,
	.screen-toolbar:focus-within,
	.screen-toolbar.revealed {
		opacity: 1;
		pointer-events: auto;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		min-height: 2rem;
		padding: 0.3rem 0.65rem;
		border: 1px solid #708299;
		border-radius: 999px;
		background: transparent;
		color: var(--tv-fg);
		font: inherit;
		font-size: 0.85rem;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}
	.chip:hover {
		border-color: var(--tv-fg);
	}
	.chip:focus-visible {
		outline: 3px solid var(--tv-fg);
		outline-offset: 2px;
	}
	.chip.active {
		background: var(--tv-fg);
		color: var(--tv-bg);
		border-color: var(--tv-fg);
	}
	@media (forced-colors: active) {
		.chip.active {
			border: 2px solid Highlight;
		}
	}
	.screen-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1.25rem;
		padding-bottom: clamp(0.4rem, 0.9vh, 0.75rem);
		border-bottom: 2px solid var(--rule);
		flex-shrink: 0;
	}
	.screen-title-group {
		min-width: 0;
		flex: 1 1 20rem;
	}
	.screen-eyebrow {
		margin: 0 0 0.12em;
		max-width: none;
		font-size: 0.72em;
		font-weight: 700;
		color: var(--ink-soft);
	}
	.screen-head h1 {
		margin: 0;
		font-size: 1.55em;
		line-height: 1.1;
	}
	.screen-meta-group {
		display: flex;
		align-items: center;
		gap: clamp(0.65rem, 1.2vw, 1.25rem);
		flex-shrink: 0;
	}
	.screen-status {
		text-align: right;
	}
	.screen-meta {
		margin: 0;
		max-width: none;
		font-size: 0.72em;
		color: var(--ink-soft);
	}
	.screen-clock {
		margin: 0.08em 0 0;
		max-width: none;
		font-size: 1.15em;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}
	.screen-qr {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		padding: 0.3rem;
		border-radius: var(--radius-xs);
		background: #fff;
		color: #111;
	}
	.screen-qr :global(.qr) {
		width: clamp(3.5rem, min(5.5vw, 9vh), 6.25rem);
		height: auto;
	}
	.qr-caption {
		max-width: 11ch;
		padding-right: 0.35rem;
		font-size: 0.62em;
		font-weight: 700;
		line-height: 1.2;
	}
	.screen-body {
		flex: 1;
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		scrollbar-width: none;
	}
	.screen-body::-webkit-scrollbar {
		display: none;
	}
	.screen-body :global(.scroll) {
		overflow-x: clip;
	}
	.screen-body :global(h2) {
		margin-top: 0;
		font-size: 1.35em;
	}
	.screen-body :global(h3) {
		font-size: 1.1em;
	}
	.screen-body :global(h2 small),
	.screen-body :global(h3 small) {
		font-size: 0.7em;
	}
	.screen-body :global(table) {
		width: 100%;
	}
	.screen-body :global(thead th) {
		position: sticky;
		top: 0;
		z-index: 2;
		background: var(--paper);
		font-size: 0.75em;
		padding-block: 0.4em;
	}
	.screen-progress {
		display: flex;
		gap: clamp(0.3rem, 0.5vw, 0.55rem);
		padding-top: 0.15rem;
		flex-shrink: 0;
	}
	.pip {
		position: relative;
		flex: 1;
		height: clamp(0.28rem, 0.5vh, 0.45rem);
		border-radius: 999px;
		background: var(--rule);
		overflow: hidden;
	}
	.pip-fill {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: inherit;
		background: var(--accent);
		transform-origin: left center;
		will-change: transform;
	}
	@media print {
		.screen-frame {
			height: auto;
			overflow: visible;
		}
		.screen-body {
			overflow: visible;
		}
		.screen-progress {
			display: none;
		}
	}
</style>
