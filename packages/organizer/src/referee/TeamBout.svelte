<script lang="ts">
	// Referee phone 9-leg FIE 45-touch team relay scorer.
	// Runs 3-minute legs with adjustable countdown clock, debounced tap scoring, reserve
	// substitution (no-return rule I8), 2026-27 P-cards, priority OT, wake lock & buzzer,
	// and atomic CRDT leg + match score writes.
	import type { State } from '@fency/rules/kept';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import ClockControl from './ClockControl.svelte';
	import SoundSettings from './SoundSettings.svelte';
	import { acquireWakeLock, armAudio, haptic, playBuzzer, readSound } from './piste-feedback.ts';
	import { createTeamBoutController, TEAM_LEGS } from './team-bout.svelte.ts';

	let {
		eventId,
		matchId,
		title,
		sides,
		epee,
		log,
		onwrites,
		onresult,
		onclose
	}: {
		eventId: string;
		matchId: string;
		title: string;
		/** Side 0 (top/right in pool) and Side 1 (bottom/left in pool) matching the team match keys. */
		sides: [{ id: string; name: string }, { id: string; name: string }];
		epee: boolean;
		log: State;
		onwrites: (writes: [string, unknown][]) => unknown;
		onresult: (hits: [number, number], winner: 0 | 1) => void;
		onclose: () => void;
	} = $props();

	let sound = $state(readSound());
	let soundOpen = $state(false);
	$effect(() => acquireWakeLock());
	$effect(() => armAudio(() => sound));

	const ctrl = createTeamBoutController({
		eventId: () => eventId,
		matchId: () => matchId,
		sides: () => sides,
		log: () => log,
		onwrites: (writes) => onwrites(writes),
		onresult: (hits, winner) => onresult(hits, winner),
		reserveShortLabel: () => t('team_reserve_short'),
		subInvalidLabel: () => t('team_sub_invalid'),
		onTimeUp: () => {
			playBuzzer('end', sound);
			haptic([80, 40, 80]);
		}
	});
</script>

