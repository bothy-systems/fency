<script lang="ts">
	// Mobile-first Captain Phone view (/captain/[id]?t=<token>).
	// Works before the draw (squad check-in + default 1-2-3 & reserve order) and during the event
	// (pre-filled match lineups, piste/score status, and one-tap Confirm & lock).
	import { useI18n } from './i18n/index.ts';
	const { label: say, title, t } = useI18n();
	import { get, put, stages, tableauBouts } from '@fency/rules/competition';
	import type { CompetitionFormat, Gender, Weapon } from '@fency/rules/events';
	import type { MatchMeta, TeamLineup } from '@fency/rules/kept';
	import {
		checkLineup,
		legFencers,
		memberTakenSlot,
		teamMatchFromState,
		teamDefaultLineup,
		teamMembers,
		teams,
		type LegNumber,
		type RelaySpec,
		type StarterIndex
	} from '@fency/rules/team';
	import CaptainSquadCard from './CaptainSquadCard.svelte';
	import { PhoneSessionStore } from './stores/phone-session.svelte.ts';

	let {
		competition,
		event,
		teamId,
		teamCode = '',
		switchHref = '',
		devicePrefix = '',
		streamBase = '',
		streamToken = '',
		onrevoked,
		postLog
	}: {
		competition: { id: string; name: string };
		event: {
			id: string;
			weapon: Weapon;
			gender: Gender;
			category: string;
			format?: CompetitionFormat;
		};
		teamId: string;
		teamCode?: string;
		switchHref?: string;
		/** Optional LAN device prefix (`<host>.k-<peer>`) when served by fency.local. */
		devicePrefix?: string;
		/** Optional fency.local base URL for instant SSE log wakeup. */
		streamBase?: string;
		streamToken?: string;
		onrevoked?: () => void;
		postLog: (init: RequestInit) => Promise<Response>;
	} = $props();

	const session = new PhoneSessionStore(() => ({
		competitionId: competition.id,
		actor: `captain-${teamId}`,
		postLog,
		devicePrefix,
		streamBase,
		streamToken: streamBase && streamToken ? streamToken : '',
		pollMs: 4000,
		onRevoked: onrevoked
	}));

	$effect(() => session.connect());

	const log = $derived(session.log);
	const ready = $derived(session.ready);
	const connected = $derived(session.connected);
	const waiting = $derived(session.waiting);
	const refused = $derived(session.refused);
	const set = (sets: [string, unknown][]) => session.write(sets);

	const team = $derived(teams(log, event.id).find((one) => one.id === teamId) ?? null);
	const displayCode = $derived(team?.captainCode || teamCode);
	const members = $derived(teamMembers(log, event.id, teamId));
	const memberIds = $derived(new Set(members.map((m) => m.id)));
	const memberById = $derived(new Map(members.map((m) => [m.id, m.name] as const)));

	const savedDefault = $derived(teamDefaultLineup(log, event.id, teamId));
	const defaultLineup = $derived<TeamLineup>(
		savedDefault ?? { starters: ['', '', ''], reserve: null, locked: false }
	);

	type CaptainMatch = {
		matchId: string;
		label: string;
		opponent: string;
		side: 0 | 1;
		piste: string;
		meta: MatchMeta;
		lineup: TeamLineup;
		fromDefault: boolean;
		started: boolean;
		/** Null for a best of 9, whose bouts have no set order to preview. */
		relay: RelaySpec | null;
		minStarters: 2 | 3;
		score: [number, number];
		complete: boolean;
	};

	const fallbackLineup = (def: TeamLineup | null): { lineup: TeamLineup; fromDefault: boolean } =>
		def
			? {
					lineup: {
						starters: [def.starters[0], def.starters[1], def.starters[2]],
						reserve: def.reserve,
						locked: false
					},
					fromDefault: true
				}
			: {
					lineup: { starters: ['', '', ''], reserve: null, locked: false },
					fromDefault: false
				};

	const startersOf = (found: ReturnType<typeof teamMatchFromState>) => {
		const relay = found.kind === 'relay' ? found.spec : null;
		return { relay, minStarters: relay?.legs === 4 ? (2 as const) : (3 as const) };
	};

	const matches = $derived.by((): CaptainMatch[] => {
		const out: CaptainMatch[] = [];

		for (const stage of stages(log, event.id)) {
			if (stage.kind === 'pools') {
				for (const [poolIdx, pool] of (stage.drawn?.pools ?? []).entries()) {
					for (const bout of pool.bouts) {
						if (bout.annulled) continue;
						const side: 0 | 1 | null =
							bout.right.id === teamId ? 0 : bout.left.id === teamId ? 1 : null;
						if (side === null) continue;
						const matchId = bout.key;
						const found = teamMatchFromState(log, event.id, matchId, event.format);
						const meta = get(log, 'matchMeta', event.id, matchId) ?? {
							slots123: 0,
							pBlackAdvantage: null
						};
						const explicit = get(log, 'lineup', event.id, matchId, side);
						const resolved = explicit
							? { lineup: explicit, fromDefault: false }
							: fallbackLineup(savedDefault);
						out.push({
							matchId,
							label: `${t('pool_f13024')} ${poolIdx + 1}`,
							opponent: side === 0 ? bout.left.name : bout.right.name,
							side,
							piste: pool.where.piste,
							meta,
							lineup: resolved.lineup,
							fromDefault: resolved.fromDefault,
							started: found.started || Boolean(bout.result),
							...startersOf(found),
							score: bout.result ? bout.result.hits : found.score,
							complete: found.status === 'complete' || Boolean(bout.result)
						});
					}
				}
			} else if (stage.table) {
				const table = stage.table;
				for (const bout of tableauBouts(table)) {
					if (bout.bye || !bout.top || !bout.bottom) continue;
					const side: 0 | 1 | null =
						bout.top.fencer.id === teamId ? 0 : bout.bottom.fencer.id === teamId ? 1 : null;
					if (side === null) continue;
					const matchId = `${table.id}/${bout.key}`;
					const found = teamMatchFromState(log, event.id, matchId, event.format);
					const meta = get(log, 'matchMeta', event.id, matchId) ?? {
						slots123: 0,
						pBlackAdvantage: null
					};
					const explicit = get(log, 'lineup', event.id, matchId, side);
					const resolved = explicit
						? { lineup: explicit, fromDefault: false }
						: fallbackLineup(savedDefault);
					out.push({
						matchId,
						label: say(bout.name),
						opponent: side === 0 ? bout.bottom.fencer.name : bout.top.fencer.name,
						side,
						piste: bout.where.piste,
						meta,
						lineup: resolved.lineup,
						fromDefault: resolved.fromDefault,
						started: found.started || Boolean(bout.winner),
						...startersOf(found),
						score: bout.hits ?? found.score,
						complete: found.status === 'complete' || Boolean(bout.winner)
					});
				}
			}
		}
		return out;
	});

	function updateDefault(patch: {
		starterIndex?: StarterIndex;
		value?: string;
		reserve?: string | null;
	}) {
		const starters: [string, string, string] = [
			defaultLineup.starters[0],
			defaultLineup.starters[1],
			defaultLineup.starters[2]
		];
		if (patch.starterIndex !== undefined && patch.value !== undefined) {
			starters[patch.starterIndex] = patch.value;
		}
		const next: TeamLineup = {
			starters,
			reserve: patch.reserve !== undefined ? patch.reserve : defaultLineup.reserve,
			locked: false
		};
		void set([put('defaultLineup', event.id, teamId, next)]);
	}

	function updateLineup(
		match: CaptainMatch,
		patch: {
			starterIndex?: StarterIndex;
			value?: string;
			reserve?: string | null;
			locked?: boolean;
		}
	) {
		const starters: [string, string, string] = [
			match.lineup.starters[0],
			match.lineup.starters[1],
			match.lineup.starters[2]
		];
		if (patch.starterIndex !== undefined && patch.value !== undefined) {
			starters[patch.starterIndex] = patch.value;
		}
		const next: TeamLineup = {
			starters,
			reserve: patch.reserve !== undefined ? patch.reserve : match.lineup.reserve,
			locked: patch.locked !== undefined ? patch.locked : match.lineup.locked
		};
		void set([put('lineup', event.id, match.matchId, match.side, next)]);
	}
