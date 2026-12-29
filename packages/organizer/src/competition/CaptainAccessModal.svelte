<script lang="ts">
	import { ConfirmChange } from '@fency/design/ui';
	// Organiser Captain Access dialog: one venue QR + printable cut-out captain cards + all-team
	// 4-char codes, fullscreen table-readable QR view, email invite, and instant code rotation.
	import { tick } from 'svelte';
	import { CopyButton, Modal, QrCode, printScoped } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { put } from '@fency/rules/competition';
	import { generateCaptainCode, type Team } from '@fency/rules/team';
	import { useOrganizer } from '../organizer.ts';
	import {
		buildLocalCaptainLinks,
		fetchAllCaptainLinks,
		fetchOneCaptainLink,
		sendCaptainInviteEmail,
		type CaptainLinksMap
	} from './captain-links.ts';
	import CaptainFocusQr from './CaptainFocusQr.svelte';
	import CaptainPrintSheets from './CaptainPrintSheets.svelte';

	let {
		competitionId,
		event,
		eventTitle = '',
		teams,
		initialTeamId = null,
		set,
		onclose
	}: {
		competitionId: string;
		event: string;
		eventTitle?: string;
		teams: Team[];
		/** When set (e.g. from TeamMatchSheet), opens directly on that team's large QR view. */
		initialTeamId?: string | null;
		set: (sets: [string, unknown][]) => unknown;
		onclose: () => void;
	} = $props();

	const organizer = useOrganizer();
	const signedIn = $derived(Boolean(organizer.account()));
	let hostOrigin = $state('');
	$effect(() => {
		const lan = organizer.lan?.();
		if (lan?.mode !== 'host' || lan.competitionId !== competitionId) {
			hostOrigin = '';
			return;
		}
		void organizer.desktop.localServer
			.status()
			.then((st) => {
				hostOrigin = st ? (organizer.desktop.localServer.primaryOrigin(st) ?? '') : '';
			})
			.catch(() => {
				hostOrigin = '';
			});
	});
	const localOrigin = $derived.by(() => {
		const lan = organizer.lan?.();
		if (!lan || lan.competitionId !== competitionId) return '';
		if (lan.mode === 'host') return hostOrigin;
		return lan.base || (typeof window !== 'undefined' ? window.location.origin : '');
	});

	let portalUrl = $state('');
	let linksByTeam = $state<CaptainLinksMap>({});
	const currentLinks = $derived(
		Object.fromEntries(
			teams.flatMap((team) => {
				const link = linksByTeam[team.id];
				return link && link.code === team.captainCode ? [[team.id, link] as const] : [];
			})
		)
	);
	let loading = $state(false);
	let loadError = $state('');
	let focusedTeamId = $state<string | null>(null);
	let emailOpenFor = $state<string | null>(null);
	let emailAddress = $state('');
	let emailStatus = $state<{ teamId: string; ok: boolean; text: string } | null>(null);
	let emailSending = $state(false);
	let printMode = $state<'cards' | 'poster' | null>(null);

	$effect(() => {
		focusedTeamId = initialTeamId;
	});

	const focusedTeam = $derived(
		focusedTeamId ? (teams.find((one) => one.id === focusedTeamId) ?? null) : null
	);

	function withCode(team: Team, captainCode: string) {
		const { id, present: _present, ...details } = team;
		return put('team', event, id, { ...details, captainCode });
	}
	// Backfill 4-char codes for any legacy teams missing one, in one atomic CRDT write.
	$effect(() => {
		const missing = teams.filter((one) => !one.captainCode);
		if (!missing.length) return;
		const used = new Set(teams.map((one) => one.captainCode).filter((c): c is string => !!c));
		const writes: [string, unknown][] = missing.map((team) => {
			const captainCode = generateCaptainCode(used);
			used.add(captainCode);
			return withCode(team, captainCode);
		});
		void set(writes);
	});

	function applyLocalLinks(base: string) {
		const local = buildLocalCaptainLinks(base, competitionId, event, teams);
		portalUrl = local.portalUrl;
		linksByTeam = local.linksByTeam;
	}

	async function loadAllLinks() {
		if (!signedIn) {
			applyLocalLinks(localOrigin || (typeof window !== 'undefined' ? window.location.origin : ''));
			return;
		}
		loading = true;
		loadError = '';
		const loaded = await fetchAllCaptainLinks(organizer, competitionId, event);
		loading = false;
		if (loaded) {
			portalUrl = loaded.portalUrl;
			linksByTeam = loaded.linksByTeam;
		} else if (localOrigin) {
			applyLocalLinks(localOrigin);
		} else {
			loadError = t('team_captain_qr_error');
		}
	}

	async function refreshOneLink(teamId: string, code: string) {
		if (!signedIn) {
			if (localOrigin) applyLocalLinks(localOrigin);
			return;
		}
		const body = await fetchOneCaptainLink(organizer, competitionId, event, teamId, code);
		if (!body) {
			if (localOrigin) applyLocalLinks(localOrigin);
			return;
		}
		if (!teams.some((team) => team.id === teamId && team.captainCode === code)) return;
		if (body.portalUrl) portalUrl = body.portalUrl;
		if (body.url) {
			linksByTeam = { ...linksByTeam, [teamId]: { url: body.url, code: body.code ?? code } };
		}
	}

	$effect(() => {
		void loadAllLinks();
	});

	// Keep links synced when codes are backfilled locally before server sync completes.
	$effect(() => {
		if (!signedIn || !portalUrl) return;
		for (const team of teams) {
			const code = team.captainCode ?? '';
			const known = linksByTeam[team.id];
			if (code && (!known || known.code !== code)) {
				void refreshOneLink(team.id, code);
			}
		}
	});

	let confirmChange: ConfirmChange;
	async function rotateCode(team: Team) {
		const original = event;
		const code = team.captainCode;
		if (
			!(await confirmChange.ask(t('team_captain_rotate_code') + ' · ' + team.name, [
				t('staff_captain_warning')
			]))
		)
			return;
		const current = teams.find((one) => one.id === team.id);
		if (original !== event || !current || current.captainCode !== code) return;
		const used = new Set(teams.map((one) => one.captainCode).filter((c): c is string => !!c));
		const nextCode = generateCaptainCode(used);
		await set([withCode(current, nextCode)]);
	}
	async function sendInviteEmail(team: Team, to: string): Promise<boolean> {
		emailSending = true;
		emailStatus = null;
		try {
			const ok = await sendCaptainInviteEmail(organizer, competitionId, {
				event,
				team: team.id,
				email: to,
				code: team.captainCode ?? ''
			});
			emailStatus = {
				teamId: team.id,
				ok,
				text: ok ? t('team_captain_email_sent') : t('team_captain_email_error')
			};
			return ok;
		} finally {
			emailSending = false;
		}
	}

	async function sendEmailInvite(team: Team, submitted: SubmitEvent) {
		submitted.preventDefault();
		const to = emailAddress.trim();
		if (!to) return;
		if (await sendInviteEmail(team, to)) {
			emailAddress = '';
			emailOpenFor = null;
		}
	}

	let cardsEl = $state<HTMLElement | undefined>(undefined);
	let posterEl = $state<HTMLElement | undefined>(undefined);

	async function triggerPrint(mode: 'cards' | 'poster') {
		printMode = mode;
		await tick();
		printScoped(mode === 'cards' ? (cardsEl ?? null) : (posterEl ?? null));
		printMode = null;
	}
