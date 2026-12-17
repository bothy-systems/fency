<script lang="ts">
	// Embedded Local Venue LAN Sync ("fency.local") control panel on Competition.svelte.
	// Shown inside the desktop app (@fency/desktop) so the DT laptop can host secondary laptops,
	// check-in desks, referee phones, and venue TVs over the venue router with zero internet.
	import { tick } from 'svelte';
	import { ConfirmChange, CopyButton, QrCode, SegmentedTabs } from '@fency/design/ui';
	import { screenQuery, type VenueScreen } from '@fency/rules/pistes';
	import { createLocalServerController } from './controllers/local-server.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { useOrganizer, type Competition, type CompetitionPerson } from './organizer.ts';

	let {
		competition,
		events,
		organisers,
		referees,
		screens = []
	}: {
		competition: Competition;
		events: { id: string; weapon: string; gender: string; category: string; uploaded?: boolean }[];
		organisers: CompetitionPerson[];
		referees: CompetitionPerson[];
		screens?: VenueScreen[];
	} = $props();

	import { joinedPeers, recent } from './venue-activity.ts';
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	import { formatBackupTime } from './controllers/backups.svelte.ts';
	const desk = useDeskStatus();
	const organizer = useOrganizer();
	const ctrl = createLocalServerController(
		() => ({ competition, events, organisers, referees, screens }),
		organizer
	);

	$effect(() => ctrl.connect());
	$effect(() => ctrl.syncPickedRef());
	$effect(() => ctrl.syncMeta());

	let confirmChange: ConfirmChange;
	export async function showJoin(ref?: string) {
		if (!ctrl.hostingHere) return;
		if (ref && !ctrl.phoneReferees.some((r) => r.id === ref)) return;
		if (ref) ctrl.pickedRef = ref;
		ctrl.tab = ref ? 'referee' : 'desk';
		await tick();
		const target = document.getElementById(ref ? 'local-server-ref-pick' : 'local-server');
		target?.focus({ preventScroll: true });
		target?.scrollIntoView({ block: 'center' });
	}
	async function change(action: 'startHere' | 'stop' | 'rotate') {
		const status = ctrl.status;
		if (!status || ctrl.busy) return;
		const client = ctrl.joinedClient;
		const id = competition.id;
		const label =
			action === 'rotate'
				? t('local_server_rotate_codes')
				: action === 'stop'
					? t('local_server_stop')
					: client
						? t('local_server_take_over')
						: t('local_server_switch_here');
		if (action !== 'startHere' || status.running || client) {
			const lines = [action === 'rotate' ? t('staff_codes_warning') : t('staff_host_warning')];
			if (status.running && status.competitionName)
				lines.unshift(t('local_server_running_other', { value1: status.competitionName }));
			if (!(await confirmChange.ask(label + ' · ' + competition.name, lines))) return;
		}
		if (
			!ctrl.busy &&
			id === competition.id &&
			ctrl.joinedClient === client &&
			ctrl.status?.running === status.running &&
			ctrl.status?.competitionId === status.competitionId
		)
			await ctrl[action]();
	}
</script>

<ConfirmChange
	bind:this={confirmChange}
	cancel={t('warn_edit_cancel')}
	confirm={t('warn_edit_confirm')}
/>

