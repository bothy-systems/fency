<script lang="ts">
	// Rankings and athlete/team roster view reconstructed purely from OpenPiste Level 3 topics
	// (`phase/ranking` and `competition/athletes`).
	import { Flag, Medal } from '@fency/design/ui';
	import type { Level3CompetitionView, Level3ResultStatus } from '@fency/opp2/level3';
	import { formatAthleteFullName } from '@fency/opp2/level3-feed';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		competition,
		mode = 'ranking'
	}: {
		competition: Level3CompetitionView;
		mode?: 'ranking' | 'roster';
	} = $props();

	let filter = $state('');
	let selectedPhaseId = $state('');

	const rankedPhases = $derived.by(() => {
		const out: { id: string; title: string }[] = [];
		for (const [id, phase] of competition.phases.entries()) {
			if (phase.ranking?.ranking.length) {
				out.push({ id, title: phase.meta?.title || phase.tableau?.title || id });
			}
		}
		return out;
	});

	const activeRankingPhaseId = $derived.by(() => {
		if (selectedPhaseId && rankedPhases.some((p) => p.id === selectedPhaseId)) {
			return selectedPhaseId;
		}
		// Default to the final/latest phase that has a ranking.
		return rankedPhases.at(-1)?.id ?? '';
	});

	const rosterById = $derived.by(() => {
		const map = new Map<
			string,
			{ name: string; nation: string; club?: string; seed?: number; finalRank?: number | null }
		>();
		for (const a of competition.roster?.athletes ?? []) {
			map.set(a.id, {
				name: formatAthleteFullName(a),
				nation: a.nation,
				club: a.club,
				seed: a.initial_rank,
				finalRank: a.final_rank
			});
		}
		for (const tm of competition.roster?.teams ?? []) {
			map.set(tm.id, {
				name: tm.name,
				nation: tm.nation,
				seed: tm.initial_rank,
				finalRank: tm.final_rank
			});
		}
		return map;
	});

	const rankingRows = $derived.by(() => {
		const phase = activeRankingPhaseId ? competition.phases.get(activeRankingPhaseId) : undefined;
		if (phase?.ranking?.ranking.length) {
			return phase.ranking.ranking.map((entry) => {
				const who = rosterById.get(entry.athlete_id);
				return {
					id: entry.athlete_id,
					rank: entry.rank ?? null,
					name: who?.name ?? entry.athlete_id,
					nation: who?.nation ?? '',
					club: who?.club ?? '',
					status: entry.status ?? null
				};
			});
		}
		// Fall back to competition roster final_rank / initial_rank.
		const athletes = competition.roster?.athletes ?? [];
		if (athletes.length) {
			return athletes
				.toSorted(
					(a, b) =>
						(a.final_rank ?? a.initial_rank ?? 99999) - (b.final_rank ?? b.initial_rank ?? 99999)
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
		const teams = competition.roster?.teams ?? [];
		return teams
			.toSorted(
				(a, b) =>
					(a.final_rank ?? a.initial_rank ?? 99999) - (b.final_rank ?? b.initial_rank ?? 99999)
			)
			.map((tm) => ({
				id: tm.id,
				rank: tm.final_rank ?? null,
				name: tm.name,
				nation: tm.nation,
				club: '',
				status: tm.status ?? null
			}));
	});

	const needle = $derived(filter.trim().toLowerCase());

	const filteredAthletes = $derived.by(() => {
		const list = competition.roster?.athletes ?? [];
		if (!needle) return list;
		return list.filter(
			(a) =>
				formatAthleteFullName(a).toLowerCase().includes(needle) ||
				a.nation.toLowerCase().includes(needle) ||
				(a.club ?? '').toLowerCase().includes(needle)
		);
	});

	const filteredTeams = $derived.by(() => {
		const list = competition.roster?.teams ?? [];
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
						<th>{t('opp3_col_athlete')}</th>
						<th>{t('opp3_col_nation')}</th>
						<th>{t('opp3_col_club')}</th>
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
							<td>{row.club || '–'}</td>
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
						{#if team.members.length}
							<ul class="member-list">
								{#each team.members as m (m.id)}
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
		grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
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
