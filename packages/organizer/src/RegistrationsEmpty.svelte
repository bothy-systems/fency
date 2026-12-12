<script lang="ts">
	import { useI18n } from './i18n/index.ts';
	import ShareCompetition from './ShareCompetition.svelte';
	import { useOrganizer } from './organizer.ts';

	const { path: pagePath, t } = useI18n();
	const organizer = useOrganizer();

	let {
		published = false,
		slug = '',
		name = '',
		dateLine = '',
		onOpenEntries
	}: {
		published?: boolean;
		slug?: string;
		name?: string;
		dateLine?: string;
		onOpenEntries?: () => void;
	} = $props();
</script>

<section class="panel empty-panel" id="registrations" aria-labelledby="registrations-heading">
	<h2 id="registrations-heading">{t('org_reg_heading')}</h2>
	<p class="hint empty-copy">{t('org_reg_empty')}</p>
	<div class="empty-actions">
		{#if onOpenEntries}
			<button type="button" class="button quiet" onclick={onOpenEntries}>
				{t('org_reg_empty_setup')}
			</button>
		{/if}
		{#if published && slug}
			<a
				class="button quiet"
				href={`${organizer.base}${pagePath('/live/' + slug + '/enter')}`}
				target={organizer.base && '_blank'}
			>
				{t('entries_enter_online_button')}
			</a>
		{/if}
	</div>
	{#if published && slug}
		<div class="empty-share">
			<ShareCompetition
				{slug}
				{name}
				{dateLine}
				kind="entries"
				heading={t('share_entries_heading')}
				compact
			/>
		</div>
	{/if}
</section>

<style>
	h2 {
		margin: 0;
	}
	.empty-panel {
		max-width: 48rem;
	}
	.empty-copy {
		margin: var(--space-2) 0 var(--space-3);
	}
	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.empty-share {
		margin-top: var(--space-3);
		padding-top: var(--space-3);
		border-top: 1px solid var(--rule);
	}
</style>
