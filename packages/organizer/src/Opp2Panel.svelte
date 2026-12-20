<script lang="ts">
	// OpenPiste (OPP2 / MQTT) tab content inside Machines.svelte's unified Connection & setup card.
	// Defaults to the zero-config built-in MQTT broker (openpiste.local:1883); the external
	// broker settings stay tucked away until external mode is active.
	import type { Snippet } from 'svelte';
	import { CopyButton, SegmentedTabs } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { OPP2_DEFAULT_HOST, OPP2_DEFAULT_PORT } from '@fency/openpiste/level2';
	import {
		loadOpp2Settings,
		type MachinesBridge,
		type Opp2BridgeStatus,
		type Opp2Mode,
		type Opp2Status
	} from './machines.ts';
	import BrokerUsers from './BrokerUsers.svelte';
	import Opp2BridgeSection from './Opp2BridgeSection.svelte';
	import type { Competition } from './organizer.ts';

	const DEFAULT_HOST = OPP2_DEFAULT_HOST;
	const DEFAULT_PORT = String(OPP2_DEFAULT_PORT);

	let {
		bridge,
		endpoint,
		status,
		bridgeStatus = undefined,
		opp3TopicCount = 0,
		pistes = [],
		competition = undefined,
		selectedHost = '',
		onOpenBoard = undefined
	}: {
		bridge: MachinesBridge | null;
		status: Opp2Status | undefined;
		bridgeStatus?: Opp2BridgeStatus | undefined;
		opp3TopicCount?: number;
		pistes?: string[];
		competition?: Competition | undefined;
		selectedHost?: string;
		onOpenBoard?: ((wsEndpoint: string) => void | Promise<void>) | undefined;
		endpoint: Snippet<[number, string]>;
	} = $props();

	const saved = loadOpp2Settings();
	let mode = $state<Opp2Mode>(saved?.mode ?? 'broker');
	let host = $state(saved?.host ?? OPP2_DEFAULT_HOST);
	let brokerPort = $state(String(saved?.brokerPort ?? OPP2_DEFAULT_PORT));
	let clientPort = $state(String(saved?.clientPort ?? OPP2_DEFAULT_PORT));
	let username = $state(saved?.username ?? '');
	let password = $state('');
	let busy = $state(false);
	let localError = $state('');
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
	const wsEndpoint = $derived.by(() => {
		if (!brokerRunning || !status?.wsPort) return '';
		const hostName =
			selectedHost.trim() || status.mdnsHost || status.addresses?.[0]?.ip || DEFAULT_HOST;
		return `ws://${hostName}:${status.wsPort}`;
	});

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
		localError = '';
		try {
			if (brokerRunning) {
				await bridge.disconnectOpp2();
			} else {
				await bridge.hostOpp2({ port: parsedPort(brokerPort) });
				userEditedBrokerPort = false;
			}
		} catch (err) {
			localError = err instanceof Error ? err.message : String(err);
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
		localError = '';
		try {
			userPickedMode = true;
			mode = 'client';
			host = '127.0.0.1';
			clientPort = String(targetPort);
			await bridge.connectOpp2({ host: '127.0.0.1', port: targetPort });
		} catch (err) {
			localError = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}

	async function handleClientSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!bridge || busy) return;
		busy = true;
		localError = '';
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
		} catch (err) {
			localError = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}
</script>

