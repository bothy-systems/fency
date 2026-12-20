<script lang="ts">
	// Direct elimination, repechage, and classification rounds reconstructed purely from
	// OpenPiste Level 3 (`phase/tableau` + `match/+`) with live Level 2 telemetry overlays (§19).
	import { Flag } from '@fency/design/ui';
	import type {
		Level3CompetitionView,
		Level3PhaseView,
		Level3Status,
		Level3TournamentView,
		TableauMatchEntry
	} from '@fency/openpiste/level3';
	import { formatAthleteName, type JoinedLiveMatch } from '@fency/openpiste/feed';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		competition,
		tournament,
		joinedByMatchId
	}: {
		competition: Level3CompetitionView;
		tournament: Level3TournamentView;
		joinedByMatchId: ReadonlyMap<string, JoinedLiveMatch>;
	} = $props();

	type RosterLookup = { name: string; nation: string; seed?: number };

	const rosterById = $derived.by(() => {
		const map = new Map<string, RosterLookup>();
		for (const a of competition.roster?.athletes ?? []) {
			if (!map.has(a.id)) {
				map.set(a.id, { name: formatAthleteName(a), nation: a.nation, seed: a.initial_rank });
			}
		}
		for (const tm of competition.roster?.teams ?? []) {
			if (!map.has(tm.id)) {
				map.set(tm.id, { name: tm.name, nation: tm.nation, seed: tm.initial_rank });
			}
		}
		return map;
	});

	const refById = $derived(new Map(tournament.referees.map((r) => [r.id, r.name])));

	const stageNumberOf = (phaseId: string): number => {
		const match = /^s(\d+)-/i.exec(phaseId);
		return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
	};

	const typeRank = (phase: Level3PhaseView) => {
		const pt = phase.meta?.phase_type ?? (phase.tableau ? 'DE' : undefined);
		return pt === 'DE' ? 0 : pt === 'repechage' ? 1 : pt === 'classification' ? 2 : 3;
	};

	const tableauPhases = $derived.by((): { id: string; phase: Level3PhaseView }[] => {
		const list: { id: string; phase: Level3PhaseView }[] = [];
		for (const [id, phase] of competition.phases.entries()) {
			if (phase.tableau || (phase.meta && phase.meta.phase_type !== 'pool')) {
				list.push({ id, phase });
			}
		}
		// Order by stage number first (never interleave preliminary & main DE stages), then type, then bracket size desc.
		return list.toSorted((a, b) => {
			const sa = stageNumberOf(a.id);
			const sb = stageNumberOf(b.id);
			if (sa !== sb) return sa - sb;
			const tr = typeRank(a.phase) - typeRank(b.phase);
			if (tr !== 0) return tr;
			const sizeA = a.phase.tableau?.size ?? 0;
			const sizeB = b.phase.tableau?.size ?? 0;
			if (sizeA !== sizeB) return sizeB - sizeA;
			return a.id.localeCompare(b.id, undefined, { numeric: true });
		});
	});

	function uniqueMatches(list: TableauMatchEntry[] | undefined): TableauMatchEntry[] {
		if (!list?.length) return [];
		const seen = new Set<string>();
		const out: TableauMatchEntry[] = [];
		for (const m of list.toSorted((a, b) => a.position - b.position)) {
			if (!m.match_id || seen.has(m.match_id)) continue;
			seen.add(m.match_id);
			out.push(m);
		}
		return out;
	}

	function statusLabel(status: Level3Status | undefined): string {
		if (status === 'R') return t('opp3_status_running');
		if (status === 'F') return t('opp3_status_finished');
		if (status === 'O') return t('opp3_status_official');
		if (status === 'L') return t('opp3_status_locked');
		return t('opp3_status_pending');
	}
</script>

