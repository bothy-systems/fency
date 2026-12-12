<script lang="ts">
	// OpenPiste (OPP2 / MQTT) tab content inside Machines.svelte's unified Connection & setup card.
	// Defaults to the zero-config built-in MQTT broker (openpiste.local:1883); custom port and
	// external broker settings are tucked behind a single disclosure unless external mode is active.
	import { CopyButton, SegmentedTabs } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { OPP2_DEFAULT_HOST, OPP2_DEFAULT_PORT } from '@fency/opp2/opp2';
	import {
		loadOpp2Settings,
		type MachinesBridge,
		type Opp2Mode,
		type Opp2Status
	} from './machines.ts';

	const DEFAULT_HOST = OPP2_DEFAULT_HOST;
	const DEFAULT_PORT = String(OPP2_DEFAULT_PORT);

	let {
		bridge,
		status
	}: {
		bridge: MachinesBridge | null;
		status: Opp2Status | undefined;
	} = $props();

	const saved = loadOpp2Settings();
	let mode = $state<Opp2Mode>(saved?.mode ?? 'broker');
	let host = $state(saved?.host ?? OPP2_DEFAULT_HOST);
	let brokerPort = $state(String(saved?.brokerPort ?? OPP2_DEFAULT_PORT));
	let clientPort = $state(String(saved?.clientPort ?? OPP2_DEFAULT_PORT));
	let username = $state(saved?.username ?? '');
	let password = $state('');
	let busy = $state(false);
	let userPickedMode = false;
	let userEditedBrokerPort = false;
	let userEditedClient = false;
	let now = $state(Date.now());

	const modeTabs = $derived<{ value: Opp2Mode; label: string }[]>([
		{ value: 'broker', label: t('opp2_mode_broker') },
		{ value: 'client', label: t('opp2_mode_client') }
	]);

	$effect(() => {
		if (!status) return;
		const isActive =
			status.state === 'listening' || status.state === 'connected' || status.state === 'connecting';
		if (isActive && !userPickedMode) {
			mode = status.mode;
		}
		if (status.mode === 'broker' && status.port > 0 && !userEditedBrokerPort) {
			brokerPort = String(status.port);
		}
		if (status.mode === 'client' && isActive && !userEditedClient) {
			if (status.host) host = status.host;
			if (status.port > 0) clientPort = String(status.port);
		}
	});

	$effect(() => {
		if (!status?.clients?.length) return;
		const tick = setInterval(() => {
			now = Date.now();
		}, 5_000);
		return () => clearInterval(tick);
	});

	const brokerRunning = $derived(status?.mode === 'broker' && status.state === 'listening');
	const clientActive = $derived(
		status?.mode === 'client' && (status.state === 'connected' || status.state === 'connecting')
	);
	const brokerPortInUse = $derived(
		Boolean(
			status?.mode === 'broker' &&
			status.problem &&
			/already in use|addrinuse/i.test(status.problem)
		)
	);
	const connectedClients = $derived(status?.clients ?? []);

	function formatSeen(ms: number): string {
		const secs = Math.max(0, Math.floor((now - ms) / 1000));
		if (secs < 5) return t('opp2_device_just_now');
		if (secs < 60) return t('opp2_device_secs_ago', { value1: secs });
		return t('opp2_device_mins_ago', { value1: Math.floor(secs / 60) });
	}

	function parsedPort(raw: string): number {
		const parsed = Number.parseInt(raw.trim(), 10);
		return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : OPP2_DEFAULT_PORT;
	}

	async function toggleBroker() {
		if (!bridge || busy) return;
		busy = true;
		try {
			if (brokerRunning) {
				await bridge.disconnectOpp2();
			} else {
				await bridge.hostOpp2({ port: parsedPort(brokerPort) });
				userEditedBrokerPort = false;
			}
		} finally {
			busy = false;
		}
	}

	async function handleBrokerSubmit(event: SubmitEvent) {
		event.preventDefault();
		await toggleBroker();
	}

	async function connectExistingLocal(targetPort: number) {
		if (!bridge || busy) return;
		busy = true;
		try {
			userPickedMode = true;
			mode = 'client';
			host = '127.0.0.1';
			clientPort = String(targetPort);
			await bridge.connectOpp2({ host: '127.0.0.1', port: targetPort });
		} finally {
			busy = false;
		}
	}

	async function handleClientSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!bridge || busy) return;
		busy = true;
		try {
			if (clientActive) {
				await bridge.disconnectOpp2();
			} else {
				await bridge.connectOpp2({
					host: host.trim() || OPP2_DEFAULT_HOST,
					port: parsedPort(clientPort),
					...(username.trim() ? { username: username.trim() } : {}),
					...(password ? { password } : {})
				});
				userEditedClient = false;
			}
		} finally {
			busy = false;
		}
	}
</script>