{#if ctrl.app}
	<section
		class="work-section local-server"
		class:stopped={!ctrl.hostingHere}
		id="local-server"
		tabindex="-1"
		aria-labelledby="local-server-title"
	>
		<div class="head-row">
			<div class="head-text">
				<h2 id="local-server-title">{t('local_server_title')}</h2>
				{#if !ctrl.hostingHere}
					<p class="hint">
						{ctrl.hostingOther && ctrl.status?.competitionName
							? t('local_server_running_other', { value1: ctrl.status.competitionName })
							: t('local_server_intro')}
					</p>
				{/if}
			</div>
			{#if ctrl.hostingHere}
				<button
					type="button"
					class="button quiet compact"
					disabled={ctrl.busy || !ctrl.status}
					onclick={() => change('stop')}
				>
					{t('local_server_stop')}
				</button>
			{:else if ctrl.joinedClient}
				<button
					type="button"
					class="button compact"
					disabled={ctrl.busy || !ctrl.status}
					onclick={() => change('startHere')}
				>
					{ctrl.busy ? t('local_server_starting') : t('local_server_take_over')}
				</button>
			{:else}
				<button
					type="button"
					class="button compact"
					disabled={ctrl.busy || !ctrl.status}
					onclick={() => change('startHere')}
				>
					{ctrl.busy
						? t('local_server_starting')
						: ctrl.hostingOther
							? t('local_server_switch_here')
							: t('local_server_start')}
				</button>
			{/if}
		</div>

		{#if ctrl.problem}
			<p class="error" role="alert">{ctrl.problem}</p>
		{/if}

		{#if ctrl.hostingHere && ctrl.status}
			<div class="live-bar">
				<div class="live-origin">
					{#if ctrl.origin}
						<strong>{t('local_server_running_on', { value1: ctrl.origin })}</strong>
						{#if ctrl.status.mdnsHost}
							<small
								>{t('local_server_mdns_alias', {
									value1: `http://${ctrl.status.mdnsHost}:${ctrl.status.port}`
								})}</small
							>
						{/if}
					{:else}
						<span class="warn">{t('local_server_no_network')}</span>
					{/if}
				</div>
				{#if ctrl.uplink && organizer.account()}
					<span
						class="uplink {ctrl.uplink.status === 'offline' || ctrl.uplink.status === 'auth_expired'
							? ctrl.uplink.status
							: ctrl.uplink.syncing
								? 'syncing'
								: ctrl.uplink.status}"
					>
						{#if ctrl.uplink.status === 'auth_expired'}
							{t('local_server_uplink_auth_expired', { value1: ctrl.uplink.pending })}
						{:else if ctrl.uplink.status === 'offline'}
							{#if ctrl.uplink.pending > 0}
								{t('local_server_uplink_offline', { value1: ctrl.uplink.pending })}
							{:else}
								{t('local_server_uplink_offline_zero')}
							{/if}
						{:else if ctrl.uplink.syncing}
							{t('local_server_uplink_syncing')}
						{:else if ctrl.uplink.status === 'online'}
							{t('local_server_uplink_online')}
						{:else}
							{t('local_server_uplink_offline_zero')}
						{/if}
					</span>
				{/if}
			</div>

			<SegmentedTabs items={ctrl.roleTabs} bind:value={ctrl.tab} label={t('local_server_title')} />

			<div class="join-box">
				{#if ctrl.tab === 'referee' && !ctrl.phoneReferees.length}
					<p class="hint">{t('local_server_referee_none')}</p>
				{:else}
					{#if ctrl.tab === 'referee'}
						<div class="field">
							<label for="local-server-ref-pick">{t('local_server_referee_pick')}</label>
							<select id="local-server-ref-pick" bind:value={ctrl.pickedRef}>
								{#each ctrl.phoneReferees as ref (ref.id)}
									<option value={ref.id}>{ref.name || ref.email}</option>
								{/each}
							</select>
						</div>
					{/if}
					{#if ctrl.tab === 'tv'}
						<label class="toggle">
							<input
								type="checkbox"
								checked={ctrl.status.displayPublic}
								onchange={(ev) => ctrl.toggleDisplay(ev.currentTarget.checked)}
							/>
							{t('local_server_tv_public_toggle')}
						</label>
					{/if}

					{#if ctrl.activeUrl}
						<div class="qr-row">
							<QrCode value={ctrl.activeUrl} label={t('a11y_local_server_qr')} size={104} />
							<div class="qr-meta">
								{#if ctrl.tab !== 'tv' || !ctrl.status.displayPublic}
									<span class="code-label">{t('local_server_code_label')}</span>
									<code class="big-code">{ctrl.formatCode(ctrl.activeCode)}</code>
								{/if}
								<CopyButton
									value={ctrl.activeUrl}
									compact={true}
									class="copy-btn"
									label={t('local_server_copy')}
									copiedLabel={t('local_server_copied')}
								/>
								<p class="hint">
									{ctrl.tab === 'dt' ? t('local_server_dt_hint') : t('local_server_scan_hint')}
								</p>
							</div>
						</div>
					{/if}

					{#if ctrl.tab === 'tv' && ctrl.origin && screens.length}
						<ul class="screens">
							{#each screens as screen (screen.id)}
								{@const url = `${ctrl.origin}/pistes/${competition.id}${screenQuery(screen, true)}`}
								<li>
									<strong>{screen.name}</strong>
									<CopyButton
										value={url}
										compact={true}
										label={t('local_server_copy')}
										copiedLabel={t('local_server_copied')}
									/>
								</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</div>

			{@const peers = joinedPeers(ctrl.status.sessions)}
			{@const active = peers.filter((p) =>
				recent(Date.parse(p.lastSeenAt), Math.max(desk.now, Date.now()))
			).length}
			<details class="devices">
				<summary>
					{t('venue_joined') + ' · ' + t('venue_recent', { value1: active, value2: peers.length })}
				</summary>
				<div class="devices-body">
					<div class="devices-head">
						<span class="devices-label">{t('venue_joined')}</span>
						<button
							type="button"
							class="link-button"
							disabled={ctrl.busy}
							onclick={() => change('rotate')}
						>
							{t('local_server_rotate_codes')}
						</button>
					</div>
					{#if peers.length}
						<ul>
							{#each peers as peer (peer.peerId)}
								<li>
									<span>
										<strong>{peer.label}</strong>
										<small
											>{ctrl.roleLabel(peer.role)} · {t('local_server_device_writes', {
												value1: peer.entriesWritten
											})} ·
											<span
												class:quiet={!recent(
													Date.parse(peer.lastSeenAt),
													Math.max(desk.now, Date.now())
												)}>{t('venue_seen')} {formatBackupTime(peer.lastSeenAt) || '–'}</span
											></small
										>
									</span>
									<button
										type="button"
										class="link-button"
										onclick={() => ctrl.revoke(peer.peerId)}
									>
										{t('local_server_device_revoke')}
									</button>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="hint">{t('local_server_devices_none')}</p>
					{/if}
					<p class="tip">{t('local_server_router_tip')}</p>
				</div>
			</details>
		{/if}
	</section>
{/if}

<style>
	.quiet {
		color: var(--sun-ink);
		font-weight: 700;
	}
	.local-server {
		display: grid;
		gap: var(--space-2);
	}
	.local-server.stopped {
		padding-block: var(--space-2);
	}
	.head-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.head-text {
		flex: 1 1 16rem;
		min-width: 0;
	}
	.head-text h2 {
		margin: 0;
		font-size: var(--text-lg);
	}
	.head-text .hint {
		margin: 0.15rem 0 0;
	}
	.live-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-1) var(--space-3);
		padding: 0.55rem var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--surface);
		border: 1px solid var(--rule);
		font-size: var(--text-sm);
	}
	.live-origin {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem var(--space-2);
	}
	.live-origin small {
		color: var(--ink-soft);
	}
	.uplink {
		font-weight: 600;
	}
	.uplink.online {
		color: var(--good);
	}
	.uplink.offline {
		color: var(--sun-ink);
	}
	.join-box {
		display: grid;
		gap: var(--space-2);
	}
	.join-box .hint {
		margin: 0;
	}
	.qr-row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-3);
		align-items: center;
	}
	.qr-meta {
		display: grid;
		gap: 0.35rem;
		justify-items: start;
		min-width: 0;
	}
	.code-label {
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--ink-soft);
	}
	.big-code {
		font-family: var(--font-mono);
		font-size: 1.4rem;
		font-weight: 800;
		letter-spacing: 0.08em;
		line-height: 1.1;
	}
	:global(.copy-btn) {
		margin-top: 0.1rem;
	}
	.toggle {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: var(--text-sm);
	}
	.screens,
	.devices ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.35rem;
		font-size: var(--text-sm);
	}
	.screens li,
	.devices li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
		padding-top: 0.35rem;
		border-top: 1px solid var(--rule);
	}
	.devices li > span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.devices {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
		font-size: var(--text-sm);
	}
	.devices summary {
		cursor: pointer;
		font-weight: 600;
		color: var(--ink-soft);
	}
	.devices-body {
		display: grid;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.devices-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.devices-label {
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-weight: 700;
		color: var(--ink-soft);
	}
	.tip {
		margin: 0;
		font-size: var(--text-xs);
		color: var(--ink-soft);
	}
	.warn {
		color: var(--bad);
		font-weight: 600;
	}
</style>
