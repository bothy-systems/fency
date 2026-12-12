<script lang="ts">
	// Offline fency.local referee & check-in desk route served directly to phones/tablets on the venue LAN.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { useI18n } from '@fency/organizer/i18n';
	const { t } = useI18n();
	import RefereeView, { type RefereeEvent } from '@fency/organizer/referee/RefereeView.svelte';
	import { readLanSession, writeLanSession } from '@fency/organizer/lan';

	const competitionId = $derived(page.params.id ?? '');
	let session = $state(readLanSession());
	let data = $state<{
		competition: { id: string; name: string };
		events: RefereeEvent[];
		payments: Record<string, 'paid' | 'free' | 'refunded' | 'disputed'>;
		desk: boolean;
		me: { id: string; label: string };
		devicePrefix: string;
	} | null>(null);
	let problem = $state('');

	$effect(() => {
		const id = competitionId;
		const active = session;
		if (!id || !active || active.competitionId !== id) {
			void goto('/join');
			return;
		}
		const base = active.base.replace(/\/+$/, '');
		void fetch(`${base}/api/lan/referee/${id}`, {
			headers: { authorization: `Bearer ${active.token}` }
		})
			.then(async (res) => {
				if (res.status === 401 || res.status === 403) {
					writeLanSession(null);
					session = null;
					problem = t('local_server_revoked_notice');
					return;
				}
				if (!res.ok) throw new Error(`local server answered ${res.status}`);
				data = (await res.json()) as NonNullable<typeof data>;
			})
			.catch(() => {
				problem = t('no_connection_82de3a');
			});
	});

	function disconnect() {
		writeLanSession(null);
		session = null;
		void goto('/join');
	}
</script>

<svelte:head>
	{#if !(data && session)}
		<title>{t('fency_f11a5b')}{t('events_2478cc')}</title>
	{/if}
</svelte:head>

{#if data && session}
	<RefereeView
		competition={data.competition}
		events={data.events}
		payments={data.payments}
		desk={data.desk}
		me={data.me}
		devicePrefix={data.devicePrefix}
		streamBase={session.base}
		streamToken={session.token}
		onrevoked={disconnect}
		postLog={(init) =>
			fetch(`${session!.base.replace(/\/+$/, '')}/referee/${data!.competition.id}/log`, {
				...init,
				headers: { authorization: `Bearer ${session!.token}`, ...init.headers }
			})}
	>
		{#snippet header()}
			<header class="lan-bar">
				<strong>{t('fency_f11a5b')}<em>{t('events_2478cc')}</em></strong>
				<button type="button" class="link-button" onclick={disconnect}
					>{t('local_server_leave')}</button
				>
			</header>
		{/snippet}
	</RefereeView>
{:else}
	<main class="narrow">
		<h1 class="sr-only">{t('fency_f11a5b')}{t('events_2478cc')}</h1>
		{#if problem}
			<p class="error" role="alert">{problem}</p>
			<p><a class="button" href="/join">{t('local_server_join_title')}</a></p>
		{:else}
			<p role="status">{t('opening_this_phones_90c691')}</p>
		{/if}
	</main>
{/if}

<style>
	.lan-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: var(--space-2) var(--gutter);
		border-bottom: 1px solid var(--rule);
		background: var(--surface);
	}
	.lan-bar .link-button {
		min-height: 1.5rem;
		padding-block: 0.15rem;
	}
</style>
