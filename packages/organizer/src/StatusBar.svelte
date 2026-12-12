<script lang="ts">
	// Persistent Tournament Status Bar anchored at the bottom of the desktop shell.
	// Gives operators an always-visible, clickable pulse for Cloud Uplink, fency.local peers,
	// Cyrano/OPP2 scoring machines, USB backup mirror health, and Tournament Lock.
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, t } = useI18n();

	import { useOrganizer } from './organizer.ts';

	let {
		height = $bindable(0),
		onOpenSettings
	}: {
		height?: number;
		onOpenSettings: () => void;
	} = $props();

	const organizer = useOrganizer();
	const ctrl = useDeskStatus();
</script>

<aside bind:offsetHeight={height} class="status-bar no-print" aria-label={t('status_bar_label')}>
	<div class="group">
		{#if ctrl.lan?.mode === 'host' && ctrl.uplink}
			{#if ctrl.uplink.status === 'auth_expired'}
				<button type="button" class="pill bad" onclick={() => organizer.signIn?.()}>
					<span class="dot"></span>{t('sync_auth_expired')}
				</button>
			{:else if ctrl.uplink.status === 'offline'}
				<span class="pill warn">
					<span class="dot"></span>{ctrl.uplink.pending > 0
						? t('local_server_uplink_offline', { value1: ctrl.uplink.pending })
						: t('local_server_uplink_offline_zero')}
				</span>
			{:else if ctrl.uplink.syncing}
				<span class="pill">
					<span class="dot"></span>{t('local_server_uplink_syncing')}
				</span>
			{:else}
				<span class="pill good">
					<span class="dot"></span>{t('local_server_uplink_online')}
				</span>
			{/if}
		{:else if ctrl.lan?.mode === 'client'}
			<span class="pill good">
				<span class="dot"></span>{t('local_server_title')}
			</span>
		{:else if !ctrl.account}
			<button type="button" class="pill" onclick={() => organizer.signIn?.()}>
				<span class="dot"></span>{t('local_only')}
			</button>
		{:else if !ctrl.online}
			<span class="pill warn">
				<span class="dot"></span>{t('no_connection_82de3a')}
			</span>
		{:else}
			<span class="pill good">
				<span class="dot"></span>{t('fency_f11a5b')}{t('events_2478cc')}
			</span>
		{/if}

		{#if ctrl.localServer?.running}
			<a
				class="pill good"
				href={pagePath(
					ctrl.localServerCompId
						? `/competitions/${ctrl.localServerCompId}#local-server`
						: '/competitions'
				)}
				onclick={(ev) => ctrl.jumpToCompHash(ev, ctrl.localServerCompId, '#local-server')}
			>
				<span class="dot"></span>{t('local_server_title')} · {t('venue_recent', {
					value1: ctrl.activePeers,
					value2: ctrl.peerCount
				})}
			</a>
		{/if}

		{#if (ctrl.openVenueId || ctrl.machinesCompId) && ctrl.machines?.status}
			<a
				class="pill"
				class:good={ctrl.machinesOk && !ctrl.machinesErr && !ctrl.machinesWarn}
				class:warn={ctrl.machinesWarn}
				class:bad={ctrl.machinesErr}
				href={pagePath(
					ctrl.openVenueId
						? `/venues/${ctrl.openVenueId}/machines`
						: `/competitions/${ctrl.machinesCompId}/machines`
				)}
			>
				<span class="dot"></span>{ctrl.machinesErr
					? t('status_bar_machines_err')
					: !ctrl.machinesOk
						? t('scoring_machines') + ' · ' + t('readiness_opp2_stopped')
						: ctrl.activePisteCount > 0
							? `${t('scoring_machines')} (${ctrl.activePisteCount})`
							: t('status_bar_machines_ok') +
								' · ' +
								t('venue_detected') +
								' ' +
								ctrl.activity.length}
			</a>
		{/if}
	</div>

	<div class="group">
		{#if ctrl.vStatus && ctrl.vStatus.deadLetterMetaCount > 0 && ctrl.targetCompId}
			<a
				class="pill warn"
				href={pagePath(`/competitions/${ctrl.targetCompId}#settings`)}
				onclick={(ev) => ctrl.jumpToCompHash(ev, ctrl.targetCompId, '#settings')}
			>
				<span class="dot"></span>{t('backups_dead_letter_ops', {
					value1: ctrl.vStatus.deadLetterMetaCount
				})}
			</a>
		{/if}
		{#if ctrl.mirrorConfigured}
			<button
				type="button"
				class="pill"
				class:good={ctrl.mirrorOk && !!ctrl.config?.mirror.lastMirroredAt}
				class:bad={!ctrl.mirrorOk}
				onclick={onOpenSettings}
			>
				<span class="dot"></span>{ctrl.mirrorOk
					? ctrl.config?.mirror.lastMirroredAt
						? t('status_bar_mirror_ok')
						: t('venue_mirror_wait')
					: t('status_bar_mirror_bad')}
			</button>
		{/if}
		{#if ctrl.config?.tournamentLock}
			<button type="button" class="pill good" onclick={onOpenSettings}>
				<span class="dot"></span>{t('status_bar_lock_on')}
			</button>
		{/if}
		{#if ctrl.pendingUpdate}
			<button type="button" class="pill warn" onclick={onOpenSettings}>
				<span class="dot"></span>{t('status_bar_update_ready', { value1: ctrl.pendingUpdate })}
			</button>
		{/if}
		<button type="button" class="pill" onclick={onOpenSettings}>
			{t('app_settings_title')}
		</button>
	</div>
</aside>

<style>
	.status-bar {
		position: sticky;
		bottom: 0;
		z-index: 20;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1) var(--space-3);
		padding: 0.35rem var(--space-3);
		border-top: 1px solid var(--rule);
		background: var(--surface);
		font-size: var(--text-xs, 0.78rem);
		color: var(--ink-soft);
		user-select: none;
	}
	.group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.15rem 0.5rem;
		border: 1px solid transparent;
		border-radius: 999px;
		background: transparent;
		color: inherit;
		font: inherit;
		text-decoration: none;
		white-space: nowrap;
		cursor: default;
	}
	a.pill:hover,
	button.pill:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.dot {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: var(--ink-soft);
		flex-shrink: 0;
	}
	.pill.good {
		color: var(--ink);
	}
	.pill.good .dot {
		background: var(--good);
	}
	.pill.warn {
		color: var(--warn, #9a6700);
		font-weight: 600;
	}
	.pill.warn .dot {
		background: var(--warn, #bf8700);
	}
	.pill.bad {
		color: var(--bad, #b42318);
		font-weight: 600;
	}
	.pill.bad .dot {
		background: var(--bad, #b42318);
	}
</style>
