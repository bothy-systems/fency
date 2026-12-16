<script lang="ts">
	// One bout as its referee runs it, filling their phone: a panel a fencer, as they stand on the
	// piste, a tap for each hit, a card when one's due, and the result sent only when the bout is
	// ended. What's been tapped is kept on the phone, so a reload mid-bout loses nothing.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import { untrack } from 'svelte';
	import { COLOURS, type Card } from '@fency/rules/competition';
	import {
		BOUT_PERIOD_MS,
		createBoutController,
		type BoutCardColour,
		type BoutFencer
	} from './bout-scorer.svelte.ts';

	let {
		title,
		sides,
		target,
		epee,
		seeds,
		poolPCards = true,
		poolRanks,
		kept,
		cards,
		storage,
		onresult,
		oncard,
		onback,
		onclose
	}: {
		title: string;
		/** The fencer on the referee's left, then the one on their right. */
		sides: [BoutFencer, BoutFencer];
		target: number;
		/** Both can be hit at once. */
		epee: boolean;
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
		oncard: (id: string, fencer: string, colour: BoutCardColour) => void;
		onback: (card: string) => void;
		onclose: () => void;
	} = $props();

	const ctrl = createBoutController({
		sides: () => sides,
		target: () => target,
		seeds: () => seeds,
		poolRanks: () => poolRanks,
		kept: () => kept,
		cards: () => cards,
		storage: untrack(() => storage),
		t,
		onresult: (hits, winner) => onresult(hits, winner),
		oncard: (id, fencer, colour) => oncard(id, fencer, colour),
		onback: (card) => onback(card),
		onclose: () => onclose()
	});
</script>

<section
	class="bout"
	aria-label={t('value1_against_value2_46ddcc', { value1: sides[0].name, value2: sides[1].name })}
