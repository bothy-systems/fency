<script lang="ts">
	// Standalone OpenPiste Level 3 + Level 2 live browser scoreboard & OBS broadcast overlay.
	// Connects directly via MQTT-over-WebSockets (`@fency/opp2/mqtt-ws`) with zero REST calls,
	// works against Fency Desktop (:9001), Mosquitto (:9001), or §20 federation cloud brokers.
	import { onMount } from 'svelte';
	import {
		CopyButton,
		Flag,
		SegmentedTabs,
		WeaponIcon,
		acquireWakeLock,
		type SegmentedTab
	} from '@fency/design/ui';
	import type { Level3Status, Level3Weapon } from '@fency/opp2/level3';
	import { sanitizeHttpUrl } from '@fency/opp2/level3-feed';
	import { useI18n } from './i18n/index.ts';
	import PisteStrip from './PisteStrip.svelte';
	import Opp3ConnectBar from './opp3/Opp3ConnectBar.svelte';
	import Opp3PoolsView from './opp3/Opp3PoolsView.svelte';
	import Opp3RankingView from './opp3/Opp3RankingView.svelte';
	import Opp3TableauView from './opp3/Opp3TableauView.svelte';
	import {
		createOpp3BoardController,
		type Opp3UrlParams,
		type Opp3ViewTab
	} from './opp3/opp3-board.svelte.ts';

	const { t } = useI18n();

	let {
		initialBroker = '',
		initialPrefix = '',
		initialCompetition = '',
		initialView = 'live',
		initialPiste = '',
		kiosk = false,
		overlay = false,
		initialMirror = false,
		onurlchange
	}: {
		initialBroker?: string;
		initialPrefix?: string;
		initialCompetition?: string;
		initialView?: Opp3ViewTab;
		initialPiste?: string;
		kiosk?: boolean;
		overlay?: boolean;
		initialMirror?: boolean;
		onurlchange?: (params: Opp3UrlParams) => void;
	} = $props();

	const ctrl = createOpp3BoardController(() => ({
		initialBroker,
		initialPrefix,
		initialCompetition,
		initialView,
		initialPiste,
		initialMirror,
		overlay,
		invalidBrokerMessage: () => t('opp3_broker_invalid'),
		invalidPrefixMessage: () => t('opp3_prefix_invalid'),
		onurlchange
	}));

	onMount(() => ctrl.mount());

	$effect(() => {
		ctrl.syncFromProps({
			broker: initialBroker,
			prefix: initialPrefix,
			competition: initialCompetition,
			view: initialView,
			piste: initialPiste,
			mirror: initialMirror,
			overlay
		});
	});

	$effect(() => {
		if (!overlay || typeof document === 'undefined') return;
		document.documentElement.dataset.opp3Overlay = 'true';
		return () => {
			delete document.documentElement.dataset.opp3Overlay;
		};
	});

	$effect(() => {
		if (!kiosk && !overlay) return;
		return acquireWakeLock();
	});

	$effect(() => {
		const ms = ctrl.clockTickMs;
		if (ms <= 0) return;
		const timer = setInterval(() => ctrl.tickClock(), ms);
		return () => clearInterval(timer);
	});

	const visiblePisteCards = $derived(
		ctrl.pickedPiste
			? ctrl.livePisteCards.filter((c) => c.piste === ctrl.pickedPiste)
			: ctrl.livePisteCards
	);

	const softwareInfo = $derived(
		ctrl.activeCompetition?.meta?.software ?? ctrl.tournament?.meta?.software
	);
	const softwareUrl = $derived(sanitizeHttpUrl(softwareInfo?.url));

	const tabs: SegmentedTab<Opp3ViewTab>[] = $derived([
		{ value: 'live', label: t('opp3_tab_live'), count: ctrl.livePisteCards.length || undefined },
		{ value: 'pools', label: t('opp3_tab_pools') },
		{ value: 'tableau', label: t('opp3_tab_tableau') },
		{ value: 'ranking', label: t('opp3_tab_ranking') },
		{ value: 'roster', label: t('opp3_tab_roster') }
	]);

	const weaponName = (w: Level3Weapon | undefined) =>
		w === 'F' ? 'foil' : w === 'S' ? 'sabre' : 'epee';

	const statusLabel = (status: Level3Status | undefined) =>
		status === 'R'
			? t('opp3_status_running')
			: status === 'F'
				? t('opp3_status_finished')
				: status === 'O'
					? t('opp3_status_official')
					: status === 'L'
						? t('opp3_status_locked')
						: t('opp3_status_pending');

	const overlayShareUrl = $derived.by(() => {
		if (typeof window === 'undefined' || !ctrl.activeBroker) return '';
		const u = new URL(window.location.pathname, window.location.origin);
		u.searchParams.set('broker', ctrl.activeBroker);
		if (ctrl.activePrefix) u.searchParams.set('prefix', ctrl.activePrefix);
		if (ctrl.pickedPiste) u.searchParams.set('piste', ctrl.pickedPiste);
		if (ctrl.mirror) u.searchParams.set('mirror', '');
		u.searchParams.set('overlay', '');
		return u.href;
	});

	const pinnedOptionMissing = $derived(
		Boolean(ctrl.pickedPiste && !ctrl.livePisteCards.some((c) => c.piste === ctrl.pickedPiste))
	);
