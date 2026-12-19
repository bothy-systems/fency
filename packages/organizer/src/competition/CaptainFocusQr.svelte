<script lang="ts">
	// High-contrast, table-readable single-team QR + 4-char code view inside CaptainAccessModal.
	import { CopyButton, QrCode } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { Team } from '@fency/rules/team';

	let {
		team,
		link,
		signedIn,
		emailSending = false,
		emailStatus = null,
		onrotate,
		onemail
	}: {
		team: Team;
		link: string;
		signedIn: boolean;
		emailSending?: boolean;
		emailStatus?: { ok: boolean; text: string } | null;
		onrotate: () => void;
		onemail: (email: string) => Promise<boolean>;
	} = $props();

	let emailAddress = $state('');
	const spacedCode = (code: string) => code.split('').join(' ');

	async function send(submitted: SubmitEvent) {
		submitted.preventDefault();
		const to = emailAddress.trim();
		if (!to) return;
		if (await onemail(to)) emailAddress = '';
	}
</script>

<div class="focus-view">
	<div class="focus-qr">
		{#if link}
			<QrCode value={link} label={team.name} size={250} />
		{/if}
	</div>
	<div class="focus-meta">
		<p class="focus-label">{t('team_captain_code_label')}</p>
		<p class="focus-code">{team.captainCode ? spacedCode(team.captainCode) : '–'}</p>
		<p class="hint">{t('team_captain_focus_help')}</p>
		<div class="focus-actions">
			{#if link}
				<CopyButton
					value={link}
					variant="primary"
					label={t('team_captain_copy_link')}
					copiedLabel={t('team_captain_link_copied')}
				/>
			{/if}
			<button type="button" class="button quiet" onclick={onrotate}>
				{t('team_captain_rotate_code')}
			</button>
		</div>
		{#if signedIn}
			<form class="email-row" onsubmit={send}>
				<input
					type="email"
					required
					bind:value={emailAddress}
					placeholder={t('team_captain_email_placeholder')}
					aria-label={t('team_captain_email_placeholder')}
				/>
				<button class="button quiet" disabled={emailSending}>
					{t('team_captain_email_send')}
				</button>
			</form>
			{#if emailStatus}
				<p class="hint" class:bad-text={!emailStatus.ok}>{emailStatus.text}</p>
			{/if}
		{/if}
	</div>
</div>

<style>
	.focus-view {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--space-4);
		padding: var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--card);
	}
	.focus-qr {
		flex: 0 1 auto;
		max-width: 100%;
	}
	.focus-qr :global(svg) {
		display: block;
		max-width: 100%;
		height: auto;
	}
	.focus-meta {
		flex: 1 1 16rem;
		min-width: 0;
		display: grid;
		gap: var(--space-2);
	}
	.focus-label {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.focus-code {
		margin: 0;
		font-family: var(--font-mono);
		font-size: clamp(1.5rem, 7vw, 2.25rem);
		font-weight: 800;
		letter-spacing: 0.18em;
		line-height: 1.1;
		white-space: nowrap;
	}
	.focus-meta .hint {
		margin: 0;
		max-width: none;
	}
	.focus-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.email-row {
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
	.email-row .button {
		height: var(--target);
		min-height: var(--target);
	}
	.bad-text {
		color: var(--bad);
	}
</style>
