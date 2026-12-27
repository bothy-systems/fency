<script lang="ts">
	// Desktop sign-in by browser handoff, email code or password, followed by a name if needed.
	import { onMount, tick } from 'svelte';
	import { BrandMark, InputAction, PasswordInput } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { label: say, t } = useI18n();
	import { desktopGoogle } from './data/google.ts';
	import type { AuthAnswer } from './data/api.ts';
	import { useOrganizer, type Account } from './organizer.ts';

	let {
		signedIn,
		back
	}: { signedIn: (token: string, account: Account) => void; back?: () => void } = $props();
	const organizer = useOrganizer();
	const app = organizer.desktop.available;
	const isMac =
		typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
	let email = $state('');
	let password = $state('');
	let passwordOpen = $state(false);
	let sent = $state(false);
	let resent = $state(false);
	let busy = $state(false);
	let token = $state<string>();
	// The proof's id from the last code we asked for; sent back so the code binds to that one proof.
	let ticket = $state<string>();
	let problem = $state<string>();
	let passwordProblem = $state(false);
	let codeInput = $state<HTMLInputElement | null>(null);
	let nameInput = $state<HTMLInputElement | null>(null);

	const controller = new AbortController();
	const google = desktopGoogle(organizer.base, controller.signal);
	let googleEnabled = $state(false);
	let verifier = $state<string>();

	onMount(() => {
		if (!app || !organizer.base || organizer.lan?.()?.mode === 'client') return;
		void google
			.enabled()
			.then((enabled) => (googleEnabled = enabled))
			.catch(() => {
				// Offline sign-in screens keep their usual email options.
			});
		return () => controller.abort();
	});

	async function beginGoogle() {
		if (busy) return;
		busy = true;
		problem = undefined;
		try {
			verifier = await google.begin();
		} catch {
			problem = t('google_error');
		} finally {
			busy = false;
		}
		await tick();
		codeInput?.focus();
	}

	const runAuth = async (
		request: () => Promise<{ ok: boolean; answer: AuthAnswer }>
	): Promise<AuthAnswer | null> => {
		if (busy) return null;
		busy = true;
		problem = undefined;
		try {
			const { ok, answer } = await request();
			if (controller.signal.aborted) return null;
			problem = answer.problem;
			return ok ? answer : null;
		} catch {
			problem = t('organizer_unreachable');
			return null;
		} finally {
			busy = false;
		}
	};

	async function ask(event: SubmitEvent) {
		event.preventDefault();
		const submitter = event.submitter as HTMLButtonElement | null;
		const mode = submitter?.value;
		if (mode === 'password' || password) {
			passwordOpen = true;
			passwordProblem = true;
			if (!password) {
				problem = t('password_enter');
				return;
			}
			const answer = await runAuth(() => organizer.api.auth.signInWithPassword(email, password));
			if (!answer?.token || !answer.account) return;
			password = '';
			passwordProblem = false;
			token = answer.token;
			if (answer.account.name) {
				signedIn(answer.token, answer.account);
			} else {
				await tick();
				nameInput?.focus();
			}
			return;
		}
		passwordProblem = false;
		resent = false;
		const answer = await runAuth(() => organizer.api.auth.sendCode(email));
		if (answer) {
			ticket = answer.ticket;
			sent = true;
			await tick();
			codeInput?.focus();
		}
	}
	async function resend() {
		resent = false;
		const answer = await runAuth(() => organizer.api.auth.sendCode(email));
		if (answer) {
			ticket = answer.ticket;
			resent = true;
			await tick();
			codeInput?.focus();
		}
	}
	async function enter(event: SubmitEvent) {
		event.preventDefault();
		const code = String(new FormData(event.currentTarget as HTMLFormElement).get('code') ?? '');
		const proof = verifier;
		const answer = await runAuth(() =>
			proof
				? google.exchange(code.trim(), proof)
				: organizer.api.auth.verifyCode(email, code, ticket)
		);
		if (proof && (!answer?.token || !answer.account)) problem = t('google_error');
		if (!answer?.token || !answer.account) return;
		token = answer.token;
		if (answer.account.name) {
			signedIn(answer.token, answer.account);
		} else {
			await tick();
			nameInput?.focus();
		}
	}
	async function name(event: SubmitEvent) {
		event.preventDefault();
		const activeToken = token;
		if (!activeToken) return;
		const given = String(new FormData(event.currentTarget as HTMLFormElement).get('name') ?? '');
		const answer = await runAuth(() => organizer.api.auth.setName(activeToken, given));
		if (answer?.account) signedIn(activeToken, answer.account);
	}
</script>

<svelte:window
	onkeydown={(ev) => {
		if (!ev.defaultPrevented && ev.key === 'Escape' && back) {
			ev.preventDefault();
			back();
		}
	}}
/>

