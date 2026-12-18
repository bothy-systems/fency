<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import type { CyranoStatus, MachinesBridge } from './machines.ts';
	import { useOrganizer } from './organizer.ts';

	const DEFAULT_PORT = 50100;
	const organizer = useOrganizer();

	let {
		bridge,
		status,
		endpoint,
		displayPistes = []
	}: {
		bridge: MachinesBridge | null;
		status: CyranoStatus | undefined;
		endpoint: Snippet<[number]>;
		displayPistes?: string[];
	} = $props();

	let portInput = $state(String(DEFAULT_PORT));
	let userEditedPort = false;
	let busy = $state(false);

	$effect(() => {
		if (status?.port && !userEditedPort) {
			portInput = String(status.port);
		}
	});

	const port = $derived(status?.port ?? DEFAULT_PORT);
	const listening = $derived(Boolean(status?.listening));
	function parsedPort(): number {
		const parsed = Number.parseInt(portInput.trim(), 10);
		return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : DEFAULT_PORT;
	}

	async function toggleCyrano() {
		if (!bridge || busy) return;
		busy = true;
		try {
			if (listening) {
				await bridge.stopCyrano();
			} else {
				await bridge.startCyrano(parsedPort());
				userEditedPort = false;
			}
		} finally {
			busy = false;
		}
	}

	async function retryBind() {
		if (busy) return;
		busy = true;
		try {
			await organizer.desktop.machines.cyranoRetryBind();
			bridge?.refresh();
		} finally {
			busy = false;
		}
	}
</script>

<div class="cyrano">
	<form
		class="status-row"
		onsubmit={(event) => {
			event.preventDefault();
			void toggleCyrano();
		}}
	>
		<div class="status-info">
			{#if listening}
				<p class="cyrano-state ok" role="status">
					{t('machines_listening_protocol', { protocol: 'UDP' })}
				</p>
				{@render endpoint(port)}
				{#if status?.sendProblem}
					<p class="error" role="alert">
						{t('cyrano_cant_send')}
						<small>({status.sendProblem})</small>
					</p>
				{/if}
			{:else if status?.problem}
				<p class="error">
					<span role="alert">
						{t('machines_not_listening', { value1: port })}
						<small>({status.problem})</small>
					</span>
					<button type="button" class="link-button" disabled={busy} onclick={retryBind}>
						{t('cyrano_retry_bind')}
					</button>
				</p>
			{:else}
				<p class="cyrano-state">{t('cyrano_stopped')}</p>
			{/if}
		</div>
		{#if !listening}
			<div class="field port-field">
				<label for="cyrano-port">{t('cyrano_port_settings')}</label>
				<input
					id="cyrano-port"
					type="text"
					inputmode="numeric"
					pattern="[0-9]*"
					bind:value={portInput}
					oninput={() => (userEditedPort = true)}
					placeholder={String(DEFAULT_PORT)}
				/>
			</div>
		{/if}
		<button
			type="submit"
			class="button"
			class:compact={listening}
			class:quiet={listening}
			disabled={busy || !bridge}
		>
			{listening ? t('cyrano_stop') : t('cyrano_start')}
		</button>
	</form>
	<ol class="steps">
		<li>
			{t('machines_setup_piste')}
			{#if displayPistes.length}
				{t('machines_setup_pistes', { value1: displayPistes.join(', ') })}
			{:else}
				{t('machines_setup_no_pistes')}
			{/if}
		</li>
		<li>{t('machines_setup_firewall')}</li>
	</ol>
</div>

<style>
	.cyrano {
		display: grid;
		gap: var(--space-2);
	}
	.status-row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		margin: 0;
		gap: var(--space-2);
	}
	.status-info {
		flex: 1 1 16rem;
		min-width: 0;
		display: grid;
		gap: 0.4rem;
	}
	.cyrano-state {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.cyrano-state.ok {
		color: var(--good);
		font-weight: 700;
	}
	.steps {
		display: grid;
		gap: 0.4rem;
		margin: 0;
		padding-inline-start: 1.3rem;
		font-size: var(--text-sm);
	}
	.port-field {
		flex: 0 1 7rem;
		min-width: 0;
		margin: 0;
	}
	small {
		color: var(--ink-soft);
	}
</style>