<section dir="ltr" class="team-bout">
	<header class="tb-head">
		<div>
			<p class="eyebrow">{title}</p>
			<h1 class="tb-title">
				{t('team_leg_progress', {
					value1: ctrl.currentLeg,
					value2: ctrl.target,
					value3: ctrl.legs
				})}
				<small>({ctrl.active.slots[0]}–{ctrl.active.slots[1]})</small>
			</h1>
		</div>
		<div class="tb-actions">
			<button
				type="button"
				class="chip-btn"
				aria-haspopup="dialog"
				onclick={() => (soundOpen = true)}
			>
				{sound.on ? t('ref_sound_on') : t('ref_sound_off')}
			</button>
			<button type="button" class="link-button" onclick={onclose}>{t('back_to_your_98a517')}</button
			>
		</div>
	</header>

	<ol class="leg-strip" style:--legs={ctrl.legs} aria-label={t('team_col_leg')}>
		{#each TEAM_LEGS.slice(0, ctrl.legs) as leg (leg)}
			{@const isDone = leg <= ctrl.completedLegs}
			{@const isCurrent = leg === ctrl.currentLeg && ctrl.evaluation.status !== 'complete'}
			<li class:done={isDone} class:now={isCurrent} aria-current={isCurrent ? 'step' : undefined}>
				{leg}{#if isDone}<span class="sr-only">
						({t('a11y_leg_completed')})</span
					>{:else if isCurrent}<span class="sr-only"> ({t('a11y_leg_current')})</span>{/if}
			</li>
		{/each}
	</ol>

	{#if ctrl.completedLegs > 0 && ctrl.evaluation.status !== 'complete'}
		<p class="prev-leg">
			{t('team_leg_prev_score', {
				value1: ctrl.completedLegs,
				value2: ctrl.baseScore[0],
				value3: ctrl.baseScore[1]
			})}
		</p>
	{/if}

	{#if ctrl.evaluation.status === 'complete' && ctrl.evaluation.winner !== null}
		<div class="panel done-card">
			<p role="status">
				<strong>
					{t('team_match_complete_banner', {
						value1: sides[ctrl.evaluation.winner].name,
						value2: ctrl.evaluation.score[0],
						value3: ctrl.evaluation.score[1]
					})}
				</strong>
			</p>
			<button type="button" class="button" onclick={onclose}>{t('derive_close')}</button>
		</div>
	{:else}
		<ClockControl
			clock={ctrl.clock}
			modeLabel={ctrl.overtime ? t('ref_priority_minute') : ''}
			tone={ctrl.overtime ? 'warn' : 'normal'}
			oninteract={() => haptic(12)}
		/>

		<div class="clock-tools">
			<button type="button" class="button quiet" disabled={!ctrl.canUndo} onclick={ctrl.undoTap}>
				{t('undo_a8283a')}
			</button>
			<button
				type="button"
				class="button quiet"
				disabled={!ctrl.canPCard}
				onclick={ctrl.applyPCard}
			>
				{ctrl.pCardsSoFar === 0 ? t('team_pcard_red') : t('team_pcard_black')}
			</button>
		</div>

		{#if ctrl.overtime}
			<p class="ot-banner" role="status">
				{t('team_ot_priority_banner', { value1: sides[ctrl.prioritySide].name })}
			</p>
		{/if}

		{#if ctrl.needsAdvantage}
			<p class="error" role="alert">{t('team_pblack_advantage')} · {t('ux_review')}</p>
		{/if}
		{#if ctrl.subAlert}
			<p class="error" role="alert">{ctrl.subAlert}</p>
		{/if}

		<p class="sr-only" role="status" aria-live="polite" aria-atomic="true">
			{sides[0].name}
			{ctrl.score[0]} – {ctrl.score[1]}
			{sides[1].name}
		</p>

		<div class="tap-grid">
			{#each [0, 1] as const as side (side)}
				<button
					type="button"
					class="score-pad"
					disabled={!ctrl.canScore}
					onclick={() => {
						haptic(18);
						ctrl.recordTap({ side });
					}}
				>
					<span class="pad-top">
						<span class="slot-chip">{ctrl.active.slots[side]}</span>
						<span class="team-name">{sides[side].name}</span>
					</span>
					<span class="fencer-name">{ctrl.activeNames[side]}</span>
					<strong class="big-score">{ctrl.score[side]}</strong>
				</button>
			{/each}
		</div>

		{#if epee}
			<button
				type="button"
				class="button quiet double-btn"
				disabled={!ctrl.canDouble}
				onclick={() => {
					haptic(18);
					ctrl.recordTap({ both: true });
				}}
			>
				{t('team_double_hit')}
			</button>
		{/if}

		<footer class="leg-actions">
			{#if ctrl.currentLeg === ctrl.legs && ctrl.score[0] === ctrl.score[1] && !ctrl.overtime}
				<button type="button" class="button" onclick={ctrl.startOvertime}>
					{t('team_start_overtime')}
				</button>
			{:else if ctrl.overtime && ctrl.score[0] === ctrl.score[1]}
				<button type="button" class="button" onclick={() => ctrl.commitLeg('overtime_priority')}>
					{t('team_end_ot_priority', { value1: sides[ctrl.prioritySide].name })}
				</button>
			{:else if ctrl.overtime && ctrl.score[0] !== ctrl.score[1]}
				<button type="button" class="button" onclick={() => ctrl.commitLeg('overtime_hit')}>
					{t('team_finish_match')}
				</button>
			{:else if ctrl.atTarget && !(ctrl.currentLeg === ctrl.legs && ctrl.score[0] === ctrl.score[1])}
				<button type="button" class="button" onclick={() => ctrl.commitLeg('target')}>
					{ctrl.currentLeg === ctrl.legs ? t('team_finish_match') : t('team_next_leg')}
				</button>
			{:else}
				<button
					type="button"
					class="button quiet"
					disabled={ctrl.currentLeg === ctrl.legs && ctrl.score[0] === ctrl.score[1]}
					onclick={() => ctrl.commitLeg('time')}
				>
					{ctrl.currentLeg === ctrl.legs ? t('team_finish_on_time') : t('team_end_leg_time')}
				</button>
			{/if}
		</footer>

		{#if ctrl.maySub(0) || ctrl.maySub(1)}
			<div class="sub-tray">
				{#each [0, 1] as const as side (side)}
					{#if ctrl.maySub(side)}
						{@const returning = side === 0 ? ctrl.meta.sub0 : ctrl.meta.sub1}
						<button
							type="button"
							class="sub-link"
							class:confirming={ctrl.pendingSub === side}
							onclick={() => ctrl.doSub(side)}
						>
							{#if returning}
								{t(ctrl.pendingSub === side ? 'team_return_confirm' : 'team_return')} · {sides[side]
									.name}
							{:else}
								{ctrl.pendingSub === side
									? t('team_sub_confirm_named', { value1: ctrl.reserveNames[side] })
									: t('team_sub_reserve_named', { value1: ctrl.reserveNames[side] })}
							{/if}
						</button>
					{/if}
				{/each}
			</div>
		{/if}
	{/if}
</section>

{#if soundOpen}
	<SoundSettings bind:sound onclose={() => (soundOpen = false)} />
{/if}

<style>
	.team-bout {
		display: grid;
		gap: var(--space-2);
	}
	.tb-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.tb-head > div:first-child {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.tb-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-shrink: 0;
	}
	.chip-btn {
		padding: 0.2rem 0.55rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 600;
		cursor: pointer;
		white-space: nowrap;
	}
	.chip-btn:hover {
		background: var(--hover);
	}
	.tb-head .tb-title {
		margin: 0.15rem 0 0;
		font-size: 1.15rem;
	}
	.leg-strip {
		display: grid;
		grid-template-columns: repeat(var(--legs), 1fr);
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.leg-strip li {
		padding: 0.2rem 0;
		border-radius: var(--radius-xs);
		background: var(--paper);
		border: 1px solid var(--rule);
		text-align: center;
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--ink-soft);
		font-variant-numeric: tabular-nums;
	}
	.leg-strip li.done {
		background: var(--mint-soft);
		border-color: var(--mint-soft);
		color: var(--good);
	}
	.leg-strip li.now {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--card);
	}
	.prev-leg {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.clock-tools {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-1);
	}
	.clock-tools button {
		min-height: 2.8rem;
	}
	.ot-banner {
		margin: 0;
		padding: var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--sun-soft);
		color: var(--sun-ink);
		font-weight: 600;
		text-align: center;
	}
	.tap-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
	}
	.score-pad {
		display: grid;
		justify-items: center;
		align-content: center;
		min-width: 0;
		gap: 0.3rem;
		min-height: 11.5rem;
		padding: var(--space-3) var(--space-2);
		border: 2px solid var(--control-border);
		border-radius: var(--radius);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		cursor: pointer;
	}
	.score-pad:active:not(:disabled) {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	.pad-top {
		display: inline-flex;
		align-items: center;
		max-width: 100%;
		gap: 0.35rem;
	}
	.slot-chip {
		display: inline-grid;
		place-items: center;
		flex-shrink: 0;
		width: 1.35rem;
		height: 1.35rem;
		border-radius: 999px;
		background: var(--paper);
		border: 1px solid var(--control-border);
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--ink-soft);
	}
	.team-name,
	.fencer-name {
		min-width: 0;
		max-width: 100%;
		text-align: center;
		overflow-wrap: anywhere;
	}
	.team-name {
		font-weight: 700;
	}
	.fencer-name {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.big-score {
		font-size: 3.4rem;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.double-btn,
	.sub-link {
		width: 100%;
	}
	.leg-actions,
	.sub-tray,
	.done-card {
		display: grid;
	}
	.sub-tray {
		gap: var(--space-1);
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.sub-link {
		min-height: var(--target);
		padding: 0.45rem 0.65rem;
		border: 1px dashed var(--control-border);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
		cursor: pointer;
		text-align: center;
	}
	.sub-link.confirming {
		border: 1px solid var(--sun-border);
		background: var(--sun-soft);
		color: var(--sun-ink);
		font-weight: 700;
	}
	.done-card {
		gap: var(--space-2);
		padding: var(--space-3);
	}
</style>
