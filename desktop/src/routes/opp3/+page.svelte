<script lang="ts">
	// Desktop & venue LAN (fency.local/opp3) OpenPiste Level 3 + Level 2 scoreboard.
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Opp3Board from '@fency/organizer/Opp3Board.svelte';
	import { applyOpp3Query, readOpp3Query } from '@fency/organizer/opp3-query';

	const query = $derived(readOpp3Query(page.url));
</script>

<Opp3Board
	initialBroker={query.broker}
	initialPrefix={query.prefix}
	initialCompetition={query.competition}
	initialView={query.view}
	initialPiste={query.piste}
	kiosk={query.kiosk}
	overlay={query.overlay}
	initialMirror={query.mirror}
	onurlchange={(next) => replaceState(applyOpp3Query(page.url.href, next), page.state)}
/>
