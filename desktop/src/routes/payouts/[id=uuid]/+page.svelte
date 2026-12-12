<script lang="ts">
	import { page } from '$app/state';
	import Payout from '@fency/organizer/Payout.svelte';
</script>

{#key page.params.id}
	<Payout id={page.params.id ?? ''} connected={page.url.searchParams.has('connected')} />
{/key}
