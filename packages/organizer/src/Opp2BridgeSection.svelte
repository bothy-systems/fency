<script lang="ts">
	// §20 Federation Cloud Bridge section inside Opp2Panel.svelte.
	// Supports one-click streaming to Fency's hosted Cloud OPP3 broker (fency.events)
	// as well as custom Federation / FIE / Mosquitto MQTT/MQTTS/WSS brokers under
	// `openpiste/{country}/{YYYY}/{MM}/{DD}/{tournament_id}/...`.
	import { CopyButton } from '@fency/design/ui';
	import { iocNation } from '@fency/openpiste/level3';
	import { useI18n } from './i18n/index.ts';
	import type { MachinesBridge, Opp2BridgeStatus } from './machines.ts';
	import { extractIsoDate, tournamentIdForCompetition } from './opp3-publisher.ts';
	import { openOutside, useOrganizer, type Competition } from './organizer.ts';

	const STORAGE_KEY = 'fency-opp2-cloud-bridge';

	type SavedBridgeSettings = {
		url: string;
		country: string;
		forwardLevel2: boolean;
		username: string;
		useWebSocket?: boolean;
		liveBoardUrl?: string;
		liveBoardPrefix?: string;
	};

	type MintedOpp3Bridge = {
		brokerUrl: string;
		wsBrokerUrl: string;
		publicWsUrl: string;
		country: string;
		startDate: string;
		tournamentId: string;
		prefix: string;
		username: string;
		password: string;
		expiresAt: string;
		liveBoardUrl: string;
	};

	function loadSaved(): SavedBridgeSettings | null {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			if (!raw) return null;
			const parsed: unknown = JSON.parse(raw);
			if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
			const rec = new Map<string, unknown>(Object.entries(parsed));
			return {
				url: typeof rec.get('url') === 'string' ? String(rec.get('url')) : '',
				country: typeof rec.get('country') === 'string' ? String(rec.get('country')) : '',
				forwardLevel2: rec.get('forwardLevel2') !== false,
				username: typeof rec.get('username') === 'string' ? String(rec.get('username')) : '',
				useWebSocket: rec.get('useWebSocket') === true,
				liveBoardUrl:
					typeof rec.get('liveBoardUrl') === 'string' ? String(rec.get('liveBoardUrl')) : '',
				liveBoardPrefix:
					typeof rec.get('liveBoardPrefix') === 'string' ? String(rec.get('liveBoardPrefix')) : ''
			};
		} catch {
			return null;
		}
	}

	function saveSettings(settings: SavedBridgeSettings) {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
		} catch {
			// Ignore private-mode storage failures.
		}
	}

	function trimTrailingSlash(value: string): string {
		return value.replace(/\/+$/, '');
	}

	const URL_PLACEHOLDER = 'mqtts://broker.fency.events:8883';
	const COUNTRY_PLACEHOLDER = 'GBR';

	const { t } = useI18n();
	const organizer = useOrganizer();

	let {
		bridge,
		status,
		competition
	}: {
		bridge: MachinesBridge | null;
		status: Opp2BridgeStatus | undefined;
		competition: Competition | undefined;
	} = $props();

	const saved = loadSaved();
	let url = $state(saved?.url ?? '');
	let country = $state(saved?.country ?? '');
	let forwardLevel2 = $state(saved?.forwardLevel2 ?? true);
	let username = $state(saved?.username ?? '');
	let password = $state('');
	let useWebSocket = $state(saved?.useWebSocket ?? false);
	let liveBoardUrl = $state(saved?.liveBoardUrl ?? '');
	let liveBoardPrefix = $state(saved?.liveBoardPrefix ?? '');
	let userEditedCountry = $state(Boolean(saved?.country));
	let open = $state(false);
	let busy = $state(false);
	let localError = $state('');

	$effect(() => {
		if (!userEditedCountry) {
			country = iocNation(competition?.country ?? '');
		}
	});

	const active = $derived(status?.state === 'connected' || status?.state === 'connecting');
	const signedIn = $derived(Boolean(organizer?.account()));
	const startDate = $derived(
		extractIsoDate(competition?.starts) ?? new Date().toISOString().slice(0, 10)
	);
	const tournamentId = $derived(
		competition ? tournamentIdForCompetition(competition) : 'tournament'
	);
	const effectiveCountry = $derived(iocNation(country));
	const countryValid = $derived(effectiveCountry.length === 3);
	const canStreamFency = $derived(Boolean(!active && signedIn && competition?.id && countryValid));
	const prefixPreview = $derived.by(() => {
		const [yyyy, mm, dd] = startDate.split('-');
		return `openpiste/${effectiveCountry || 'XXX'}/${yyyy ?? '2026'}/${mm ?? '01'}/${dd ?? '01'}/${tournamentId}`;
	});
	const activeLiveBoardUrl = $derived.by(() => {
		if (!active || !status || !liveBoardUrl) return '';
		if (!liveBoardPrefix) return liveBoardUrl;
		return trimTrailingSlash(status.prefix) === trimTrailingSlash(liveBoardPrefix)
			? liveBoardUrl
			: '';
	});
	const problem = $derived(localError || status?.problem || '');

	$effect(() => {
		if (active || problem) open = true;
	});

	async function streamToFency() {
		if (!bridge || busy || !signedIn || !competition?.id || !countryValid) return;
		busy = true;
		localError = '';
		try {
			const token = organizer?.token?.() ?? null;
			const base = organizer?.base ?? '';
			const response = await fetch(`${base}/api/tournaments/${competition.id}/opp3-bridge`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					...(token ? { authorization: `Bearer ${token}` } : {})
				},
				body: JSON.stringify({
					country: effectiveCountry,
					startDate,
					tournamentId
				})
			});
			let payload: unknown = null;
			try {
				payload = await response.json();
			} catch {
				payload = null;
			}
			if (!response.ok) {
				if (response.status === 401 || response.status === 404) {
					throw new Error(t('opp2_bridge_sync_required'));
				}
				if (response.status === 400) {
					bridge.reloadMeta?.();
				}
				const errMsg =
					typeof payload === 'object' && payload !== null
						? (Reflect.get(payload, 'error') ?? Reflect.get(payload, 'message'))
						: null;
				throw new Error(
					typeof errMsg === 'string' && errMsg.trim()
						? errMsg
						: `fency.events answered ${response.status}`
				);
			}
			const minted = payload as MintedOpp3Bridge;
			if (minted.tournamentId !== tournamentId) {
				bridge.reloadMeta?.();
				throw new Error(
					`Tournament ID changed (${tournamentId} -> ${minted.tournamentId}). Refreshing tournament metadata; please try again.`
				);
			}
			const chosenUrl = useWebSocket ? minted.wsBrokerUrl || minted.publicWsUrl : minted.brokerUrl;
			url = chosenUrl;
			username = minted.username;
			password = '';
			liveBoardUrl = minted.liveBoardUrl;
			liveBoardPrefix = minted.prefix;
			await bridge.startOpp2Bridge({
				url: chosenUrl,
				country: minted.country,
				startDate: minted.startDate,
				tournamentId: minted.tournamentId,
				forwardLevel2,
				username: minted.username,
				password: minted.password
			});
			saveSettings({
				url: chosenUrl,
				country: userEditedCountry ? minted.country : '',
				forwardLevel2,
				username: minted.username,
				useWebSocket,
				liveBoardUrl: minted.liveBoardUrl,
				liveBoardPrefix: minted.prefix
			});
		} catch (err) {
			localError = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!bridge || busy) return;
		busy = true;
		localError = '';
		try {
			if (active) {
				await bridge.stopOpp2Bridge();
			} else {
				const cleanUrl = url.trim();
				const cleanCountry = effectiveCountry;
				const cleanUser = username.trim();
				liveBoardUrl = '';
				liveBoardPrefix = '';
				await bridge.startOpp2Bridge({
					url: cleanUrl,
					country: cleanCountry,
					startDate,
					tournamentId,
					forwardLevel2,
					...(cleanUser ? { username: cleanUser } : {}),
					...(password ? { password } : {})
				});
				saveSettings({
					url: cleanUrl,
					country: userEditedCountry ? cleanCountry : '',
					forwardLevel2,
					username: cleanUser,
					useWebSocket
				});
			}
		} catch (err) {
			localError = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}
