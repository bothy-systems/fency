<script lang="ts">
	// Sticky top navigation, sync status, and save warnings for EventPage.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { useOrganizer } from '../organizer.ts';
	const organizer = useOrganizer();

	let {
		height = $bindable(0),
		competitionId,
		parts,
		showing,
		ready,
		connected,
		authExpired = false,
		waiting,
		unsent,
		saving,
		unsaved,
		onselect
	}: {
		height?: number;
		competitionId: string;
		parts: [string, string][];
		showing: string;
		ready: boolean;
		connected: boolean;
		authExpired?: boolean;
		waiting: number;
		unsent: number;
		saving: number;
		unsaved: boolean;
		onselect: (name: string) => void;
	} = $props();

	const signedIn = $derived(!!organizer.account());
	const hostingThis = $derived(
		organizer.lan?.()?.mode === 'host' && organizer.lan?.()?.competitionId === competitionId
	);
	const hostUplink = $derived(hostingThis ? (organizer.uplink?.() ?? null) : null);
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
</script>

<div class="bar" bind:offsetHeight={height}>
	<nav class="browse-tabs" aria-label={t('parts_of_this_827921')}>
		{#each parts as [name, label] (name)}
			<a
				href="#{name}"
				aria-current={showing === name ? 'page' : undefined}
				onclick={() => onselect(name)}>{label}</a
			>
		{/each}
	</nav>
	{#if !ready || unsaved || shownSaving || signedIn}
		<p
			class="status"
			class:unsent={!shownSaving &&
				(!shownConnected || shownAuthExpired || shownWaiting > 0 || unsaved || unsent > 0)}
		>
			<span role="status">
				{#if !ready}
					{t('opening_this_laptops_bc820f')}
				{:else if unsaved}
					<strong>{t('this_laptop_couldnt_3f25c8')}</strong>
					{t('reload_the_page_14b7cb')}
				{:else if shownSaving}
					{t('saving_23e392')}
				{:else if shownAuthExpired}
					<strong>{t('sync_auth_expired')}</strong>
				{:else if unsent && shownConnected}
					<strong>{t('changes_not_accepted')}</strong>
				{:else if shownConnected && !shownWaiting}
					{t('saved_on_this_441d9b')}
				{:else}
					<strong>{t('no_connection_82de3a')}</strong>
					{t('saved_on_this_d0d2b7', {
						value1: shownWaiting ? t('value1_to_send_b7e26a', { value1: shownWaiting }) : ''
					})}
				{/if}
			</span>
		</p>
	{/if}
	{#if unsent}
		<p class="error" role="alert">{t('changes_not_accepted_help')}</p>
	{/if}
</div>

<style>
	@media (max-width: 48rem) {
		.bar .browse-tabs {
			mask-image: linear-gradient(to right, #000 80%, transparent);
			padding-inline-end: var(--space-4);
		}
	}
	.bar {
		position: sticky;
		top: var(--pane-top, 0px);
		z-index: 2;
		margin: var(--space-3) calc(-1 * var(--pane-edge, var(--space-5))) var(--space-3);
		padding: var(--space-1) var(--pane-edge, var(--space-5)) 0;
		background: var(--paper);
	}
	.bar nav {
		margin: 0;
	}
	.bar .status {
		margin: var(--space-1) 0 0;
		font-size: var(--text-sm);
		width: fit-content;
	}
	.bar .unsent {
		padding: 0.1em 0.6em;
		color: var(--sun-ink);
		background: var(--sun-soft);
		border: 1px solid var(--sun-border);
		border-radius: var(--radius-xs);
	}
</style>
