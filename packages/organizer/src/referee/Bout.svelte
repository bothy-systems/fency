<script lang="ts">
	// One bout as its referee runs it, filling their phone: a panel a fencer, as they stand on the
	// piste, a tap for each hit, adjustable clock, 1:00 priority overtime, DE periods & break,
	// passivity timer, cards, wake lock & buzzer, and result sent only when the bout is ended.
	import { untrack } from 'svelte';
	import { COLOURS, suggestedCard, type Card, type Regulations } from '@fency/rules/competition';
	import type { Weapon } from '@fency/rules/events';
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import BoutHeader from './BoutHeader.svelte';
	import BoutOverlays from './BoutOverlays.svelte';
	import BoutPrioritySheet from './BoutPrioritySheet.svelte';
	import ClockControl from './ClockControl.svelte';
	import SoundSettings from './SoundSettings.svelte';
	import PBlackMark from '../competition/PBlackMark.svelte';
	import {
		BOUT_BREAK_MS,
		BOUT_OVERTIME_MS,
		BOUT_PERIOD_MS,
		createBoutController,
		type BoutCardColour,
		type BoutFencer
	} from './bout-scorer.svelte.ts';
	import { acquireWakeLock, armAudio, haptic, playBuzzer, readSound } from './piste-feedback.ts';

	let {
		title,
		sides,
		target,
		epee,
		weapon,
		isDe = false,
		seeds,
		poolPCards = true,
		poolRanks,
		kept,
		cards,
		storage,
		onresult,
		boutId = '',
		cardGuide,
		groupNeeded = false,
		oncard,
		onback,
		onclose
	}: {
		/** What this bout's cards are kept under, to tell what an offence comes after. */
		boutId?: string;
		cardGuide?: Regulations['cardGuide'];
		/** Every card needs its offence group (FIE t.163). */
		groupNeeded?: boolean;
		title: string;
		/** The fencer on the referee's left, then the one on their right. */
		sides: [BoutFencer, BoutFencer];
		target: number;
		/** Both can be hit at once. */
		epee: boolean;
		/** Weapon for DE period & sabre break rules. */
		weapon?: Weapon;
		/** True for direct-elimination bouts (multi-period when target > 5). */
		isDe?: boolean;
		/** Initial competition seeds for DE, or the drawn seeds for a pool bout. */
		seeds: [number, number] | null;
		/** Pool bouts use distinct entry rankings ahead of drawn seeds. */
		poolPCards?: boolean;
		poolRanks?: [number | null, number | null];
		/** The result already sent, when this is a correction. */
		kept: { hits: [number, number]; winner: 0 | 1 } | null;
		/** The cards given in this bout so far. */
		cards: (Card & { id: string })[];
		/**
		 * Where on the phone this bout's taps are kept. Captured once on mount; callers must wrap
		 * `<Bout>` in `{#key ...}` when switching bouts.
		 */
		storage: string;
		onresult: (hits: [number, number], winner: 0 | 1) => void;
		oncard: (id: string, fencer: string, colour: BoutCardColour, offence?: Card['offence']) => void;
		onback: (card: string) => void;
		onclose: () => void;
	} = $props();

	let swapped = $state(false);
	let sound = $state(readSound());
	let soundOpen = $state(false);
	const order = $derived<[0 | 1, 0 | 1]>(swapped ? [1, 0] : [0, 1]);
	const resolvedWeapon = $derived<Weapon>(weapon ?? (epee ? 'epee' : 'foil'));

	$effect(() => acquireWakeLock());
	$effect(() => armAudio(() => sound));

	const ctrl = createBoutController({
		sides: () => sides,
		target: () => target,
		weapon: () => resolvedWeapon,
		isDe: () => isDe,
		seeds: () => seeds,
		poolRanks: () => poolRanks,
		kept: () => kept,
		cards: () => cards,
		storage: untrack(() => storage),
		t,
		onresult: (hits, winner) => onresult(hits, winner),
		oncard: (id, fencer, colour, offence) => oncard(id, fencer, colour, offence),
		onback: (card) => onback(card),
		onclose: () => onclose(),
		onTimeUp: (phase) => {
			playBuzzer(phase === 'break' ? 'warn' : 'end', sound);
			haptic(phase === 'break' ? 60 : [80, 40, 80]);
		},
		pCards: () => poolPCards,
		onPassivityUp: () => {
			playBuzzer('passivity', sound);
			haptic([80, 40, 80]);
		}
	});

	const hasOverlay = $derived(
		ctrl.excluded !== undefined ||
			(poolPCards && ctrl.stalling) ||
			ctrl.carding !== null ||
			ctrl.ending
	);

	const clockModeLabel = $derived(
		ctrl.overtime
			? t('ref_priority_minute')
			: ctrl.onBreak
				? ctrl.onSabreBreak && target >= 15
					? t('ref_sabre_break_banner')
					: t('ref_break_banner')
				: ctrl.totalPeriods > 1
					? t('ref_period_of', { value1: ctrl.period, value2: ctrl.totalPeriods })
					: ''
	);

	const defaultClockMs = $derived(
		ctrl.overtime ? BOUT_OVERTIME_MS : ctrl.onBreak ? BOUT_BREAK_MS : BOUT_PERIOD_MS
	);

	const showPriorityTrigger = $derived(
		ctrl.canStartOvertime && (ctrl.clock.remainingMs === 0 || ctrl.score[0] > 0)
	);

	function scoreTap(made: { hit: 0 | 1 } | { both: true }) {
		haptic(18);
		ctrl.tap(made);
	}
