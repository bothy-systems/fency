<script lang="ts">
	// Only exceptions take up space below the working page.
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
	<div class="group" aria-live="polite">
		{#if ctrl.lan?.mode === 'host' && ctrl.uplink}
			{#if ctrl.uplink.status === 'auth_expired'}
				<button type="button" class="pill bad" onclick={() => organizer.signIn?.()}>
					<span class="dot"></span>{t('local_server_uplink_auth_expired', {
						value1: ctrl.uplink.pending
					})}
				</button>
			{:else if ctrl.uplink.status === 'offline'}
				<span class="pill warn">
					<span class="dot"></span>{ctrl.uplink.pending > 0
						? t('local_server_uplink_offline', { value1: ctrl.uplink.pending })
						: t('local_server_uplink_offline_zero')}
				</span>
			{/if}
		{:else if ctrl.lan?.mode !== 'client' && ctrl.account && !ctrl.online}
			<span class="pill warn"><span class="dot"></span>{t('no_connection_82de3a')}</span>
		{/if}
		{#if (ctrl.openVenueId || ctrl.machinesCompId) && (ctrl.machinesErr || ctrl.machinesWarn)}
			<a
				class="pill"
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
					: t('scoring_machines') + ' · ' + t('ux_attention')}
			</a>
		{/if}
		{#if ctrl.vStatus && ctrl.vStatus.deadLetterMetaCount > 0 && ctrl.targetCompId}
			<a
				class="pill warn"
				href={pagePath(`/competitions/${ctrl.targetCompId}#competition-backups`)}
				onclick={(ev) => ctrl.jumpToCompHash(ev, ctrl.targetCompId, '#competition-backups')}
			>
				<span class="dot"></span>{t('backups_dead_letter_ops', {
					value1: ctrl.vStatus.deadLetterMetaCount
				})}
			</a>
		{/if}
		{#if ctrl.mirrorConfigured && !ctrl.mirrorOk}
			<button type="button" class="pill bad" onclick={onOpenSettings}
				><span class="dot"></span>{t('status_bar_mirror_bad')}</button
			>
		{/if}
	</div>
</aside>

<style>
	.status-bar {
		position: sticky;
		bottom: 0;
		z-index: 20;
		background: var(--paper);
		font-size: var(--text-sm);
	}
	.group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		max-height: 30dvh;
		overflow: auto;
	}
	.group:has(.pill) {
		border-top: 1px solid var(--rule);
		padding-inline: var(--pane-edge, var(--space-5));
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.15rem 0.5rem;
		border: 1px solid transparent;
		min-height: var(--target);
		background: transparent;
		color: inherit;
		font: inherit;
		text-decoration: none;
		text-align: start;
		overflow-wrap: anywhere;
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