</script>

<details class="bridge-box" bind:open>
	<summary>
		<span>{t('opp2_bridge_heading')}</span>
		{#if status?.state === 'connected'}
			<span class="bridge-badge ok">
				· {t('opp2_bridge_connected', { value1: status.relayedCount })}
			</span>
		{:else if status?.state === 'connecting'}
			<span class="bridge-badge">· {t('opp2_bridge_connecting')}</span>
		{:else if problem}
			<span class="bridge-badge warn">· {t('ux_review')}</span>
		{/if}
	</summary>

	<form class="bridge-body" onsubmit={handleSubmit}>
		{#if active && status}
			<div class="bridge-active">
				<div class="bridge-info">
					<p class="bridge-state" class:ok={status.state === 'connected'} role="status">
						{status.state === 'connected'
							? t('opp2_bridge_connected', { value1: status.relayedCount })
							: t('opp2_bridge_connecting')}
						· <code>{status.url}</code>
					</p>
					<div class="prefix-row">
						<small>{t('opp2_bridge_prefix')}</small>
						<code>{status.prefix}</code>
						{#key status.prefix}
							<CopyButton
								value={status.prefix}
								compact
								label={t('opp2_copy')}
								copiedLabel={t('opp2_copied')}
							/>
						{/key}
					</div>
					{#if activeLiveBoardUrl}
						<div class="prefix-row">
							<small>{t('opp2_bridge_live_board')}</small>
							<code class="board-url">{activeLiveBoardUrl}</code>
							{#key activeLiveBoardUrl}
								<CopyButton
									value={activeLiveBoardUrl}
									compact
									label={t('opp2_copy')}
									copiedLabel={t('opp2_copied')}
								/>
							{/key}
							{#if organizer?.desktop?.available}
								<button
									type="button"
									class="link-button"
									onclick={() => void openOutside(activeLiveBoardUrl)}
								>
									{t('opp2_open_board')}
								</button>
							{:else}
								<a
									class="link-button"
									href={activeLiveBoardUrl}
									target="_blank"
									rel="noopener noreferrer"
								>
									{t('opp2_open_board')}
								</a>
							{/if}
						</div>
					{/if}
				</div>
				<button type="submit" class="button compact quiet" disabled={busy || !bridge}>
					{t('opp2_bridge_stop')}
				</button>
			</div>
		{:else}
			{#if canStreamFency}
				<div class="fency-stream-bar">
					<button
						type="button"
						class="button compact"
						disabled={busy || !bridge}
						onclick={() => void streamToFency()}
					>
						{t('opp2_bridge_stream_fency')}
					</button>
					<label class="checkbox-row">
						<input type="checkbox" bind:checked={useWebSocket} />
						<span>{t('opp2_bridge_use_wss')}</span>
					</label>
				</div>
			{:else if !signedIn && competition?.id}
				<div class="fency-stream-bar">
					<small>{t('opp2_bridge_sync_required')}</small>
					{#if organizer?.signIn}
						<button type="button" class="link-button" onclick={() => organizer.signIn?.()}>
							{t('local_sign_in')}
						</button>
					{/if}
				</div>
			{/if}

			<div class="bridge-fields">
				<div class="field url-field">
					<label for="opp2-bridge-url">{t('opp2_bridge_url')}</label>
					<input
						id="opp2-bridge-url"
						type="text"
						spellcheck="false"
						bind:value={url}
						placeholder={URL_PLACEHOLDER}
					/>
					<small class="field-hint">{t('opp2_bridge_url_hint')}</small>
				</div>
				<div class="field country-field">
					<label for="opp2-bridge-country">{t('opp2_bridge_country')}</label>
					<input
						id="opp2-bridge-country"
						type="text"
						maxlength="3"
						autocapitalize="characters"
						spellcheck="false"
						bind:value={country}
						oninput={() => (userEditedCountry = true)}
						placeholder={COUNTRY_PLACEHOLDER}
					/>
				</div>
				<div class="field">
					<label for="opp2-bridge-user">{t('opp2_username')}</label>
					<input id="opp2-bridge-user" type="text" spellcheck="false" bind:value={username} />
				</div>
				<div class="field">
					<label for="opp2-bridge-pass">{t('opp2_password')}</label>
					<input id="opp2-bridge-pass" type="password" autocomplete="off" bind:value={password} />
				</div>
			</div>

			<div class="bridge-meta">
				<label class="checkbox-row">
					<input type="checkbox" bind:checked={forwardLevel2} />
					<span>{t('opp2_bridge_forward_l2')}</span>
				</label>
				<div class="prefix-row">
					<small>{t('opp2_bridge_prefix')}</small>
					<code>{prefixPreview}</code>
				</div>
			</div>

			<div class="bridge-actions">
				<button
					type="submit"
					class="button compact"
					class:quiet={canStreamFency}
					disabled={busy || !bridge || !url.trim() || !countryValid}
				>
					{t('opp2_bridge_start')}
				</button>
			</div>
		{/if}

		{#if problem}
			<p class="error" role="alert">{problem}</p>
		{/if}
	</form>
</details>

<style>
	.bridge-box {
		font-size: var(--text-sm);
		padding-top: var(--space-1);
		border-top: 1px solid var(--rule);
	}
	.bridge-box summary {
		cursor: pointer;
		font-weight: 600;
	}
	.bridge-badge {
		font-weight: 500;
		color: var(--ink-soft);
	}
	.bridge-badge.ok {
		color: var(--good);
		font-weight: 700;
	}
	.bridge-badge.warn {
		color: var(--bad);
		font-weight: 600;
	}
	.bridge-body {
		display: grid;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.fency-stream-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		padding-bottom: var(--space-2);
		border-bottom: 1px solid var(--rule);
	}
	.bridge-active {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.bridge-info {
		display: grid;
		gap: 0.35rem;
		min-width: 0;
	}
	.bridge-state {
		margin: 0;
		color: var(--ink-soft);
	}
	.bridge-state.ok {
		color: var(--good);
		font-weight: 600;
	}
	.bridge-fields {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--space-2);
	}
	.bridge-fields .field {
		flex: 1 1 9rem;
		min-width: 0;
		margin: 0;
	}
	.bridge-fields .url-field {
		flex: 2 1 15rem;
	}
	.bridge-fields .country-field {
		flex: 0 1 6.5rem;
	}
	.field-hint {
		display: block;
		margin-top: 0.25rem;
	}
	.bridge-meta {
		display: grid;
		gap: 0.4rem;
	}
	.checkbox-row {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		cursor: pointer;
	}
	.prefix-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}
	.board-url {
		word-break: break-all;
	}
	.bridge-actions {
		display: flex;
		align-items: center;
	}
	small {
		color: var(--ink-soft);
	}
	.error {
		margin: 0;
	}
</style>
