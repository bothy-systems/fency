<script lang="ts">
	// Landing page for joining a fency.local over the venue LAN: either by scanning a QR code in a
	// phone/tablet/laptop browser (served directly from http://<host-ip>:50180/join?code=...) or
	// from inside a secondary @fency/desktop laptop ("Join a fency.local").
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { useI18n } from '@fency/organizer/i18n';
	const { t } = useI18n();
	import { inApp } from '@fency/organizer/organizer';
	import { formatCode, isLanOrigin, joinLocalServer, writeLanSession } from '@fency/organizer/lan';

	const app = inApp();
	const isMac =
		typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
	const servedFromHub = isLanOrigin();
	const queryCode = $derived(page.url.searchParams.get('code') ?? '');
	const queryHost = $derived(page.url.searchParams.get('host') ?? '');

	let host = $state('');
	let code = $state('');
	let label = $state('');
	let competitionName = $state('');
	let busy = $state(false);
	let problem = $state('');

	$effect(() => {
		if (queryCode && !code) code = formatCode(queryCode);
		if (queryHost && !host) host = queryHost;
	});

	$effect(() => {
		if (!servedFromHub) return;
		void fetch('/api/lan/info', { cache: 'no-store' })
			.then((res) => (res.ok ? (res.json() as Promise<{ competitionName?: string }>) : null))
			.then((info) => {
				if (info?.competitionName) competitionName = info.competitionName;
			})
			.catch(() => {});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		problem = '';
		try {
			const rawHost = host.trim();
			const base = servedFromHub
				? ''
				: rawHost.startsWith('http://') || rawHost.startsWith('https://')
					? rawHost
					: rawHost
						? `http://${rawHost}${rawHost.includes(':') ? '' : ':50180'}`
						: '';
			const res = await joinLocalServer(base, code.trim(), label.trim());
			if (!res.ok) {
				problem = res.problem;
				return;
			}
			writeLanSession(res.session);
			const id = res.session.competitionId;
			if (res.session.role === 'organizer') {
				await goto(`/competitions/${id}`);
			} else if (res.session.role === 'desk' || res.session.role === 'referee') {
				await goto(`/referee/${id}`);
			} else {
				await goto(`/pistes/${id}?kiosk=1`);
			}
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>{t('local_server_join_title')} · {t('fency_f11a5b')}{t('events_2478cc')}</title>
</svelte:head>

<svelte:window
	onkeydown={(ev) => {
		if (!ev.defaultPrevented && ev.key === 'Escape' && app && !servedFromHub) {
			ev.preventDefault();
			void goto('/competitions');
		}
	}}
/>

{#if app && isMac}
	<div class="drag mac" data-tauri-drag-region></div>
{/if}
<main class="narrow join" class:mac={app && isMac}>
	<h1>{competitionName || t('local_server_join_title')}</h1>

	<form class="panel" onsubmit={submit}>
		{#if !servedFromHub}
			<div class="field">
				<label for="local-server-host">{t('local_server_join_address')}</label>
				<input
					id="local-server-host"
					type="text"
					bind:value={host}
					placeholder={'192.168.1.10:50180'}
					autocomplete="off"
					aria-invalid={!!problem || undefined}
					aria-describedby={problem ? 'join-error' : undefined}
					required
				/>
			</div>
		{/if}
		<div class="field">
			<label for="local-server-code">{t('local_server_join_code')}</label>
			<input
				id="local-server-code"
				type="text"
				bind:value={code}
				placeholder={'K7M-4NP'}
				autocomplete="off"
				aria-invalid={!!problem || undefined}
				aria-describedby={problem ? 'join-error' : undefined}
				required
			/>
		</div>
		<div class="field">
			<label for="local-server-label">{t('local_server_join_label')}</label>
			<input
				id="local-server-label"
				type="text"
				bind:value={label}
				placeholder={t('local_server_join_label_placeholder')}
				maxlength="60"
			/>
		</div>
		{#if problem}
			<p id="join-error" class="error" role="alert">{problem}</p>
		{/if}
		<p class="tools">
			<button class="button" aria-disabled={busy || undefined}>
				{busy ? t('local_server_join_joining') : t('local_server_join_button')}
			</button>
			{#if app}
				<a class="button quiet" href="/competitions">{t('card_cancel')}</a>
			{/if}
		</p>
	</form>
</main>

<style>
	.drag {
		position: fixed;
		inset: 0 0 auto;
		height: 1.5rem;
	}
	.drag.mac {
		height: 2.25rem;
	}
	.join {
		padding-block: var(--space-5);
	}
	.join.mac {
		padding-top: calc(var(--space-5) + 1.5rem);
	}
	form {
		display: grid;
		gap: var(--space-2);
	}
	#local-server-code {
		font-family: var(--font-mono);
		font-size: var(--text-lg);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
</style>
