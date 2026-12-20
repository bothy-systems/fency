<script lang="ts">
	// Collapsible MQTT-over-WebSockets broker connection bar for Opp3Board.
	import type { MqttWsState } from '@fency/openpiste/mqtt-ws';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		brokerInput = $bindable(),
		prefixInput = $bindable(),
		username = $bindable(),
		password = $bindable(),
		connState,
		error = '',
		onconnect,
		ondisconnect
	}: {
		brokerInput: string;
		prefixInput: string;
		username: string;
		password: string;
		connState: MqttWsState;
		error?: string;
		onconnect: () => void;
		ondisconnect: () => void;
	} = $props();

	const PLACEHOLDER_BROKER = 'ws://openpiste.local:9001';
	const PLACEHOLDER_PREFIX = 'paris2026';

	function handleSubmit(ev: SubmitEvent) {
		ev.preventDefault();
		onconnect();
	}
</script>

<header class="connect-bar">
	<form class="connect-form" onsubmit={handleSubmit}>
		<div class="connect-title">
			<span class="conn-dot {connState}" aria-hidden="true"></span>
			<strong>{t('opp3_board_title')}</strong>
			<span class="conn-state">
				{connState === 'connected'
					? t('opp3_state_connected')
					: connState === 'connecting'
						? t('opp3_state_connecting')
						: t('opp3_state_disconnected')}
			</span>
		</div>

		<div class="connect-controls">
			<input
				type="url"
				class="broker-input"
				bind:value={brokerInput}
				placeholder={PLACEHOLDER_BROKER}
				aria-label={t('opp3_broker_url')}
				spellcheck="false"
				autocomplete="off"
			/>
			<button type="submit" class="button compact">
				{connState === 'connected' ? t('opp3_reconnect') : t('opp3_connect')}
			</button>
			{#if connState !== 'disconnected'}
				<button type="button" class="button quiet compact" onclick={ondisconnect}>
					{t('opp3_disconnect')}
				</button>
			{/if}
		</div>
	</form>

	<details class="advanced-box">
		<summary>{t('opp3_advanced_options')}</summary>
		<div class="advanced-grid">
			<label>
				<span>{t('opp3_prefix_label')}</span>
				<input
					type="text"
					bind:value={prefixInput}
					placeholder={PLACEHOLDER_PREFIX}
					spellcheck="false"
					autocomplete="off"
				/>
			</label>
			<label>
				<span>{t('opp2_username')}</span>
				<input type="text" bind:value={username} autocomplete="off" />
			</label>
			<label>
				<span>{t('opp2_password')}</span>
				<input type="password" bind:value={password} autocomplete="off" />
			</label>
		</div>
	</details>

	{#if error}
		<p class="error-line" role="alert">{error}</p>
	{/if}
</header>

<style>
	.connect-bar {
		background: var(--surface);
		border: 1px solid var(--rule);
		padding: 0.75rem 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}
	.connect-form {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.connect-title {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
	}
	.conn-dot {
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 50%;
		background: var(--rule);
	}
	.conn-dot.connected {
		background: var(--good);
	}
	.conn-dot.connecting {
		background: var(--sun);
	}
	.conn-state {
		font-size: 0.85rem;
		color: var(--ink-soft);
	}
	.connect-controls {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		flex: 1 1 20rem;
		justify-content: flex-end;
	}
	.broker-input {
		flex: 1 1 16rem;
		max-width: 24rem;
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--input-border);
		background: var(--paper);
		color: var(--ink);
		font-family: var(--font-mono);
		font-size: 0.88rem;
	}
	.advanced-box summary {
		cursor: pointer;
		font-size: 0.82rem;
		color: var(--ink-soft);
	}
	.advanced-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: 0.6rem;
		margin-top: 0.5rem;
	}
	.advanced-grid label {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		font-size: 0.8rem;
		color: var(--ink-soft);
	}
	.advanced-grid input {
		padding: 0.35rem 0.5rem;
		border: 1px solid var(--input-border);
		background: var(--paper);
		color: var(--ink);
		font: inherit;
	}
	.error-line {
		margin: 0;
		color: var(--bad);
		font-size: 0.88rem;
	}
</style>