<div class="opp2">
	{#if mode === 'broker'}
		<div class="status-row">
			<div class="status-info">
				{#if brokerRunning && status}
					{@const mdnsAddr = `${status.mdnsHost || DEFAULT_HOST}:${status.port}`}
					<p class="opp2-state ok" role="status">
						{t('opp2_broker_listening', { value1: status.port })} · {t('opp2_broker_clients', {
							value1: status.clientCount
						})}
					</p>
					<p class="hint">
						{t('opp2_broker_setup', {
							value1: status.mdnsHost || DEFAULT_HOST,
							value2: status.port
						})}
					</p>
					<div class="endpoint-row">
						<code class="endpoint">{mdnsAddr}</code>
						<CopyButton
							value={mdnsAddr}
							compact={true}
							label={t('opp2_copy')}
							copiedLabel={t('opp2_copied')}
						/>
					</div>
				{:else if status?.mode === 'broker' && status.problem}
					<p class="error">
						<span role="alert">{status.problem}</span>
						{#if brokerPortInUse}
							<button
								type="button"
								class="link-button"
								disabled={busy}
								onclick={() => void connectExistingLocal(status.port)}
							>
								{t('opp2_broker_use_existing', {
									value1: '127.0.0.1',
									value2: status.port
								})}
							</button>
						{/if}
					</p>
				{:else}
					<p class="opp2-state">{t('opp2_broker_stopped')}</p>
				{/if}
			</div>
			<button
				type="button"
				class="button compact"
				class:quiet={brokerRunning}
				disabled={busy}
				onclick={toggleBroker}
			>
				{brokerRunning ? t('opp2_broker_stop') : t('opp2_broker_start')}
			</button>
		</div>

		{#if brokerRunning && connectedClients.length}
			<details class="devices-box">
				<summary>{t('opp2_devices_heading', { value1: connectedClients.length })}</summary>
				<ul class="devices-list">
					{#each connectedClients as client (client.connId)}
						<li>
							<strong>
								{client.piste
									? t('opp2_device_piste', { value1: client.piste })
									: t('opp2_device_unassigned')}
							</strong>
							{#if client.device}
								<span>{client.device}{client.fwVersion ? ` v${client.fwVersion}` : ''}</span>
							{/if}
							<small>
								{client.clientId || client.ip}
								{#if client.clientId}
									· {client.ip}
								{/if}
								· {formatSeen(client.lastSeenMs)}
							</small>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	{/if}

	<details class="advanced" open={mode === 'client'}>
		<summary>{t('opp2_advanced')}</summary>
		<div class="advanced-body">
			<SegmentedTabs
				items={modeTabs}
				value={mode}
				onchange={(next) => {
					userPickedMode = true;
					mode = next;
				}}
				label={t('opp2_title')}
			/>

			{#if mode === 'broker'}
				<form class="opp2-form" onsubmit={handleBrokerSubmit}>
					<div class="field port-field">
						<label for="opp2-broker-port">{t('opp2_port')}</label>
						<input
							id="opp2-broker-port"
							type="text"
							inputmode="numeric"
							pattern="[0-9]*"
							bind:value={brokerPort}
							oninput={() => (userEditedBrokerPort = true)}
							placeholder={DEFAULT_PORT}
							disabled={brokerRunning}
						/>
					</div>
					<div class="opp2-actions">
						<button type="submit" class="button" class:quiet={brokerRunning} disabled={busy}>
							{brokerRunning ? t('opp2_broker_stop') : t('opp2_broker_start')}
						</button>
					</div>
				</form>
			{:else}
				{#if status?.mode === 'client' && status.state === 'connected'}
					<p class="opp2-state ok" role="status">
						{t('opp2_connected', { value1: status.host, value2: status.port })}
					</p>
				{:else if status?.mode === 'client' && status.state === 'connecting'}
					<p class="opp2-state" role="status">
						{t('opp2_connecting', { value1: status.host, value2: status.port })}
						{#if status.problem}<small>({status.problem})</small>{/if}
					</p>
				{:else}
					<p class="opp2-state">{t('opp2_disconnected')}</p>
				{/if}
				<form class="opp2-form" onsubmit={handleClientSubmit}>
					<div class="field">
						<label for="opp2-host">{t('opp2_host')}</label>
						<input
							id="opp2-host"
							type="text"
							bind:value={host}
							oninput={() => (userEditedClient = true)}
							placeholder={DEFAULT_HOST}
							disabled={clientActive}
						/>
					</div>
					<div class="field port-field">
						<label for="opp2-port">{t('opp2_port')}</label>
						<input
							id="opp2-port"
							type="text"
							inputmode="numeric"
							pattern="[0-9]*"
							bind:value={clientPort}
							oninput={() => (userEditedClient = true)}
							placeholder={DEFAULT_PORT}
							disabled={clientActive}
						/>
					</div>
					<div class="field">
						<label for="opp2-user">{t('opp2_username')}</label>
						<input
							id="opp2-user"
							type="text"
							bind:value={username}
							oninput={() => (userEditedClient = true)}
							disabled={clientActive}
						/>
					</div>
					<div class="field">
						<label for="opp2-pass">{t('opp2_password')}</label>
						<input id="opp2-pass" type="password" bind:value={password} disabled={clientActive} />
					</div>
					<div class="opp2-actions">
						<button type="submit" class="button" class:quiet={clientActive} disabled={busy}>
							{clientActive ? t('opp2_disconnect') : t('opp2_connect')}
						</button>
					</div>
				</form>
			{/if}
		</div>
	</details>
</div>

<style>
	.opp2 {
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
	.status-info .hint {
		margin: 0;
	}
	.opp2-state {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.opp2-state.ok {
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
	.devices-box {
		padding: 0.55rem var(--space-2);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
		font-size: var(--text-sm);
	}
	.devices-box summary {
		cursor: pointer;
		font-weight: 600;
	}
	.devices-list {
		list-style: none;
		margin: var(--space-2) 0 0;
		padding: 0;
		display: grid;
		gap: 0.35rem;
	}
	.devices-list li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.4rem;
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
	.advanced-body {
		display: grid;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.opp2-form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2);
	}
	.opp2-form .field {
		flex: 1 1 10rem;
		min-width: 0;
		margin: 0;
	}
	.opp2-form .port-field {
		flex: 0 1 7rem;
	}
	.opp2-actions {
		flex: 0 0 auto;
		padding-bottom: 2px;
	}
	small {
		color: var(--ink-soft);
	}
</style>