</script>

<svelte:head>
	<title>
		{ctrl.tournament?.meta?.name
			? `${ctrl.tournament.meta.name} · OpenPiste`
			: t('opp3_board_title')}
	</title>
</svelte:head>

{#snippet livePistesGrid(showSub: boolean)}
	<div class="pistes-grid" class:single={visiblePisteCards.length === 1}>
		{#each visiblePisteCards as card (card.piste)}
			<div class="piste-card-wrap">
				<div class="tv-strip-frame" class:single={visiblePisteCards.length === 1}>
					<PisteStrip
						item={card.strip}
						mirrored={ctrl.mirror}
						single={visiblePisteCards.length === 1}
					/>
				</div>
				{#if showSub && (card.competitionTitle || card.refereeName)}
					<div class="piste-sub">
						{#if card.competitionTitle}<span>{card.competitionTitle}</span>{/if}
						{#if card.refereeName}<span>{card.refereeName}</span>{/if}
					</div>
				{/if}
			</div>
		{/each}
	</div>
{/snippet}

{#if overlay}
	<main class="opp3-overlay">
		{#if visiblePisteCards.length}
			{@const first = visiblePisteCards[0]!}
			<div class="overlay-strip tv-strip-frame single">
				<PisteStrip item={first.strip} mirrored={ctrl.mirror} single />
			</div>
		{:else}
			<div class="overlay-waiting" role="status">
				{ctrl.connState === 'connected'
					? t('opp3_overlay_waiting')
					: ctrl.connState === 'connecting'
						? t('opp3_state_connecting')
						: t('opp3_state_disconnected')}
			</div>
		{/if}
	</main>
{:else}
	<main class="opp3-page" class:kiosk>
		{#if !kiosk}
			<Opp3ConnectBar
				bind:brokerInput={ctrl.brokerInput}
				bind:prefixInput={ctrl.prefixInput}
				bind:username={ctrl.username}
				bind:password={ctrl.password}
				connState={ctrl.connState}
				error={ctrl.error}
				onconnect={ctrl.connect}
				ondisconnect={ctrl.disconnect}
			/>
		{/if}

		{#if ctrl.tournament}
			<section class="tournament-banner">
				<div class="banner-main">
					{#if ctrl.tournaments.length > 1}
						<select
							class="tournament-select"
							aria-label={t('opp3_select_tournament')}
							value={ctrl.selectedTournamentKey ?? ''}
							onchange={(ev) => ctrl.selectTournament(ev.currentTarget.value)}
						>
							{#each ctrl.tournaments as item (item.key)}
								<option value={item.key}>{item.view.meta?.name || item.view.tournamentId}</option>
							{/each}
						</select>
					{:else}
						<h1>{ctrl.tournament.meta?.name || ctrl.tournament.tournamentId}</h1>
					{/if}
					<div class="banner-meta">
						{#if ctrl.tournament.meta?.nation}
							<span class="meta-item">
								<Flag code={ctrl.tournament.meta.nation} />{ctrl.tournament.meta.nation}
							</span>
						{/if}
						{#if ctrl.tournament.meta?.venue}
							<span class="meta-item">{ctrl.tournament.meta.venue}</span>
						{/if}
						{#if ctrl.tournament.meta?.start_date}
							<span class="meta-item">
								{ctrl.tournament.meta.start_date}
								{#if ctrl.tournament.meta.end_date && ctrl.tournament.meta.end_date !== ctrl.tournament.meta.start_date}
									– {ctrl.tournament.meta.end_date}
								{/if}
							</span>
						{/if}
					</div>
				</div>

				{#if softwareInfo?.name}
					<div class="provenance">
						<span>{t('opp3_powered_by')}</span>
						{#if softwareUrl}
							<a href={softwareUrl} target="_blank" rel="noopener noreferrer">
								{softwareInfo.name}{#if softwareInfo.version}{' '}{softwareInfo.version}{/if}
							</a>
						{:else}
							<strong>
								{softwareInfo.name}{#if softwareInfo.version}{' '}{softwareInfo.version}{/if}
							</strong>
						{/if}
					</div>
				{/if}
			</section>

			{#if ctrl.competitions.length}
				<nav class="comp-strip" aria-label={t('opp3_competitions_label')}>
					{#each ctrl.competitions as { id, comp } (id)}
						{@const runningCount = ctrl.runningCountByComp.get(id) ?? 0}
						<button
							type="button"
							class="comp-pill"
							class:active={id === ctrl.activeCompetitionId}
							onclick={() => ctrl.selectCompetition(id)}
						>
							<WeaponIcon weapon={weaponName(comp.meta?.weapon)} size={16} />
							<span class="comp-title">{comp.meta?.title || id}</span>
							{#if comp.meta?.type === 'T'}
								<span class="mini-tag">{t('opp3_team_badge')}</span>
							{/if}
							{#if runningCount > 0}
								<span class="mini-tag live">{runningCount}</span>
							{:else if comp.meta?.status}
								<span class="mini-tag">{statusLabel(comp.meta.status)}</span>
							{/if}
						</button>
					{/each}
				</nav>
			{/if}

			<div class="board-toolbar">
				<SegmentedTabs items={tabs} bind:value={ctrl.view} label={t('opp3_views_label')} />
				{#if ctrl.view === 'live'}
					<div class="live-actions">
						{#if ctrl.livePisteCards.length > 1 || ctrl.pickedPiste}
							<select
								class="piste-select"
								aria-label={t('opp3_filter_piste')}
								value={ctrl.pickedPiste}
								onchange={(ev) => (ctrl.pickedPiste = ev.currentTarget.value)}
							>
								<option value="">{t('opp3_all_pistes')}</option>
								{#if pinnedOptionMissing}
									<option value={ctrl.pickedPiste}>
										{t('piste_value1_53dc37', { value1: ctrl.pickedPiste })}
									</option>
								{/if}
								{#each ctrl.livePisteCards as card (card.piste)}
									<option value={card.piste}>
										{t('piste_value1_53dc37', { value1: card.piste })}
									</option>
								{/each}
							</select>
						{/if}
						<button
							type="button"
							class="button quiet compact"
							aria-pressed={ctrl.mirror}
							onclick={ctrl.toggleMirror}
						>
							{t('opp3_mirror')}
						</button>
						{#if overlayShareUrl && !kiosk}
							<CopyButton
								value={overlayShareUrl}
								compact
								label={t('opp3_copy_obs')}
								copiedLabel={t('opp2_copied')}
							/>
						{/if}
					</div>
				{/if}
			</div>

			<section class="board-content">
				{#if ctrl.view === 'live'}
					{#if !visiblePisteCards.length}
						<p class="empty-note">{t('opp3_no_live_pistes')}</p>
					{:else}
						{@render livePistesGrid(true)}
					{/if}
				{:else if ctrl.activeCompetition}
					{#if ctrl.view === 'pools'}
						<Opp3PoolsView
							competitionId={ctrl.activeCompetitionId}
							competition={ctrl.activeCompetition}
							tournament={ctrl.tournament}
							joinedByMatchId={ctrl.joinedByMatchId}
						/>
					{:else if ctrl.view === 'tableau'}
						<Opp3TableauView
							competition={ctrl.activeCompetition}
							tournament={ctrl.tournament}
							joinedByMatchId={ctrl.joinedByMatchId}
						/>
					{:else if ctrl.view === 'ranking'}
						<Opp3RankingView
							competitionId={ctrl.activeCompetitionId}
							competition={ctrl.activeCompetition}
							mode="ranking"
						/>
					{:else}
						<Opp3RankingView
							competitionId={ctrl.activeCompetitionId}
							competition={ctrl.activeCompetition}
							mode="roster"
						/>
					{/if}
				{:else}
					<p class="empty-note">{t('opp3_waiting_competitions')}</p>
				{/if}
			</section>
		{:else if visiblePisteCards.length}
			<section class="board-content">
				{@render livePistesGrid(false)}
			</section>
		{:else}
			<section class="waiting-card">
				<h2>{t('opp3_waiting_heading')}</h2>
				<p>{t('opp3_waiting_hint')}</p>
			</section>
		{/if}

		{#if kiosk && ctrl.connState !== 'connected'}
			<div class="kiosk-banner" role="status">
				{ctrl.connState === 'connecting'
					? t('opp3_state_connecting')
					: t('opp3_state_disconnected')}
			</div>
		{/if}
	</main>
{/if}

<style>
	:global(html[data-opp3-overlay]),
	:global(html[data-opp3-overlay] body) {
		background: transparent !important;
	}
	.tv-strip-frame {
		--bg: var(--tv-bg);
		--card: var(--tv-surface);
		--card-border: var(--tv-border);
		--fg: var(--tv-fg);
		--muted: var(--tv-muted);
		--red: var(--tv-red);
		--green: var(--tv-green);
		--gold: var(--tv-gold);
		color: var(--fg);
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		height: clamp(14rem, 28vw, 19rem);
		min-height: 14rem;
		font-variant-numeric: tabular-nums;
	}
	.tv-strip-frame.single {
		height: clamp(18rem, 48dvh, 30rem);
	}
	.opp3-overlay {
		min-height: 100dvh;
		padding: 1rem;
		background: transparent;
		display: flex;
		align-items: flex-end;
		justify-content: center;
	}
	.overlay-strip {
		width: min(56rem, 100%);
		height: clamp(13rem, 34dvh, 22rem);
	}
	.overlay-waiting {
		padding: 0.5rem 0.9rem;
		background: var(--scrim);
		color: var(--paper);
		font-size: 0.9rem;
	}
	.opp3-page {
		max-width: 84rem;
		margin: 0 auto;
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.opp3-page.kiosk {
		max-width: none;
		padding: 1rem 1.5rem;
	}
	.tournament-banner {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		padding-bottom: 0.75rem;
		border-bottom: 2px solid var(--ink);
	}
	.banner-main h1 {
		margin: 0;
		font-size: var(--text-xl);
		line-height: 1.15;
	}
	.tournament-select {
		font: inherit;
		font-size: var(--text-lg);
		font-weight: 700;
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--input-border);
		background: var(--paper);
		color: var(--ink);
	}
	.banner-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 0.35rem;
		color: var(--ink-soft);
		font-size: 0.92rem;
	}
	.meta-item {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}
	.provenance {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.6rem;
		background: var(--surface);
		border: 1px solid var(--rule);
		font-size: 0.82rem;
		color: var(--ink-soft);
	}
	.provenance a {
		color: var(--link);
		font-weight: 600;
	}
	.comp-strip {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
	}
	.comp-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.42rem 0.75rem;
		background: var(--card);
		border: 1px solid var(--rule);
		color: var(--ink);
		font: inherit;
		font-size: 0.9rem;
		cursor: pointer;
	}
	.comp-pill.active {
		border-color: var(--accent);
		background: var(--accent-soft);
		font-weight: 600;
	}
	.mini-tag {
		font-size: 0.72rem;
		font-weight: 700;
		padding: 0.08rem 0.38rem;
		background: var(--surface);
		border: 1px solid var(--rule);
		color: var(--ink-soft);
	}
	.mini-tag.live {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--paper);
	}
	.board-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.live-actions {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}
	.piste-select {
		padding: 0.35rem 0.55rem;
		border: 1px solid var(--input-border);
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		font-size: 0.88rem;
	}
	.pistes-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(22rem, 100%), 1fr));
		gap: 1rem;
	}
	.pistes-grid.single {
		grid-template-columns: minmax(0, 1fr);
	}
	.piste-card-wrap {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		min-width: 0;
	}
	.piste-sub {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.8rem;
		color: var(--ink-soft);
		padding: 0 0.2rem;
	}
	.empty-note,
	.waiting-card {
		margin: 0;
		padding: 1.5rem;
		background: var(--surface);
		border: 1px solid var(--rule);
		color: var(--ink-soft);
	}
	.waiting-card h2 {
		margin: 0 0 0.4rem;
		color: var(--ink);
		font-size: 1.15rem;
	}
	.waiting-card p {
		margin: 0;
	}
	.kiosk-banner {
		position: fixed;
		inset-block-end: 1rem;
		inset-inline-end: 1rem;
		padding: 0.45rem 0.85rem;
		background: var(--bad);
		color: var(--paper);
		font-weight: 600;
		font-size: 0.85rem;
	}
</style>
