<script lang="ts">
	// Sticky top navigation, sync status, and save warnings for EventPage.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { useOrganizer } from '../organizer.ts';
	import { useDeskStatus } from '../controllers/status-bar.svelte.ts';
	const organizer = useOrganizer();
	const desk = useDeskStatus();

	let {
		undo,
		height = $bindable(0),
		competitionId,
		parts,
		medicalActive,
		showing,
		ready,
		connected,
		authExpired = false,
		waiting,
		unsent,
		saving,
		editingChecks = false,
		unsaved,
		onretry,
		onselect
	}: {
		undo?: import('svelte').Snippet;
		height?: number;
		competitionId: string;
		parts: [string, string][];
		medicalActive: boolean;
		showing: string;
		ready: boolean;
		connected: boolean;
		authExpired?: boolean;
		waiting: number;
		unsent: number;
		saving: number;
		editingChecks?: boolean;
		unsaved: boolean;
		onretry: () => void;
		onselect: (name: string) => void;
	} = $props();

	const signedIn = $derived(!!organizer.account());
	const hostingThis = $derived(
		desk.lan?.mode === 'host' && desk.lan?.competitionId === competitionId
	);
	const hostUplink = $derived(hostingThis ? desk.uplink : null);
	const shownConnected = $derived(
		hostingThis && signedIn ? hostUplink?.status === 'online' : connected
	);
	const shownAuthExpired = $derived(authExpired || hostUplink?.status === 'auth_expired');
	const shownWaiting = $derived(
		hostingThis && signedIn ? Math.max(waiting, hostUplink?.pending ?? 0) : waiting
	);
	const shownSaving = $derived(
		saving > 0 ||
			(hostingThis &&
				signedIn &&
				((!hostUplink && connected) ||
					(hostUplink?.status === 'idle' && hostUplink.syncing) ||
					(hostUplink?.status === 'online' && hostUplink.syncing && shownWaiting > 0)))
	);
	// Keep routine saves out of the layout. Connection and unsaved-work warnings stay visible.
	const warning = $derived(signedIn && (!shownConnected || shownAuthExpired || unsent > 0));
	// The desktop shell owns network notices. Keep event-specific failures and waiting counts.
	const coveredByShell = $derived(
		organizer.desktop.available &&
			!unsent &&
			(hostUplink
				? hostUplink.status === 'auth_expired' ||
					(hostUplink.status === 'offline' &&
						!shownAuthExpired &&
						shownWaiting <= hostUplink.pending)
				: !desk.lan && !desk.online && !shownAuthExpired && !shownWaiting)
	);
	const eventWarning = $derived(warning && !coveredByShell);
	const routine = $derived(ready && !unsaved && !warning && !editingChecks);
	const pending = $derived(shownSaving || (signedIn && shownWaiting > 0));
	let tabs: HTMLElement;
	$effect(() => {
		const current = tabs.querySelector<HTMLElement>('a[href="#' + CSS.escape(showing) + '"]');
		if (!current) return;
		function reveal() {
			if (!current) return;
			const item = current.getBoundingClientRect();
			const view = tabs.getBoundingClientRect();
			if (item.left < view.left || item.right > view.right - 12)
				tabs.scrollBy({ left: item.left - view.left - (view.width - item.width) / 2 });
		}
		const resize = new ResizeObserver(reveal);
		resize.observe(tabs);
		return () => resize.disconnect();
	});
</script>

