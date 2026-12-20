<script lang="ts">
	// Rankings and athlete/team roster view reconstructed purely from OpenPiste Level 3 topics
	// (`phase/ranking` and `competition/athletes`).
	import { Flag, Medal } from '@fency/design/ui';
	import type {
		Level3Athlete,
		Level3CompetitionView,
		Level3PhaseView,
		Level3ResultStatus,
		Level3Team
	} from '@fency/openpiste/level3';
	import { formatAthleteFullName } from '@fency/openpiste/feed';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		competitionId,
		competition,
		mode = 'ranking'
	}: {
		competitionId: string;
		competition: Level3CompetitionView;
		mode?: 'ranking' | 'roster';
	} = $props();

	let filter = $state('');
	let selectedPhaseId = $state('');

	let lastCompetitionId = '';
	// Reset local phase selection & search filter whenever switching competitions.
	$effect(() => {
		if (competitionId !== lastCompetitionId) {
			lastCompetitionId = competitionId;
			filter = '';
			selectedPhaseId = '';
		}
	});

	const isTeam = $derived(
		competition.meta?.type === 'T' || Boolean(competition.roster?.teams?.length)
	);

	function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
		const seen = new Set<string>();
		const out: T[] = [];
		for (const item of items) {
			if (!item.id || seen.has(item.id)) continue;
			seen.add(item.id);
			out.push(item);
		}
		return out;
	}

	const phaseStageNumber = (phaseId: string): number => {
		const m = /^(?:p|s)(\d+)/i.exec(phaseId);
		return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
	};

	const phaseProgressionRank = (phase: Level3PhaseView): number => {
		const pt = phase.meta?.phase_type ?? (phase.tableau ? 'DE' : phase.pools.size ? 'pool' : 'DE');
		if (pt === 'pool') return 0;
		if (pt === 'repechage') return 1;
		if (pt === 'DE') return 2;
		return 3;
	};

	const rankedPhases = $derived.by(() => {
		const out: { id: string; title: string; phase: Level3PhaseView }[] = [];
		for (const [id, phase] of competition.phases.entries()) {
			if (phase.ranking?.ranking.length) {
				out.push({ id, title: phase.meta?.title || phase.tableau?.title || id, phase });
			}
		}
		// Deterministic chronological progression so the latest/final phase is always last.
		return out.toSorted((a, b) => {
			const sa = phaseStageNumber(a.id);
			const sb = phaseStageNumber(b.id);
			if (sa !== sb) return sa - sb;
			const pa = phaseProgressionRank(a.phase);
			const pb = phaseProgressionRank(b.phase);
			if (pa !== pb) return pa - pb;
			const sizeA = a.phase.tableau?.size ?? Number.MAX_SAFE_INTEGER;
			const sizeB = b.phase.tableau?.size ?? Number.MAX_SAFE_INTEGER;
			if (sizeA !== sizeB) return sizeB - sizeA;
			return a.id.localeCompare(b.id, undefined, { numeric: true });
		});
	});

	const activeRankingPhaseId = $derived.by(() => {
		if (selectedPhaseId && rankedPhases.some((p) => p.id === selectedPhaseId)) {
			return selectedPhaseId;
		}
		return rankedPhases.at(-1)?.id ?? '';
	});

	const rosterById = $derived.by(() => {
		const map = new Map<
			string,
			{ name: string; nation: string; club?: string; seed?: number; finalRank?: number | null }
		>();
		for (const a of competition.roster?.athletes ?? []) {
			if (!map.has(a.id)) {
				map.set(a.id, {
					name: formatAthleteFullName(a),
					nation: a.nation,
					club: a.club,
					seed: a.initial_rank,
					finalRank: a.final_rank
				});
			}
		}
		for (const tm of competition.roster?.teams ?? []) {
			if (!map.has(tm.id)) {
				map.set(tm.id, {
					name: tm.name,
					nation: tm.nation,
					seed: tm.initial_rank,
					finalRank: tm.final_rank
				});
			}
		}
		return map;
	});

	type RankingRow = {
		id: string;
		rank: number | null;
		name: string;
		nation: string;
		club: string;
		status: Level3ResultStatus | null;
	};

	const rankingRows = $derived.by((): RankingRow[] => {
		const phase = activeRankingPhaseId ? competition.phases.get(activeRankingPhaseId) : undefined;
		if (phase?.ranking?.ranking.length) {
			const seen = new Set<string>();
			const rows: RankingRow[] = [];
			for (const entry of phase.ranking.ranking) {
				if (!entry.athlete_id || seen.has(entry.athlete_id)) continue;
				seen.add(entry.athlete_id);
				const who = rosterById.get(entry.athlete_id);
				rows.push({
					id: entry.athlete_id,
					rank: entry.rank ?? null,
					name: who?.name ?? entry.athlete_id,
					nation: who?.nation ?? '',
					club: who?.club ?? '',
					status: entry.status ?? null
				});
			}
			return rows.toSorted(
				(a, b) => (a.rank ?? Number.POSITIVE_INFINITY) - (b.rank ?? Number.POSITIVE_INFINITY)
			);
		}

		// Fall back to competition roster ONLY when final_rank has actually been populated.
		const athletes = dedupeById<Level3Athlete>(competition.roster?.athletes ?? []);
		if (athletes.some((a) => a.final_rank !== null && a.final_rank !== undefined)) {
			return athletes
				.toSorted(
					(a, b) =>
						(a.final_rank ?? Number.POSITIVE_INFINITY) - (b.final_rank ?? Number.POSITIVE_INFINITY)
				)
				.map((a) => ({
					id: a.id,
					rank: a.final_rank ?? null,
					name: formatAthleteFullName(a),
					nation: a.nation,
					club: a.club ?? '',
					status: a.status ?? null
				}));
		}
		const teams = dedupeById<Level3Team>(competition.roster?.teams ?? []);
		if (teams.some((tm) => tm.final_rank !== null && tm.final_rank !== undefined)) {
			return teams
				.toSorted(
					(a, b) =>
						(a.final_rank ?? Number.POSITIVE_INFINITY) - (b.final_rank ?? Number.POSITIVE_INFINITY)
				)
				.map((tm) => ({
					id: tm.id,
					rank: tm.final_rank ?? null,
					name: tm.name,
					nation: tm.nation,
					club: '',
					status: tm.status ?? null
				}));
		}
		return [];
	});

	const needle = $derived(filter.trim().toLowerCase());

	const filteredAthletes = $derived.by(() => {
		const list = dedupeById<Level3Athlete>(competition.roster?.athletes ?? []);
		if (!needle) return list;
		return list.filter(
			(a) =>
				formatAthleteFullName(a).toLowerCase().includes(needle) ||
				a.nation.toLowerCase().includes(needle) ||
				(a.club ?? '').toLowerCase().includes(needle)
		);
	});

	const filteredTeams = $derived.by(() => {
		const list = dedupeById<Level3Team>(competition.roster?.teams ?? []);
		if (!needle) return list;
		return list.filter(
			(tm) =>
				tm.name.toLowerCase().includes(needle) ||
				tm.nation.toLowerCase().includes(needle) ||
				tm.members.some((m) => formatAthleteFullName(m).toLowerCase().includes(needle))
		);
	});

	function statusTone(status: Level3ResultStatus | null | undefined): 'good' | 'bad' | 'neutral' {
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
</script>

{#if mode === 'ranking'}
	{#if rankedPhases.length > 1}
		<div class="phase-picker">
			{#each rankedPhases as p (p.id)}
				<button
					type="button"
					class="pill-btn"
					class:active={p.id === activeRankingPhaseId}
					onclick={() => (selectedPhaseId = p.id)}
				>
					{p.title}
				</button>
			{/each}
		</div>
	{/if}

	{#if !rankingRows.length}
		<p class="empty-note">{t('opp3_no_ranking')}</p>
	{:else}
		<div class="table-wrap">
			<table class="data-table">
				<thead>
					<tr>
						<th class="col-rank">{t('opp3_col_rank')}</th>
						<th>{isTeam ? t('opp3_col_team') : t('opp3_col_athlete')}</th>
						<th>{t('opp3_col_nation')}</th>
						{#if !isTeam}<th>{t('opp3_col_club')}</th>{/if}
						<th>{t('opp3_col_status')}</th>
					</tr>
				</thead>
				<tbody>
					{#each rankingRows as row (row.id)}
						<tr>
							<td class="col-rank">
								{#if row.rank !== null && row.rank >= 1}
									<Medal place={row.rank} />
								{:else}
									–
								{/if}
							</td>
							<td class="col-name">{row.name}</td>
							<td>
								{#if row.nation}
									<span class="nation-cell"><Flag code={row.nation} />{row.nation}</span>
								{:else}
									–
								{/if}
							</td>
							{#if !isTeam}<td>{row.club || '–'}</td>{/if}
							<td>
								{#if row.status}
									<span class="res-badge {statusTone(row.status)}">{row.status}</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
{:else}
	<div class="search-bar">
		<input
			type="search"
			class="search-input"
			bind:value={filter}
			placeholder={t('opp3_roster_search')}
			aria-label={t('opp3_roster_search')}
		/>
	</div>

	{#if competition.roster?.teams}
		{#if !filteredTeams.length}
			<p class="empty-note">{t('opp3_no_roster')}</p>
		{:else}
			<div class="teams-grid">
				{#each filteredTeams as team (team.id)}
					{@const members = dedupeById(team.members)}
					<article class="team-card">
						<header class="team-head">
							<span class="nation-cell">
								{#if team.nation}<Flag code={team.nation} />{/if}
								<strong>{team.name}</strong>
							</span>
							{#if team.initial_rank}
								<span class="seed-tag">#{team.initial_rank}</span>
							{/if}
						</header>
						{#if members.length}
							<ul class="member-list">
								{#each members as m (m.id)}
									<li>
										<span>{formatAthleteFullName(m)}</span>
										{#if m.laterality}
											<span class="lat-tag">{m.laterality}</span>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</article>
				{/each}
			</div>
		{/if}
	{:else if !filteredAthletes.length}
		<p class="empty-note">{t('opp3_no_roster')}</p>
	{:else}
		<div class="table-wrap">
			<table class="data-table">
				<thead>
					<tr>
						<th class="col-rank">{t('opp3_col_seed')}</th>
						<th>{t('opp3_col_athlete')}</th>
						<th>{t('opp3_col_nation')}</th>
						<th>{t('opp3_col_club')}</th>
						<th>{t('opp3_col_hand')}</th>
					</tr>
				</thead>
				<tbody>
					{#each filteredAthletes as athlete (athlete.id)}
						<tr>
							<td class="col-rank">{athlete.initial_rank ?? '–'}</td>
							<td class="col-name">{formatAthleteFullName(athlete)}</td>
							<td>
								{#if athlete.nation}
									<span class="nation-cell"><Flag code={athlete.nation} />{athlete.nation}</span>
								{:else}
									–
								{/if}
							</td>
							<td>{athlete.club || '–'}</td>
							<td>{athlete.laterality || '–'}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
{/if}

<style>
	.empty-note {
		margin: 0;
		padding: 1.25rem;
		color: var(--ink-soft);
		background: var(--surface);
		border: 1px solid var(--rule);
	}
	.phase-picker {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin-bottom: 0.75rem;
	}
	.pill-btn {
		padding: 0.3rem 0.7rem;
		font-size: 0.85rem;
		font-weight: 600;
		background: var(--surface);
		border: 1px solid var(--rule);
		color: var(--ink);
		cursor: pointer;
	}
	.pill-btn.active {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--paper);
	}
	.search-bar {
		margin-bottom: 0.75rem;
	}
	.search-input {
		width: min(24rem, 100%);
		padding: 0.45rem 0.65rem;
		border: 1px solid var(--input-border);
		background: var(--paper);
		color: var(--ink);
		font: inherit;
	}
	.table-wrap {
		overflow-x: auto;
	}
	.data-table {
		width: 100%;
		border-collapse: collapse;
		background: var(--card);
		border: 1px solid var(--rule);
		font-size: 0.92rem;
	}
	.data-table th,
	.data-table td {
		padding: 0.45rem 0.65rem;
		border-bottom: 1px solid var(--rule);
		text-align: start;
	}
	.data-table thead th {
		background: var(--surface);
		font-size: 0.8rem;
		font-weight: 600;
	}
	.col-rank {
		width: 4.5rem;
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
	}
	.col-name {
		font-weight: 500;
	}
	.nation-cell {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}
	.res-badge {
		display: inline-block;
		font-size: 0.75rem;
		font-weight: 700;
		padding: 0.08rem 0.4rem;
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
		border-color: var(--bad-border);
		color: var(--bad);
	}
	.teams-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(17rem, 100%), 1fr));
		gap: 0.75rem;
	}
	.team-card {
		background: var(--card);
		border: 1px solid var(--rule);
		padding: 0.75rem;
	}
	.team-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding-bottom: 0.45rem;
		border-bottom: 1px solid var(--rule);
	}
	.seed-tag,
	.lat-tag {
		font-family: var(--font-mono);
		font-size: 0.78rem;
		color: var(--ink-soft);
	}
	.member-list {
		margin: 0.5rem 0 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		font-size: 0.9rem;
	}
	.member-list li {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
	}
</style>
