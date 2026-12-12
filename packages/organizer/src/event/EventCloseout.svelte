<script lang="ts">
	import { CopyButton } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	import { useOrganizer, type Competition } from '../organizer.ts';
	import type { CompetitionSessionStore } from '../stores/competition-session.svelte.ts';
	import { finalBackup } from './closeout.ts';
	const { t, locale, path } = useI18n();
	const organizer = useOrganizer();
	let {
		eventId,
		competition,
		session,
		visibilityUrl,
		clashes,
		final,
		revision
	}: {
		eventId: string;
		competition: Competition;
		session: CompetitionSessionStore;
		visibilityUrl: string;
		clashes: number;
		final: boolean;
		revision: string;
	} = $props();

	const lan = $derived(organizer.lan?.());
	const mode = $derived(lan?.competitionId === competition.id ? lan.mode : null);
	const uplink = $derived(mode === 'host' ? organizer.uplink?.() : null);
	const synced = $derived(mode === 'host' ? uplink?.lastSyncedAt : session.lastSyncedAt);
	// A joined desk can confirm receipt by the local server only.
	const shareable = $derived(
		competition.published &&
			competition.slug &&
			organizer.account() &&
			session.ready &&
			session.connected &&
			synced &&
			!session.saving &&
			!session.unsaved &&
			!session.waiting &&
			!session.unsent &&
			!session.authExpired &&
			!clashes &&
			(!mode || (mode === 'host' && uplink?.status === 'online' && !uplink.pending))
	);
	// Stable even when two events have the same title.
	const link = $derived(
		(organizer.base || (typeof window !== 'undefined' ? window.location.origin : '')) +
			path('/live/' + competition.slug + '/' + eventId) +
			'#results'
	);

	const time = (date: Date) =>
		date.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
	const publication = $derived(
		(competition.published ? t('published_2ef42e') : t('not_published_c65200')) +
			(competition.test ? ' · ' + t('competition_test') : '')
	);
	const backups = $derived(path('/competitions/' + competition.id) + '#competition-backups');
	let snapshot = $state<string | null>();
	let manual = $state(false);
	let retry = $state(0);
	const eligible = $derived(
		final && session.ready && !session.saving && !session.unsaved && !clashes
	);
	$effect(() => {
		if (!organizer.desktop.available || !eligible || !revision) return;
		const attempt = retry;
		const id = competition.id;
		let active = true;
		snapshot = undefined;
		const timer = setTimeout(
			() => {
				void finalBackup(organizer.desktop.vault, id, () => active)
					.then((at) => {
						if (active) snapshot = at;
					})
					.catch(() => {
						if (active) snapshot = null;
					});
			},
			attempt ? 0 : 350
		);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	});
</script>

<div class="closeout no-print">
	{#if clashes}<a class="issue" href="#settle"
			>{t('value1_to_settle_99b84c', { value1: clashes })}</a
		>{/if}
	<a href={visibilityUrl} title={t('aud_review')} aria-label={t('aud_review') + ' · ' + publication}
		>{publication}</a
	>
	{#if shareable}
		<CopyButton
			compact
			value={link}
			label={t('share_copy_link')}
			copiedLabel={t('share_copied')}
			onfailure={() => (manual = true)}
		/>
		{#if manual}<input
				aria-label={t('live_results_8630f0')}
				readonly
				value={link}
				onfocus={(e) => e.currentTarget.select()}
			/>{/if}
	{/if}
	{#if final}
		{#if !session.unsaved && (organizer.account() || mode === 'client')}
			{#if synced}
				<span
					>{mode === 'client' ? t('local_server_title') : t('closeout_sync')} · {time(
						new Date(synced)
					)}</span
				>
			{/if}
		{/if}
		<a href={backups}
			>{eligible && snapshot
				? t('backups_last_snapshot', { value1: time(new Date(snapshot)) })
				: t('backups_title')}</a
		>
		{#if eligible && snapshot === null}
			<span class="issue" role="alert">{t('closeout_failed')}</span>
			<button type="button" class="link-button" onclick={() => retry++}
				>{t('backups_save_now')}</button
			>
		{/if}
	{/if}
</div>

<style>
	.closeout {
		display: flex;
		align-items: center;
		gap: var(--space-1) var(--space-3);
		flex-wrap: wrap;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		color: var(--ink-soft);

		overflow-wrap: anywhere;
	}
	input {
		max-width: 100%;
		min-width: 0;
	}
	.issue {
		font-weight: 700;
		color: var(--bad);
	}
</style>
