<script lang="ts">
	// Referee phone scorer for a best-of-9 team match: nine separate bouts to 5 hits, picked in any
	// order. The match score is bouts won.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { State } from '@fency/rules/kept';
	import { BOUTS, createBestOfNineBoutController } from './best-of-nine-bout.svelte.ts';

	let {
		eventId,
		matchId,
		stageHits,
		title,
		sides,
		epee,
		saved = null,
		log,
		onwrites,
		onresult,
		onclose
	}: {
		eventId: string;
		matchId: string;
		stageHits: number;
		title: string;
		/** Side 0 (top/right in pool) and Side 1 (bottom/left in pool) matching the team match keys. */
		sides: [{ id: string; name: string }, { id: string; name: string }];
		epee: boolean;
		/** The match result already sent to the desk, if any. */
		saved?: [number, number] | null;
		log: State;
		onwrites: (writes: [string, unknown][]) => unknown;
		onresult: (victories: [number, number], winner: 0 | 1) => void;
		onclose: () => void;
	} = $props();

	const ctrl = createBestOfNineBoutController({
		eventId: () => eventId,
		matchId: () => matchId,
		stageHits: () => stageHits,
		sides: () => sides,
		log: () => log,
		onwrites: (writes) => onwrites(writes),
		onresult: (victories, winner) => onresult(victories, winner)
	});

	const wins = $derived(ctrl.evaluation.victories);
	const complete = $derived(ctrl.evaluation.status === 'complete');
	const level = $derived(ctrl.score[0] === ctrl.score[1]);
	const keptNow = $derived(ctrl.current === null ? undefined : ctrl.kept.get(ctrl.current));
	// Two phones can each save their last bout offline, so neither saw the match end.
	const unsent = $derived(complete && (saved?.[0] !== wins[0] || saved?.[1] !== wins[1]));
</script>

