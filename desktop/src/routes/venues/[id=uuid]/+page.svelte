<script lang="ts">
	import { page } from '$app/state';
	import Venue from '@fency/organizer/Venue.svelte';
</script>

{#key page.params.id}<Venue id={page.params.id ?? ''} />{/key}
