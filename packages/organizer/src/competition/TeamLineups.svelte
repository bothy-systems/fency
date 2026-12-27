<script lang="ts">
	// Per-side starter (1-2-3 / 4-5-6) and reserve lineup selectors inside TeamMatchSheet.svelte.
	import { Badge } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { MatchMeta, TeamLineup } from '@fency/rules/kept';
	import {
		memberTakenSlot,
		reserveSlots,
		type LineupPatch,
		type TeamMember
	} from '@fency/rules/team';

	const SLOTS_123 = ['1', '2', '3'] as const;
	const SLOTS_456 = ['4', '5', '6'] as const;

	let {
		minStarters,
		reserves = 1,
		meta,
		pair,
		members,
		lineups,
		issues,
		codes = ['', ''],
		onupdate,
		onclearsub,
		onshare
	}: {
		minStarters: number;
		/** The reserves each team may name. */
		reserves?: number;
		meta: MatchMeta;
		pair: [{ id: string; name: string }, { id: string; name: string }];
		members: [TeamMember[], TeamMember[]];
		lineups: [TeamLineup, TeamLineup];
		issues: [string[], string[]];
		codes?: [string, string];
		onupdate: (side: 0 | 1, patch: LineupPatch) => void;
		onclearsub: (side: 0 | 1) => void;
		onshare?: (teamId: string) => void;
	} = $props();

	const slotLabels = (side: 0 | 1) => (meta.slots123 === side ? SLOTS_123 : SLOTS_456);
	const memberLabel = (squad: TeamMember[], id: string | null | undefined) =>
		id ? (squad.find((m) => m.id === id)?.name ?? '') : '';
</script>

<section class="lineups">
	{#each [0, 1] as const as side (side)}
		{@const labels = slotLabels(side)}
		{@const team = pair[side]}
		{@const squad = members[side]}
		{@const lineup = lineups[side]}
		{@const code = codes[side]}
		{@const sub = side === 0 ? meta.sub0 : meta.sub1}
		<div class="lineup-box" class:locked={lineup.locked}>
			<div class="lineup-head">
				<h3>
					{team.name}
					<small>({labels.slice(0, minStarters).join('–')})</small>
				</h3>
				<div class="lineup-meta no-print">
					<Badge tone={lineup.locked ? 'good' : 'warn'} pill size="xs">
						{lineup.locked ? t('team_captain_locked_short') : t('team_captain_waiting_short')}
					</Badge>
					{#if lineup.locked}
						<button
							type="button"
							class="link-button"
							onclick={() => onupdate(side, { locked: false })}
						>
							{t('team_edit_button')}
						</button>
					{/if}
					{#if code}
						<span class="code-mini">{code}</span>
					{/if}
					{#if onshare}
						<button type="button" class="qr-mini" onclick={() => onshare(team.id)}>
							{t('team_captain_qr_short')}
						</button>
					{/if}
					{#if sub}
						<button type="button" class="link-button" onclick={() => onclearsub(side)}>
							{t('team_sub_clear')}
						</button>
					{/if}
				</div>
			</div>
			{#if squad.length}
				<div class="slot-grid">
					{#each ([0, 1, 2] as const).slice(0, minStarters) as idx (idx)}
						<label>
							<span class="slot-num">{labels[idx]}</span>
							{#if lineup.locked}
								<span class="slot-locked no-print"
									>{memberLabel(squad, lineup.starters[idx]) || '–'}</span
								>
							{:else}
								<select
									value={lineup.starters[idx]}
									onchange={(e) =>
										onupdate(side, { starterIndex: idx, value: e.currentTarget.value })}
								>
									<option value="">–</option>
									{#each squad as m (m.id)}
										{@const taken =
											m.id !== lineup.starters[idx]
												? memberTakenSlot(
														lineup,
														m.id,
														idx,
														labels,
														t('team_reserve_short'),
														minStarters
													)
												: null}
										<option value={m.id} disabled={taken !== null}>
											{taken ? `${m.name} (${taken})` : m.name}
										</option>
									{/each}
								</select>
							{/if}
							<span class="slot-written print-only">{memberLabel(squad, lineup.starters[idx])}</span
							>
						</label>
					{/each}
					{#each reserveSlots(reserves) as slot (slot)}<label>
							<span class="slot-num">{t('team_reserve_short')}{slot === 'reserve2' ? 2 : ''}</span>
							{#if lineup.locked}
								<span class="slot-locked no-print">{memberLabel(squad, lineup[slot]) || '–'}</span>
							{:else}
								<select
									value={lineup[slot] ?? ''}
									onchange={(e) => onupdate(side, { [slot]: e.currentTarget.value || null })}
								>
									<option value="">–</option>
									{#each squad as m (m.id)}
										{@const taken =
											m.id !== (lineup[slot] ?? '')
												? memberTakenSlot(
														lineup,
														m.id,
														slot,
														labels,
														t('team_reserve_short'),
														minStarters
													)
												: null}
										<option value={m.id} disabled={taken !== null}>
											{taken ? `${m.name} (${taken})` : m.name}
										</option>
									{/each}
								</select>
							{/if}
							<span class="slot-written print-only">{memberLabel(squad, lineup[slot])}</span>
						</label>{/each}
				</div>
				{#if issues[side].length}
					<p class="hint warn-text no-print">{issues[side].join(' · ')}</p>
				{/if}
			{:else}
				<p class="hint">{t('team_no_members_for_lineup')}</p>
			{/if}
		</div>
	{/each}
</section>

<style>
	.lineups {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.lineup-box {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		padding: var(--space-2);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--card);
	}
	.lineup-head {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.3rem;
		margin-bottom: var(--space-2);
	}
	.lineup-head h3 {
		margin: 0;
	}
	.lineup-meta {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--text-sm);
	}
	.code-mini {
		padding: 0.08rem 0.4rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--paper);
		font-family: var(--font-mono);
		font-weight: 700;
		letter-spacing: 0.08em;
		color: var(--ink);
		white-space: nowrap;
	}
	.qr-mini {
		padding: 0.1rem 0.45rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
	}
	.qr-mini:hover {
		background: var(--hover);
	}
	.slot-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.35rem var(--space-2);
	}
	@media (max-width: 36rem) {
		.slot-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.slot-grid label {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.slot-num {
		display: inline-grid;
		place-items: center;
		flex: 0 0 auto;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: 999px;
		background: var(--paper);
		border: 1px solid var(--control-border);
		font-size: var(--text-xs);
		font-weight: 700;
		color: var(--ink-soft);
	}
	.slot-grid select {
		flex: 1;
		min-width: 0;
	}
	.slot-locked {
		flex: 1;
		min-width: 0;
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-xs);
		background: var(--surface);
		color: var(--ink);
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.warn-text {
		color: var(--sun-ink);
		margin-top: var(--space-1);
	}
	@media print {
		.lineup-head h3 {
			font-size: 1rem;
		}
		.lineups {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			margin-bottom: 8pt;
		}
		.lineup-box {
			padding: 6pt 8pt;
			border-color: #000;
		}
		.slot-grid select,
		.slot-locked {
			display: none;
		}
		.slot-written {
			display: inline-block;
			flex: 1;
			min-height: 1.2em;
			border-bottom: 0.75pt solid #000;
			font-size: 9pt;
		}
	}
</style>
