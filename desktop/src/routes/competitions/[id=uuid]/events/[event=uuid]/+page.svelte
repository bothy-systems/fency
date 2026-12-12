<script lang="ts">
	import { page } from '$app/state';
	import Event from '@fency/organizer/event/Event.svelte';
</script>

{#key page.params.event}
	<Event competition={page.params.id ?? ''} event={page.params.event ?? ''} />
{/key}
