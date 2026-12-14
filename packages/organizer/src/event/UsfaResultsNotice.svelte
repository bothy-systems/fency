<script lang="ts">
	// Inline validation warning shown when a USA Fencing .results export has fencers or referees
	// missing a 9-digit USA Fencing member number.
	import { Notice } from '@fency/design/ui';
	import type { UsfaValidationIssue } from '@fency/rules/export';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();

	let {
		issues,
		showEvent = false,
		onDownloadAnyway,
		onDismiss
	}: {
		issues: readonly UsfaValidationIssue[];
		showEvent?: boolean;
		onDownloadAnyway?: () => unknown;
		onDismiss: () => unknown;
	} = $props();

	const missing = $derived(
		issues.filter((i) => i.kind === 'missing-fencer-id' || i.kind === 'missing-referee-id')
	);
</script>

{#if missing.length}
	<div class="usfa-notice no-print">
		<Notice tone="warn" role="alert">
			<div class="body">
				<p>{t('usfa_results_missing_heading')}</p>
				<ul>
					{#each missing as issue (`${issue.kind}:${issue.eventTitle ?? ''}:${issue.personName ?? ''}`)}
						<li>
							{#if issue.kind === 'missing-referee-id'}
								{t('usfa_results_missing_referee', { value1: issue.personName ?? '' })}
							{:else if showEvent && issue.eventTitle}
								{t('usfa_results_missing_fencer_event', {
									value1: issue.personName ?? '',
									value2: issue.eventTitle
								})}
							{:else}
								{t('usfa_results_missing_fencer', { value1: issue.personName ?? '' })}
							{/if}
						</li>
					{/each}
				</ul>
				<div class="actions">
					{#if onDownloadAnyway}
						<button type="button" class="button quiet" onclick={onDownloadAnyway}>
							{t('usfa_results_download_anyway')}
						</button>
					{/if}
					<button type="button" class="link-button" onclick={onDismiss}>
						{t('live_alerts_dismiss')}
					</button>
				</div>
			</div>
		</Notice>
	</div>
{/if}

<style>
	.usfa-notice {
		margin-bottom: var(--space-3);
	}
	.body p {
		margin: 0 0 var(--space-2);
	}
	.body ul {
		margin: 0 0 var(--space-2);
		padding-inline-start: 1.25rem;
		font-size: var(--text-sm);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
</style>