>
	<div class="top">
		<button class="link-button" onclick={onclose}>{t('back_to_your_98a517')}</button>
		<h1 class="bout-title">{title}</h1>
	</div>

	{#if ctrl.excluded !== undefined}
		<div class="card">
			<h2>{t('value1_has_a_51f0c1', { value1: sides[ctrl.excluded].name })}</h2>
			<p>{t('the_bout_is_9fbfa1', { value1: sides[ctrl.excluded].name })}</p>
			<p class="tools">
				<button class="button" onclick={onclose}>{t('back_to_your_98a517')}</button>
				<button class="link-button" onclick={ctrl.undo}>{t('that_was_a_b925e7')}</button>
			</p>
		</div>
	{:else if poolPCards && ctrl.stalling}
		<div class="card">
			<h2>{t('noncombativity_bcf01a')}</h2>
			<p>{ctrl.stalled.says}</p>
			<p class="tools">
				{#if ctrl.stalled.colour}
					<button class="button" onclick={() => ctrl.give(ctrl.stalled.to, ctrl.stalled.colour!)}>
						{ctrl.stalled.button}
					</button>
				{/if}
				<button class="button quiet" onclick={() => (ctrl.stalling = false)}
					>{t('no_card_a9fac8')}</button
				>
			</p>
		</div>
	{:else if ctrl.carding !== null}
		{@const side = ctrl.carding}
		<div class="card">
			<h2>{t('card_for_value1_a077fe', { value1: sides[side].name })}</h2>
			<p>
				{ctrl.held(side, 'yellow') ? t('they_already_have_931097') : t('no_cards_in_5a5cc9')}
			</p>
			{#each ['yellow', 'red', 'black'] as const as colour (colour)}
				<button
					class="choice"
					disabled={colour === 'yellow' && ctrl.held(side, 'yellow') > 0}
					onclick={() => ctrl.give([side], colour)}
				>
					<span class="penalty {colour}">{say(COLOURS[colour])}</span>
					{ctrl.cardDescription(colour, side)}
				</button>
			{/each}
			<button class="button quiet" onclick={() => (ctrl.carding = null)}
				>{t('no_card_a9fac8')}</button
			>
		</div>
	{:else if ctrl.ending}
		<form
			class="card"
			onsubmit={(submitted) => {
				submitted.preventDefault();
				if (ctrl.lost === undefined && !ctrl.problem && ctrl.final[0] !== ctrl.final[1])
					ctrl.send(ctrl.final[0] > ctrl.final[1] ? 0 : 1);
			}}
		>
			<h2>{kept ? t('correct_the_result_605414') : t('the_result_366f22')}</h2>
			<div class="result">
				{#each sides as side, index (side.id)}
					<label>
						{side.name}
						<input
							type="number"
							min="0"
							max={target}
							inputmode="numeric"
							bind:value={ctrl.typed[index]}
						/>
					</label>
				{/each}
			</div>
			{#if ctrl.stale}
				<p class="error" role="alert">{t('review_changed')}</p>
				{#if !kept}
					<p>{sides[0].name} {ctrl.score[0]}–{ctrl.score[1]} {sides[1].name}</p>
				{/if}
				<button type="button" class="button" onclick={ctrl.review}>{t('ux_review')}</button>
			{:else if ctrl.problem}
				<p class="error" role="alert">{ctrl.problem}</p>
			{:else if ctrl.lost !== undefined}
				{@const winner = ctrl.lost === 0 ? 1 : 0}
				<p>
					{t('value1_has_a_bcd8a0', {
						value1: sides[ctrl.lost].name,
						value2: sides[winner].name
					})}
				</p>
				<button type="button" class="button" onclick={() => ctrl.send(winner)}>
					{t('send_it_value1_feb80d', { value1: sides[winner].name })}
				</button>
			{:else if ctrl.final[0] === ctrl.final[1]}
				<p>{t('level_at_value1_c77a29', { value1: ctrl.final[0] })}</p>
				<p class="tools">
					{#each sides as side, index (side.id)}
						<button type="button" class="button" onclick={() => ctrl.send(index as 0 | 1)}>
							{side.name}
						</button>
					{/each}
				</p>
			{:else}
				<button class="button">
					{t('send_it_value1_54598e', {
						value1: sides[ctrl.final[0] > ctrl.final[1] ? 0 : 1].name,
						value2: Math.max(...ctrl.final),
						value3: Math.min(...ctrl.final)
					})}
				</button>
			{/if}
			{#if !kept && ctrl.lost === undefined}
				<button type="button" class="link-button" onclick={() => (ctrl.ending = false)}>
					{t('back_to_the_38011c')}
				</button>
			{:else if ctrl.lost !== undefined}
				<button
					type="button"
					class="link-button"
					onclick={() => (ctrl.undo(), (ctrl.ending = false))}
				>
					{t('that_was_a_6ac95b')}
				</button>
			{/if}
		</form>
	{:else}
		<p class="clock">
			<output
				class="time"
				role="timer"
				aria-live="off"
				aria-label={t('time_left_fc891b')}
				class:up={!ctrl.clock.remainingMs}
			>
				{ctrl.clock.formatted}
			</output>
			{#if ctrl.clock.running}
				<button class="button quiet" onclick={ctrl.clock.halt}>{t('halt_0fd998')}</button>
			{:else if ctrl.clock.remainingMs}
				<button class="button quiet" onclick={ctrl.clock.allez}>{t('allez_a1e624')}</button>
			{:else}
				<strong role="alert">{t('time_33b934')}</strong>
			{/if}
			{#if !ctrl.clock.running && ctrl.clock.remainingMs < BOUT_PERIOD_MS}
				<button class="link-button" onclick={() => ctrl.clock.reset()}>
					{t('back_to_300_895233')}
				</button>
			{/if}
		</p>
		<p class="sr-only" role="status" aria-live="polite" aria-atomic="true">
			{sides[0].name}
			{ctrl.score[0]} – {ctrl.score[1]}
			{sides[1].name}
		</p>
		<div dir="ltr" class="piste">
			{#each sides as side, index (side.id)}
				<div class="fencer">
					<h2>{side.name}</h2>
					<small>{t('on_your_value1_bc9b45', { value1: index === 0 ? 'left' : 'right' })}</small>
					<output
						class="score"
						aria-label={t('value1s_score_0a438c', { value1: side.name })}
						aria-live="off">{ctrl.score[index]}</output
					>
					<p class="held">
						{#each ['yellow', 'red', 'p-red'] as const as colour (colour)}
							{#if ctrl.held(index as 0 | 1, colour)}
								<span class="penalty {colour}">
									{say(COLOURS[colour])}{ctrl.held(index as 0 | 1, colour) > 1
										? ` ×${ctrl.held(index as 0 | 1, colour)}`
										: ''}
								</span>
							{/if}
						{/each}
					</p>
					<button class="button hit" onclick={() => ctrl.tap({ hit: index as 0 | 1 })}>
						{t('hit_for_value1_fdb662', { value1: side.name })}
					</button>
					<button
						class="button quiet"
						aria-label={t('card_for_value1_a077fe', { value1: side.name })}
						onclick={() => (ctrl.carding = index as 0 | 1)}
					>
						{t('card_be3702')}
					</button>
				</div>
			{/each}
		</div>
		<p class="tools">
			<button class="button quiet" disabled={!ctrl.taps.length} onclick={ctrl.undo}
				>{t('undo_a8283a')}</button
			>
			{#if epee}
				<button
					class="button quiet"
					disabled={!ctrl.canDouble}
					onclick={() => ctrl.tap({ both: true })}>{t('both_hit_eea3a3')}</button
				>
			{/if}
			{#if poolPCards && ctrl.stalled.says}
				<button class="button quiet" onclick={() => (ctrl.stalling = true)}
					>{t('no_fight_8b66e2')}</button
				>
			{/if}
			<button class="button quiet" onclick={ctrl.end}>{t('end_the_bout_1b0fb5')}</button>
		</p>
	{/if}
</section>

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--space-2);
		margin-block: var(--space-2);
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.bout-title {
		margin: 0;
		font: inherit;
		color: inherit;
	}

	.clock {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		margin-block: var(--space-2);
	}

	.clock .time {
		min-width: 4ch;
		font-size: var(--text-xl);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.up {
		color: var(--bad);
	}

	.piste {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
	}

	.fencer {
		display: grid;
		align-content: start;
		min-width: 0;
		gap: var(--space-1);
		padding: var(--space-2);
		text-align: center;
		background: var(--card);
		border: var(--border) solid var(--ink);
		border-radius: var(--radius);
	}

	.fencer h2 {
		margin: 0;
		font-size: var(--text-lg);
		line-height: 1.2;
		overflow-wrap: anywhere;
	}

	small {
		color: var(--ink-soft);
	}

	.score {
		margin: 0;
		font: 700 4.5rem / 1.1 var(--font-display);
		font-variant-numeric: tabular-nums;
	}

	.held {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: 0.3rem;
		min-height: 1.8rem;
		margin: 0;
	}

	/* The one button pressed all bout, with eyes on the fencers: as big as the panel allows. */
	/* The hit is what's tapped, without looking: it takes the room the phone has. */
	.hit {
		min-height: clamp(5.5rem, 30dvh, 16rem);
		padding: 0.65em 0.75em;
		font-size: var(--text-lg);
		line-height: 1.2;
		overflow-wrap: anywhere;
	}

	.tools {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
		align-items: stretch;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}

	.tools .button {
		padding: 0.55em 0.75em;
		line-height: 1.2;
	}

	.choice {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		min-height: 4rem;
		margin-bottom: var(--space-2);
		padding: var(--space-2);
		font: inherit;
		text-align: start;
		cursor: pointer;
		background: var(--card);
		border: var(--border) solid var(--ink);
		border-radius: var(--radius-sm);
	}

	.choice :global(.penalty) {
		min-width: 5.5rem;
	}

	.choice:hover:not(:disabled) {
		background: var(--hover);
	}

	.choice:disabled {
		color: var(--ink-soft);
		cursor: default;
		border-style: dashed;
	}

	.result {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
		margin-bottom: var(--space-3);
	}

	.result label {
		display: grid;
		align-content: end;
		min-width: 0;
		gap: var(--space-1);
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.result input {
		min-height: 3.5rem;
		font-size: var(--text-xl);
		text-align: center;
	}

	form .link-button {
		display: block;
		margin-top: var(--space-3);
	}
</style>
