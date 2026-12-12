<script lang="ts">
	// Cyrano (UDP) tab content inside Machines.svelte's unified Connection & setup card.
	// Mirrors Opp2Panel's structure: live status + Start/Stop, copyable IP:port endpoint,
	// concise checklist, and a collapsible UDP port form with aligned input/button controls.
	import { CopyButton } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import type { CyranoStatus, MachinesBridge } from './machines.ts';
	import { useOrganizer } from './organizer.ts';

	const DEFAULT_PORT = 50100;
	const organizer = useOrganizer();

	let {
		bridge,
		status,
		addresses = [],
		displayPistes = []
	}: {
		bridge: MachinesBridge | null;
		status: CyranoStatus | undefined;
		addresses?: { kind: 'cable' | 'wifi'; network: string; ip: string }[];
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
	const primaryEndpoint = $derived(addresses[0]?.ip ? `${addresses[0].ip}:${port}` : '');

	const by = (kind: 'cable' | 'wifi') =>
		kind === 'cable' ? t('machines_cable') : t('machines_wifi');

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

	async function handlePortSubmit(event: SubmitEvent) {
		event.preventDefault();
		await toggleCyrano();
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
	<div class="status-row">
		<div class="status-info">
			{#if listening}
				<p class="cyrano-state ok" role="status">
					{t('cyrano_listening', { value1: port })}
				</p>
				{#if primaryEndpoint}
					<div class="endpoint-row">
						<code class="endpoint">{primaryEndpoint}</code>
						<CopyButton
							value={primaryEndpoint}
							compact={true}
							label={t('opp2_copy')}
							copiedLabel={t('opp2_copied')}
						/>
					</div>
				{/if}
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
		<button
			type="button"
			class="button compact"
			class:quiet={listening}
			disabled={busy || !bridge}
			onclick={toggleCyrano}
		>
			{listening ? t('cyrano_stop') : t('cyrano_start')}
		</button>
	</div>

	<ol class="steps">
		<li>
			{#if addresses.length === 1}
				{t('machines_setup_address', {
					value1: addresses[0]?.ip ?? '',
					value2: port
				})}
				<small>({by(addresses[0]?.kind ?? 'cable')})</small>
			{:else if addresses.length}
				{t('machines_setup_addresses', { value1: port })}
			{:else}
				{t('machines_setup_network')}
			{/if}
		</li>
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

	<details class="advanced">
		<summary>{t('cyrano_port_settings')}</summary>
		<form class="port-form" onsubmit={handlePortSubmit}>
			<div class="field port-field">
				<label for="cyrano-port">{t('opp2_port')}</label>
				<input
					id="cyrano-port"
					type="text"
					inputmode="numeric"
					pattern="[0-9]*"
					bind:value={portInput}
					oninput={() => (userEditedPort = true)}
					placeholder={String(DEFAULT_PORT)}
					disabled={listening}
				/>
			</div>
			<div class="port-actions">
				<button type="submit" class="button" class:quiet={listening} disabled={busy || !bridge}>
					{listening ? t('cyrano_stop') : t('cyrano_start')}
				</button>
			</div>
		</form>
	</details>
</div>

<style>
	.cyrano {
		display: grid;
		gap: var(--space-2);
	}
	.status-row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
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
	.endpoint-row {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
	.endpoint {
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-xs);
		background: var(--surface);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.steps {
		display: grid;
		gap: 0.4rem;
		margin: 0;
		padding-inline-start: 1.3rem;
		font-size: var(--text-sm);
	}
	.advanced {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
		font-size: var(--text-sm);
	}
	.advanced summary {
		cursor: pointer;
		font-weight: 600;
		color: var(--ink-soft);
	}
	.port-form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.port-field {
		flex: 0 1 7rem;
		min-width: 0;
		margin: 0;
	}
	.port-actions {
		flex: 0 0 auto;
		padding-bottom: 2px;
	}
	small {
		color: var(--ink-soft);
	}
</style>
