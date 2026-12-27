<script lang="ts">
	import { Badge } from '@fency/design/ui';
	// Squad attendance check-in and pre-draw default 1-2-3 + reserve lineup card for CaptainView.
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import type { TeamLineup } from '@fency/rules/kept';
	import {
		checkLineup,
		memberTakenSlot,
		reserveSlots,
		type LineupPatch,
		type OlderRule,
		type TeamMember
	} from '@fency/rules/team';

	const DEFAULT_SLOTS = ['1', '2', '3'] as const;

	let {
		members,
		defaultLineup,
		reserves = 1,
		older,
		onpresent,
		onupdate
	}: {
		members: TeamMember[];
		defaultLineup: TeamLineup;
		/** The reserves the team may name. */
		reserves?: number;
		older?: OlderRule;
		onpresent: (memberId: string, present: boolean) => void;
		onupdate: (patch: LineupPatch) => void;
	} = $props();

	const presentCount = $derived(members.filter((m) => m.present).length);
	const memberIds = $derived(new Set(members.map((m) => m.id)));
	const memberById = $derived(new Map(members.map((m) => [m.id, m.name] as const)));
	const issues = $derived(
		defaultLineup.starters.some(Boolean) ? checkLineup(defaultLineup, memberIds, { older }) : []
	);
	const savedReady = $derived(defaultLineup.starters.every(Boolean) && issues.length === 0);
</script>

{#if members.length}
	<div class="squad-section">
		<div class="sub-head">
			<h3>{t('team_captain_squad_checkin')}</h3>
			<Badge tone="good">
				{t('team_members_ready', { value1: presentCount, value2: members.length })}
			</Badge>
		</div>
		<ul class="squad-list">
			{#each members as member (member.id)}
				<li>
					<label class="squad-check">
						<input
							type="checkbox"
							checked={member.present}
							onchange={(e) => onpresent(member.id, e.currentTarget.checked)}
						/>
						<span>{member.name}</span>
					</label>
				</li>
			{/each}
		</ul>
	</div>

	<div class="default-order">
		<h3>{t('team_captain_default_order')}</h3>
		<p class="hint">{t('team_captain_default_order_help')}</p>
		<div class="slot-list">
			{#each [0, 1, 2] as const as idx (idx)}
				<label class="slot-row">
					<span class="slot-num">{idx + 1}</span>
					<select
						value={defaultLineup.starters[idx]}
						onchange={(e) => onupdate({ starterIndex: idx, value: e.currentTarget.value })}
					>
						<option value="">–</option>
						{#each members as m (m.id)}
							{@const taken =
								m.id !== defaultLineup.starters[idx]
									? memberTakenSlot(
											defaultLineup,
											m.id,
											idx,
											DEFAULT_SLOTS,
											t('team_reserve_short')
										)
									: null}
							<option value={m.id} disabled={taken !== null}>
								{taken ? `${m.name} (${taken})` : m.name}
							</option>
						{/each}
					</select>
				</label>
			{/each}
			{#each reserveSlots(reserves) as slot (slot)}<label class="slot-row">
					<span class="slot-num">{t('team_reserve_short')}{slot === 'reserve2' ? 2 : ''}</span>
					<select
						value={defaultLineup[slot] ?? ''}
						onchange={(e) => onupdate({ [slot]: e.currentTarget.value || null })}
					>
						<option value="">–</option>
						{#each members as m (m.id)}
							{@const taken =
								m.id !== (defaultLineup[slot] ?? '')
									? memberTakenSlot(
											defaultLineup,
											m.id,
											slot,
											DEFAULT_SLOTS,
											t('team_reserve_short')
										)
									: null}
							<option value={m.id} disabled={taken !== null}>
								{taken ? `${m.name} (${taken})` : m.name}
							</option>
						{/each}
					</select>
				</label>{/each}
		</div>
		{#if issues.length}
			<p class="hint warn">{issues.join(' · ')}</p>
		{:else if savedReady}
			{@const defOpener = memberById.get(defaultLineup.starters[2]) ?? ''}
			{#if defOpener}
				<p class="order-preview">{t('team_captain_default_saved', { value1: defOpener })}</p>
			{/if}
		{/if}
	</div>
{:else}
	<p class="hint">{t('team_captain_no_members')}</p>
{/if}

<style>
	.squad-section {
		padding-bottom: var(--space-3);
		margin-bottom: var(--space-3);
		border-bottom: 1px solid var(--rule);
	}
	.sub-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1) var(--space-2);
		margin-bottom: var(--space-2);
	}
	.squad-section h3,
	.default-order h3 {
		margin: 0;
		font-size: var(--text);
	}
	.default-order > .hint {
		margin: 0.2rem 0 var(--space-2);
		max-width: none;
	}
	.squad-list {
		display: grid;
		gap: 0.4rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.squad-check {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--target);
		padding: 0.45rem 0.65rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.squad-check span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.squad-check input[type='checkbox'] {
		width: 1.05rem;
		height: 1.05rem;
		margin: 0;
		flex-shrink: 0;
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
</style>
