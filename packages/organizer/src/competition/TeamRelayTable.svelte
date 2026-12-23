<script lang="ts">
	// 9-leg FIE 45-touch relay score table inside TeamMatchSheet.svelte.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { MatchMeta, RelayLegRecord, TeamLineup } from '@fency/rules/kept';
	import {
		type RelaySpec,
		canReturn,
		slotToStarterIndex,
		starterHasFenced,
		legSlots,
		legFencers,
		relayLegErrors,
		type EvaluatedRelayLeg,
		type LegNumber,
		type StarterIndex
	} from '@fency/rules/team';

	const LEGS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

	let {
		spec,
		medical,
		meta,
		pair,
		rawLineups,
		legMap,
		memberName,
		errors = [],
		complete = false,
		onupdateleg,
		onsub
	}: {
		spec: RelaySpec;
		medical: boolean;
		meta: MatchMeta;
		pair: [{ id: string; name: string }, { id: string; name: string }];
		rawLineups: [TeamLineup | null, TeamLineup | null];
		legMap: Map<LegNumber, EvaluatedRelayLeg>;
		memberName: Map<string, string>;
		errors?: readonly string[];
		complete?: boolean;
		onupdateleg: (
			legNum: LegNumber,
			score0: string,
			score1: string,
			override?: Partial<RelayLegRecord>
		) => void;
		onsub: (side: 0 | 1, legNum: LegNumber, replacedIndex: StarterIndex) => void;
	} = $props();

	const errorsByLeg = $derived(relayLegErrors(errors));

	function canSub(side: 0 | 1, leg: LegNumber, index: StarterIndex) {
		const existing = side === 0 ? meta.sub0 : meta.sub1;
		if (existing) return leg === legMap.size + 1 && canReturn(existing, meta.slots123, leg, spec);
		return (
			medical || starterHasFenced(meta.slots123, side, index, Math.min(leg - 1, legMap.size), spec)
		);
	}

	const labelForMember = (memberId: string | null, fallbackSlot: number): string =>
		memberId ? (memberName.get(memberId) ?? memberId) : `#${fallbackSlot}`;

	const previousCumulative = (legNum: LegNumber): [number, number] => {
		for (let n = legNum - 1; n >= 1; n--) {
			const prev = legMap.get(n as LegNumber);
			if (prev) return prev.cumulative;
		}
		return [0, 0];
	};
	const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide tables horizontally.) -->
<div
	dir="ltr"
	class="scroll legs-wrap"
	role="region"
	aria-label={`${pair[0].name} ${t('v_4c9448')} ${pair[1].name}`}
	tabindex="0"