{#if app && isMac}
	<!-- Where the window is dragged from, the width of it, under the traffic lights. -->
	<div class="drag" data-tauri-drag-region></div>
{/if}
<main>
	<div class="panel auth">
		<p class="wordmark">
			<BrandMark size={24} />
			<span>{t('fency_f11a5b')}<em>{t('events_2478cc')}</em></span>
		</p>
		{#if token}
			<h1>{t('whats_your_name_f1308c')}</h1>
			<form onsubmit={name}>
				{#if problem}<p id="signin-name-error" class="error" role="alert">{say(problem)}</p>{/if}
				<div class="field">
					<label for="name">{t('your_name_2c6b2e')}</label>
					<InputAction stack="always"
						><input
							bind:this={nameInput}
							id="name"
							name="name"
							autocomplete="name"
							required
							maxlength="100"
							disabled={busy}
							aria-invalid={!!problem}
							aria-describedby={problem ? 'signin-name-error' : undefined}
						/>
						<button class="button" disabled={busy}>{t('carry_on_7ec800')}</button></InputAction
					>
				</div>
			</form>
		{:else if sent || verifier}
			<h1>{verifier ? t('google_continue') : t('check_your_email_773228')}</h1>
			<p class="lede">
				{verifier ? t('google_desktop_prompt') : t('organizer_code_sent', { email })}
			</p>
			{#if resent}<p class="note" role="status">{t('organizer_code_resent')}</p>{/if}
			<form onsubmit={enter}>
				{#if problem}<p id="signin-code-error" class="error" role="alert">{say(problem)}</p>{/if}
				<div class="field">
					<label for="code">{verifier ? t('google_code') : t('organizer_code')}</label>
					<InputAction stack="always"
						><input
							bind:this={codeInput}
							id="code"
							name="code"
							inputmode={verifier ? 'text' : 'numeric'}
							pattern={verifier ? '[0-9a-fA-F]{12}' : undefined}
							autocomplete="one-time-code"
							required
							maxlength="24"
							disabled={busy}
							aria-invalid={!!problem}
							aria-describedby={problem ? 'signin-code-error' : undefined}
						/>
						<button class="button" disabled={busy}>{t('sign_in_bfd402')}</button></InputAction
					>
				</div>
			</form>
			<p class="code-actions">
				{#if verifier}
					<button
						type="button"
						class="link-button"
						disabled={busy}
						onclick={() => {
							verifier = undefined;
							problem = undefined;
						}}>{t('leave_them_as_32512b')}</button
					>
				{:else}
					<button type="button" class="link-button" disabled={busy} onclick={resend}
						>{t('organizer_resend_code')}</button
					>
					<button
						type="button"
						class="link-button"
						disabled={busy}
						onclick={() => {
							sent = false;
							resent = false;
							problem = undefined;
						}}>{t('organizer_other_address')}</button
					>
				{/if}
			</p>
		{:else}
			<h1>{t('sign_in_bfd402')}</h1>
			<p class="lede">{t('local_why_sign_in')}</p>
			{#if googleEnabled}
				<button type="button" class="button google" disabled={busy} onclick={beginGoogle}
					>{t('google_continue')}</button
				>
				<p class="separator">{t('google_or')}</p>
			{/if}
			<form onsubmit={ask}>
				{#if problem}<p id="signin-email-error" class="error" role="alert">{say(problem)}</p>{/if}
				<div class="field">
					<label for="email">{t('your_email_address_3fa7c5')}</label>
					<InputAction stack="always"
						><input
							id="email"
							type="email"
							autocomplete="email"
							required
							disabled={busy}
							bind:value={email}
							aria-invalid={!!problem && !passwordProblem}
							aria-describedby={problem && !passwordProblem ? 'signin-email-error' : undefined}
						/>
						<button class="button" name="mode" value="code" disabled={busy}
							>{t('organizer_send_code')}</button
						></InputAction
					>
				</div>
				<details class="password" bind:open={passwordOpen}>
					<summary>{t('password_instead')}</summary>
					<div class="field">
						<label for="password">{t('password_yours')}</label>
						<InputAction stack="always">
							<PasswordInput
								id="password"
								name="password"
								autocomplete="current-password"
								disabled={busy}
								bind:value={password}
								showLabel={t('password_show')}
								hideLabel={t('password_hide')}
								aria-invalid={!!problem && passwordProblem}
								aria-describedby={problem && passwordProblem ? 'signin-email-error' : undefined}
							/>
							<button class="button" name="mode" value="password" disabled={busy}
								>{t('sign_in_bfd402')}</button
							>
						</InputAction>
					</div>
				</details>
			</form>
		{/if}
		{#if back}
			<p>
				<button type="button" class="link-button" disabled={busy} onclick={back}
					>{t('local_not_now')}</button
				>
			</p>
		{/if}
	</div>
</main>

<style>
	.drag {
		position: fixed;
		inset: 0 0 auto;
		height: 2.25rem;
	}
	main {
		min-height: 100dvh;
		display: grid;
		place-items: center;
		padding: var(--space-5) var(--gutter);
		background: var(--surface);
	}
	.auth {
		width: min(100%, 26rem);
	}
	.wordmark {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0 0 var(--space-3);
	}
	h1 {
		font-size: var(--text-xl);
		margin-block: 0 var(--space-2);
	}
	.google {
		width: 100%;
	}
	.separator {
		text-align: center;
		margin-block: var(--space-3);
	}
	.password {
		margin-top: var(--space-3);
	}
	.password .field {
		margin-top: var(--space-2);
	}
	.code-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
	}
</style>
