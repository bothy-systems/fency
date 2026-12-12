<script lang="ts">
	// The organiser's saved venues: /venues.
	import { EmptyState } from '@fency/design/ui';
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
		<div class="head">
			<h1>{t('your_venues')}</h1>
			<a class="button" href={pagePath('/venues/new')}>{t('venue_add')}</a>
		</div>
		{#if data.venues.length}
			<ul aria-label={t('your_venues')}>
				{#each data.venues as venue (venue.id)}
					<li class="panel">
						<h2><a href={pagePath(`/venues/${venue.id}`)}>{venue.name}</a></h2>
						<p class="hint">
							{#if venue.pistes.length}
								{t('venue_pistes_count_plural', { count: venue.pistes.length })} · {writePistes(
									venue.pistes
								)}
							{:else}
								{t('venue_no_pistes')}
							{/if}
						</p>
						<p class="hint">
							{venue.screens.length
								? t('venue_screens_count_plural', { count: venue.screens.length })
								: t('venue_no_screens')}
						</p>
					</li>
				{/each}
			</ul>
		{:else}
			<EmptyState message={t('venue_empty')}>
				{#snippet action()}
					<a class="button" href={pagePath('/venues/new')}>{t('venue_add')}</a>
				{/snippet}
			</EmptyState>
		{/if}
	</main>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	ul {
		display: grid;
		gap: var(--space-3);
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
		margin: var(--space-3) 0;
		padding: 0;
		list-style: none;
	}
	li {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	li p {
		margin: var(--space-1) 0;
	}
</style>
