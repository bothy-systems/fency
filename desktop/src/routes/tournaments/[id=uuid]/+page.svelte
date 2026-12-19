<script lang="ts">
	import { page } from '$app/state';
	import Competition from '@fency/organizer/Tournament.svelte';
</script>

{#key page.params.id}<Competition id={page.params.id ?? ''} />{/key}
