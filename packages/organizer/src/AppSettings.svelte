<script lang="ts">
	// Global desktop App Settings dialog: USB / external folder mirror, Tournament Lock,
	// manual update check/install, and PII-free diagnostics export. Separated from per-competition
	// backups so operators can manage device-wide safeguards from anywhere in the desktop app.
	import { Badge, Modal } from '@fency/design/ui';
	import { createAppSettingsController } from './controllers/app-settings.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { useOrganizer } from './organizer.ts';
	import VenueReadiness from './VenueReadiness.svelte';

	let { onclose, autoCheckNonce = 0 }: { onclose: () => void; autoCheckNonce?: number } = $props();

	const organizer = useOrganizer();
	const ctrl = createAppSettingsController(organizer);

	$effect(() => ctrl.connect());
	$effect(() => {
		if (autoCheckNonce > 0) {
			void ctrl.checkUpdates();
		}
	});
</script>

<Modal
	title={t('app_settings_title')}
	subtitle={ctrl.config?.appVersion
		? `${t('fency_f11a5b')}${t('events_2478cc')} ${ctrl.config.appVersion}`
		: ''}
	closeLabel={t('app_settings_close')}
	maxWidth="36rem"
	zIndex={60}
	hideOnPrint
	{onclose}
>
	<div class="body">
		{#if ctrl.notice}
			<p class="good-note" role="status">{ctrl.notice}</p>
		{/if}
		{#if ctrl.problem}
			<p class="error" role="alert">{ctrl.problem}</p>
		{/if}

		{#if ctrl.config}
			<VenueReadiness />
			<div class="sub">
				<h3>{t('backups_mirror_heading')}</h3>
				<p class="hint">{t('backups_mirror_hint')}</p>
				{#if ctrl.config.mirrorDir}
					<div class="mirror-row">
						<code class="path">{ctrl.config.mirrorDir}</code>
						<Badge tone={ctrl.config.mirror.ok ? 'good' : 'bad'} pill size="xs">
							{ctrl.config.mirror.ok
								? t('backups_mirror_connected')
								: t('backups_mirror_disconnected')}
						</Badge>
					</div>
					{#if ctrl.config.mirror.error}
						<p class="error">{ctrl.config.mirror.error}</p>
					{/if}
				{/if}
				<div class="actions">
					<button
						type="button"
						class="button quiet"
						disabled={ctrl.busy}
						onclick={ctrl.chooseMirror}
					>
						{ctrl.config.mirrorDir ? t('backups_mirror_change') : t('backups_mirror_choose')}
					</button>
					{#if ctrl.config.mirrorDir}
						<button
							type="button"
							class="link-button danger"
							disabled={ctrl.busy}
							onclick={ctrl.clearMirror}
						>
							{t('backups_mirror_remove')}
						</button>
					{/if}
				</div>
			</div>

			<div class="sub">
				<h3>{t('backups_safeguards_heading')}</h3>
				<label class="check">
					<input
						type="checkbox"
						checked={ctrl.config.tournamentLock}
						onchange={(ev) => ctrl.toggleTournamentLock(ev.currentTarget.checked)}
					/>
					{t('backups_tournament_lock')}
				</label>
				<p class="hint">{t('backups_tournament_lock_hint')}</p>
				<div class="actions">
					<button
						type="button"
						class="button quiet"
						disabled={ctrl.busy}
						onclick={ctrl.checkUpdates}
					>
						{t('backups_check_updates')}
					</button>
					<button
						type="button"
						class="link-button"
						disabled={ctrl.busy}
						onclick={ctrl.exportDiagnostics}
					>
						{t('backups_export_diagnostics')}
					</button>
				</div>
				{#if ctrl.updateResult && !ctrl.updateResult.problem}
					{#if ctrl.updateResult.available && ctrl.updateResult.version}
						<div class="actions">
							<span>{t('backups_update_available', { value1: ctrl.updateResult.version })}</span>
							<button
								type="button"
								class="button"
								disabled={ctrl.busy}
								onclick={ctrl.installUpdate}
							>
								{t('backups_install_update')}
							</button>
						</div>
					{:else}
						<p class="hint">{t('backups_up_to_date')}</p>
					{/if}
				{/if}
			</div>
		{/if}
	</div>
</Modal>

<style>
	.body {
		display: grid;
		gap: var(--space-3);
	}
	h3 {
		margin: 0;
		font-size: var(--text);
	}
	.sub {
		display: grid;
		gap: var(--space-2);
		padding-top: var(--space-3);
		border-top: 1px solid var(--rule);
	}
	.sub .hint {
		margin: 0;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.mirror-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.path {
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-sm);
		background: var(--surface);
		border: 1px solid var(--rule);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.good-note {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--good);
		font-weight: 600;
	}
	.check {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-weight: 600;
	}
</style>
