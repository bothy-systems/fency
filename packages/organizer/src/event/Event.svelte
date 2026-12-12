<script lang="ts" module>
	export type { EventData } from '../data/api.ts';
</script>

<script lang="ts">
	// An event, run on this laptop: /competitions/[id]/events/[event]. What it is comes from the
	// API, kept here so it opens with no connection (../organizer.ts); what happens in it is the
	// competition's log (../stores/competition-session.svelte.ts), which EventController runs.
	import { organizerScope } from '../data/api.ts';
	import { Resource } from '../data/resource.svelte.ts';
	import { useOrganizer } from '../organizer.ts';
	import Unreachable from '../Unreachable.svelte';
	import EventPage from './EventPage.svelte';

	let { competition, event }: { competition: string; event: string } = $props();
	const organizer = useOrganizer();
	const resource = new Resource(
		() => organizer.api.competitions.getEvent(competition, event),
		organizer.cache,
		() => [`event:${event}`, `competition:${competition}`],
		() => `${competition}|${event}|${organizerScope(organizer)}`
	);
	$effect(() => resource.connect());
</script>

{#if resource.data}
	{#key resource.data.event.id}<EventPage data={resource.data} />{/key}
{:else if resource.failed}
	<Unreachable onretry={() => void resource.refresh()} />
{/if}
