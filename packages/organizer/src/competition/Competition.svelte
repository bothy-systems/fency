<script lang="ts" module>
	export type { EventData } from '../data/api.ts';
</script>

<script lang="ts">
	// An event, run on this laptop: /tournaments/[id]/competitions/[competition]. What it is comes from the
	// API, kept here so it opens with no connection (../organizer.ts); what happens in it is the
	// competition's log (../stores/competition-session.svelte.ts), which EventController runs.
	import { organizerScope } from '../data/api.ts';
	import { Resource } from '../data/resource.svelte.ts';
	import { useI18n } from '../i18n/index.ts';
	import { useEventProgress } from '../navigation.ts';
	import { useOrganizer } from '../organizer.ts';
	import Unreachable from '../Unreachable.svelte';
	import EventPage from './CompetitionPage.svelte';

	let { competition, event }: { competition: string; event: string } = $props();
	const organizer = useOrganizer();
	const nav = useEventProgress();
	const { title } = useI18n();
	const resource = new Resource(
		() => organizer.api.competitions.getEvent(competition, event),
		organizer.cache,
		() => [`event:${event}`, `competition:${competition}`],
		() => `${competition}|${event}|${organizerScope(organizer)}`
	);
	$effect(() => resource.connect());
	// The route announcer reads the document title before the event request resolves.
	const pageTitle = $derived(
		resource.data?.event.id === event
			? title(resource.data.event) + ' · ' + resource.data.competition.name
			: nav.routeTitle?.(competition, event)
	);
</script>

<svelte:head
	>{#if pageTitle}<title>{pageTitle}</title>{/if}</svelte:head
>

{#if resource.data?.event.id === event}
	{#key resource.data.event.id}<EventPage
			data={resource.data}
			settled={(retry) => (retry ? resource.refresh() : resource.settled())}
		/>{/key}
{:else if resource.failed}
	<Unreachable onretry={() => void resource.refresh()} />
{/if}
