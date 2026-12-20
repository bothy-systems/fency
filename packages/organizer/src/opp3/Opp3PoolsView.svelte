<script lang="ts">
	// Pool matrices reconstructed purely from OpenPiste Level 3 topics (`pool/composition`,
	// `pool/results`, `match/+`) with live Level 2 score overlays on running bouts (§19).
	import { Flag } from '@fency/design/ui';
	import type {
		Level3CompetitionView,
		Level3PhaseView,
		Level3ResultStatus,
		Level3Status,
		Level3TournamentView
	} from '@fency/openpiste/level3';
	import { formatAthleteName, type JoinedLiveMatch } from '@fency/openpiste/feed';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		competitionId,
		competition,
		tournament,
		joinedByMatchId
	}: {
		competitionId: string;
		competition: Level3CompetitionView;
		tournament: Level3TournamentView;
		joinedByMatchId: ReadonlyMap<string, JoinedLiveMatch>;
	} = $props();

	type RosterLookup = { name: string; nation: string; club?: string };

	const rosterById = $derived.by(() => {
		const map = new Map<string, RosterLookup>();
		for (const a of competition.roster?.athletes ?? []) {
			if (!map.has(a.id))
				map.set(a.id, { name: formatAthleteName(a), nation: a.nation, club: a.club });
		}
		for (const tm of competition.roster?.teams ?? []) {
			if (!map.has(tm.id)) map.set(tm.id, { name: tm.name, nation: tm.nation });
		}
		return map;
	});

	const poolPhases = $derived.by((): { id: string; phase: Level3PhaseView }[] => {
		const list: { id: string; phase: Level3PhaseView }[] = [];
		for (const [id, phase] of competition.phases.entries()) {
			if (phase.meta?.phase_type === 'pool' || phase.pools.size > 0) {
				list.push({ id, phase });
			}
		}
		return list.toSorted((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
	});

	function statusLabel(status: Level3Status | undefined): string {
		if (status === 'R') return t('opp3_status_running');
		if (status === 'F') return t('opp3_status_finished');
		if (status === 'O') return t('opp3_status_official');
		if (status === 'L') return t('opp3_status_locked');
		return t('opp3_status_pending');
	}

	function resultTone(status: Level3ResultStatus | null | undefined): 'good' | 'bad' | 'neutral' {
		if (status === 'Q' || status === 'V') return 'good';
		if (
			status === 'EXC' ||
			status === 'DNS' ||
			status === 'DNF' ||
			status === 'MED' ||
			status === 'X'
		)
			return 'bad';
		return 'neutral';
	}

	function matchPriority(status: Level3Status): number {
		if (status === 'R') return 3;
		if (status === 'O' || status === 'L' || status === 'F') return 2;
		return 1;
	}

	type CellInfo = {
		text: string;
		win: boolean;
		loss: boolean;
		live: boolean;
		priority: number;
	};

	function poolBoutMap(phaseId: string, poolId: string) {
		const cells = new Map<string, CellInfo>();
		const running: JoinedLiveMatch[] = [];
		const seenRunning = new Set<string>();
		for (const match of tournament.matches.values()) {
			if (
				match.competition_id !== competitionId ||
				match.phase_id !== phaseId ||
				match.pool_id !== poolId
			) {
				continue;
			}
			const leftId = match.athlete_left_id;
			const rightId = match.athlete_right_id;
			if (!leftId || !rightId) continue;

			const joined = joinedByMatchId.get(match.match_id);
			if (match.status === 'R' && joined && !seenRunning.has(match.match_id)) {
				seenRunning.add(match.match_id);
				running.push(joined);
			}

			const prio = matchPriority(match.status);
			const keyLR = `${leftId}\0${rightId}`;
			const existing = cells.get(keyLR);
			if (existing && existing.priority > prio) continue;

			const scoreL = joined?.scoreLeft ?? match.score_left ?? null;
			const scoreR = joined?.scoreRight ?? match.score_right ?? null;
			const isLive = match.status === 'R';
			const isDone = match.status === 'F' || match.status === 'O' || match.status === 'L';

			if (isDone && scoreL !== null && scoreR !== null) {
				const leftWon = match.winner_id === leftId;
				const rightWon = match.winner_id === rightId;
				cells.set(keyLR, {
					text: `${leftWon ? 'V' : 'D'}${scoreL}`,
					win: leftWon,
					loss: !leftWon,
					live: false,
					priority: prio
				});
				cells.set(`${rightId}\0${leftId}`, {
					text: `${rightWon ? 'V' : 'D'}${scoreR}`,
					win: rightWon,
					loss: !rightWon,
					live: false,
					priority: prio
				});
			} else if (isLive) {
				cells.set(keyLR, {
					text: scoreL !== null ? String(scoreL) : '·',
					win: false,
					loss: false,
					live: true,
					priority: prio
				});
				cells.set(`${rightId}\0${leftId}`, {
					text: scoreR !== null ? String(scoreR) : '·',
					win: false,
					loss: false,
					live: true,
					priority: prio
				});
			}
		}
		return { cells, running };
	}

	function orderedPoolIds(phase: Level3PhaseView): string[] {
		return [...phase.pools.keys()].toSorted((a, b) =>
			a.localeCompare(b, undefined, { numeric: true })
		);
	}

	function uniqueAthletes(compAthletes: string[] | undefined, resultIds: string[]): string[] {
		const raw = compAthletes?.length ? compAthletes : resultIds;
		const seen = new Set<string>();
		const out: string[] = [];
		for (const id of raw) {
			if (!id || seen.has(id)) continue;
			seen.add(id);
			out.push(id);
		}
		return out;
	}
</script>

{#if !poolPhases.length}
	<p class="empty-note">{t('opp3_no_pools')}</p>
{:else}
	<div class="pool-phases">
		{#each poolPhases as { id: phaseId, phase } (phaseId)}
			<section class="phase-block">
				<header class="phase-head">
					<h3>{phase.meta?.title || phaseId}</h3>
					<span class="status-pill" class:live={phase.meta?.status === 'R'}>
						{statusLabel(phase.meta?.status)}
					</span>
				</header>

				<div class="pools-grid">
					{#each orderedPoolIds(phase) as poolId (poolId)}
						{@const pool = phase.pools.get(poolId)}
						{@const resultsList = pool?.results?.results ?? []}
						{@const athletes = uniqueAthletes(
							pool?.composition?.athletes,
							resultsList.map((r) => r.athlete_id)
						)}
						{@const resultsById = new Map(resultsList.map((r) => [r.athlete_id, r]))}
						{@const { cells, running } = poolBoutMap(phaseId, poolId)}
						{@const poolStatus = pool?.results?.status ?? pool?.composition?.status}
						<article class="pool-card">
							<div class="pool-head">
								<strong>{t('opp3_pool_label', { value1: poolId })}</strong>
								<div class="pool-meta">
									{#if pool?.composition?.piste}
										<span class="meta-tag">
											{t('piste_value1_53dc37', { value1: pool.composition.piste })}
										</span>
									{/if}
									<span class="status-pill compact" class:live={poolStatus === 'R'}>
										{statusLabel(poolStatus)}
									</span>
								</div>
							</div>

							{#if running.length}
								<div class="pool-live-strip">
									{#each running as item (item.match.match_id)}
										<div class="pool-live-pill">
											<span class="live-dot" aria-hidden="true"></span>
											{#if item.match.piste}
												<span class="piste-chip">
													{t('piste_value1_53dc37', { value1: item.match.piste })}
												</span>
											{/if}
											<span>{item.piste.team?.leftTeam || item.piste.left.name}</span>
											<strong class="live-score">
												{item.piste.left.score || '0'}–{item.piste.right.score || '0'}
											</strong>
											<span>{item.piste.team?.rightTeam || item.piste.right.name}</span>
											{#if item.clockText}
												<span class="live-clock">{item.clockText}</span>
											{/if}
										</div>
									{/each}
								</div>
							{/if}

							<div class="table-wrap">
								<table class="pool-table">
									<thead>
										<tr>
											<th class="col-num">#</th>
											<th class="col-name">
												{competition.meta?.type === 'T'
													? t('opp3_col_team')
													: t('opp3_col_athlete')}
											</th>
											{#each athletes as _, colIdx (colIdx)}
												<th class="col-cell">{colIdx + 1}</th>
											{/each}
											<th class="col-stat">{t('v_de5a6f')}</th>
											<th class="col-stat">{t('hs_6e314c')}</th>
											<th class="col-stat">{t('hr_15e68b')}</th>
											<th class="col-stat">{t('ind_d7cf43')}</th>
											<th class="col-stat">{t('pl_07e0f0')}</th>
										</tr>
									</thead>
									<tbody>
										{#each athletes as athleteId, rowIdx (athleteId)}
											{@const who = rosterById.get(athleteId)}
											{@const res = resultsById.get(athleteId)}
											{@const ind = res ? res.touches_scored - res.touches_received : null}
											{@const tone = resultTone(res?.status)}
											<tr class:out={tone === 'bad'}>
												<td class="col-num">{rowIdx + 1}</td>
												<td class="col-name">
													<span class="athlete-inline">
														{#if who?.nation}<Flag code={who.nation} />{/if}
														<span class="athlete-label">{who?.name || athleteId}</span>
														{#if res?.status}
															<span class="res-badge {tone}">{res.status}</span>
														{/if}
													</span>
												</td>
												{#each athletes as oppId, colIdx (oppId)}
													{#if rowIdx === colIdx}
														<td class="col-cell self" aria-hidden="true"></td>
													{:else}
														{@const cell = cells.get(`${athleteId}\0${oppId}`)}
														<td
															class="col-cell"
															class:win={cell?.win}
															class:loss={cell?.loss}
															class:live-cell={cell?.live}
														>
															{cell?.text ?? ''}
														</td>
													{/if}
												{/each}
												<td class="col-stat">{res ? res.victories : '–'}</td>
												<td class="col-stat">{res ? res.touches_scored : '–'}</td>
												<td class="col-stat">{res ? res.touches_received : '–'}</td>
												<td class="col-stat">
													{ind === null ? '–' : ind > 0 ? `+${ind}` : String(ind)}
												</td>
												<td class="col-stat place">{res?.rank ?? '–'}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						</article>
					{/each}
				</div>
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
	.pool-phases {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
	}
	.phase-head {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin-bottom: 0.75rem;
	}
	.phase-head h3 {
		margin: 0;
		font-size: 1.05rem;
	}
	.pools-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(22rem, 100%), 1fr));
		gap: 1rem;
	}
	.pool-card {
		background: var(--card);
		border: 1px solid var(--rule);
		padding: 0.75rem;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		min-width: 0;
	}
	.pool-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.pool-meta {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.meta-tag {
		font-size: 0.8rem;
		padding: 0.1rem 0.45rem;
		background: var(--surface);
		border: 1px solid var(--rule);
		color: var(--ink);
	}
	.status-pill {
		font-size: 0.75rem;
		font-weight: 600;
		padding: 0.12rem 0.5rem;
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
	.pool-live-strip {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.pool-live-pill {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.4rem;
		padding: 0.3rem 0.55rem;
		background: var(--accent-soft);
		border: 1px solid var(--accent-border);
		font-size: 0.85rem;
	}
	.live-dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--accent);
	}
	.piste-chip {
		font-weight: 600;
		color: var(--accent);
	}
	.live-score,
	.live-clock {
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
	}
	.live-clock {
		margin-inline-start: auto;
		color: var(--ink-soft);
	}
	.table-wrap {
		overflow-x: auto;
	}
	.pool-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.85rem;
		font-variant-numeric: tabular-nums;
	}
	.pool-table th,
	.pool-table td {
		border: 1px solid var(--rule);
		padding: 0.28rem 0.38rem;
		text-align: center;
	}
	.pool-table thead th {
		background: var(--surface);
		font-weight: 600;
		font-size: 0.78rem;
	}
	.col-num {
		width: 1.8rem;
		color: var(--ink-soft);
	}
	.col-name {
		text-align: start;
		white-space: nowrap;
	}
	.athlete-inline {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}
	.athlete-label {
		font-weight: 500;
	}
	.res-badge {
		font-size: 0.7rem;
		font-weight: 700;
		padding: 0.05rem 0.3rem;
		border: 1px solid var(--rule);
		background: var(--surface);
		color: var(--ink-soft);
	}
	.res-badge.good {
		background: var(--accent-soft);
		border-color: var(--accent-border);
		color: var(--accent);
	}
	.res-badge.bad {
		background: var(--bad-soft);
		color: var(--bad);
		border-color: var(--bad-border);
	}
	.col-cell {
		min-width: 2.1rem;
		font-family: var(--font-mono);
	}
	.col-cell.self {
		background: var(--pool-self);
	}
	.col-cell.win {
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 600;
	}
	.col-cell.loss {
		color: var(--ink-soft);
	}
	.col-cell.live-cell {
		background: var(--sun-soft);
		color: var(--sun-ink);
		font-weight: 700;
	}
	.col-stat {
		min-width: 2rem;
	}
	.col-stat.place {
		font-weight: 700;
	}
	tr.out td {
		opacity: 0.7;
	}
</style>