>
	<table class="legs-table">
		<thead>
			<tr>
				<th scope="col">{t('team_col_leg')}</th>
				<th scope="col">{pair[0].name}<span class="sr-only"> ({t('fencer_464e1e')})</span></th>
				<th scope="col" class="num">{t('team_col_target')}</th>
				<th scope="col" class="num">{pair[0].name}</th>
				<th scope="col" class="num">{pair[1].name}</th>
				<th scope="col" class="num">{t('team_col_delta')}</th>
				<th scope="col">{pair[1].name}<span class="sr-only"> ({t('fencer_464e1e')})</span></th>
				<th scope="col">{t('team_col_end')}</th>
				<th scope="col" class="print-only print-col">{t('schedule_time_label')}</th>
				<th scope="col" class="print-only print-col">{t('slip_cards_label')}</th>
			</tr>
		</thead>
		<tbody>
			{#each LEGS.slice(0, spec.legs) as legNum (legNum)}
				{@const [slotA, slotB] = legSlots(meta.slots123, legNum, spec)}
				{@const target = legNum * spec.step}
				{@const rec = legMap.get(legNum)}
				{@const prev = previousCumulative(legNum)}
				{@const active = legFencers(meta, rawLineups, legNum, spec)}
				{@const delta = rec
					? ([rec.cumulative[0] - prev[0], rec.cumulative[1] - prev[1]] as const)
					: null}
				{@const rowErrors = errorsByLeg.get(legNum) ?? []}
				<tr class:recorded={!!rec} class:has-error={rowErrors.length > 0}>
					<th scope="row" class="leg-id">
						<strong>{legNum}</strong>
						<small>{slotA}–{slotB}</small>
					</th>
					<td>
						<div class="fencer-row">
							<span class="fencer-cell">
								{labelForMember(active.members[0], active.slots[0])}
								{#if active.isReserve[0]}<span class="res-tag">{t('team_reserve_short')}</span>{/if}
							</span>
							{#if !complete && !rec && rawLineups[0]?.reserve && canSub(0, legNum, slotToStarterIndex(active.slots[0]))}
								<button
									type="button"
									class="sub-btn"
									aria-label="{t(meta.sub0 ? 'team_return' : 'team_sub_button')}: {pair[0]
										.name}, {t('team_col_leg')} {legNum}"
									onclick={() => onsub(0, legNum, slotToStarterIndex(active.slots[0]))}
								>
									{t(meta.sub0 ? 'team_return' : 'team_sub_button')}
								</button>
							{/if}
						</div>
					</td>
					<td class="num target">{target}</td>
					<td class="num">
						<input
							type="number"
							min="0"
							max={target + 1}
							inputmode="numeric"
							aria-invalid={rowErrors.length > 0 ? 'true' : undefined}
							aria-describedby={rowErrors.length > 0 ? `leg-errors-${legNum}` : undefined}
							aria-label="{t('team_col_leg')} {legNum} {pair[0].name}"
							value={rec?.cumulative[0] ?? ''}
							onchange={(e) =>
								onupdateleg(legNum, e.currentTarget.value, String(rec?.cumulative[1] ?? prev[1]))}
						/>
						<span class="score-written print-only">{rec?.cumulative[0] ?? ''}</span>
					</td>
					<td class="num">
						<input
							type="number"
							min="0"
							max={target + 1}
							inputmode="numeric"
							aria-invalid={rowErrors.length > 0 ? 'true' : undefined}
							aria-describedby={rowErrors.length > 0 ? `leg-errors-${legNum}` : undefined}
							aria-label="{t('team_col_leg')} {legNum} {pair[1].name}"
							value={rec?.cumulative[1] ?? ''}
							onchange={(e) =>
								onupdateleg(legNum, String(rec?.cumulative[0] ?? prev[0]), e.currentTarget.value)}
						/>
						<span class="score-written print-only">{rec?.cumulative[1] ?? ''}</span>
					</td>
					<td class="num delta">
						{#if delta}{signed(delta[0])} / {signed(delta[1])}{:else}–{/if}
					</td>
					<td>
						<div class="fencer-row">
							<span class="fencer-cell">
								{labelForMember(active.members[1], active.slots[1])}
								{#if active.isReserve[1]}<span class="res-tag">{t('team_reserve_short')}</span>{/if}
							</span>
							{#if !complete && !rec && rawLineups[1]?.reserve && canSub(1, legNum, slotToStarterIndex(active.slots[1]))}
								<button
									type="button"
									class="sub-btn"
									aria-label="{t(meta.sub1 ? 'team_return' : 'team_sub_button')}: {pair[1]
										.name}, {t('team_col_leg')} {legNum}"
									onclick={() => onsub(1, legNum, slotToStarterIndex(active.slots[1]))}
								>
									{t(meta.sub1 ? 'team_return' : 'team_sub_button')}
								</button>
							{/if}
						</div>
					</td>
					<td>
						{#if rec}
							<select
								aria-label="{t('team_col_leg')} {legNum} {t('team_col_end')}"
								value={rec.endedBy}
								onchange={(e) =>
									onupdateleg(legNum, String(rec.cumulative[0]), String(rec.cumulative[1]), {
										endedBy: e.currentTarget.value as RelayLegRecord['endedBy']
									})}
							>
								<option value="target">{t('team_end_target')}</option>
								<option value="time">{t('team_end_time')}</option>
								{#if legNum === spec.legs}
									<option value="overtime_hit">{t('team_end_ot_hit')}</option>
									<option value="overtime_priority">{t('team_end_overtime')}</option>
								{/if}
								<option value="p_black">{t('team_end_pblack')}</option>
							</select>
							<span class="end-written print-only">
								{rec.endedBy === 'target'
									? t('team_end_target')
									: rec.endedBy === 'time'
										? t('team_end_time')
										: rec.endedBy === 'overtime_hit'
											? t('team_end_ot_hit')
											: rec.endedBy === 'overtime_priority'
												? t('team_end_overtime')
												: t('team_end_pblack')}
							</span>
							{#if legNum === spec.legs && rec.endedBy !== 'p_black' && (rec.endedBy === 'overtime_priority' || rec.endedBy === 'overtime_hit' || rec.cumulative[0] === rec.cumulative[1])}
								<div class="ot-pick no-print" role="group" aria-label={t('team_ot_winner')}>
									<span>{t('team_ot_winner')}</span>
									{#each [0, 1] as const as winSide (winSide)}
										<button
											type="button"
											class="button quiet"
											class:selected={rec.priority === winSide}
											aria-pressed={rec.priority === winSide}
											onclick={() =>
												onupdateleg(legNum, String(rec.cumulative[0]), String(rec.cumulative[1]), {
													endedBy:
														rec.cumulative[0] === rec.cumulative[1]
															? 'overtime_priority'
															: 'overtime_hit',
													priority: winSide
												})}
										>
											{pair[winSide].name}
										</button>
									{/each}
								</div>
							{/if}
						{/if}
					</td>
					<td class="print-only print-col"><span class="write-box time-box"></span></td>
					<td class="print-only print-col"><span class="write-box cards-box"></span></td>
				</tr>
				{#if rowErrors.length}
					<tr class="leg-error-row no-print">
						<td colspan="8" id="leg-errors-{legNum}">
							<div class="leg-error-text">{rowErrors.join(' · ')}</div>
						</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</div>

<style>
	/* Anchor screen-reader column labels inside the scrolling table. */
	.legs-wrap {
		position: relative;
		container-type: inline-size;
	}

	.legs-table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	.legs-table th,
	.legs-table td {
		padding: 0.28rem 0.45rem;
		border-bottom: 1px solid var(--rule);
		text-align: left;
		vertical-align: middle;
	}
	.legs-table th.num,
	.legs-table td.num {
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.legs-table th.num {
		min-width: 5.5rem;
		max-width: 11.5rem;
		white-space: normal;
		overflow-wrap: break-word;
		hyphens: none;
		line-height: 1.2;
	}
	.legs-table input[type='number'] {
		width: 4rem;
		height: 2rem;
		min-height: 2rem;
		padding-block: 0;
		margin-inline: auto;
		text-align: center;
	}
	.legs-table select {
		width: 100%;
		min-width: 9rem;
		height: 2rem;
		min-height: 2rem;
		padding-block: 0;
	}
	.leg-id {
		white-space: nowrap;
	}
	.leg-id small {
		margin-left: 0.35rem;
		color: var(--ink-soft);
	}
	.target {
		font-weight: 700;
		color: var(--ink-soft);
	}
	.delta {
		color: var(--ink-soft);
		white-space: nowrap;
	}
	.fencer-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
	}
	.fencer-cell {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}
	.res-tag {
		display: inline-flex;
		align-items: center;
		padding: 0.05rem 0.3rem;
		border-radius: var(--radius-xs);
		background: var(--accent-soft);
		color: var(--accent);
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1.2;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.sub-btn {
		flex-shrink: 0;
		min-height: 2rem;
		padding: 0.15rem 0.55rem;
		font-size: var(--text-sm);
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		cursor: pointer;
		white-space: nowrap;
	}
	.ot-pick {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
		margin-top: 0.35rem;
	}
	.ot-pick .selected {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--card);
		font-weight: 700;
	}
	tr.recorded {
		background: color-mix(in srgb, var(--accent-soft) 35%, transparent);
	}
	tr.has-error {
		background: color-mix(in srgb, var(--bad) 10%, transparent);
	}
	tr.has-error th,
	tr.has-error td {
		border-bottom: 0;
	}
	tr.has-error input[aria-invalid='true'] {
		border-color: var(--bad);
	}
	tr.leg-error-row td {
		padding-top: 0.15rem;
		padding-bottom: 0.45rem;
		color: var(--bad);
		font-size: var(--text-xs);
		font-weight: 600;
		background: color-mix(in srgb, var(--bad) 10%, transparent);
	}
	.leg-error-text {
		position: sticky;
		left: 0;
		max-width: calc(100cqi - 1rem);
		white-space: normal;
	}
	@media print {
		.legs-table th,
		.legs-table td {
			padding: 0.3rem 0.35rem;
			font-size: 8.2pt;
		}
		.legs-table th.num {
			width: auto;
			max-width: 7.5rem;
			overflow: visible;
			text-overflow: clip;
			white-space: normal;
			overflow-wrap: break-word;
			hyphens: none;
			font-size: 7.2pt;
			line-height: 1.18;
		}
		.print-col {
			display: table-cell !important;
			text-align: center;
			white-space: nowrap;
		}
		.write-box {
			display: inline-block;
			height: 1.35rem;
			border: 0.75pt solid #000;
			vertical-align: middle;
		}
		.time-box {
			width: 2.8rem;
		}
		.cards-box {
			width: 3.4rem;
		}
		.sub-btn,
		input,
		select {
			display: none;
		}
		.score-written {
			display: inline-grid;
			place-items: center;
			min-width: 2.3rem;
			min-height: 1.35rem;
			border: 0.75pt solid #000;
			font-weight: 700;
			font-variant-numeric: tabular-nums;
		}
		.end-written {
			display: inline;
			font-size: 8pt;
		}
		tr.recorded,
		tr.has-error {
			background: none;
		}
	}
</style>
