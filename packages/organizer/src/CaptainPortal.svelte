<script lang="ts">
	// Single-URL zero-signup captain check-in portal (/captain/[id]?event=<eventId>).
	// Captains pick their team and enter their 4-character team code instead of scanning per-row DT links.
	import { Notice } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { title, t } = useI18n();
	import type { Gender, Weapon } from '@fency/rules/events';
	import { normalizeCaptainCode } from '@fency/rules/team';

	type PortalTeam = {
		id: string;
		name: string;
		club: string;
		nation: string;
	};

	let {
		competition,
		event,
		teams,
		expired = false,
		unlock
	}: {
		competition: { id: string; name: string };
		event: { id: string; weapon: Weapon; gender: Gender; category: string };
		teams: PortalTeam[];
		expired?: boolean;
		unlock: (teamId: string, code: string) => Promise<string | null>;
	} = $props();

	let chosenTeam = $state('');
	let code = $state('');
	let busy = $state(false);
	let errorText = $state('');

	const activeTeamId = $derived(
		teams.some((one) => one.id === chosenTeam)
			? chosenTeam
			: teams.length === 1
				? (teams[0]?.id ?? '')
				: ''
	);

	async function submit(submitted: SubmitEvent) {
		submitted.preventDefault();
		errorText = '';
		const clean = normalizeCaptainCode(code);
		if (!activeTeamId || clean.length < 4) return;
		busy = true;
		try {
			const url = await unlock(activeTeamId, clean);
			if (!url) errorText = t('team_captain_code_wrong');
		} catch {
			errorText = t('team_captain_code_wrong');
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>{t('team_captain_portal_title')} · {competition.name}</title>
</svelte:head>

<main class="narrow portal-page">
	<p class="eyebrow">{competition.name} · {title(event)}</p>
	<h1>{t('team_captain_portal_title')}</h1>
	<p class="intro">{t('team_captain_portal_intro')}</p>

	{#if expired}
		<Notice tone="warn" class="expired-notice">{t('team_captain_link_rotated')}</Notice>
	{/if}

	{#if !teams.length}
		<p class="panel hint">{t('team_captain_portal_empty')}</p>
	{:else}
		<form class="panel portal-card" onsubmit={submit}>
			<label class="field">
				<span>{t('team_captain_pick_team')}</span>
				<select
					required
					value={activeTeamId}
					onchange={(e) => {
						chosenTeam = e.currentTarget.value;
						errorText = '';
					}}
				>
					{#if teams.length !== 1}
						<option value="">{t('team_captain_pick_team_placeholder')}</option>
					{/if}
					{#each teams as team (team.id)}
						<option value={team.id}>
							{team.name}{team.club ? ` (${team.club})` : ''}
						</option>
					{/each}
				</select>
			</label>

			<label class="field">
				<span>{t('team_captain_code_label')}</span>
				<input
					class="code-input"
					type="text"
					inputmode="text"
					autocomplete="one-time-code"
					autocapitalize="characters"
					spellcheck="false"
					maxlength="8"
					required
					placeholder={t('team_captain_code_placeholder')}
					aria-invalid={!!errorText}
					aria-describedby={errorText ? 'captain-code-error' : undefined}
					value={code}
					oninput={(e) => {
						code = normalizeCaptainCode(e.currentTarget.value);
						errorText = '';
					}}
				/>
			</label>

			{#if errorText}
				<p id="captain-code-error" class="error" role="alert">{errorText}</p>
			{/if}

			<button class="button submit-btn" disabled={busy || !activeTeamId || code.length < 4}>
				{t('team_captain_portal_submit')}
			</button>

			<p class="hint foot-hint">{t('team_captain_portal_help')}</p>
		</form>
	{/if}
</main>

<style>
	.portal-page {
		padding-block: var(--space-3) var(--space-5);
	}
	h1 {
		margin: 0.25rem 0 var(--space-1);
	}
	.intro {
		margin: 0 0 var(--space-3);
		max-width: none;
		color: var(--ink-soft);
	}
	:global(.expired-notice) {
		margin-bottom: var(--space-3);
	}
	.portal-card {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3);
		padding: var(--space-3);
	}
	.field {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.35rem;
		min-width: 0;
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.field select {
		min-width: 0;
	}
	.code-input {
		font-family: var(--font-mono);
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: 0.35em;
		text-indent: 0.35em;
		text-align: center;
		text-transform: uppercase;
		min-height: 3.25rem;
	}
	.error {
		margin: 0;
		max-width: none;
		font-size: var(--text-sm);
	}
	.submit-btn {
		width: 100%;
		min-height: 3rem;
	}
	.foot-hint {
		margin: 0;
		max-width: none;
		text-align: center;
	}
</style>
