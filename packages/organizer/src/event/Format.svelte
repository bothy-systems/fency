<script lang="ts">
	import { entryDefaults } from '@fency/rules/entry-defaults';
	import { TEAM_FORMAT_PRESETS } from '@fency/rules/team';
	import { ConfirmChange } from '@fency/design/ui';
	import { canonicalJson } from '@fency/rules/backup';
	// The event's format pipeline: quick presets at top, then a connected top-to-bottom list of
	// stages where new pools, cuts, and qualifying DEs insert right at the slot you click, and
	// unlocked stages can be reordered up and down.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import {
		FORMAT_PRESETS,
		MAX_STAGES,
		POOL_ROUNDS,
		canMoveRound,
		insertRoundAt,
		moveRound,
		type EventStage,
		type Regulations,
		type Round
	} from '@fency/rules/competition';
	import EntryPolicy from './EntryPolicy.svelte';
	import FormatPresets from './FormatPresets.svelte';
	import FormatStage from './FormatStage.svelte';

	let {
		start,
		category,
		event,
		list,
		regulations,
		eventStages,
		team = false,
		country = '',
		reshape
	}: {
		start: string;
		category: string;
		event: string;
		list: Round[];
		regulations: Regulations;
		eventStages: EventStage[];
		team?: boolean;
		country?: string;
		reshape: (next: Round[], policy?: Regulations) => unknown;
	} = $props();

	const defaults = $derived(
		entryDefaults(
			{ ...regulations, team, category, country, start },
			team ? TEAM_FORMAT_PRESETS : FORMAT_PRESETS
		)
	);
	let editor = $state<ReturnType<typeof EntryPolicy>>();
	let confirmation: ReturnType<typeof ConfirmChange>;
	export function editingChecks() {
		return editor?.hasDraft() ?? false;
	}
	async function applyPreset(rounds: Round[], next: Regulations) {
		const replaces =
			regulations.entryChecks &&
			canonicalJson(regulations.entryChecks) !== canonicalJson(next.entryChecks);
		if (editor?.hasDraft() || replaces) {
			if (!(await confirmation.ask(t('checks_replace'), []))) return;
			editor?.discard();
		}
		await reshape(rounds, next);
	}
	const alter = (at: number, to: Partial<Round>) =>
		reshape(list.map((round, index) => (index === at ? ({ ...round, ...to } as Round) : round)));
	/** Which round of pools the one at this place in the list is: 1 for the first. */
	const poolsAt = (at: number) =>
		list.slice(0, at + 1).filter((one) => one.kind === 'pools').length;
	/** Which direct elimination stage the one at this place in the list is: 1 for the first. */
	const deAt = (at: number) => list.slice(0, at + 1).filter((one) => one.kind === 'de').length;
	/** 1-based index into `eventStages` for the playable stage at or before `at`. */
	const stageAt = (at: number) => list.slice(0, at + 1).filter((one) => one.kind !== 'cut').length;
	const stageDrawn = (stageNumber: number): boolean => {
		const stage = eventStages[stageNumber - 1];
		return stage ? (stage.kind === 'pools' ? !!stage.drawn : !!stage.table) : false;
	};
	const totalPools = $derived(eventStages.filter((stage) => stage.kind === 'pools').length);
	const totalDe = $derived(eventStages.filter((stage) => stage.kind === 'de').length);
	const anyDrawn = $derived(
		eventStages.some((stage) => (stage.kind === 'pools' ? !!stage.drawn : !!stage.table))
	);
	const anyDeDrawn = $derived(eventStages.some((stage) => stage.kind === 'de' && !!stage.table));
	const lastRound = $derived(list.at(-1));
	const endsCompleteDe = $derived(lastRound?.kind === 'de' && !lastRound.to);
	const canAddPools = $derived(totalPools < POOL_ROUNDS && eventStages.length < MAX_STAGES);
	const canAddStage = $derived(eventStages.length < MAX_STAGES);

	const nameOf = (at: number): string => {
		const round = list[at];
		if (!round) return '';
		if (round.kind === 'pools') return t('round_value1_pools_d4da71', { value1: poolsAt(at) });
		if (round.kind === 'cut') return t('the_cut_after_5ac200', { value1: poolsAt(at) });
		return totalDe > 1
			? t('de_round_name', { value1: deAt(at) })
			: t('the_direct_elimination_466d81');
	};

	/**
	 * Whether a round has been fenced from, so it stays as it is: a playable stage once it (or a
	 * later stage) is drawn, and a cut once the stage after it is drawn.
	 */
	const settled = (at: number): boolean => {
		const round = list[at];
		if (!round) return false;
		if (round.kind === 'cut') return stageDrawn(stageAt(at) + 1);
		return eventStages
			.slice(stageAt(at) - 1)
			.some((stage) => (stage.kind === 'pools' ? !!stage.drawn : !!stage.table));
	};
	/** Whether what follows this round is already drawn: its ranking or target can switch until then. */
	const followed = (at: number): boolean => stageDrawn(stageAt(at) + 1);
	/** The nearest playable round before `at`. */
	const precedingPlayable = (at: number) => list.slice(0, at).findLast((one) => one.kind !== 'cut');