</script>

<svelte:head>
	<title>{team?.name ?? t('team_captain_heading')} · {competition.name}</title>
</svelte:head>

<main class="narrow captain-page">
	<p class="eyebrow">{competition.name} · {title(event)}</p>
	<header class="page-head">
		<h1>{team?.name ?? t('team_captain_heading')}</h1>
		<div class="head-meta">
			{#if displayCode}
				<span class="code-pill" title={t('team_captain_code_share_hint')}>
					{t('team_captain_code_short', { value1: displayCode })}
				</span>
			{/if}
			{#if switchHref}
				<a class="switch-link" href={switchHref}>{t('team_captain_switch_team')}</a>
			{/if}
		</div>
	</header>

	<p class="status" class:pending={!connected || waiting > 0} role="status">
		{#if !ready}
			{t('opening_this_phones_90c691')}
		{:else if connected && !waiting}
			{t('team_captain_synced')}
		{:else}
			{t('saved_on_this_ebe1cc', {
				value1: waiting ? t('value1_to_send_b7e26a', { value1: waiting }) : ''
			})}
		{/if}
	</p>

	{#if refused}
		<p class="error" role="alert">{t('something_you_sent_61e2f3')}</p>
	{/if}

	{#if ready && matches.length}
		<div class="match-list">
			{#each matches as match (match.matchId)}
				{@const slotLabels = match.meta.slots123 === match.side ? ['1', '2', '3'] : ['4', '5', '6']}
				{@const locked = match.lineup.locked || match.started}
				{@const { relay, minStarters } = match}
				{@const issues = checkLineup(match.lineup, memberIds, { minStarters })}
				{@const nameAt = (leg: LegNumber) =>
					relay
						? (memberById.get(
								legFencers(match.meta, [match.lineup, match.lineup], leg, relay).members[
									match.side
								] ?? ''
							) ?? '')
						: ''}
				{@const openerName = nameAt(1)}
				{@const anchorName = relay ? nameAt(relay.legs) : ''}
				<section class="panel match-card">
					<header class="match-head">
						<div>
							<p class="eyebrow">
								{match.label}{#if match.piste}
									{' · '}{t('piste_value1_53dc37', { value1: match.piste })}{/if}
							</p>
							<h2>{t('v_4c9448')} {match.opponent}</h2>
						</div>
						{#if match.started || match.complete}
							<span class="score-pill">{match.score[0]} – {match.score[1]}</span>
						{:else if locked}
							<span class="locked-pill">{t('team_captain_locked_short')}</span>
						{/if}
					</header>

					{#if match.fromDefault && !locked}
						<p class="hint prefill-note">{t('team_captain_prefilled_default')}</p>
					{/if}

					{#snippet memberOptions(currentValue: string, slot: StarterIndex | 'reserve')}
						<option value="">–</option>
						{#each members as m (m.id)}
							{@const taken =
								m.id !== currentValue
									? memberTakenSlot(
											match.lineup,
											m.id,
											slot,
											slotLabels,
											t('team_reserve_short'),
											minStarters
										)
									: null}
							<option value={m.id} disabled={taken !== null}
								>{taken ? `${m.name} (${taken})` : m.name}</option
							>
						{/each}
					{/snippet}
					<div class="slot-list">
						{#each ([0, 1, 2] as const).slice(0, minStarters) as idx (idx)}
							<label class="slot-row">
								<span class="slot-num">{slotLabels[idx]}</span>
								<select
									disabled={locked}
									value={match.lineup.starters[idx]}
									onchange={(e) =>
										updateLineup(match, { starterIndex: idx, value: e.currentTarget.value })}
								>
									{@render memberOptions(match.lineup.starters[idx], idx)}
								</select>
							</label>
						{/each}
						<label class="slot-row">
							<span class="slot-num">{t('team_reserve_short')}</span>
							<select
								disabled={locked}
								value={match.lineup.reserve ?? ''}
								onchange={(e) => updateLineup(match, { reserve: e.currentTarget.value || null })}
							>
								{@render memberOptions(match.lineup.reserve ?? '', 'reserve')}
							</select>
						</label>
					</div>

					{#if relay && openerName && anchorName}
						<p class="order-preview">
							{t('team_captain_order_preview', {
								value1: openerName,
								value2: anchorName,
								value3: relay.legs
							})}
						</p>
					{/if}

					{#if issues.length && !locked}
						<p class="hint warn">{issues.join(' · ')}</p>
					{/if}

					<div class="match-foot">
						{#if locked}
							<span class="locked-note">
								{match.started ? t('team_captain_started') : t('team_captain_locked')}
							</span>
						{:else}
							<button
								type="button"
								class="button confirm-btn"
								disabled={issues.length > 0}
								onclick={() => updateLineup(match, { locked: true })}
							>
								{t('team_captain_confirm_lineup')}
							</button>
						{/if}
					</div>
				</section>
			{/each}
		</div>

		{#if members.length}
			<details class="panel setup-fold">
				<summary>{t('team_captain_squad_and_default')}</summary>
				<CaptainSquadCard
					{members}
					{defaultLineup}
					onpresent={(memberId, present) =>
						void set([put('memberPresent', event.id, teamId, memberId, present)])}
					onupdate={updateDefault}
				/>
			</details>
		{/if}
	{:else if ready}
		<section class="panel setup-card">
			<h2>{t('team_captain_squad_and_default')}</h2>
			<CaptainSquadCard
				{members}
				{defaultLineup}
				onpresent={(memberId, present) =>
					void set([put('memberPresent', event.id, teamId, memberId, present)])}
				onupdate={updateDefault}
			/>
		</section>
		<p class="hint waiting-draw">{t('team_captain_waiting_draw')}</p>
	{/if}
</main>

<style>
	.captain-page {
		padding-block: var(--space-3) var(--space-4);
	}
	.page-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin: 0.25rem 0 var(--space-2);
	}
	h1 {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.head-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.code-pill {
		padding: 0.15rem 0.55rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--paper);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		font-weight: 700;
		letter-spacing: 0.08em;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.switch-link {
		font-size: var(--text-sm);
		color: var(--ink-soft);
		white-space: nowrap;
		flex-shrink: 0;
	}
	.status {
		margin: 0 0 var(--space-3);
		max-width: none;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.status.pending {
		color: var(--sun-ink);
	}
	.match-list {
		display: grid;
		gap: var(--space-3);
	}
	.match-card,
	.setup-card {
		padding: var(--space-3);
	}
	.setup-card h2 {
		margin: 0 0 var(--space-2);
		font-size: 1.15rem;
	}
	.setup-fold {
		margin-top: var(--space-3);
		padding: var(--space-2) var(--space-3);
	}
	.setup-fold > summary {
		display: flex;
		align-items: center;
		min-height: var(--target);
		cursor: pointer;
		font-weight: 700;
		padding-block: 0.2rem;
	}
	.setup-fold[open] > summary {
		margin-bottom: var(--space-2);
	}
	.match-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.match-head > div {
		flex: 1;
		min-width: 0;
	}
	.match-head h2 {
		margin: 0.1rem 0 0;
		font-size: 1.15rem;
		overflow-wrap: anywhere;
	}
	.score-pill {
		padding: 0.15rem 0.6rem;
		border-radius: var(--radius-xs);
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.locked-pill {
		padding: 0.15rem 0.55rem;
		border-radius: var(--radius-xs);
		background: var(--mint-soft);
		color: var(--good);
		font-size: 0.78rem;
		font-weight: 700;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.prefill-note {
		margin: 0 0 var(--space-2);
		max-width: none;
	}
	.slot-list {
		display: grid;
		gap: var(--space-2);
	}
	.slot-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.slot-num {
		display: inline-grid;
		place-items: center;
		flex: 0 0 auto;
		width: 1.85rem;
		height: 1.85rem;
		border-radius: 999px;
		background: var(--paper);
		border: 1px solid var(--control-border);
		font-size: 0.85rem;
		font-weight: 700;
		color: var(--ink-soft);
	}
	.slot-row select {
		flex: 1;
		min-width: 0;
		min-height: 2.6rem;
	}
	.order-preview {
		margin: var(--space-2) 0 0;
		max-width: none;
		font-size: 0.85rem;
		color: var(--ink-soft);
	}
	.warn {
		margin: var(--space-2) 0 0;
		color: var(--sun-ink);
	}
	.match-foot {
		margin-top: var(--space-3);
	}
	.confirm-btn {
		width: 100%;
	}
	.locked-note {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--good);
	}
	.waiting-draw {
		margin: var(--space-3) 0 0;
		max-width: none;
		text-align: center;
	}
</style>