<section dir="ltr" class="nine-bout">
	<header class="head">
		<div>
			<p class="eyebrow">{title}</p>
			<h1 class="match-score">
				<span>{sides[0].name}</span>
				<strong>{wins[0]}–{wins[1]}</strong>
				<span>{sides[1].name}</span>
			</h1>
			<p class="hint">{t('team_bout_wins')}</p>
		</div>
		<button type="button" class="link-button" onclick={onclose}>{t('back_to_your_98a517')}</button>
	</header>

	<div class="bout-strip" role="group" aria-label={t('team_bout_pick')}>
		{#each BOUTS as bout (bout)}
			{@const kept = ctrl.kept.get(bout)}
			<button
				type="button"
				class:done={!!kept}
				class:now={bout === ctrl.current}
				aria-pressed={bout === ctrl.current}
				aria-label={[
					`${t('team_col_bout')} ${bout}`,
					kept && `${sides[0].name} ${kept.hits[0]}–${kept.hits[1]} ${sides[1].name}`
				]
					.filter(Boolean)
					.join(': ')}
				disabled={complete && !kept}
				onclick={() => ctrl.pick(bout)}
			>
				<b>{bout}</b>
				<small>{kept ? `${kept.hits[0]}–${kept.hits[1]}` : '·'}</small>
			</button>
		{/each}
	</div>

	{#if ctrl.pendingPick !== null && ctrl.current !== null}
		<p class="banner" role="status">
			{t('team_bout_discard', { value1: ctrl.current, value2: ctrl.pendingPick })}
		</p>
	{/if}
	{#if ctrl.evaluation.errors.length}
		<p class="error" role="alert">{ctrl.evaluation.errors.join(' · ')}</p>
	{/if}

	{#if complete && ctrl.evaluation.winner !== null && (ctrl.current === null || unsent)}
		{@const winner = ctrl.evaluation.winner}
		<div class="panel done-card">
			<p role="status">
				<strong>
					{t('team_match_complete_banner', {
						value1: sides[winner].name,
						value2: wins[0],
						value3: wins[1]
					})}
				</strong>
			</p>
			{#if unsent}
				<button type="button" class="button" onclick={() => onresult(wins, winner)}>
					{t('team_save_match_result')}
				</button>
			{:else}
				<button type="button" class="button" onclick={onclose}>{t('derive_close')}</button>
			{/if}
		</div>
	{/if}

	{#if ctrl.current !== null && ctrl.slots && !(complete && !keptNow)}
		<h2 class="bout-title">
			{t('team_bout_progress', { value1: ctrl.current, value2: ctrl.target })}
			<small>({ctrl.slots[0]}–{ctrl.slots[1]})</small>
		</h2>
		{#if keptNow}
			<p class="banner" role="status">
				{t('team_bout_saved', { value1: keptNow.hits[0], value2: keptNow.hits[1] })}
			</p>
		{/if}

		<div class="clock-bar">
			<button
				type="button"
				class="clock-btn"
				class:running={ctrl.clock.running}
				onclick={ctrl.clock.toggle}
			>
				<strong aria-hidden="true">{ctrl.clock.formatted}</strong>
				<span>{ctrl.clock.running ? t('halt_0fd998') : t('allez_a1e624')}</span>
			</button>
			<button type="button" class="button quiet" disabled={!ctrl.canUndo} onclick={ctrl.undoTap}>
				{t('undo_a8283a')}
			</button>
		</div>

		{#if ctrl.overtime}
			<p class="banner" role="status">
				{t('team_ot_priority_banner', { value1: sides[ctrl.prioritySide].name })}
			</p>
		{/if}
		{#if ctrl.reopens}
			<p class="error" role="alert">{t('team_bout_reopens')}</p>
		{/if}

		<p class="sr-only" role="status" aria-live="polite" aria-atomic="true">
			{ctrl.names[0]}
			{ctrl.score[0]} – {ctrl.score[1]}
			{ctrl.names[1]}
		</p>

		<div class="tap-grid">
			{#each [0, 1] as const as side (side)}
				<button
					type="button"
					class="score-pad"
					disabled={!ctrl.canScore}
					onclick={() => ctrl.recordTap({ side })}
				>
					<span class="pad-top">
						<span class="slot-chip">{ctrl.slots[side]}</span>
						<span class="team-name">{sides[side].name}</span>
					</span>
					<span class="fencer-name">{ctrl.names[side]}</span>
					<strong class="big-score">{ctrl.score[side]}</strong>
				</button>
			{/each}
		</div>

		{#if epee}
			<button
				type="button"
				class="button quiet wide"
				disabled={!ctrl.canDouble}
				onclick={() => ctrl.recordTap({ both: true })}
			>
				{t('team_double_hit')}
			</button>
		{/if}

		<footer class="actions">
			{#if level && !ctrl.overtime}
				<button type="button" class="button quiet" onclick={ctrl.startOvertime}>
					{t('team_start_overtime')}
				</button>
			{:else if level}
				<button type="button" class="button" onclick={ctrl.commit}>
					{t('team_end_ot_priority', { value1: sides[ctrl.prioritySide].name })}
				</button>
			{:else}
				<button
					type="button"
					class="button"
					class:quiet={!ctrl.atTarget && !ctrl.overtime}
					onclick={ctrl.commit}
				>
					{ctrl.atTarget || ctrl.overtime ? t('team_save_bout') : t('team_save_bout_time')}
				</button>
			{/if}
		</footer>

		{#if ctrl.maySub(0) || ctrl.maySub(1)}
			<div class="sub-tray">
				{#each [0, 1] as const as side (side)}
					{#if ctrl.maySub(side)}
						<button
							type="button"
							class="sub-link"
							class:confirming={ctrl.pendingSub === side}
							onclick={() => ctrl.doSub(side)}
						>
							{#if ctrl.returning(side)}{t(
									ctrl.pendingSub === side ? 'team_return_confirm' : 'team_return'
								)} · {sides[side].name}{:else}{t(
									ctrl.pendingSub === side ? 'team_sub_confirm_named' : 'team_sub_reserve_named',
									{
										value1: ctrl.reserveNames[side] || t('team_reserve_short')
									}
								)}{/if}
						</button>
					{/if}
				{/each}
			</div>
		{/if}
	{/if}
</section>

<style>
	.nine-bout {
		display: grid;
		gap: var(--space-2);
	}
	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.head > div {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.head > button {
		flex-shrink: 0;
		white-space: nowrap;
	}
	.match-score {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.5rem;
		margin: 0.15rem 0 0;
		font-size: 1.15rem;
		overflow-wrap: anywhere;
	}
	.match-score strong {
		font-size: 1.5rem;
		font-variant-numeric: tabular-nums;
	}
	.head .hint {
		margin: 0;
	}
	.bout-title {
		margin: 0;
		font-size: 1.05rem;
	}
	.bout-strip {
		display: grid;
		grid-template-columns: repeat(9, minmax(0, 1fr));
		gap: 0.25rem;
	}
	.bout-strip button {
		display: grid;
		justify-items: center;
		align-content: center;
		min-height: var(--target);
		padding: 0.2rem 0;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		line-height: 1.2;
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}
	.bout-strip small {
		font-size: 0.72rem;
	}
	.bout-strip .done {
		background: var(--mint-soft);
		color: var(--good);
	}
	.bout-strip .now {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--card);
	}
	.bout-strip button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.banner {
		margin: 0;
		padding: var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--sun-soft);
		color: var(--sun-ink);
		font-weight: 600;
		text-align: center;
	}
	.clock-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: stretch;
		gap: var(--space-2);
	}
	.clock-bar > .button {
		min-height: 3.1rem;
	}
	.clock-btn {
		flex: 1 1 auto;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-height: 3.1rem;
		padding: 0.45rem 0.9rem;
		border: 2px solid var(--control-border);
		border-radius: var(--radius);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		cursor: pointer;
	}
	.clock-btn.running {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.clock-btn strong {
		font-size: 1.5rem;
		line-height: 1;
		font-variant-numeric: tabular-nums;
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
	.wide,
	.sub-link {
		width: 100%;
	}
	.actions,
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
