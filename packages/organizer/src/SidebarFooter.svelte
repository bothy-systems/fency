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
</script>

{#if ctrl.lanMode === 'client' || !ctrl.account || signOut || ctrl.app}
	<footer class="sidebar-footer" class:app={ctrl.app}>
		{#if ctrl.lanMode === 'client'}
			<div class="lan-banner">
				<span class="lan-dot" aria-hidden="true"></span>
				<span class="truncate"
					>{t('local_server_joined_banner', { value1: ctrl.openName ?? 'LAN' })}</span
				>
			</div>
			<div class="util-grid" class:single={!ctrl.canLeaveLan || !ctrl.app}>
				{#if ctrl.canLeaveLan}
					<button type="button" class="util-btn" onclick={ctrl.leaveLan}
						>{t('local_server_leave')}</button
					>
				{/if}
				{#if ctrl.app}
					<button
						type="button"
						class="util-btn"
						onclick={() => ctrl.openSettings(false)}
						title={t('app_settings_title')}
					>
						<Icon name="settings" size={14} />
						<span>{t('comp_tab_settings')}</span>
					</button>
				{/if}
			</div>
		{:else}
			{#if !ctrl.account}
				{#if ctrl.canSignIn}
					<button type="button" class="signin-btn" onclick={ctrl.signIn}>
						<span class="truncate">{t('local_sign_in')}</span>
					</button>
				{:else}
					<a class="signin-btn" href={pagePath('/sign-in?next=/competitions')}>
						<span class="truncate">{t('local_sign_in')}</span>
					</a>
				{/if}
			{:else if signOut}
				<div class="account-row">
					<div class="account-who">
						<span class="avatar" aria-hidden="true">{ctrl.accountInitials}</span>
						<span class="account-name" title={ctrl.accountLabel}>{ctrl.accountLabel}</span>
					</div>
					<button type="button" class="signout-btn" onclick={signOut}>{t('sign_out_48f0d3')}</button
					>
				</div>
			{/if}

			{#if ctrl.app}
				<div class="util-grid">
					<a
						class="util-btn"
						href={pagePath('/join')}
						aria-current={ctrl.here('/join')}
						title={t('local_server_join_title')}
					>
						<Icon name="live" size={14} />
						<span class="truncate">{t('local_server_title')}</span>
					</a>
					<button
						type="button"
						class="util-btn"
						onclick={() => ctrl.openSettings(false)}
						title={t('app_settings_title')}
					>
						<Icon name="settings" size={14} />
						<span class="truncate">{t('comp_tab_settings')}</span>
					</button>
				</div>
			{/if}
		{/if}
	</footer>
{/if}

<style>
	.sidebar-footer {
		margin-top: auto;
		padding: var(--space-2);
		border-top: 1px solid var(--rule);
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		flex-shrink: 0;
	}
	.sidebar-footer.app a {
		cursor: default;
	}
	.signin-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		padding: 0.45rem 0.65rem;
		border: 1px solid var(--accent);
		background: var(--card);
		color: var(--accent);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}
	.signin-btn:hover {
		background: var(--accent-soft);
	}
	.account-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		min-width: 0;
	}
	.account-who {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
		flex: 1 1 auto;
	}
	.avatar {
		width: 1.5rem;
		height: 1.5rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: var(--accent);
		color: var(--paper);
		font-size: 0.7rem;
		font-weight: 700;
		flex-shrink: 0;
	}
	.account-name {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.signout-btn {
		padding: 0.15rem 0.3rem;
		border: 0;
		background: transparent;
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 600;
		cursor: pointer;
		flex-shrink: 0;
	}
	.signout-btn:hover {
		color: var(--ink);
		text-decoration: underline;
	}
	.lan-banner {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--ink);
	}
	.lan-dot {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: var(--good);
		flex-shrink: 0;
	}
	.util-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.4rem;
	}
	.util-grid.single {
		grid-template-columns: minmax(0, 1fr);
	}
	.util-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		padding: 0.4rem 0.45rem;
		border: 1px solid var(--rule);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		min-width: 0;
	}
	.util-btn:hover {
		border-color: var(--ink);
		background: var(--hover);
	}
	.util-btn[aria-current='page'] {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	.truncate {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	@media (max-width: 48rem) {
		.util-btn,
		.signin-btn {
			min-height: var(--target);
		}
	}
</style>
