<script lang="ts">
	// The pistes' scoring machines, over Cyrano (UDP) and OpenPiste OPP2 (MQTT): live pistes are
	// shown first, with one unified Connection & setup card (shared laptop IPs + Cyrano/OpenPiste
	// tabs) that stays open until a machine connects and collapses cleanly once live.
	import { writePistes, type VenueScreen } from '@fency/rules/pistes';
	import TestDisplay from './TestDisplay.svelte';
	let testing = $state<VenueScreen | true>();
	import type { Snippet } from 'svelte';
	import { Badge, CopyButton, SegmentedTabs, Modal } from '@fency/design/ui';
	import { createMachinesController } from './controllers/machines.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import CyranoPanel from './CyranoPanel.svelte';
	import GetTheApp from './GetTheApp.svelte';
	import Opp2Panel from './Opp2Panel.svelte';
	import PisteBoard from './PisteBoard.svelte';
	import { useMachines } from './machines.ts';
	import { useOrganizer } from './organizer.ts';

	let {
		id = '',
		venuePistes = [],
		screens,
		venueHallUrl = '',
		top
	}: {
		id?: string;
		venuePistes?: string[];
		screens?: VenueScreen[];
		venueHallUrl?: string;
		top?: Snippet;
	} = $props();

	const organizer = useOrganizer();
	const getMachines = useMachines();
	const ctrl = createMachinesController(
		() => ({ id, venuePistes, venueHallUrl, screens }),
		organizer,
		() => getMachines?.() ?? null
	);

	$effect(() => ctrl.connectBridge());
	$effect(() => ctrl.connectVenue());
	$effect(() => ctrl.connectLocalServer());
</script>

<svelte:head>
	<title>{t('scoring_machines')} · {ctrl.data?.competition.name ?? ''}</title>
</svelte:head>

