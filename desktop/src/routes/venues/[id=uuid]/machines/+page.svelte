<script lang="ts">
	import { page } from '$app/state';
	import VenueMachines from '@fency/organizer/VenueMachines.svelte';
</script>

{#key page.params.id}<VenueMachines venueId={page.params.id ?? ''} />{/key}