</script>

<section
	class="bout"
	aria-label={t('value1_against_value2_46ddcc', { value1: sides[0].name, value2: sides[1].name })}
>
	<BoutHeader
		{title}
		showTools={!hasOverlay && !ctrl.priorityOpen}
		sound={sound.on}
		{swapped}
		{onclose}
		onsound={() => (soundOpen = true)}
		onswap={() => (swapped = !swapped)}
	/>

	{#if hasOverlay}
		<BoutOverlays
			{sides}
			{target}
			{kept}
			excluded={ctrl.excluded}
			stalling={poolPCards && ctrl.stalling}
			stalled={ctrl.stalled}
			carding={ctrl.carding}
			ending={ctrl.ending}
			score={ctrl.score}
			typed={ctrl.typed}
			final={ctrl.final}
			stale={ctrl.stale}
			problem={ctrl.problem}
			lost={ctrl.lost}
			priority={ctrl.priority}
			held={ctrl.held}
			cardDescription={ctrl.cardDescription}
			{groupNeeded}
			groups={cardGuide?.map((one) => one.offence)}
			suggest={(side, offence) => suggestedCard(cards, sides[side].id, boutId, offence, cardGuide)}
			{onclose}
			onundo={ctrl.undo}
			ongive={ctrl.give}
			oncancelstalling={() => (ctrl.stalling = false)}
			oncancelcarding={() => (ctrl.carding = null)}
			onreview={ctrl.review}
			onsend={ctrl.send}
			onbacktobout={() => (ctrl.ending = false)}
			onundopblack={() => (ctrl.undo(), (ctrl.ending = false))}
		/>
	{:else}
		{#if ctrl.totalPeriods > 1}
			<div class="period-bar">
				<div class="period-pills" role="group" aria-label={clockModeLabel}>
					{#each Array.from({ length: ctrl.totalPeriods }, (_, idx) => idx + 1) as p (p)}
						<button
							type="button"
							class="period-pill"
							class:now={p === ctrl.period && !ctrl.overtime}
							class:done={p < ctrl.period}
							aria-current={p === ctrl.period && !ctrl.overtime ? 'step' : undefined}
							onclick={() => ctrl.setPeriod(p)}
						>
							{t('ref_period_short', { value1: p })}
						</button>
					{/each}
				</div>
				<button
					type="button"
					class="chip-btn"
					class:accent-chip={ctrl.onBreak}
					onclick={() => (ctrl.onBreak ? ctrl.finishBreak() : ctrl.startBreak())}
				>
					{ctrl.onBreak ? t('ref_break_skip') : t('ref_break_one')}
				</button>
			</div>
		{/if}

		<ClockControl
			clock={ctrl.clock}
			prominent
			modeLabel={clockModeLabel}
			tone={ctrl.overtime ? 'warn' : ctrl.onBreak ? 'accent' : 'normal'}
			startLabel={ctrl.onBreak ? t('ref_clock_start') : undefined}
			stopLabel={ctrl.onBreak ? t('screen_pause') : undefined}
			oninteract={() => haptic(12)}
		/>

		{#if !ctrl.priorityOpen}
			{@const hasPassivity =
				poolPCards && ctrl.phase === 'regulation' && ctrl.stalled.to.length > 0}
			{@const hasReset = !ctrl.clock.running && ctrl.clock.remainingMs !== defaultClockMs}
			{@const hasRedraw = ctrl.overtime && ctrl.priority !== null}
			{#if hasPassivity || showPriorityTrigger || hasReset || hasRedraw}
				<div class="sub-clock">
					{#if hasPassivity}
						<div class="passivity">
							<span class="p-pill" class:due={!ctrl.passivity.remainingMs}>
								{t('ref_passivity_timer', { value1: ctrl.passivity.formatted })}
							</span>
							<button type="button" class="link-button" onclick={ctrl.resetPassivity}>
								{t('ref_passivity_reset')}
							</button>
						</div>
					{:else if hasRedraw && ctrl.priority !== null}
						<span class="prio-note">
							{t('ref_priority_winner_note', { value1: sides[ctrl.priority].name })}
						</span>
					{/if}
					<div class="sub-actions">
						{#if hasRedraw}
							<button type="button" class="link-button" onclick={() => (ctrl.priorityOpen = true)}>
								{t('ref_priority_redraw')}
							</button>
						{/if}
						{#if showPriorityTrigger}
							<button
								type="button"
								class="chip-btn warn-chip"
								onclick={() => (ctrl.priorityOpen = true)}
							>
								{t('ref_priority_draw_btn')}
							</button>
						{/if}
						{#if hasReset}
							<button
								type="button"
								class="link-button"
								onclick={() => ctrl.clock.reset(defaultClockMs)}
							>
								{defaultClockMs === BOUT_PERIOD_MS
									? t('back_to_300_895233')
									: t('ref_clock_reset_one')}
							</button>
						{/if}
					</div>
				</div>
			{/if}
		{/if}

		{#if ctrl.priorityOpen}
			<BoutPrioritySheet
				{sides}
				{order}
				tiedScore={ctrl.score[0]}
				ondraw={(side) => {
					haptic(25);
					ctrl.drawPriority(side);
				}}
				oncancel={() => (ctrl.priorityOpen = false)}
			/>
		{:else}
			<p class="sr-only" role="status" aria-live="polite" aria-atomic="true">
				{sides[0].name}
				{ctrl.score[0]} – {ctrl.score[1]}
				{sides[1].name}
			</p>
			<div dir="ltr" class="piste">
				{#each order as sideIndex, visualPos (sides[sideIndex].id)}
					{@const side = sides[sideIndex]}
					<div class="fencer" class:priority-side={ctrl.priority === sideIndex}>
						<div class="fencer-head">
							<h2>{side.name}</h2>
							{#if ctrl.pBlackAdvantage === sideIndex}<PBlackMark />{/if}
						</div>
						<small class="side-meta">
							{visualPos === 0 ? t('referee_on_your_left') : t('referee_on_your_right')}
						</small>
						<output
							class="score"
							aria-label={t('value1s_score_0a438c', { value1: side.name })}
							aria-live="off">{ctrl.score[sideIndex]}</output
						>
						<p class="held">
							{#if ctrl.priority === sideIndex}
								<span class="prio-badge">{t('ref_priority_label')}</span>
							{/if}
							{#each ['yellow', 'red', 'p-red'] as const as colour (colour)}
								{#if ctrl.held(sideIndex, colour)}
									<span class="penalty {colour}">
										{say(COLOURS[colour])}{ctrl.held(sideIndex, colour) > 1
											? ` ×${ctrl.held(sideIndex, colour)}`
											: ''}
									</span>
								{/if}
							{/each}
						</p>
						<button
							type="button"
							class="button hit"
							aria-label={t('hit_for_value1_fdb662', { value1: side.name })}
							disabled={ctrl.onBreak}
							onclick={() => scoreTap({ hit: sideIndex })}
						>
							<span class="hit-plus" aria-hidden="true">+1</span>
						</button>
						<button
							type="button"
							class="button quiet"
							aria-label={t('card_for_value1_a077fe', { value1: side.name })}
							onclick={() => (ctrl.carding = sideIndex)}
						>
							{t('card_be3702')}
						</button>
					</div>
				{/each}
			</div>
			<p class="tools">
				<button type="button" class="button quiet" disabled={!ctrl.taps.length} onclick={ctrl.undo}
					>{t('undo_a8283a')}</button
				>
				{#if epee}
					<button
						type="button"
						class="button quiet"
						disabled={!ctrl.canDouble}
						onclick={() => scoreTap({ both: true })}>{t('both_hit_eea3a3')}</button
					>
				{/if}
				{#if poolPCards && ctrl.stalled.says}
					<button
						type="button"
						class="button quiet"
						class:warn-action={!ctrl.passivity.remainingMs && ctrl.phase === 'regulation'}
						onclick={() => (ctrl.stalling = true)}>{t('no_fight_8b66e2')}</button
					>
				{/if}
				<button type="button" class="button quiet" onclick={ctrl.end}
					>{t('end_the_bout_1b0fb5')}</button
				>
			</p>
		{/if}
	{/if}
</section>

{#if soundOpen}
	<SoundSettings bind:sound onclose={() => (soundOpen = false)} />
{/if}

<style>
	.bout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.45rem;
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
	.chip-btn.warn-chip {
		border-color: var(--warn-border);
		background: var(--warn-soft);
		color: var(--warn-ink);
	}
	.chip-btn.accent-chip {
		border-color: var(--accent);
		background: var(--accent-soft);
		color: var(--accent);
	}
	.period-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
	}
	.period-pills {
		display: flex;
		gap: 0.3rem;
	}
	.period-pill {
		min-width: 2.2rem;
		padding: 0.18rem 0.5rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-xs);
		background: var(--paper);
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 700;
		cursor: pointer;
	}
	.period-pill.done {
		border-color: var(--good-border);
		background: var(--good-soft);
		color: var(--good);
	}
	.period-pill.now {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--card);
	}
	.sub-clock {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem var(--space-2);
		font-size: var(--text-xs);
	}
	.passivity,
	.sub-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
	}
	.sub-actions {
		margin-left: auto;
	}
	.prio-note {
		color: var(--warn-ink);
		font-weight: 600;
	}
	.p-pill {
		padding: 0.12rem 0.45rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-xs);
		background: var(--paper);
		color: var(--ink-soft);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.p-pill.due {
		border-color: var(--warn-border);
		background: var(--warn-soft);
		color: var(--warn-ink);
	}
	.piste {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-template-rows: auto auto auto auto 1fr auto;
		column-gap: var(--space-2);
	}
	.fencer {
		display: grid;
		grid-row: 1 / -1;
		grid-template-rows: subgrid;
		min-width: 0;
		row-gap: 0.3rem;
		padding: 0.65rem 0.55rem;
		text-align: center;
		background: var(--card);
		border: var(--border) solid var(--ink);
		border-radius: var(--radius);
	}
	.fencer.priority-side {
		border-color: var(--warn);
	}
	.fencer-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-height: 2.35rem;
	}
	.fencer h2 {
		margin: 0;
		font-size: var(--text-md, 1rem);
		line-height: 1.18;
		overflow-wrap: anywhere;
	}
	.side-meta {
		color: var(--ink-soft);
		font-size: var(--text-xs);
		line-height: 1.2;
	}
	.score {
		margin: 0;
		font: 700 3.4rem / 1 var(--font-display);
		font-variant-numeric: tabular-nums;
	}
	.held {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: 0.3rem;
		min-height: 1.65rem;
		margin: 0;
	}
	.prio-badge {
		padding: 0.12rem 0.45rem;
		border: 1px solid var(--warn-border);
		border-radius: var(--radius-xs);
		background: var(--warn-soft);
		color: var(--warn-ink);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.03em;
		text-transform: uppercase;
	}
	/* Compact enough to leave room for the enlarged Allez/Halt button without scrolling. */
	.hit {
		min-height: clamp(3.25rem, 10.5dvh, 4.9rem);
		padding: 0.45rem;
	}
	.hit-plus {
		font: 700 1.7rem / 1 var(--font-display);
		font-variant-numeric: tabular-nums;
	}
	.tools {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.2rem), 1fr));
		align-items: stretch;
		gap: 0.45rem;
		margin: 0;
	}
	.tools .button {
		padding: 0.5em 0.7em;
		line-height: 1.2;
	}
	.warn-action {
		border-color: var(--warn-border);
		background: var(--warn-soft);
		color: var(--warn-ink);
	}
</style>