{#if testing}
	<TestDisplay
		names={ctrl.saved.length
			? ctrl.saved
			: ctrl.displayPistes.length
				? ctrl.displayPistes
				: ctrl.machineRows.map((r) => r.piste)}
		screen={testing === true ? undefined : testing}
		onback={() => (testing = undefined)}
	/>
{:else if ctrl.stripView}
	<Modal
		fullBleed
		title={t('live_pistes_title')}
		closeLabel={t('strip_view_back')}
		onclose={() => (ctrl.stripView = false)}
	>
		<PisteBoard
			embedded
			title={ctrl.data?.competition.name ?? ''}
			pistes={ctrl.boardPistes}
			onback={() => (ctrl.stripView = false)}
		/>
	</Modal>
{/if}
<main class="wrap page-body machines-page">
	{#if top}
		{@render top()}
	{/if}
	<header class="page-head">
		<div class="title-block">
			<h1>{t('scoring_machines')}</h1>
			{#if ctrl.app}
				{#if ctrl.machineRows.length || ctrl.tvs}
					<div class="overview">
						{#if ctrl.machineRows.length}<span
								>{t('tv_bouts', {
									value1: ctrl.machineRows.filter((r) => r.current && r.current.state !== 'E')
										.length,
									value2: ctrl.machineRows.length
								})}</span
							>{/if}
						{#if ctrl.tvs}<span
								>{t('local_server_role_display')} · {t('venue_recent', {
									value1: ctrl.tvs.active,
									value2: ctrl.tvs.total
								})}</span
							>{/if}
					</div>
				{/if}
			{:else}
				<p class="intro">{t('machines_intro')}</p>
			{/if}
		</div>

		{#if ctrl.app || ctrl.hallUrl}
			<div class="tools">
				{#if ctrl.app}<button
						type="button"
						class="button quiet compact"
						onclick={() => (testing = true)}>{t('tv_test')}</button
					>{/if}
				{#if ctrl.app && ctrl.activeCompId}
					<button type="button" class="button compact" onclick={ctrl.openDisplayWindow}>
						{t('strip_view_new_window')}
					</button>
				{/if}
				{#if ctrl.app}
					<button
						type="button"
						class="button quiet compact"
						onclick={() => (ctrl.stripView = true)}
					>
						{t('strip_view_open')}
					</button>
				{/if}
				{#if ctrl.hallUrl}
					<a class="link-button" href={ctrl.hallUrl} target="_blank" rel="noopener">
						{t('strip_view_hall_link')} ↗
					</a>
				{/if}
			</div>
		{/if}
	</header>

	<GetTheApp title={t('machines_app_missing')} text={t('machines_app_how')} />

	{#if ctrl.machineRows.length}
		<section class="work-section live-panel" aria-label={t('scoring_machines')}>
			<div class="scroll">
				<table class="machines">
					<colgroup
						><col style="width:10%" /><col style="width:33%" /><col style="width:19%" /><col
							style="width:17%"
						/><col /></colgroup
					>
					<thead
						><tr>
							<th scope="col">{t('piste_15e643')}</th>
							<th scope="col">{t('call_room_col_bout')}</th>
							<th scope="col">{t('machine_state')}</th>
							<th scope="col">{t('venue_seen')}</th>
							<th scope="col">{t('tv_destinations')}</th>
						</tr></thead
					>
					<tbody>
						{#each ctrl.machineRows as row (row.piste)}
							{@const bout = row.current}
							<tr>
								<th scope="row">{row.piste}</th>
								<td>
									{#if bout}
										<div class="pair">
											<span>{bout.right.name}</span><strong>{bout.right.score}</strong><span
												>{bout.left.name}</span
											><strong>{bout.left.score}</strong>
										</div>
										{#if bout.context}<small>{bout.context}</small>{/if}
									{:else if row.scheduled}
										{row.scheduled.right.name} · {row.scheduled.left.name}
										<small>{t('tv_schedule')} · {row.scheduled.context}</small>
									{:else}–{/if}
								</td>
								<td>
									{#if row.conflict || row.warning}<strong class="warn">{t('ux_review')}</strong>
									{:else if bout}<strong>{ctrl.stateLabel(bout.state) || t('staff_recent')}</strong>
										{bout.stopwatch}
									{:else if !row.connected}<span class="warn">{t('tv_stale')}</span>
									{:else}{t('machine_waiting')}{/if}
								</td>
								<td>{row.latest ? ctrl.ago(row.latest) : '–'}</td>
								<td>
									{#each row.destinations as screen (screen.id)}
										<button
											class="link-button destination"
											title={t('tv_test')}
											onclick={() => (testing = screen)}
											type="button">{screen.name}</button
										>
									{:else}–{/each}
								</td>
							</tr>
							{#if row.conflict || row.unknown || row.warning || ctrl.idle[row.piste]}
								<tr class="piste-note"
									><td></td><td colspan="4">
										{#if row.conflict}
											<strong class="warn">{t('tv_conflict', { value1: row.piste })}</strong>
											{#if row.dual}{t('tv_two_feeds')}{/if}
											{#each row.devices as device (device.connId)}
												<span class="device"
													>{device.device || t('opp2_device_unassigned')} · {device.clientId ||
														device.connId} · {ctrl.ago(device.lastSeenMs)}</span
												>
											{/each}
										{/if}
										{#if row.warning}<span class="warn">{row.warning}</span>
										{:else if ctrl.idle[row.piste]}<span class="warn"
												>{t('machine_no_bouts', { value1: row.piste })}</span
											>{/if}
										{#if row.unknown || row.conflict}
											{#if row.available.length}
												<details>
													<summary>{t('tv_available')} · {writePistes(row.available)}</summary>
													<p>{t('machines_setup_piste')}</p>
													{#each row.available as name (name)}
														<div>
															{name} · {ctrl.screens
																.filter(
																	(s) =>
																		!s.pistes.length ||
																		s.pistes.some((p) => p.toLowerCase() === name.toLowerCase())
																)
																.map((s) => s.name)
																.join(', ') || '–'}
														</div>
													{/each}
												</details>
											{:else if row.unknown}{t('machines_setup_piste')}{/if}
										{/if}
									</td></tr
								>
							{/if}
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{:else if ctrl.app}
		<p class="empty-note">{t('machines_none_yet')}</p>
	{/if}
	{#if ctrl.app}
		<section class="work-section setup" aria-labelledby="setup-title">
			<div class="setup-head">
				<h2 id="setup-title" class="setup-heading">
					<button
						type="button"
						class="setup-toggle"
						aria-expanded={ctrl.setupOpen}
						aria-controls="setup-body"
						onclick={ctrl.toggleSetup}
					>
						<span>{t('machines_connection_heading')}</span>
						<span class="chevron" aria-hidden="true">{ctrl.setupOpen ? '▾' : '▸'}</span>
					</button>
				</h2>
			</div>

			{#if ctrl.setupOpen}
				<div class="setup-body" id="setup-body">
					{#if ctrl.app && (ctrl.status || ctrl.opp2Status)}
						<div class="protocols">
							{#if ctrl.status}
								<Badge tone={ctrl.status.listening ? 'good' : 'bad'} size="xs">
									{t('readiness_cyrano', { value1: ctrl.status.port })} · {ctrl.status.listening
										? t('readiness_cyrano_ok')
										: t('status_bar_machines_err')}
								</Badge>
							{/if}
							{#if ctrl.opp2Status}
								<Badge
									tone={ctrl.opp2Status.state === 'listening' ||
									ctrl.opp2Status.state === 'connected'
										? 'good'
										: ctrl.opp2Status.problem
											? 'bad'
											: ctrl.opp2Status.state === 'connecting'
												? 'warn'
												: 'neutral'}
									size="xs"
								>
									{t('readiness_opp2')} · {ctrl.opp2Status.mode === 'broker' &&
									ctrl.opp2Status.state === 'listening'
										? t('readiness_opp2_broker', {
												value1: ctrl.opp2Status.port,
												value2: ctrl.opp2Status.clientCount
											})
										: ctrl.opp2Status.mode === 'client' && ctrl.opp2Status.state === 'connected'
											? t('readiness_opp2_client', {
													value1: ctrl.opp2Status.host,
													value2: ctrl.opp2Status.port
												})
											: t('readiness_opp2_stopped')}
								</Badge>
							{/if}
						</div>
					{/if}
					<div class="address-bar">
						<span class="address-label">{t('machines_laptop_address')}</span>
						{#if ctrl.addresses.length}
							<ul class="address-chips">
								{#each ctrl.addresses as one (one.network + one.ip)}
									<li>
										<code class="ip-code">{one.ip}</code>
										<small>{ctrl.by(one.kind)}{one.network ? `, ${one.network}` : ''}</small>
										<CopyButton
											value={one.ip}
											compact={true}
											label={t('opp2_copy')}
											copiedLabel={t('opp2_copied')}
										/>
									</li>
								{/each}
							</ul>
						{:else}
							<span class="warn" role="alert">{t('machines_setup_offline')}</span>
						{/if}
					</div>

					<SegmentedTabs
						items={ctrl.protocolTabs}
						bind:value={ctrl.protocolTab}
						label={t('machines_connection_heading')}
					/>

					{#if ctrl.protocolTab === 'cyrano'}
						<div class="protocol-pane">
							<CyranoPanel
								bridge={ctrl.bridge}
								status={ctrl.status}
								addresses={ctrl.addresses}
								displayPistes={ctrl.displayPistes}
							/>
						</div>
					{:else}
						<div class="protocol-pane">
							<Opp2Panel bridge={ctrl.bridge} status={ctrl.opp2Status} />
						</div>
					{/if}
				</div>
			{/if}
		</section>
	{/if}
</main>

<style>
	.machines-page {
		display: grid;
		gap: var(--space-3);
		max-width: 68rem;
		align-content: start;
		grid-template-columns: minmax(0, 1fr);
	}
	.machines-page > .page-head,
	.machines-page > .work-section {
		margin-block: 0;
	}
	.page-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.title-block {
		display: grid;
		gap: 0.45rem;
	}
	.title-block h1 {
		margin: 0;
	}
	.intro {
		margin: 0;
		color: var(--ink-soft);
		max-width: 46rem;
	}
	.overview,
	.protocols {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.empty-note {
		margin: 0;
		max-width: none;
		padding: var(--space-3);
		border: 1px dashed var(--rule);

		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.setup {
		display: grid;
		gap: var(--space-2);
		max-width: none;
	}
	.setup-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.setup-heading {
		margin: 0;
		font-size: var(--text-lg);
	}
	.setup-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.overview {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.chevron {
		color: var(--ink-soft);
	}
	.setup-body {
		display: grid;
		gap: var(--space-2);
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.address-bar {
		display: grid;
		gap: 0.4rem;
		padding: 0.6rem var(--space-2);
		border: 1px solid var(--rule);

		background: var(--surface);
		font-size: var(--text-sm);
	}
	.address-label {
		font-size: var(--text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
	}
	.address-chips {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem var(--space-3);
	}
	.address-chips li {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
	.ip-code {
		font-family: var(--font-mono);
		font-weight: 700;
	}
	.protocol-pane {
		padding-top: 0.25rem;
	}
	.pair {
		max-width: 15rem;
		padding-inline-end: var(--space-3);
		display: grid;
		grid-template-columns: 1fr 2.5ch;
		gap: 0.125rem 0.5rem;
	}
	.pair strong {
		text-align: end;
	}
	.destination,
	.device,
	small {
		display: block;
	}
	.machines summary {
		cursor: pointer;
		color: var(--link);
	}
	.machines td,
	.machines th {
		overflow-wrap: anywhere;
		vertical-align: top;
	}
	small {
		color: var(--ink-soft);
	}
	.warn {
		color: var(--bad);
		font-weight: 700;
	}
	th,
	td {
		padding: var(--space-0) var(--space-1);
	}
	.machines {
		table-layout: fixed;
		width: 100%;
		min-width: 41rem;
		font-variant-numeric: tabular-nums;
	}
	.live-panel {
		padding-block: var(--space-1);
	}
	.machines tbody th,
	.machines tbody td {
		padding-block: var(--space-2);
	}
	.machines .piste-note td {
		border-top: 0;
		padding-top: 0;
		white-space: normal;
	}
</style>
