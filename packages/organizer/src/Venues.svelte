<script lang="ts">
	// The organiser's saved venues: /venues.
	import { EmptyState, PageHead, RecordList } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, t } = useI18n();
	import { writePistes } from '@fency/rules/pistes';
	import { organizerScope } from './data/api.ts';
	import { Resource } from './data/resource.svelte.ts';
	import { useOrganizer } from './organizer.ts';
	import Unreachable from './Unreachable.svelte';

	const organizer = useOrganizer();
	const resource = new Resource(
		() => organizer.api.venues.list(),
		organizer.cache,
		['venues'],
		() => organizerScope(organizer)
	);
	const data = $derived(resource.data);
	$effect(() => resource.connect());
</script>

<svelte:head><title>{t('your_venues_title')}</title></svelte:head>
{#if resource.failed && !data}<Unreachable onretry={() => void resource.refresh()} />{/if}
{#if data}
	<main class="wrap page-body">
		<PageHead title={t('your_venues')}>
			{#snippet actions()}
				{#if data.venues.length}<a class="button" href={pagePath('/venues/new')}>{t('venue_add')}</a
					>{/if}
			{/snippet}
		</PageHead>
		{#if data.venues.length}
			<RecordList
				label={t('your_venues')}
				items={data.venues}
				href={(venue) => pagePath(`/venues/${venue.id}`)}
				name={(venue) => venue.name}
			>
				{#snippet meta(venue)}
					{#if venue.pistes.length}
						{t('venue_pistes_count_plural', { count: venue.pistes.length })} · {writePistes(
							venue.pistes
						)}
					{:else}
						{t('venue_no_pistes')}
					{/if}
				{/snippet}
				{#snippet status(venue)}
					<span class="work-meta"
						>{venue.screens.length
							? t('venue_screens_count_plural', { count: venue.screens.length })
							: t('venue_no_screens')}</span
					>
				{/snippet}
			</RecordList>
		{:else}
			<EmptyState message={t('venue_empty')}>
				{#snippet action()}
					<a class="button" href={pagePath('/venues/new')}>{t('venue_add')}</a>
				{/snippet}
			</EmptyState>
		{/if}
	</main>
{/if}
