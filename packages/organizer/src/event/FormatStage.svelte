<script lang="ts">
	// One stage (or cut gate) card in the Format pipeline, with reorder/remove actions in the header.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import {
		DE_TARGETS,
		PLACEMENT_ROUNDS,
		REPECHAGE_FROM,
		type Round
	} from '@fency/rules/competition';

	let {
		policy,
		round,
		name,
		team = false,
		step,
		locked,
		followed,
		anyDrawn,
		afterPools,
		showMove,
		canUp,
		canDown,
		canRemove,
		onAlter,
		onMove,
		onRemove
	}: {
		policy: import('svelte').Snippet;
		round: Round;
		name: string;
		team?: boolean;
		step: number;
		locked: boolean;
		followed: boolean;
		anyDrawn: boolean;
		afterPools: boolean;
		showMove: boolean;
		canUp: boolean;
		canDown: boolean;
		canRemove: boolean;
		onAlter: (patch: Partial<Round>) => unknown;
		onMove: (direction: -1 | 1) => unknown;
		onRemove: () => unknown;
	} = $props();

	let moreOpen = $state<boolean>();
	const number = (typed: string) => (Number(typed) >= 1 ? Math.floor(Number(typed)) : null);
	const THRESHOLDS = [64, 32, 16, 8, 4, 2] as const;
</script>

