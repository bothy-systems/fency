<script lang="ts">
	// Desktop & venue LAN (fency.local/opp3) OpenPiste Level 3 + Level 2 scoreboard.
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Opp3Board from '@fency/organizer/Opp3Board.svelte';
	import { applyOpp3Query, readOpp3Query, type Opp3UrlParams } from '@fency/organizer/opp3-query';
	import { onStripViewEvent } from '@fency/organizer/vault';

	let hydrated = false;
	afterNavigate(() => {
		hydrated = true;
	});

	$effect(() =>
		onStripViewEvent({
			onNavigate: (url) => {
				if (
					(url.startsWith('/pistes/') || url === '/opp3' || url.startsWith('/opp3?')) &&
					!url.includes('..')
				) {
					void goto(url);
				}
			}
		})
	);

	const query = $derived(readOpp3Query(page.url));

	function syncDesktopUrl(next: Opp3UrlParams) {
		if (!hydrated) return;
		try {
			replaceState(applyOpp3Query(page.url.href, next), page.state);
		} catch {
			// Router not ready yet.
		}
	}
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
	onurlchange={syncDesktopUrl}
/>
