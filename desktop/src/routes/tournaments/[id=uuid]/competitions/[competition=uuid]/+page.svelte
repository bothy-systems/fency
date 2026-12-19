<script lang="ts">
	import { page } from '$app/state';
	import Event from '@fency/organizer/event/Event.svelte';
</script>

{#key page.params.competition}
	<Event competition={page.params.id ?? ''} event={page.params.competition ?? ''} />
{/key}
