<script lang="ts">
	import { page } from '$app/state';
	import Machines from '@fency/organizer/Machines.svelte';
</script>

<Machines id={page.params.id ?? ''} />