<div class="bar" bind:offsetHeight={height}>
	<div class="tabs" class:withUndo={!!undo}>
		<nav bind:this={tabs} class="browse-tabs" aria-label={t('parts_of_this_827921')}>
			{#each parts as [name, label] (name)}
				<a
					href="#{name}"
					class:medical={medicalActive && name === 'cards'}
					title={medicalActive && name === 'cards' ? t('incident_medical') : undefined}
					aria-current={showing === name ? 'page' : undefined}
					onclick={() => onselect(name)}><span data-tab-label={label}>{label}</span></a
				>
			{/each}
		</nav>
		{#if undo}<aside class="tab-undo no-print" aria-label={t('next_label')}>
				{@render undo()}
			</aside>{/if}
	</div>
	{#if routine}
		{#if signedIn || pending}
			<span role="status" class:local-save={pending} class:sr-only={!pending}>
				{pending ? t('saving_23e392') : t('saved_on_this_441d9b')}
			</span>
		{/if}
	{:else if !ready || unsaved || editingChecks || eventWarning}
		<p class="status" class:unsent={unsaved || eventWarning}>
			<span role="status">
				{#if unsaved}
					<strong>{t('this_laptop_couldnt_3f25c8')}</strong>
					{#if ready}
						<button type="button" class="link-button retry" onclick={onretry}
							>{t('try_again_5b5ded')}</button
						>
					{:else}
						{t('reload_the_page_14b7cb')}
					{/if}
				{:else if !ready}
					{t('opening_this_laptops_bc820f')}
				{:else if eventWarning && shownAuthExpired}
					<strong>{t('sync_auth_expired')}</strong>
				{:else if signedIn && unsent && shownConnected}
					<strong>{t('changes_not_accepted')}</strong>
				{:else if eventWarning && !shownConnected}
					<strong>{t('no_connection_82de3a')}</strong>
					{t('saved_on_this_d0d2b7', {
						value1: shownWaiting ? t('value1_to_send_b7e26a', { value1: shownWaiting }) : ''
					})}
				{/if}
				{#if ready && !unsaved && editingChecks}<span
						>{t('entry_checks')} · {t('checks_dirty')}</span
					>{/if}
			</span>
		</p>
	{/if}
	{#if unsent}
		<p class="error" role="alert">{t('changes_not_accepted_help')}</p>
	{/if}
</div>

<style>
	.medical {
		position: relative;
	}
	.medical::before {
		content: '';
		position: absolute;
		inset-inline-end: 2px;
		top: 0.6rem;
		width: 0.42rem;
		height: 0.42rem;
		background: var(--accent);
	}

	@media (max-width: 48rem) {
		.bar .browse-tabs {
			mask-image: linear-gradient(to var(--inline-end, right), #000 80%, transparent);
			padding-inline-end: var(--space-4);
		}
	}
	.bar {
		position: sticky;
		top: var(--pane-top, 0px);
		z-index: 2;
		margin: var(--space-1) calc(-1 * var(--pane-edge, var(--space-5))) var(--space-2);
		padding: var(--space-1) var(--pane-edge, var(--space-5)) 0;
		background: var(--paper);
	}
	.withUndo {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		border-bottom: 1px solid var(--rule);
	}
	.withUndo nav {
		min-width: 0;
		flex: auto;
		border-bottom: 0;
	}
	.tab-undo {
		width: clamp(6rem, 32%, 27rem);
		flex-shrink: 0;
		padding-bottom: 2px;
	}
	@media (max-width: 60rem) {
		.tab-undo {
			width: 6rem;
		}
	}
	.bar nav {
		margin: 0;
	}
	.retry::first-letter {
		text-transform: uppercase;
	}
	/* Local saves use the existing gap below the tabs. Failures stay in flow. */
	.local-save {
		position: absolute;
		inset-block-start: 100%;
		inset-inline-end: var(--pane-edge, var(--space-5));
		font-size: var(--text-xs);
		line-height: var(--space-2);
		color: var(--ink-soft);
		pointer-events: none;
		background: var(--paper);
	}
	.bar .status {
		margin: var(--space-1) 0 0;
		font-size: var(--text-sm);
		width: fit-content;
		padding-block: 0.1em;
		border-block: 1px solid transparent;
	}
	.bar .unsent {
		padding: 0.1em 0.6em;
		color: var(--sun-ink);
		background: var(--sun-soft);
		border: 1px solid var(--sun-border);
		border-radius: var(--radius-xs);
	}
</style>