{#if !tableauPhases.length}
	<p class="empty-note">{t('opp3_no_tableau')}</p>
{:else}
	<div class="tableau-scroll">
		{#each tableauPhases as { id: phaseId, phase } (phaseId)}
			{@const tab = phase.tableau}
			{@const matches = uniqueMatches(tab?.matches)}
			<section class="round-col">
				<header class="round-head">
					<h3>{tab?.title || phase.meta?.title || phaseId}</h3>
					<span class="status-pill" class:live={(tab?.status ?? phase.meta?.status) === 'R'}>
						{statusLabel(tab?.status ?? phase.meta?.status)}
					</span>
				</header>

				{#if !matches.length}
					<p class="round-empty">{t('opp3_round_pending')}</p>
				{:else}
					<div class="match-list">
						{#each matches as entry (entry.match_id)}
							{@const detail = tournament.matches.get(entry.match_id)}
							{@const joined = joinedByMatchId.get(entry.match_id)}
							{@const rightId = detail?.athlete_right_id ?? entry.athlete_right_id ?? null}
							{@const leftId = detail?.athlete_left_id ?? entry.athlete_left_id ?? null}
							{@const rightWho = rightId ? rosterById.get(rightId) : null}
							{@const leftWho = leftId ? rosterById.get(leftId) : null}
							{@const scoreRight =
								joined?.scoreRight ?? detail?.score_right ?? entry.score_right ?? null}
							{@const scoreLeft =
								joined?.scoreLeft ?? detail?.score_left ?? entry.score_left ?? null}
							{@const winnerId = detail?.winner_id ?? entry.winner_id ?? null}
							{@const effStatus = detail?.status ?? entry.status}
							{@const isLive = effStatus === 'R'}
							{@const isBye = Boolean(winnerId) && ((rightId && !leftId) || (leftId && !rightId))}
							{@const piste = detail?.piste}
							{@const refName =
								joined?.refereeName ?? (detail?.referee_id ? refById.get(detail.referee_id) : null)}
							<article class="bout-card" class:live={isLive} class:bye={isBye}>
								<div class="bout-meta">
									<span class="pos">#{entry.position}</span>
									{#if piste}
										<span class="meta-chip">{t('piste_value1_53dc37', { value1: piste })}</span>
									{/if}
									{#if detail?.round}
										<span class="meta-chip">{t('opp3_team_round', { value1: detail.round })}</span>
									{/if}
									{#if isLive && joined?.clockText}
										<span class="clock-chip">{joined.clockText}</span>
									{:else if isLive}
										<span class="live-chip">{t('opp3_status_running')}</span>
									{:else if isBye}
										<span class="bye-chip">{t('opp3_bye')}</span>
									{/if}
								</div>

								<div class="bout-row" class:winner={Boolean(rightId && winnerId === rightId)}>
									<span class="side-name">
										{#if rightWho?.seed}<span class="seed">{rightWho.seed}</span>{/if}
										{#if rightWho?.nation}<Flag code={rightWho.nation} />{/if}
										<span class="label">{rightWho?.name ?? (rightId || '–')}</span>
									</span>
									<strong class="side-score">{scoreRight !== null ? scoreRight : ''}</strong>
								</div>

								<div class="bout-row" class:winner={Boolean(leftId && winnerId === leftId)}>
									<span class="side-name">
										{#if leftWho?.seed}<span class="seed">{leftWho.seed}</span>{/if}
										{#if leftWho?.nation}<Flag code={leftWho.nation} />{/if}
										<span class="label">{leftWho?.name ?? (leftId || '–')}</span>
									</span>
									<strong class="side-score">{scoreLeft !== null ? scoreLeft : ''}</strong>
								</div>

								{#if refName}
									<div class="bout-foot">{refName}</div>
								{/if}
							</article>
						{/each}
					</div>
				{/if}
			</section>
		{/each}
	</div>
{/if}

<style>
	.empty-note {
		margin: 0;
		padding: 1.25rem;
		color: var(--ink-soft);
		background: var(--surface);
		border: 1px solid var(--rule);
	}
	.tableau-scroll {
		display: flex;
		gap: 1rem;
		overflow-x: auto;
		align-items: flex-start;
		padding-bottom: 0.5rem;
	}
	.round-col {
		flex: 0 0 18rem;
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
	}
	.round-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding-bottom: 0.4rem;
		border-bottom: 2px solid var(--ink);
	}
	.round-head h3 {
		margin: 0;
		font-size: 0.98rem;
	}
	.round-empty {
		margin: 0;
		font-size: 0.85rem;
		color: var(--ink-soft);
	}
	.status-pill {
		font-size: 0.72rem;
		font-weight: 600;
		padding: 0.1rem 0.45rem;
		border: 1px solid var(--rule);
		background: var(--surface);
		color: var(--ink-soft);
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}
	.status-pill.live {
		background: var(--accent-soft);
		border-color: var(--accent-border);
		color: var(--accent);
	}
	.match-list {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}
	.bout-card {
		background: var(--card);
		border: 1px solid var(--rule);
		display: flex;
		flex-direction: column;
	}
	.bout-card.live {
		border-color: var(--accent);
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.bout-card.bye {
		opacity: 0.75;
	}
	.bout-meta {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.5rem;
		background: var(--surface);
		border-bottom: 1px solid var(--rule);
		font-size: 0.75rem;
		color: var(--ink-soft);
	}
	.pos {
		font-family: var(--font-mono);
	}
	.meta-chip {
		font-weight: 600;
		color: var(--ink);
	}
	.clock-chip,
	.live-chip,
	.bye-chip {
		margin-inline-start: auto;
		font-weight: 700;
	}
	.clock-chip {
		font-family: var(--font-mono);
		color: var(--accent);
	}
	.live-chip {
		color: var(--accent);
		text-transform: uppercase;
	}
	.bout-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.35rem 0.5rem;
		font-size: 0.9rem;
	}
	.bout-row + .bout-row {
		border-top: 1px solid var(--surface);
	}
	.bout-row.winner {
		background: var(--accent-soft);
	}
	.bout-row.winner .label,
	.bout-row.winner .side-score {
		font-weight: 700;
		color: var(--accent);
	}
	.side-name {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		min-width: 0;
	}
	.seed {
		font-size: 0.75rem;
		color: var(--ink-soft);
		font-family: var(--font-mono);
		min-width: 1.2rem;
	}
	.label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.side-score {
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		min-width: 1.4rem;
		text-align: end;
	}
	.bout-foot {
		padding: 0.2rem 0.5rem;
		border-top: 1px solid var(--surface);
		font-size: 0.75rem;
		color: var(--ink-soft);
	}
</style>
