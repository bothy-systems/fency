<script lang="ts">
	// Per-competition backups & recovery panel inside CompetitionSettings.svelte:
	// - Desktop: shows Vault summary, dead-letter meta ops, manual snapshot, `.fency` export,
	//   point-in-time CRDT rollback, and a shortcut to global App settings (USB mirror,
	//   Tournament Lock, updates, diagnostics).
	// - Web: offers 1-click verified `.fency` backup export so any competition can move offline.
	import { ConfirmChange, Notice } from '@fency/design/ui';
	import type { VenueScreen } from '@fency/rules/pistes';
	import {
		createBackupsController,
		formatBackupBytes,
		formatBackupTime
	} from './controllers/backups.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { useOrganizer, type Competition, type CompetitionPerson } from './organizer.ts';

	let {
		competition,
		events = [],
		organisers = [],
		referees = [],
		screens = []
	}: {
		competition: Competition;
		events?: Record<string, unknown>[];
		organisers?: CompetitionPerson[];
		referees?: CompetitionPerson[];
		screens?: VenueScreen[];
	} = $props();

	let confirmChange: ConfirmChange;
	let confirmDiscard: ConfirmChange;
	const organizer = useOrganizer();
	const ctrl = createBackupsController(
		() => ({ competition, events, organisers, referees, screens }),
		organizer
	);

	$effect(() => ctrl.connect());
	function focusBackups(node: HTMLElement) {
		let frame = 0;
		function reveal() {
			cancelAnimationFrame(frame);
			if (location.hash !== '#competition-backups') return;
			frame = requestAnimationFrame(() => {
				node.focus({ preventScroll: true });
				node.scrollIntoView({ block: 'start' });
			});
		}
		reveal();
		window.addEventListener('hashchange', reveal);
		return {
			destroy() {
				window.removeEventListener('hashchange', reveal);
				cancelAnimationFrame(frame);
			}
		};
	}
</script>

<section
	use:focusBackups
	tabindex="-1"
	class="work-section backups"
	id="competition-backups"
	aria-labelledby="backups-title"
>
	<h2 id="backups-title">{t('backups_title')}</h2>

	{#if ctrl.app && ctrl.status}
		<p class="summary">
			{t('backups_vault_summary', {
				value1: ctrl.status.entryCount,
				value2: ctrl.status.snapshotCount
			})}
			{#if ctrl.status.lastSnapshotAt}
				· {t('backups_last_snapshot', { value1: formatBackupTime(ctrl.status.lastSnapshotAt) })}
			{/if}
		</p>

		{#if ctrl.status.recoveredFromCrash}
			<Notice tone="info" role="status">{t('backups_crash_recovered')}</Notice>
		{/if}
		{#if ctrl.status.quarantinedCount > 0}
			<Notice tone="warn"
				>{t('backups_repaired_lines', { value1: ctrl.status.quarantinedCount })}</Notice
			>
		{/if}
		{#if ctrl.status.deadLetterMetaCount > 0}
			<Notice tone="warn">
				<div class="dead-letter">
					<p>{t('backups_dead_letter_ops', { value1: ctrl.status.deadLetterMetaCount })}</p>
					{#if ctrl.deadLetterOps.length > 0}
						<details>
							<summary>{t('fency_manage_adj_details')}</summary>
							<ul class="dead-letter-list">
								{#each ctrl.deadLetterOps as item (item.op.id)}
									<li>
										<code>{item.op.kind}</code>: {item.reason}
										<small>({formatBackupTime(item.failedAt)})</small>
									</li>
								{/each}
							</ul>
						</details>
					{/if}
					<div class="actions">
						<button
							type="button"
							class="button"
							disabled={ctrl.busy}
							onclick={ctrl.retryDeadLetterOps}
						>
							{t('backups_retry_sync')}
						</button>
						<button
							type="button"
							class="link-button danger"
							disabled={ctrl.busy || ctrl.deadLetterOps.length !== ctrl.status.deadLetterMetaCount}
							onclick={() =>
								ctrl.clearDeadLetterOps((heading, lines) => confirmDiscard.ask(heading, lines))}
						>
							{t('backups_discard_all')}
						</button>
					</div>
				</div>
			</Notice>
		{/if}
	{:else if !ctrl.app}
		<p class="hint">{t('backups_web_hint')}</p>
	{/if}

	<div class="actions">
		{#if ctrl.app}
			<button type="button" class="button quiet" disabled={ctrl.busy} onclick={ctrl.snapshotNow}>
				{t('backups_save_now')}
			</button>
		{/if}
		<button type="button" class="button quiet" disabled={ctrl.busy} onclick={ctrl.exportBackup}>
			{t('backups_export_file')}
		</button>
	</div>

	{#if ctrl.notice}
		<p class="good-note" role="status">{ctrl.notice}</p>
	{/if}
	{#if ctrl.problem}
		<p class="error" role="alert">{ctrl.problem}</p>
	{/if}

	{#if ctrl.app}
		<details class="sub snapshots">
			<summary>{t('backups_snapshots_heading', { value1: ctrl.snapshots.length })}</summary>
			{#if ctrl.snapshots.length}
				<ul>
					{#each ctrl.snapshots as snap (snap.filename)}
						<li>
							<span>
								<strong>{formatBackupTime(snap.createdAt)}</strong>
								<small>{snap.reason} · {snap.entryCount} · {formatBackupBytes(snap.bytes)}</small>
							</span>
							<button
								type="button"
								class="link-button"
								disabled={ctrl.busy}
								onclick={() =>
									ctrl.restoreSnapshot(snap, (heading, lines) => confirmChange.ask(heading, lines))}
							>
								{t('backups_restore_point')}
							</button>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="hint">{t('backups_snapshots_empty')}</p>
			{/if}
		</details>

		<div class="sub">
			<button type="button" class="link-button settings-link" onclick={ctrl.openAppSettings}>
				{t('backups_open_app_settings')}
			</button>
		</div>
	{/if}
</section>
<ConfirmChange
	bind:this={confirmDiscard}
	destructive
	confirm={t('entry_discard')}
	cancel={t('backups_import_cancel')}
/>
<ConfirmChange
	bind:this={confirmChange}
	eyebrow={t('backups_title')}
	confirm={t('backups_restore_point')}
	cancel={t('backups_import_cancel')}
/>

<style>
	.backups {
		display: grid;
		gap: var(--space-3);
	}
	h2 {
		margin: 0;
	}
	.summary {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.sub {
		display: grid;
		gap: var(--space-2);
		padding-top: var(--space-3);
		border-top: 1px solid var(--rule);
	}
	.settings-link {
		justify-self: start;
	}
	.sub .hint {
		margin: 0;
	}
	.good-note {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--good);
		font-weight: 600;
	}
	.dead-letter {
		display: grid;
		gap: var(--space-2);
	}
	.dead-letter p {
		margin: 0;
	}
	.dead-letter-list {
		overflow-wrap: anywhere;
		margin: var(--space-1) 0 0;
		padding-inline-start: 1.25rem;
		font-size: var(--text-sm);
	}
	.snapshots summary {
		cursor: pointer;
		font-weight: 600;
	}
	.snapshots ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--space-2);
	}
	.snapshots li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--space-2);
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
		font-size: var(--text-sm);
	}
	.snapshots li span {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.snapshots li small {
		color: var(--ink-soft);
	}
</style>
