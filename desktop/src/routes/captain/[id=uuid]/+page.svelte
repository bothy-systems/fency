<script lang="ts">
	// Offline fency.local captain route served directly to phones on the venue Wi-Fi.
	// Uses the exact same 4-character team code as fency.events, validated against the local log.
	import type { ComponentProps } from 'svelte';
	import { page } from '$app/state';
	import { useI18n } from '@fency/organizer/i18n';
	const { t } = useI18n();
	import CaptainPortal from '@fency/organizer/CaptainPortal.svelte';
	import CaptainView from '@fency/organizer/CaptainView.svelte';

	type PortalProps = ComponentProps<typeof CaptainPortal>;

	type PortalData = {
		competition: PortalProps['competition'];
		event: PortalProps['event'];
		teams: PortalProps['teams'];
	};

	type SavedCaptain = {
		token: string;
		devicePrefix: string;
		eventId: string;
		teamId: string;
		teamCode: string;
	};

	const competitionId = $derived(page.params.id ?? '');
	const eventParam = $derived(page.url.searchParams.get('event') ?? '');
	const teamParam = $derived(page.url.searchParams.get('team') ?? '');
	const codeParam = $derived(page.url.searchParams.get('code') ?? '');
	const switching = $derived(page.url.searchParams.get('switch') === '1');

	let portal = $state<PortalData | null>(null);
	let active = $state<SavedCaptain | null>(null);
	let expired = $state(false);
	let problem = $state('');

	const storageKey = (compId: string, evId: string) => `fency:lan-captain:${compId}:${evId}`;

	function readSaved(compId: string, evId: string): SavedCaptain | null {
		try {
			const raw = localStorage.getItem(storageKey(compId, evId));
			if (!raw) return null;
			const parsed = JSON.parse(raw) as Partial<SavedCaptain>;
			if (parsed.token && parsed.devicePrefix && parsed.teamId && parsed.eventId === evId) {
				return {
					token: parsed.token,
					devicePrefix: parsed.devicePrefix,
					eventId: parsed.eventId,
					teamId: parsed.teamId,
					teamCode: parsed.teamCode ?? ''
				};
			}
		} catch {
			// Ignore storage errors.
		}
		return null;
	}

	function writeSaved(compId: string, evId: string, value: SavedCaptain | null) {
		try {
			if (value) localStorage.setItem(storageKey(compId, evId), JSON.stringify(value));
			else localStorage.removeItem(storageKey(compId, evId));
		} catch {
			// Ignore storage errors.
		}
	}

	async function unlockOnLan(
		compId: string,
		evId: string,
		teamId: string,
		code: string
	): Promise<SavedCaptain | null> {
		const res = await fetch(`/api/lan/captain/${compId}/unlock`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ eventId: evId, teamId, code })
		});
		if (!res.ok) return null;
		const body = (await res.json()) as Partial<SavedCaptain>;
		if (!body.token || !body.devicePrefix || !body.teamId) return null;
		const saved: SavedCaptain = {
			token: body.token,
			devicePrefix: body.devicePrefix,
			eventId: evId,
			teamId: body.teamId,
			teamCode: body.teamCode ?? code.toUpperCase()
		};
		writeSaved(compId, evId, saved);
		return saved;
	}

	$effect(() => {
		const compId = competitionId;
		if (!compId) return;
		const qs = eventParam ? `?event=${encodeURIComponent(eventParam)}` : '';
		void fetch(`/api/lan/captain/${compId}${qs}`)
			.then(async (res) => {
				if (!res.ok) throw new Error(`Local server answered ${res.status}`);
				const loaded = (await res.json()) as PortalData;
				portal = loaded;
				problem = '';
				if (teamParam && codeParam) {
					const unlocked = await unlockOnLan(compId, loaded.event.id, teamParam, codeParam);
					if (unlocked) {
						active = unlocked;
						expired = false;
						return;
					}
					expired = true;
					writeSaved(compId, loaded.event.id, null);
					active = null;
					return;
				}
				if (!switching) {
					active = readSaved(compId, loaded.event.id);
				} else {
					active = null;
				}
			})
			.catch(() => {
				problem = t('no_connection_82de3a');
			});
	});

	function handleRevoked() {
		if (portal) writeSaved(portal.competition.id, portal.event.id, null);
		active = null;
		expired = true;
	}
</script>

<svelte:head>
	{#if !portal}
		<title>{t('fency_f11a5b')}{t('events_2478cc')}</title>
	{/if}
</svelte:head>

{#if portal && active}
	<CaptainView
		competition={portal.competition}
		event={portal.event}
		teamId={active.teamId}
		teamCode={active.teamCode}
		devicePrefix={active.devicePrefix}
		streamBase={typeof window !== 'undefined' ? window.location.origin : ''}
		streamToken={active.token}
		onrevoked={handleRevoked}
		switchHref={`/captain/${portal.competition.id}?event=${encodeURIComponent(portal.event.id)}&switch=1`}
		postLog={async (init) => {
			const res = await fetch(`/captain/${portal!.competition.id}/log`, {
				...init,
				headers: { authorization: `Bearer ${active!.token}`, ...init.headers }
			});
			if (res.status === 401) handleRevoked();
			return res;
		}}
	/>
{:else if portal}
	<CaptainPortal
		competition={portal.competition}
		event={portal.event}
		teams={portal.teams}
		{expired}
		unlock={async (teamId, code) => {
			const unlocked = await unlockOnLan(portal!.competition.id, portal!.event.id, teamId, code);
			if (!unlocked) return null;
			active = unlocked;
			expired = false;
			return `/captain/${portal!.competition.id}?event=${encodeURIComponent(portal!.event.id)}`;
		}}
	/>
{:else}
	<main class="narrow">
		<h1 class="sr-only">{t('fency_f11a5b')}{t('events_2478cc')}</h1>
		{#if problem}
			<p class="error" role="alert">{problem}</p>
		{:else}
			<p role="status">{t('opening_this_phones_90c691')}</p>
		{/if}
	</main>
{/if}