<div class="opp2">
	<SegmentedTabs
		variant="tabs"
		items={modeTabs}
		value={mode}
		onchange={(next) => {
			userPickedMode = true;
			mode = next;
		}}
		label={t('opp2_title')}
	/>
	{#if localError}
		<p class="error" role="alert">{localError}</p>
	{/if}
	{#if mode === 'broker'}
		<form class="status-row" onsubmit={handleBrokerSubmit}>
			<div class="status-info">
				{#if brokerRunning && status}
					<p class="opp2-state ok" role="status">
						{t('machines_listening_protocol', { protocol: 'MQTT' })}
						{#if !connectedClients.length}
							· {t('opp2_broker_clients', { value1: status.clientCount })}{/if}
						{#if opp3TopicCount > 0}
							· {t('opp2_level3_topics', { value1: opp3TopicCount })}{/if}
					</p>
					{@render endpoint(status.port, status.mdnsHost || DEFAULT_HOST)}
					{#if wsEndpoint}
						<div class="ws-endpoint">
							<code>{wsEndpoint}</code>
							<small>{t('opp2_ws_label')}</small>
							{#key wsEndpoint}
								<CopyButton
									value={wsEndpoint}
									compact
									label={t('opp2_copy')}
									copiedLabel={t('opp2_copied')}
								/>
							{/key}
							{#if onOpenBoard}
								<button
									type="button"
									class="link-button"
									onclick={() => void onOpenBoard(wsEndpoint)}
								>
									{t('opp2_open_board')}
								</button>
							{:else}
								<a
									class="link-button"
									href={`/opp3?broker=${encodeURIComponent(wsEndpoint)}`}
									target="_blank"
									rel="noopener noreferrer"
								>
									{t('opp2_open_board')}
								</a>
							{/if}
						</div>
					{:else if status.wsProblem}
						<p class="error" role="alert">{status.wsProblem}</p>
					{/if}
				{:else if status?.mode === 'broker' && status.problem}
					<p class="error">
						<span role="alert">{status.problem}</span>
						{#if brokerPortInUse}
							<button
								type="button"
								class="link-button"
								disabled={busy || !bridge}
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
			{#if !brokerRunning}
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
					/>
				</div>
			{/if}<button
				type="submit"
				class="button"
				class:compact={brokerRunning}
				class:quiet={brokerRunning}
				disabled={busy || !bridge}
			>
				{brokerRunning ? t('opp2_broker_stop') : t('opp2_broker_start')}
			</button>
		</form>

		{#if bridge}<BrokerUsers
				{bridge}
				{pistes}
				clients={brokerRunning ? connectedClients : []}
			/>{/if}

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

		{#if brokerRunning || bridgeStatus?.problem}
			<Opp2BridgeSection {bridge} status={bridgeStatus} {competition} />
		{/if}
	{:else}
		{#if status?.mode === 'client' && status.state === 'connected'}
			<div class="client-endpoint">
				<p class="opp2-state ok" role="status">
					{t('opp2_connected', { value1: status.host, value2: status.port })}
					{#if opp3TopicCount > 0}
						· {t('opp2_level3_topics', { value1: opp3TopicCount })}{/if}
				</p>
				<CopyButton
					value={status.host + ':' + status.port}
					compact
					label={t('opp2_copy')}
					copiedLabel={t('opp2_copied')}
				/>
			</div>
		{:else if status?.mode === 'client' && status.state === 'connecting'}
			<p class="opp2-state" role="status">
				{t('opp2_connecting', { value1: status.host, value2: status.port })}
				{#if status.problem}<small>({status.problem})</small>{/if}
			</p>
		{:else}
			<p class="opp2-state">{t('opp2_disconnected')}</p>
		{/if}
		<form class="opp2-form" onsubmit={handleClientSubmit}>
			{#if !clientActive}
				<div class="field">
					<label for="opp2-host">{t('opp2_host')}</label>
					<input
						id="opp2-host"
						type="text"
						bind:value={host}
						oninput={() => (userEditedClient = true)}
						placeholder={DEFAULT_HOST}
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
					/>
				</div>
				<div class="field">
					<label for="opp2-user">{t('opp2_username')}</label>
					<input
						id="opp2-user"
						type="text"
						bind:value={username}
						oninput={() => (userEditedClient = true)}
					/>
				</div>
				<div class="field">
					<label for="opp2-pass">{t('opp2_password')}</label>
					<input id="opp2-pass" type="password" bind:value={password} />
				</div>
			{/if}
			<div class="opp2-actions">
				<button type="submit" class="button" class:quiet={clientActive} disabled={busy || !bridge}>
					{clientActive ? t('opp2_disconnect') : t('opp2_connect')}
				</button>
			</div>
		</form>
	{/if}
</div>

<style>
	.opp2 {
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
	.opp2-state {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.opp2-state.ok {
		color: var(--good);
		font-weight: 700;
	}
	.devices-box {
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
	.client-endpoint,
	.ws-endpoint,
	.opp2-form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.opp2-form {
		align-items: flex-end;
		gap: var(--space-2);
	}
	.opp2-form .field {
		flex: 1 1 10rem;
		min-width: 0;
		margin: 0;
	}
	.status-row .port-field,
	.opp2-form .port-field {
		min-width: 0;
		margin: 0;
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