</script>

<h2 class="tab-heading" id="format">{t('format_2f3436')}</h2>

<ConfirmChange
	eyebrow={t('entry_checks')}
	bind:this={confirmation}
	cancel={t('card_cancel')}
	confirm={t('save_these_f15a6c')}
/>
<FormatPresets {list} {regulations} {team} {country} disabled={anyDrawn} apply={applyPreset} />

{#key JSON.stringify(regulations.entryChecks)}<EntryPolicy
		{event}
		bind:this={editor}
		{defaults}
		policy={regulations.entryChecks}
		locked={anyDrawn}
		save={(entryChecks) => reshape(list, { ...regulations, entryChecks })}
	/>{/key}
<div class="pipeline" role="region" aria-labelledby="format-stages-heading">
	<h3 id="format-stages-heading" class="subhead">{t('format_stages_heading')}</h3>

	{#if list.length && !settled(0) && canAddStage}
		{#if team}
			{#if totalPools === 0}
				<div class="slot slot-top">
					<button
						type="button"
						class="slot-button"
						onclick={() => reshape([{ kind: 'pools', hits: 45 }, ...list])}
					>
						{t('team_add_seeding_pools')}
					</button>
				</div>
			{/if}
		{:else}
			<div class="slot slot-top">
				{#if canAddPools}
					<button
						type="button"
						class="slot-button"
						aria-label={t('format_insert_pools_before', { value1: nameOf(0) })}
						onclick={() => reshape(insertRoundAt(list, 0, 'pools'))}
					>
						{t('format_insert_pools')}
					</button>
				{/if}
				<button
					type="button"
					class="slot-button"
					aria-label={t('format_insert_de_before', { value1: nameOf(0) })}
					onclick={() => reshape(insertRoundAt(list, 0, 'de'))}
				>
					{t('format_insert_de')}
				</button>
			</div>
		{/if}
	{/if}

	<ol class="format">
		{#each list as round, at (at)}
			{@const locked = settled(at)}
			{@const name = nameOf(at)}
			{@const next = list[at + 1]}
			{@const previous = list[at - 1]}
			{@const canRemove = !locked && (round.kind === 'cut' || eventStages.length > 1)}
			{@const showInlineSlot = !!next && next.kind !== 'cut' && !settled(at + 1)}
			{@const canCutHere = showInlineSlot && round.kind === 'pools'}
			<li class="item">
				<FormatStage
					{round}
					{name}
					{team}
					step={stageAt(at)}
					{locked}
					followed={followed(at)}
					{anyDrawn}
					afterPools={precedingPlayable(at)?.kind === 'pools'}
					showMove={!team && eventStages.length > 1}
					canUp={!team && round.kind !== 'cut' && canMoveRound(list, at, -1, settled)}
					canDown={!team && round.kind !== 'cut' && canMoveRound(list, at, 1, settled)}
					{canRemove}
					onAlter={(patch) => alter(at, patch)}
					onMove={(dir) => reshape(moveRound(list, at, dir))}
					onRemove={() => reshape(list.filter((_, index) => index !== at))}
				>
					{#snippet policy()}
						{#if team && at === 0}
							{#if round.kind === 'de'}
								<label class="inline-check"
									><input
										type="checkbox"
										disabled={anyDrawn}
										checked={regulations.teamDraw
											? regulations.teamDraw.band === 2
											: !!round.fieBands}
										onchange={(e) =>
											reshape(
												list.map((r, i) => (i === 0 ? { ...round, fieBands: undefined } : r)),
												{
													...regulations,
													teamDraw: {
														...regulations.teamDraw,
														fixed: e.currentTarget.checked ? 4 : 0,
														band: e.currentTarget.checked ? 2 : 1
													}
												}
											)}
									/>{t('de_fie_team_pairs_label')}</label
								>
							{/if}
							<label class="inline-check"
								><input
									type="checkbox"
									disabled={anyDrawn}
									checked={!!regulations.tacticalReturn}
									onchange={(e) =>
										reshape(list, { ...regulations, tacticalReturn: e.currentTarget.checked })}
								/>{t('team_return_allowed')}</label
							>
						{/if}
						{#if !team && at === 0 && round.kind === 'de'}
							<label class="inline-check"
								><input
									type="checkbox"
									disabled={anyDrawn}
									checked={regulations.eliminationOrder === 'preLot'}
									onchange={(e) =>
										reshape(list, {
											...regulations,
											eliminationOrder: e.currentTarget.checked ? 'preLot' : 'draw'
										})}
								/>{t('order_before_lots')}</label
							>
						{/if}
						{#if !team && at === 0}
							<label class="inline-check"
								><input
									type="checkbox"
									disabled={anyDrawn}
									checked={regulations.exclusionPolicy === 'points'}
									onchange={(e) =>
										reshape(list, {
											...regulations,
											exclusionPolicy: e.currentTarget.checked ? 'points' : 'vacancy'
										})}
								/>{t('review_exclusion_points')}</label
							>
						{/if}
						{#if !team && round.kind === 'pools' && poolsAt(at) === 1}
							<label class="inline-check"
								><input
									type="checkbox"
									disabled={anyDrawn}
									checked={regulations.poolPCards ?? true}
									onchange={(e) =>
										reshape(list, { ...regulations, poolPCards: e.currentTarget.checked })}
								/>{t('pool_p_cards')}</label
							>
						{/if}
						{#if round.kind === 'pools' && poolsAt(at) === 1 && !round.banded}
							<label
								>{t('pool_separation')}
								<select
									disabled={anyDrawn}
									value={regulations.poolSeparation}
									onchange={(e) => {
										const value = e.currentTarget.value;
										reshape(list, {
											...regulations,
											poolSeparation: value === 'club' || value === 'nation' ? value : 'ranking'
										});
									}}
								>
									<option value="ranking">{t('pool_separation_auto')}</option>
									<option value="club">{t('club_72e81f')}</option>
									<option value="nation">{t('nation_114113')}</option>
								</select>
							</label>
						{/if}{#if !team && round.kind === 'de' && round.to && round.bypass && precedingPlayable(at)?.kind === 'pools' && !(previous?.kind === 'cut' && previous.barrage)}
							<label class="inline-check"
								><input
									type="checkbox"
									disabled={anyDrawn}
									checked={regulations.bypassTie === 'barrage'}
									onchange={(e) =>
										reshape(list, {
											...regulations,
											bypassTie: e.currentTarget.checked ? 'barrage' : 'lot'
										})}
								/>{t('barrage_bye_heading')}</label
							>
						{/if}
					{/snippet}
				</FormatStage>

				{#if next}
					<div class="connector" class:tight={!showInlineSlot || (team && !canCutHere)}>
						{#if showInlineSlot && (team ? canCutHere : canAddStage || canCutHere)}
							<div class="slot">
								{#if !team && canAddPools}
									<button
										type="button"
										class="slot-button"
										aria-label={t('format_insert_pools_after', { value1: name })}
										onclick={() => reshape(insertRoundAt(list, at + 1, 'pools'))}
									>
										{t('format_insert_pools')}
									</button>
								{/if}
								{#if canCutHere}
									<button
										type="button"
										class="slot-button"
										aria-label={t('add_a_cut_c8a1bb', { value1: poolsAt(at) })}
										onclick={() => reshape(insertRoundAt(list, at + 1, 'cut'))}
									>
										+ {t('add_a_cut_c5e21c')}
									</button>
								{/if}
								{#if !team && canAddStage}
									<button
										type="button"
										class="slot-button"
										aria-label={t('format_insert_de_after', { value1: name })}
										onclick={() => reshape(insertRoundAt(list, at + 1, 'de'))}
									>
										{t('format_insert_de')}
									</button>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ol>

	{#if !team && !endsCompleteDe && canAddStage}
		<div class="connector tight"></div>
		<div class="tools append-bar">
			{#if canAddPools}
				<button
					type="button"
					class="button quiet"
					onclick={() => reshape(insertRoundAt(list, list.length, 'pools'))}
				>
					{t('add_a_round_b51619')}
				</button>
			{/if}
			<button
				type="button"
				class="button quiet"
				onclick={() => reshape(insertRoundAt(list, list.length, 'de'))}
			>
				{t('add_a_direct_71fd47')}
			</button>
		</div>
	{/if}
</div>

{#if anyDrawn}
	<p class="hint">
		{anyDeDrawn ? t('to_change_the_931b93') : t('to_change_a_badc97')}
	</p>
{/if}

<style>
	label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
	}
	select {
		width: auto;
		max-width: 100%;
		min-height: max(var(--target), 2.5rem);
	}

	.pipeline {
		max-width: 56rem;
		margin-block: var(--space-3);
	}
	.subhead {
		margin: 0 0 var(--space-2);
		font-size: var(--text-sm);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
	}
	.format {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.item {
		min-width: 0;
	}
	.connector {
		position: relative;
		display: flex;
		justify-content: center;
		align-items: center;
		padding-block: 0.45rem;
	}
	.connector::before {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: 1.55rem;
		width: 2px;
		background: var(--rule);
	}
	.connector.tight {
		min-height: 0.85rem;
		padding-block: 0;
	}
	.slot {
		position: relative;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		width: 100%;
		padding-inline-start: 2.6rem;
	}
	.slot-top {
		padding-inline-start: 0;
		margin-bottom: var(--space-1);
	}
	.slot-button {
		padding: 0.25rem 0.65rem;
		border: 1px dashed var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		color: var(--ink-soft);
		font: inherit;
		font-size: 0.875rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			border-color 0.12s ease,
			color 0.12s ease,
			background-color 0.12s ease;
	}
	.slot-button:hover {
		border-style: solid;
		border-color: var(--accent);
		color: var(--accent);
		background: var(--accent-soft);
	}
	.append-bar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
</style>
