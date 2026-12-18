<script lang="ts">
	// The organiser's pages as an app, on the site and in the fency.events app alike: the active
	// competition sidebar beside the working page, plus the desktop alerts and settings modal.
	import type { Snippet } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	const { t, title } = useI18n();
	import { createShellController } from './controllers/shell.svelte.ts';
	import { provideMachines } from './machines.ts';
	import { useOrganizer } from './organizer.ts';
	import AppSettings from './AppSettings.svelte';
	import { provideEventProgress } from './navigation.ts';
	import Sidebar from './Sidebar.svelte';
	import { createStatusBarController, provideDeskStatus } from './controllers/status-bar.svelte.ts';
	import StatusBar from './StatusBar.svelte';

	let { signOut, children }: { signOut?: () => unknown; children: Snippet } = $props();
	const organizer = useOrganizer();
	const ctrl = createShellController(organizer);
	const app = ctrl.app;
	let collapsed = $state(false);
	let statusHeight = $state(0);
	const isMac =
		typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);

	provideMachines(() => ctrl.machinesBridge);
	const status = createStatusBarController(
		() => ({ openCompetitionId: ctrl.open ?? '', openVenueId: ctrl.statusVenueId }),
		organizer,
		() => ctrl.machinesBridge
	);
	provideDeskStatus(status);
	const progress = $state<Parameters<typeof provideEventProgress>[0]>({
		current: null,
		routeTitle(competition, id) {
			if (competition !== ctrl.activeCompetition?.id) return;
			if (!id) return ctrl.activeCompetition.name;
			const event = ctrl.events.find((one) => one.id === id);
			if (event) return title(event) + ' · ' + ctrl.activeCompetition.name;
		}
	});
	provideEventProgress(progress);
	$effect(() => (app ? status.connectVault() : undefined));
	$effect(() => (app ? status.connectGlobal() : undefined));
	$effect(() => (app ? status.connectClock() : undefined));
	$effect(() => (app ? status.connectMachines() : undefined));

	$effect(() => ctrl.syncRememberedCompetition());
	$effect(() => ctrl.connectMachines());
	$effect(() => ctrl.syncMachinesTarget());
	$effect(() => ctrl.connectCompetitions());
	$effect(() => ctrl.connectVenues());
	$effect(() => ctrl.connectPayouts());
	$effect(() => ctrl.connectEvents());
	$effect(() => ctrl.connectChrome());
	$effect(() => ctrl.claimLocalIfNeeded());
	$effect(() => ctrl.syncWindowTitle());

	// On a phone the sidebar is a menu, shut on each new page so the page itself comes first.
	let menu = $state(false);
	let menuBtn = $state<HTMLButtonElement | null>(null);
	$effect(() => {
		void ctrl.path;
		menu = false;
	});
</script>