{#snippet exemptions(stage: Exclude<Round, { kind: 'cut' }>)}
	<details
		class="more"
		ontoggle={(event) => (moreOpen = event.currentTarget.open)}
		open={moreOpen ??
			(!!stage.exempt ||
				(stage.kind === 'pools' && !!stage.banded) ||
				(stage.kind === 'de' &&
					(!!stage.bypass || !!stage.fieBands || !!stage.videoFrom || !!stage.callRoomFrom)))}
	>
		<summary>{t('more_d47d7c')}</summary>
		{#if stage.kind === 'pools' && !team}
			<label class="inline-check">
				<input
					type="checkbox"
					disabled={locked}
					checked={!!stage.banded}
					onchange={(checked) => onAlter({ banded: checked.currentTarget.checked || undefined })}
				/>
				{t('pools_banded_label')}
			</label>
		{/if}
		{#if step > 1 && !team && (stage.kind === 'pools' || !stage.to || !!stage.exempt)}
			<label>
				{t('the_top_2b1807')}
				<input
					type="number"
					min="0"
					placeholder="0"
					disabled={anyDrawn}
					value={stage.exempt || ''}
					onchange={(typed) => onAlter({ exempt: number(typed.currentTarget.value) ?? 0 })}
				/>
				{t(stage.kind === 'pools' ? 'by_ranking_skip_b6496b' : 'by_ranking_skip_4071c1')}
			</label>
		{/if}
		{#if stage.kind === 'de' && !team && stage.to}
			<label>
				{t('de_bypass_label')}
				<input
					type="number"
					min="0"
					placeholder="0"
					disabled={locked || followed}
					value={stage.bypass || ''}
					onchange={(typed) => onAlter({ bypass: number(typed.currentTarget.value) ?? 0 })}
				/>
			</label>
		{/if}
		{@render policy()}
		{#if stage.kind === 'de' && stage.exempt}
			<label class="inline-check">
				<input
					type="checkbox"
					disabled={locked}
					checked={!!stage.fieBands}
					onchange={(checked) => onAlter({ fieBands: checked.currentTarget.checked || undefined })}
				/>
				{t(team && !stage.exempt ? 'de_fie_team_pairs_label' : 'de_fie_bands_label')}
			</label>
		{/if}
		{#if stage.kind === 'de' && (!stage.to || !!stage.videoFrom || !!stage.callRoomFrom)}
			<div class="more-row">
				<label>
					{t('de_video_from_label')}
					<select
						disabled={locked}
						value={stage.videoFrom ? String(stage.videoFrom) : ''}
						onchange={(picked) =>
							onAlter({
								videoFrom: picked.currentTarget.value
									? Number(picked.currentTarget.value)
									: undefined
							})}
					>
						<option value="">{t('de_threshold_off')}</option>
						{#each THRESHOLDS as size (size)}
							<option value={String(size)}>{`T${size}`}</option>
						{/each}
					</select>
				</label>
				<label>
					{t('de_call_room_from_label')}
					<select
						disabled={locked}
						value={stage.callRoomFrom ? String(stage.callRoomFrom) : ''}
						onchange={(picked) =>
							onAlter({
								callRoomFrom: picked.currentTarget.value
									? Number(picked.currentTarget.value)
									: undefined
							})}
					>
						<option value="">{t('de_threshold_off')}</option>
						{#each THRESHOLDS as size (size)}
							<option value={String(size)}>{`T${size}`}</option>
						{/each}
					</select>
				</label>
				{#if stage.callRoomFrom}
					<label>
						{t('de_call_room_minutes_label')}
						<input
							type="number"
							min="5"
							max="90"
							disabled={locked}
							value={stage.callRoomMinutes ?? 20}
							onchange={(typed) =>
								onAlter({ callRoomMinutes: number(typed.currentTarget.value) ?? 20 })}
						/>
					</label>
				{/if}
			</div>
		{/if}
	</details>
{/snippet}

{#if round.kind === 'cut'}
	<div class="cut-card">
		<div class="cut-main">
			<span class="badge cut-badge">{t('format_badge_cut')}</span>
			<label>
				{t('cut_the_top_741daf')}
				<input
					type="number"
					min="2"
					placeholder={t('all_5ef5ef')}
					disabled={locked}
					value={round.keep ?? ''}
					onchange={(typed) => onAlter({ keep: number(typed.currentTarget.value) })}
				/>
			</label>
			<select
				aria-label={t('fencers_or_a_d3e417')}
				disabled={locked}
				value={round.percent ? 'percent' : 'fencers'}
				onchange={(picked) => onAlter({ percent: picked.currentTarget.value === 'percent' })}
			>
				<option value="fencers">{team ? t('team_unit_teams') : t('fencers_8a8b93')}</option>
				<option value="percent">{t('per_cent_cff2fe')}</option>
			</select>
			<span>{t('go_through_9c39b1')}</span>
			{#if canRemove}
				<button
					type="button"
					class="link-button danger remove"
					aria-label={t('remove_value1_0ab4d0', { value1: name })}
					onclick={onRemove}
				>
					{t('remove_c3812f')}
				</button>
			{/if}
		</div>
		{#if round.keep !== null}
			<label class="cut-barrage">
				<input
					type="checkbox"
					disabled={locked}
					checked={!!round.barrage}
					onchange={(checked) => onAlter({ barrage: checked.currentTarget.checked || undefined })}
				/>
				{t('cut_barrage_label')}
			</label>
		{/if}
		<small>{round.barrage ? t('cut_barrage_note') : t('those_level_at_78fcbe')}</small>
	</div>
{:else}
	<div
		class="work-section stage-card"
		class:is-pools={round.kind === 'pools'}
		class:is-de={round.kind === 'de'}
	>
		<header>
			<div class="title-group">
				<span class="step" aria-hidden="true">{step}</span>
				<span
					class="badge"
					class:pools-badge={round.kind === 'pools'}
					class:de-badge={round.kind === 'de'}
				>
					{round.kind === 'pools'
						? t('format_badge_pools')
						: round.to
							? t('format_badge_de')
							: t('format_badge_final_de')}
				</span>
				<h3>{name}</h3>
			</div>
			{#if showMove || canRemove}
				<div class="card-actions">
					{#if showMove}
						<button
							type="button"
							class="icon-btn"
							disabled={!canUp}
							aria-label={t('format_move_up', { value1: name })}
							onclick={() => onMove(-1)}
						>
							↑
						</button>
						<button
							type="button"
							class="icon-btn"
							disabled={!canDown}
							aria-label={t('format_move_down', { value1: name })}
							onclick={() => onMove(1)}
						>
							↓
						</button>
					{/if}
					{#if canRemove}
						<button
							type="button"
							class="link-button danger"
							aria-label={t('remove_value1_0ab4d0', { value1: name })}
							onclick={onRemove}
						>
							{t('remove_c3812f')}
						</button>
					{/if}
				</div>
			{/if}
		</header>

		<div class="round-options">
			{#if team}
				<label>
					{t('team_relay_target_label')}
					<select
						disabled={locked}
						value={String(
							round.hits === 20 || round.hits === 30 || round.hits === 40 ? round.hits : 45
						)}
						onchange={(picked) => onAlter({ hits: Number(picked.currentTarget.value) })}
					>
						<option value="45">{t('team_relay_45')}</option>
						<option value="40">{t('team_relay_40')}</option>
						<option value="30">{t('team_relay_30')}</option>
						<option value="20">{t('team_relay_20')}</option>
					</select>
				</label>
			{:else}
				<label>
					{round.kind === 'pools'
						? t('pools_bouts_to_ee30bb')
						: t('direct_elimination_bouts_6e8a6a')}
					<input
						type="number"
						min="1"
						max="45"
						value={round.hits}
						onchange={(typed) =>
							number(typed.currentTarget.value) &&
							onAlter({ hits: number(typed.currentTarget.value)! })}
					/>
					{t('hits_62f51d')}
				</label>
			{/if}

			{#if round.kind === 'pools'}
				{#if afterPools && !team}
					<label>
						{t('round_ranking_label')}
						<select
							disabled={followed}
							value={round.alone ? 'alone' : 'combined'}
							onchange={(picked) => onAlter({ alone: picked.currentTarget.value === 'alone' })}
						>
							<option value="combined">{t('round_ranking_combined')}</option>
							<option value="alone">{t('round_ranking_alone')}</option>
						</select>
					</label>
				{/if}
				{#if !team || step === 1}
					<!-- Seed-banded pools & Stage 2+ exemptions live under More so Round 1 stays calm. -->
					{@render exemptions(round)}
				{/if}
			{:else}
				{@const placementValue = round.placement ? String(round.placement) : round.third ? '4' : ''}
				{#if !team}
					<label>
						{t('de_stop_label')}
						<select
							disabled={locked || followed}
							value={round.to ? String(round.to) : ''}
							onchange={(picked) => {
								const to = picked.currentTarget.value
									? Number(picked.currentTarget.value)
									: undefined;
								const keepRep =
									round.repechage && (!to || to === 8 || (round.repechage === 64 && to === 32));
								onAlter({
									to,
									...(to ? { third: false, placement: undefined } : {}),
									...(!keepRep ? { repechage: undefined } : {})
								});
							}}
						>
							<option value="">{t('de_stop_final')}</option>
							{#each DE_TARGETS as stop (stop)}
								<option value={String(stop)}>{t('de_stop_at', { value1: stop })}</option>
							{/each}
						</select>
					</label>
					{#if !round.to || round.to === 8 || round.to === 32}
						<label>
							{t('de_repechage_label')}
							<select
								disabled={locked || followed}
								value={round.repechage ? String(round.repechage) : ''}
								onchange={(picked) => {
									const repechage = picked.currentTarget.value
										? Number(picked.currentTarget.value)
										: undefined;
									onAlter({
										repechage,
										...(repechage && (round.placement ?? 0) > 8 ? { placement: 8 } : {})
									});
								}}
							>
								<option value="">{t('de_repechage_none')}</option>
								{#each REPECHAGE_FROM.filter( (from) => (round.to === 32 ? from === 64 : true) ) as from (from)}
									<option value={String(from)}>{t('de_repechage_from', { value1: from })}</option>
								{/each}
							</select>
						</label>
					{/if}
				{/if}
				{#if !round.to}
					<label>
						{t('de_placement_label')}
						<select
							disabled={locked}
							value={placementValue}
							onchange={(picked) => {
								const placement = picked.currentTarget.value
									? Number(picked.currentTarget.value)
									: undefined;
								onAlter({ placement, third: !!placement });
							}}
						>
							<option value="">{t('de_placement_none')}</option>
							{#each PLACEMENT_ROUNDS.filter( (from) => (!round.repechage ? true : from <= 8) ) as from (from)}
								<option value={String(from)}>
									{from === 4 ? t('de_placement_4') : t('de_placement_from', { value1: from })}
								</option>
							{/each}
						</select>
					</label>
				{/if}
				{@render exemptions(round)}
			{/if}
		</div>
	</div>
{/if}

<style>
	.stage-card {
		padding: var(--space-2) 0 var(--space-2) var(--space-2);
		border-inline-start: 3px solid var(--control-border);
	}
	.stage-card.is-pools {
		border-left-color: var(--accent);
	}
	.stage-card.is-de {
		border-left-color: var(--foil);
	}
	.stage-card header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.title-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
	}
	.stage-card h3 {
		margin: 0;
		font-size: var(--text);
	}
	.stage-card h3::first-letter {
		text-transform: uppercase;
	}
	.step {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 1.85rem;
		height: 1.85rem;
		border-radius: 0;
		background: var(--paper);
		border: 1px solid var(--control-border);
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		color: var(--ink);
		font-size: var(--text-sm);
	}
	.badge {
		display: inline-block;
		padding: 0.1rem 0.45rem;
		border-radius: var(--radius-xs);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		white-space: nowrap;
	}
	.pools-badge {
		background: var(--accent-soft);
		color: var(--accent);
		border: 1px solid var(--accent-border);
	}
	.de-badge {
		background: color-mix(in srgb, var(--foil) 10%, var(--card));
		color: color-mix(in srgb, var(--foil) 75%, var(--ink));
		border: 1px solid color-mix(in srgb, var(--foil) 30%, transparent);
	}
	.cut-badge {
		background: var(--sun-soft);
		color: var(--sun-ink);
		border: 1px solid var(--sun-border);
	}
	.card-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
		margin-inline-start: auto;
	}
	.icon-btn {
		display: inline-grid;
		place-items: center;
		min-width: 2rem;
		min-height: 2rem;
		padding: 0 0.35rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius);
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.icon-btn:hover:not(:disabled) {
		background: var(--hover);
		border-color: var(--ink-soft);
	}
	.icon-btn:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.cut-card {
		padding: 0.65rem 0.9rem;
		border: 1px dashed var(--sun-border);
		border-radius: var(--radius);
		background: var(--paper);
	}
	.cut-main {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.cut-barrage {
		margin-top: 0.4rem;
		font-size: var(--text-sm);
	}
	.cut-card small {
		display: block;
		margin-top: 0.35rem;
		color: var(--ink-soft);
	}
	.cut-main .remove {
		margin-inline-start: auto;
	}

	.round-options {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
	}
	.more {
		flex-basis: 100%;
		font-size: var(--text-sm);
	}
	.more-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin-top: var(--space-1);
	}
	.more summary {
		width: fit-content;
		padding-block: var(--space-1);
		font-weight: 400;
		color: var(--ink-soft);
	}
	.more[open] summary {
		margin-bottom: var(--space-1);
	}
	select {
		width: auto;
		max-width: 100%;
		min-height: max(var(--target), 2.5rem);
	}
	input[type='number'] {
		width: 4rem;
		min-height: max(var(--target), 2.5rem);
		padding: 0.2em 0.4em;
		text-align: center;
	}
</style>
