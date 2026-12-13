<script lang="ts">
	import { Badge, StatusRow } from '@fency/design/ui';
	import type { CompetitionSessionStore } from './stores/competition-session.svelte.ts';
	import { useOrganizer, type Competition } from './organizer.ts';
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	import { formatBackupTime, openAppSettings } from './controllers/backups.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	import VenueReadiness from './VenueReadiness.svelte';
	const { t, path } = useI18n();
	const organizer = useOrganizer();
	const desk = useDeskStatus();
	let {
		competition,
		session,
		open
	}: {
		competition: Competition;
		session: CompetitionSessionStore;
		open: (tab: 'settings' | 'events', id: string) => void;
	} = $props();
	const vault = $derived(desk.vStatus?.competitionId === competition.id ? desk.vStatus : null);
	const mirror = $derived(desk.config?.mirror);
	const here = $derived(desk.lan?.competitionId === competition.id ? desk.lan : null);
	const host = $derived(here?.mode === 'host');
	const client = $derived(here?.mode === 'client');
	const uplink = $derived(host && desk.account ? desk.uplink : null);
	const pending = $derived(Math.max(session.waiting, uplink?.pending ?? 0));
	const expired = $derived(session.authExpired || uplink?.status === 'auth_expired');
	const connected = $derived(
		host && desk.account ? uplink?.status === 'online' : session.connected
	);
	const pistes = $derived(new Set(competition.pistes?.map((p) => p.trim().toLowerCase())));
	const contacts = $derived(
		desk.activity.filter((p) =>
			pistes.size
				? pistes.has(p.piste.trim().toLowerCase())
				: desk.machines?.competitionId === competition.id
		)
	);
	const reporting = $derived(contacts.filter((p) => p.active).length);
	const machinesUrl = $derived(
		competition.place
			? '/venues/' + competition.place + '/machines'
			: '/competitions/' + competition.id + '/machines'
	);
</script>

<section class="work-section" aria-labelledby="venue-status-heading">
	<h2 id="venue-status-heading">{t('readiness_heading')}</h2>
	<StatusRow label={t('venue_records')}>
		{#if session.unsaved}<strong class="bad">{t('this_laptop_couldnt_3f25c8')}</strong>
			{#if session.ready}<button
					type="button"
					class="link-button"
					onclick={() => session.sync(true)}>{t('try_again_5b5ded')}</button
				>
			{:else}{t('reload_the_page_14b7cb')}{/if}
		{:else if !session.ready}{t('opening_this_laptops_bc820f')}
		{:else if session.unsent}<strong class="bad">{t('changes_not_accepted')}</strong>
			{t('changes_not_accepted_help')}
		{:else if expired}{t('sync_auth_expired')}
		{:else if !desk.account && !client}{host ? t('local_server_title') : t('local_only')}
		{:else if pending || !connected}
			{t('saved_on_this_d0d2b7', {
				value1: pending ? t('value1_to_send_b7e26a', { value1: pending }) : ''
			})}
		{:else if session.saving || uplink?.syncing}{t('saving_23e392')}
		{:else if client}{t('local_server_title')}
		{:else}{t('saved_on_this_441d9b')}{/if}
		{#snippet action()}
			{#if expired}<button class="link-button" onclick={() => organizer.signIn?.()}
					>{t('local_sign_in')}</button
				>
			{:else if (desk.account || client) && (!connected || pending) && !host}<button
					class="link-button"
					onclick={() => session.sync(true)}>{t('try_again_5b5ded')}</button
				>{/if}
		{/snippet}
	</StatusRow>
	<StatusRow label={t('live_results_8630f0')}>
		{competition.published ? t('published_2ef42e') : t('not_published_c65200')}
		{#if desk.localServer?.running && desk.localServer.competitionId === competition.id && desk.localServer.displayPublic}
			<Badge tone="warn">{t('venue_open_tv')}</Badge>
		{/if}
		{#snippet action()}{#if !client}<button
					class="link-button"
					onclick={() =>
						!desk.account && organizer.signIn
							? organizer.signIn()
							: open('events', desk.account ? 'visibility' : 'account')}
					>{desk.account ? t('ux_review') : t('local_sign_in')}</button
				>{/if}{/snippet}
	</StatusRow>
	<StatusRow label={t('backups_title')}>
		{#if vault}
			{vault.lastSnapshotAt
				? t('backups_last_snapshot', { value1: formatBackupTime(vault.lastSnapshotAt) })
				: t('backups_snapshots_empty')}
			{#if vault.deadLetterMetaCount}<strong class="bad"
					>{t('backups_dead_letter_ops', { value1: vault.deadLetterMetaCount })}</strong
				>{/if}
		{:else}–{/if}
		{#snippet action()}<button
				class="link-button"
				aria-label={t('backups_title')}
				onclick={() => open('settings', 'competition-backups')}>{t('ux_review')}</button
			>{/snippet}
	</StatusRow>
	<StatusRow label={t('venue_mirror')}>
		{#if mirror?.configured}
			{#if !mirror.ok}<strong class="bad">{t('status_bar_mirror_bad')}</strong
				>{:else if mirror.lastMirroredAt}{formatBackupTime(mirror.lastMirroredAt)}{:else}{t(
					'venue_mirror_wait'
				)}{/if}
		{:else}{t('de_threshold_off')}{/if}
		{#snippet action()}<button class="link-button" onclick={openAppSettings}
				>{t('app_settings_title')}</button
			>{/snippet}
	</StatusRow>
	<StatusRow label={t('scoring_machines')}>
		{#if desk.machinesErr}<strong class="bad">{t('status_bar_machines_err')}</strong>
		{:else if desk.machinesOk}{t('readiness_cyrano_ok')}{:else}{t('readiness_opp2_stopped')}{/if}
		· {t('venue_detected')}
		{contacts.length}
		{#if contacts.length && pistes.size}<Badge tone={reporting === pistes.size ? 'good' : 'neutral'}
				>{t('venue_reporting', { value1: reporting, value2: pistes.size })}</Badge
			>{/if}
		{#snippet action()}<a aria-label={t('scoring_machines')} href={path(machinesUrl)}
				>{t('ux_review')}</a
			>{/snippet}
	</StatusRow>
	<details><summary>{t('readiness_network')} · {t('ux_more')}</summary><VenueReadiness /></details>
</section>

<style>
	h2 {
		margin: 0;
		font-size: var(--text);
	}
	summary {
		color: var(--link);
		font-size: var(--text-sm);
		padding-top: var(--space-2);
	}
	details[open] summary {
		margin-bottom: var(--space-2);
	}
	.bad {
		color: var(--bad);
	}
</style>
