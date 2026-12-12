<script lang="ts">
	// Venue-scoped scoring machines page (/venues/[id]/machines): loads the saved venue's pistes,
	// permanent TV URL, and linked competitions, auto-selecting the active competition (with a
	// compact inline switcher when multiple competitions exist) before rendering <Machines />.
	import { untrack } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, dates, t } = useI18n();
	import { organizerScope } from './data/api.ts';
	import { Resource } from './data/resource.svelte.ts';
	import Machines from './Machines.svelte';
	import { useOrganizer } from './organizer.ts';
	import Unreachable from './Unreachable.svelte';

	let { venueId }: { venueId: string } = $props();
	const organizer = useOrganizer();

	const resource = new Resource(
		() => organizer.api.venues.get(venueId),
		organizer.cache,
		() => [`venue:${venueId}`],
		() => `${venueId}|${organizerScope(organizer)}`
	);
	const data = $derived(resource.data);
	let activeCompetitionId = $state('');

	$effect(() => resource.connect());

	$effect(() => {
		void venueId;
		activeCompetitionId = '';
	});

	$effect(() => {
		const loaded = resource.data;
		if (!loaded) return;
		const current = untrack(() => activeCompetitionId);
		if (!current || !loaded.competitions.some((one) => one.id === current)) {
			const today = new Date().toISOString().slice(0, 10);
			const linked = loaded.competitions.filter((one) => one.place === loaded.venue.id);
			const live =
				linked.find((one) => one.starts <= today && one.ends >= today) ??
				linked[0] ??
				loaded.competitions[0];
			activeCompetitionId = live?.id ?? '';
		}
	});

	const origin = $derived(
		organizer.base || (globalThis.location ? globalThis.location.origin : '')
	);
	const permanentBase = $derived(
		data?.venue.slug && organizer.account()
			? `${origin}${pagePath(`/live/venue/${data.venue.slug}/pistes`)}`
			: ''
	);
</script>

{#if resource.failed && !data}<Unreachable onretry={() => void resource.refresh()} />{/if}
{#if data}
	{@const venue = data.venue}
	<Machines
		id={activeCompetitionId}
		venuePistes={venue.pistes}
		screens={venue.screens}
		venueHallUrl={permanentBase}
	>
		{#snippet top()}
			<div class="venue-bar">
				<p class="crumb">
					<a href={pagePath(`/venues/${venue.id}`)}>← {venue.name}</a>
				</p>
				{#if data && data.competitions.length > 0}
					<div class="comp-pick">
						<label for="venue-machines-comp">{t('your_competitions_f7d095')}</label>
						<select id="venue-machines-comp" bind:value={activeCompetitionId}>
							{#each data.competitions as comp (comp.id)}
								<option value={comp.id}>
									{comp.name} ({dates(comp)})
								</option>
							{/each}
						</select>
					</div>
				{/if}
			</div>
		{/snippet}
	</Machines>
{/if}

<style>
	.venue-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.crumb {
		margin: 0;
	}
	.comp-pick {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		font-size: var(--text-sm);
	}
	.comp-pick label {
		font-size: var(--text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
	}
	.comp-pick select {
		width: auto;
		max-width: 22rem;
	}
</style>
