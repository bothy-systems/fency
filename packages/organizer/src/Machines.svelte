<script lang="ts">
	// The pistes' scoring machines, over Cyrano (UDP) and OpenPiste OPP2 (MQTT): live pistes are
	// shown first, with one unified Connection & setup card (shared laptop IPs + Cyrano/OpenPiste
	// tabs) that stays open until a machine connects and collapses cleanly once live.
	import type { Snippet } from 'svelte';
	import { Badge, CopyButton, Flag, SegmentedTabs } from '@fency/design/ui';
	import {
		createMachinesController,
		CYRANO_LABEL,
		OPENPISTE_LABEL
	} from './controllers/machines.svelte.ts';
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
		venueHallUrl = '',
		top
	}: {
		id?: string;
		venuePistes?: string[];
		venueHallUrl?: string;
		top?: Snippet;
	} = $props();

	const organizer = useOrganizer();
	const getMachines = useMachines();
	const ctrl = createMachinesController(
		() => ({ id, venuePistes, venueHallUrl }),
		organizer,
		() => getMachines?.() ?? null
	);

	$effect(() => ctrl.connectBridge());
	$effect(() => ctrl.connectLocalServer());
</script>

<svelte:head>
	<title>{t('scoring_machines')} · {ctrl.data?.competition.name ?? ''}</title>
</svelte:head>

{#if ctrl.stripView}
	<PisteBoard
		title={ctrl.data?.competition.name ?? ''}
		pistes={ctrl.boardPistes}
		onback={() => (ctrl.stripView = false)}
	/>
{:else}
	<main class="wrap page-body machines-page">
		{#if top}
			{@render top()}
		{/if}
		<header class="page-head">
			<div class="title-block">
				<h1>{t('scoring_machines')}</h1>
				{#if ctrl.app && (ctrl.status || ctrl.opp2Status)}
					<div class="status-pills">
						{#if ctrl.status}
							<Badge tone={ctrl.status.listening ? 'good' : 'bad'} pill size="xs">
								{t('readiness_cyrano', { value1: ctrl.status.port })} · {ctrl.status.listening
									? t('readiness_cyrano_ok')
									: t('status_bar_machines_err')}
							</Badge>
						{/if}
						{#if ctrl.opp2Status}
							<Badge
								tone={ctrl.opp2Status.state === 'listening' || ctrl.opp2Status.state === 'connected'
									? 'good'
									: ctrl.opp2Status.problem
										? 'bad'
										: ctrl.opp2Status.state === 'connecting'
											? 'warn'
											: 'neutral'}
								pill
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
				{:else if !ctrl.app}
					<p class="intro">{t('machines_intro')}</p>
				{/if}
			</div>

			{#if ctrl.app || ctrl.hallUrl}
				<div class="tools">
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
			<section class="panel live-panel" aria-label={t('scoring_machines')}>
				<div class="scroll">
					<table class="machines">
						<colgroup>
							<col style="width: 4rem" />
							<col style="width: 7.5rem" />
							<col style="width: 7.5rem" />
							<col />
							<col />
							<col style="width: 5rem" />
							<col style="width: 10rem" />
						</colgroup>
						<thead>
							<tr>
								<th scope="col" class="n">{t('piste_15e643')}</th>
								<th scope="col">{t('machine_protocol')}</th>
								<th scope="col">{t('machine_state')}</th>
								<th scope="col">{t('machine_right')}</th>
								<th scope="col">{t('machine_left')}</th>
								<th scope="col" class="n">{t('time_33b934')}</th>
								<th scope="col">{t('machine_heard')}</th>
							</tr>
						</thead>
						<tbody>
							{#each ctrl.machineRows as row (row.piste)}
								<tr>
									<th scope="row" class="n">{row.piste}</th>
									<td><span class="proto">{row.protocol}</span></td>
									<td>{ctrl.stateLabel(row.machine.state)}</td>
									<td
										><Flag code={row.machine.right.nation} label={row.machine.right.nation} />
										{row.machine.right.name} <strong>{row.machine.right.score}</strong></td
									>
									<td
										><Flag code={row.machine.left.nation} label={row.machine.left.nation} />
										{row.machine.left.name} <strong>{row.machine.left.score}</strong></td
									>
									<td class="n">{row.machine.stopwatch}</td>
									<td>{ctrl.ago(row.heard)}</td>
								</tr>
								<!-- A row of its own, so a note coming and going moves no column. -->
								{#if row.warning || ctrl.idle[row.piste]}
									<tr class="note">
										<td></td>
										<td colspan="6">
											{#if row.warning}
												<span class="warn" role="alert">{row.warning}</span>
											{:else}
												<span class="warn">{t('machine_no_bouts', { value1: row.piste })}</span>
											{/if}
										</td>
									</tr>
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
			<section class="panel setup" aria-labelledby="setup-title">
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
					{#if !ctrl.setupOpen && ctrl.addresses.length}
						<span class="setup-summary">
							{ctrl.addresses[0]?.ip}
							{#if ctrl.status}· {CYRANO_LABEL} :{ctrl.status.port}{/if}
							{#if ctrl.opp2Status?.port}· {OPENPISTE_LABEL} :{ctrl.opp2Status.port}{/if}
						</span>
					{/if}
				</div>

				{#if ctrl.setupOpen}
					<div class="setup-body" id="setup-body">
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
{/if}

<style>
	.machines-page {
		display: grid;
		gap: var(--space-3);
		max-width: 60rem;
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
	.status-pills {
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
		border-radius: var(--radius-sm);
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
		text-align: left;
		cursor: pointer;
	}
	.setup-summary {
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
		border-radius: var(--radius-sm);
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
	.proto {
		font-size: var(--text-sm);
		color: var(--ink-soft);
		white-space: nowrap;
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
	/* Fixed columns: a state, a protocol or a time changing its words moves nothing. */
	.machines {
		table-layout: fixed;
		width: 100%;
		min-width: 44rem;
		font-variant-numeric: tabular-nums;
	}
	.machines td,
	.machines th {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.note td {
		border-top: 0;
		padding-top: 0;
		white-space: normal;
	}
</style>