<svelte:window
	ononline={() => {
		if (ctrl.claimFailed) ctrl.claimLocalIfNeeded();
	}}
	onhashchange={() => (menu = false)}
	onkeydown={(ev) => {
		if (ev.defaultPrevented) return;
		const mod = (ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey;
		if (mod && app && ev.key === ',') {
			ev.preventDefault();
			ctrl.openSettings(false);
			return;
		}
		if (mod && ev.key.toLowerCase() === 'p' && ctrl.triggerScopedPrint()) {
			ev.preventDefault();
			return;
		}
		if (ev.key === 'Escape' && !ctrl.settingsOpen && menu) {
			menu = false;
			menuBtn?.focus();
		}
	}}
/>

<div class="shell organizer" class:collapsed class:app class:mac={app && isMac}>
	{#if app}
		<a class="skip-link" href="#organizer-main">{t('a11y_skip_to_main')}</a>
	{/if}
	<button
		type="button"
		class="menu"
		bind:this={menuBtn}
		aria-expanded={menu}
		aria-controls="sidebar"
		onclick={() => (menu = !menu)}>{ctrl.openName ?? t('your_competitions_f7d095')}</button
	>
	<Sidebar bind:collapsed {ctrl} open={menu} {isMac} {signOut} />
	<div class="pane-wrap">
		{#if app && isMac}
			<div class="title-drag no-print" data-tauri-drag-region></div>
		{/if}
		<div
			class="pane"
			style:--status-height={statusHeight + 'px'}
			id={app ? 'organizer-main' : 'main'}
			tabindex="-1"
		>
			{#if ctrl.claimFailed}
				<div class="note no-print" role="alert">
					{t('ref_transfer')}
					<button type="button" class="link-button" onclick={ctrl.claimLocalIfNeeded}
						>{t('try_again_5b5ded')}</button
					>
				</div>
			{/if}
			{@render children()}
		</div>
		{#if app}
			<StatusBar bind:height={statusHeight} onOpenSettings={() => ctrl.openSettings(false)} />
		{/if}
	</div>
</div>
{#if app && ctrl.settingsOpen}
	<AppSettings autoCheckNonce={ctrl.settingsCheckNonce} onclose={ctrl.closeSettings} />
{/if}

<style>
	.shell {
		--pane-top: 0px;
		display: grid;
		--rail: 16rem;
		grid-template-columns: var(--rail) minmax(0, 1fr);
		min-height: 100dvh;
		/* The sidebar's colour and rule run the page's length, however long the page beside it. */
		background: linear-gradient(
			to var(--inline-end, right),
			var(--surface) calc(var(--rail) - 1px),
			var(--rule) calc(var(--rail) - 1px) var(--rail),
			transparent var(--rail)
		);
	}
	@media (width > 48rem) {
		.shell.collapsed {
			--rail: 2.75rem;
		}
		.shell.collapsed.mac .title-drag {
			height: 2rem;
		}
		.shell.collapsed.mac {
			--pane-top: 2rem;
		}
	}
	.shell.mac {
		--pane-top: 1.5rem;
	}
	.menu {
		display: none;
	}
	.pane-wrap {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 100dvh;
	}
	.pane {
		flex: 1 0 auto;
		min-width: 0;
	}
	.pane:has(> :global(.event-actions)) {
		display: flex;
		flex-direction: column;
	}
	.title-drag {
		position: sticky;
		top: 0;
		z-index: 3;
		height: 1.5rem;
		flex-shrink: 0;
		background: var(--paper);
	}
	/* The page beside it: the width of the window, its title a working one, not a heading's. */
	.pane :global(main.wrap) {
		width: auto;
		max-width: none;
		margin: 0;
		padding: var(--space-4) var(--pane-edge, var(--space-5)) var(--space-6);
	}
	.pane :global(main h1) {
		margin-block: 0 var(--space-1);
	}
	/* What a page is and its parts stay at the top as it scrolls, as a window's toolbar does. */
	.pane :global(.toolbar) {
		position: sticky;
		top: var(--pane-top, 0px);
		z-index: 2;
		margin: calc(-1 * var(--space-4)) calc(-1 * var(--pane-edge, var(--space-5))) var(--space-2);
		padding: var(--space-4) var(--pane-edge, var(--space-5)) 0;
		background: var(--paper);
		border-bottom: 1px solid var(--rule);
	}
	.pane :global(.toolbar nav) {
		margin: var(--space-1) 0 0;
	}
	.pane :global(.toolbar .browse-tabs) {
		border-bottom: 0;
		margin-bottom: -1px;
	}
	:global(html) {
		scroll-padding-top: 8rem;
	}
	:global(html:has(.shell.organizer)) {
		/* A short tab must not reclaim the scrollbar width from a long one. */
		scrollbar-gutter: stable;
	}
	.pane :global(:is(section, h2, .ranked, .round, .question)) {
		scroll-margin-top: 10rem;
	}
	/* The site's header is above it there, so it fills what's left of the window. */
	.shell:not(.app) {
		min-height: calc(100dvh - 4rem);
	}
	@media (max-width: 48rem) {
		.shell {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: auto 1fr;
			background: none;
		}
		.shell:has(:global(.sidebar.open)) {
			grid-template-rows: auto auto 1fr;
		}
		.pane-wrap {
			min-height: 0;
		}
		.menu {
			display: flex;
			justify-content: space-between;
			align-items: center;
			gap: var(--space-2);
			width: 100%;
			min-height: var(--target);
			padding: var(--space-2) var(--gutter);
			border: 0;
			border-bottom: 1px solid var(--rule);
			background: var(--surface);
			color: var(--ink);
			font: inherit;
			font-weight: 700;
			text-align: start;
		}
		.shell.mac .menu {
			padding-top: 2rem;
		}
		.menu::after {
			content: '▾' / '';
			flex-shrink: 0;
		}
		.menu[aria-expanded='true']::after {
			content: '▴' / '';
		}
		.pane {
			--pane-edge: var(--gutter);
		}
	}
	/* Paper is the page alone: the list of competitions would take a third of its width. */
	@media print {
		.shell {
			display: block;
			background: none;
		}
		.menu {
			display: none;
		}
	}
</style>
