<script lang="ts">
	// Compact utility & account footer at the bottom of the organizer sidebar.
	import { Icon } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import type { ShellController } from './controllers/shell.svelte.ts';

	const { path: pagePath, t } = useI18n();

	let {
		ctrl,
		signOut
	}: {
		ctrl: ShellController;
		signOut?: () => unknown;
	} = $props();
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	const status = useDeskStatus();
	const client = $derived(ctrl.lanMode === 'client');
	let expanded = $state(false);
</script>

{#if client || !ctrl.account || signOut || ctrl.app}
	<footer class="sidebar-footer">
		{#if ctrl.app}
			{#if status.localServer?.running}
				<a
					href={pagePath(
						status.localServerCompId
							? '/competitions/' + status.localServerCompId + '#local-server'
							: '/competitions'
					)}
					onclick={(ev) => status.jumpToCompHash(ev, status.localServerCompId, '#local-server')}
				>
					<Icon name="live" size={15} />{t('local_server_title')} · {t('venue_recent', {
						value1: status.activePeers,
						value2: status.peerCount
					})}</a
				>
			{/if}
			{#if status.config?.tournamentLock}<span class="lock">{t('status_bar_lock_on')}</span>{/if}
		{/if}
		<button
			class="account"
			type="button"
			aria-expanded={expanded}
			onclick={() => (expanded = !expanded)}
		>
			<span class="dot" class:online={client || (ctrl.account && status.online)}></span>
			<span class="truncate"
				>{client
					? t('local_server_joined_banner', { value1: ctrl.openName ?? 'LAN' })
					: ctrl.account
						? ctrl.accountLabel
						: t('local_only')}</span
			>
			<Icon name="chevronsUpDown" size={14} />
		</button>
		{#if expanded}
			<div class="utilities">
				{#if client}
					{#if ctrl.canLeaveLan}<button type="button" onclick={ctrl.leaveLan}
							>{t('local_server_leave')}</button
						>{/if}
				{:else}
					{#if !ctrl.account}
						{#if ctrl.canSignIn}<button type="button" onclick={ctrl.signIn}
								>{t('local_sign_in')}</button
							>
						{:else}<a href={pagePath('/sign-in?next=/competitions')}>{t('local_sign_in')}</a>{/if}
					{:else if signOut}
						<button type="button" onclick={signOut}>{t('sign_out_48f0d3')}</button>
					{/if}
					{#if ctrl.app && !status.localServer?.running}
						<a
							href={pagePath('/join')}
							aria-current={ctrl.here('/join')}
							title={t('local_server_join_title')}>{t('local_server_title')}</a
						>
					{/if}
				{/if}
				{#if ctrl.app}
					{#if status.lan?.mode === 'host' && status.uplink?.status === 'online'}
						<span
							>{status.uplink.syncing
								? t('local_server_uplink_syncing')
								: t('local_server_uplink_online')}</span
						>
					{/if}
					{#if status.mirrorConfigured && status.mirrorOk}
						<span
							>{status.config?.mirror.lastMirroredAt
								? t('status_bar_mirror_ok')
								: t('venue_mirror_wait')}</span
						>
					{/if}
					{#if status.pendingUpdate}<button type="button" onclick={() => ctrl.openSettings(false)}
							>{t('status_bar_update_ready', { value1: status.pendingUpdate })}</button
						>{/if}
				{/if}
			</div>
		{/if}
		{#if ctrl.app}
			<button
				type="button"
				class="app-settings"
				onclick={() => ctrl.openSettings(false)}
				title={status.pendingUpdate
					? t('status_bar_update_ready', { value1: status.pendingUpdate })
					: t('app_settings_title')}
			>
				<Icon name="settings" size={15} />{t('app_settings_title')}
				{#if status.pendingUpdate}<span
						class="update"
						aria-label={t('status_bar_update_ready', { value1: status.pendingUpdate })}
					></span>{/if}
			</button>
		{/if}
	</footer>
{/if}

<style>
	.sidebar-footer {
		margin-top: auto;
		border-top: 1px solid var(--rule);
		padding: var(--space-1);
		max-height: 45dvh;
		overflow: auto;
		flex: none;
		font-size: var(--text-sm);
	}
	button,
	a,
	.lock,
	.utilities > span {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: var(--target);
		width: 100%;
		border: 0;
		background: transparent;
		font: inherit;
		text-align: start;
		color: var(--ink);
		text-decoration: none;
		padding: 0.35rem calc(0.55rem + 3px);
		overflow-wrap: anywhere;
	}
	button,
	a {
		cursor: pointer;
	}
	button:hover,
	a:hover {
		background: var(--hover);
	}
	.account,
	.utilities > span {
		color: var(--ink-soft);
		font-size: var(--text-xs);
	}
	.truncate {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		flex: 1;
	}
	.dot,
	.update {
		width: 0.45rem;
		height: 0.45rem;
		flex: none;
		border-radius: 50%;
		background: currentColor;
		margin-inline: calc((15px - 0.45rem) / 2);
	}
	.online,
	.update {
		color: var(--good);
	}
	.update {
		margin-inline-start: auto;
	}
	.utilities {
		padding-inline-start: calc(15px + 0.5rem);
		font-size: var(--text-xs);
	}
	@media (max-width: 48rem) {
		.sidebar-footer {
			max-height: none;
		}
	}
</style>