</script>

<ConfirmChange
	bind:this={confirmChange}
	cancel={t('warn_edit_cancel')}
	confirm={t('team_captain_rotate_code')}
/>
<Modal
	titleId="captain-access-title"
	title={focusedTeam
		? t('team_captain_qr_title', { value1: focusedTeam.name })
		: t('team_captain_access_heading')}
	subtitle={focusedTeam ? '' : t('team_captain_access_help')}
	closeLabel={t('derive_close')}
	hideOnPrint={true}
	{onclose}
>
	{#snippet headerExtra()}
		{#if focusedTeam && !initialTeamId}
			<button type="button" class="button quiet" onclick={() => (focusedTeamId = null)}>
				{t('team_captain_all_teams')}
			</button>
		{/if}
	{/snippet}

	{#if loadError}
		<p class="error" role="alert">{loadError}</p>
	{/if}

	{#if focusedTeam}
		{@const link = currentLinks[focusedTeam.id]?.url || portalUrl}
		<CaptainFocusQr
			team={focusedTeam}
			{link}
			{signedIn}
			{emailSending}
			emailStatus={emailStatus?.teamId === focusedTeam.id ? emailStatus : null}
			onrotate={() => rotateCode(focusedTeam)}
			onemail={(to) => sendInviteEmail(focusedTeam, to)}
		/>
	{:else}
		<section class="venue-strip">
			{#if portalUrl}
				<div class="venue-qr">
					<QrCode value={portalUrl} label={t('team_captain_venue_qr_label')} size={116} />
				</div>
			{/if}
			<div class="venue-copy">
				<h3>{t('team_captain_venue_qr_heading')}</h3>
				<p class="hint">{t('team_captain_venue_qr_help')}</p>
				<div class="venue-actions">
					<button type="button" class="button" onclick={() => triggerPrint('cards')}>
						{t('team_captain_print_cards')}
					</button>
					<button type="button" class="button quiet" onclick={() => triggerPrint('poster')}>
						{t('team_captain_print_poster')}
					</button>
					{#if portalUrl}
						<CopyButton
							value={portalUrl}
							label={t('team_captain_copy_venue_link')}
							copiedLabel={t('team_captain_link_copied')}
						/>
					{/if}
				</div>
			</div>
		</section>

		{#if loading && !teams.length}
			<p class="hint">{t('opening_this_laptops_bc820f')}</p>
		{:else}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide captain access tables.) -->
			<div class="scroll" role="region" aria-label={t('team_captain_access_heading')} tabindex="0">
				<table class="access-table">
					<thead>
						<tr>
							<th scope="col">{t('team_name_label')}</th>
							<th scope="col">{t('team_captain_code_column')}</th>
							<th scope="col" class="right">{t('team_captain_actions_column')}</th>
						</tr>
					</thead>
					<tbody>
						{#each teams as team (team.id)}
							{@const link = currentLinks[team.id]?.url || portalUrl}
							<tr>
								<td>
									<strong>{team.name}</strong>
									{#if team.club}<span class="meta">{team.club}</span>{/if}
								</td>
								<td>
									<span class="code-chip">{team.captainCode ?? '–'}</span>
								</td>
								<td class="right">
									<div class="row-actions">
										<button
											type="button"
											class="button quiet compact"
											onclick={() => (focusedTeamId = team.id)}
										>
											{t('team_captain_show_qr')}
										</button>
										{#if link}
											<CopyButton
												value={link}
												compact={true}
												label={t('team_captain_copy_short')}
												copiedLabel={t('team_captain_link_copied')}
											/>
										{/if}
										{#if signedIn}
											<button
												type="button"
												class="link-button"
												aria-expanded={emailOpenFor === team.id}
												onclick={() => {
													emailOpenFor = emailOpenFor === team.id ? null : team.id;
													emailAddress = '';
												}}
											>
												{t('team_captain_email_button')}
											</button>
										{/if}
										<button type="button" class="link-button" onclick={() => rotateCode(team)}>
											{t('team_captain_rotate_short')}
										</button>
									</div>
									{#if emailStatus?.teamId === team.id}
										<span
											class="status-inline"
											class:bad-text={!emailStatus.ok}
											role={emailStatus.ok ? 'status' : 'alert'}
										>
											{emailStatus.text}
										</span>
									{/if}
								</td>
							</tr>
							{#if emailOpenFor === team.id}
								<tr class="email-subrow">
									<td colspan="3">
										<form class="email-row" onsubmit={(e) => sendEmailInvite(team, e)}>
											<input
												type="email"
												required
												bind:value={emailAddress}
												placeholder={t('team_captain_email_placeholder')}
												aria-label={t('team_captain_email_placeholder')}
											/>
											<button class="button quiet compact" disabled={emailSending}>
												{t('team_captain_email_send')}
											</button>
											<button
												type="button"
												class="link-button"
												onclick={() => (emailOpenFor = null)}
											>
												{t('card_cancel')}
											</button>
										</form>
									</td>
								</tr>
							{/if}
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{/if}
</Modal>

<CaptainPrintSheets
	{eventTitle}
	{portalUrl}
	{teams}
	linksByTeam={currentLinks}
	mode={printMode}
	bind:cardsEl
	bind:posterEl
/>

<style>
	.venue-strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3);
		margin-bottom: var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--card);
	}
	.venue-qr {
		flex: 0 0 auto;
	}
	.venue-copy {
		flex: 1 1 18rem;
		min-width: 0;
	}
	.venue-copy h3 {
		margin: 0 0 0.2rem;
		font-size: var(--text);
	}
	.venue-copy .hint {
		margin: 0 0 var(--space-2);
		max-width: none;
	}
	.venue-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.access-table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	.access-table th,
	.access-table td {
		padding: 0.55rem 0.5rem;
		border-bottom: 1px solid var(--rule);
		text-align: start;
		vertical-align: middle;
	}
	.access-table .right {
		text-align: end;
	}
	.meta {
		margin-inline-start: 0.45rem;
		color: var(--ink-soft);
	}
	.code-chip {
		display: inline-block;
		padding: 0.18rem 0.55rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		font-family: var(--font-mono);
		font-weight: 700;
		letter-spacing: 0.14em;
		white-space: nowrap;
	}
	.row-actions {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
	}
	.status-inline {
		display: block;
		margin-top: 0.2rem;
		font-size: var(--text-xs);
		color: var(--good);
	}
	.bad-text {
		color: var(--bad);
	}
	.email-subrow td {
		background: var(--card);
		padding-block: 0.45rem;
	}
	.email-row {
		contain: inline-size;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.email-row input {
		flex: 1 1 14rem;
		min-width: 0;
		height: var(--target);
		min-height: var(--target);
		padding-block: 0;
	}
</style>
