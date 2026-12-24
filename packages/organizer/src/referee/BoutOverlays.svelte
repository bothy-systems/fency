<script lang="ts">
	import { COLOURS, type Card } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	import type { BoutCardColour, BoutFencer } from './bout-scorer.svelte.ts';

	const { label: say, t } = useI18n();

	type Offence = NonNullable<Card['offence']>;
	type StalledInfo = {
		says: string;
		button?: string;
		colour?: 'p-red' | 'p-black';
		to: (0 | 1)[];
	};

	let {
		sides,
		target,
		kept,
		excluded,
		stalling,
		stalled,
		carding,
		ending,
		score,
		typed,
		final,
		stale,
		problem,
		lost,
		priority,
		held,
		cardDescription,
		groups = ['1', '2', '3', '4', '119a', '119b'],
		groupNeeded = false,
		suggest,
		onclose,
		onundo,
		ongive,
		oncancelstalling,
		oncancelcarding,
		onreview,
		onsend,
		onbacktobout,
		onundopblack
	}: {
		sides: [BoutFencer, BoutFencer];
		target: number;
		kept: { hits: [number, number]; winner: 0 | 1 } | null;
		excluded: 0 | 1 | undefined;
		stalling: boolean;
		stalled: StalledInfo;
		carding: 0 | 1 | null;
		ending: boolean;
		score: [number, number];
		typed: [string, string];
		final: [number, number];
		stale: boolean;
		problem: string | null;
		lost: 0 | 1 | undefined;
		priority: 0 | 1 | null;
		held: (side: 0 | 1, colour: BoutCardColour) => number;
		cardDescription: (colour: 'yellow' | 'red' | 'black', side: 0 | 1) => string;
		/** The offence groups to choose from; none hides the choice. */
		groups?: Offence[];
		groupNeeded?: boolean;
		suggest: (side: 0 | 1, offence: Offence) => Card['colour'] | undefined;
		onclose: () => void;
		onundo: () => void;
		ongive: (to: (0 | 1)[], colour: BoutCardColour, offence?: Offence) => void;
		oncancelstalling: () => void;
		oncancelcarding: () => void;
		onreview: () => void;
		onsend: (winner: 0 | 1) => void;
		onbacktobout: () => void;
		onundopblack: () => void;
	} = $props();

	// FIE t.163 and t.165–170 (December 2026): the group goes with the card, and says its colour.
	let offence = $state<Offence>();
	const advice = $derived(carding !== null && offence ? suggest(carding, offence) : undefined);
	// t.162.2: only a red or a black follows a red. The first call of t.119 is always a yellow.
	const noYellow = $derived(
		carding !== null &&
			offence !== '119a' &&
			(held(carding, 'yellow') > 0 || held(carding, 'red') > 0)
	);
	const groupName = (group: Offence) =>
		group.startsWith('119') ? 't.' + group : t('offence_group') + ' ' + group;
	function give(side: 0 | 1, colour: BoutCardColour) {
		const group = offence;
		offence = undefined;
		ongive([side], colour, group);
	}
</script>

{#if excluded !== undefined}
	<div class="card">
		<h2>{t('value1_has_a_51f0c1', { value1: sides[excluded].name })}</h2>
		<p>{t('the_bout_is_9fbfa1', { value1: sides[excluded].name })}</p>
		<p class="tools">
			<button type="button" class="button" onclick={onclose}>{t('back_to_your_98a517')}</button>
			<button type="button" class="link-button" onclick={onundo}>{t('that_was_a_b925e7')}</button>
		</p>
	</div>
{:else if stalling}
	<div class="card">
		<h2>{t('noncombativity_bcf01a')}</h2>
		<p>{stalled.says}</p>
		<p class="tools">
			{#if stalled.colour}
				<button type="button" class="button" onclick={() => ongive(stalled.to, stalled.colour!)}>
					{stalled.button}
				</button>
			{/if}
			<button type="button" class="button quiet" onclick={oncancelstalling}>
				{t('no_card_a9fac8')}
			</button>
		</p>
	</div>
{:else if carding !== null}
	<div class="card">
		<h2>{t('card_for_value1_a077fe', { value1: sides[carding].name })}</h2>
		{#if held(carding, 'yellow')}
			<p>{t('they_already_have_931097')}</p>
		{:else if !held(carding, 'red')}
			<p>{t('no_cards_in_5a5cc9')}</p>
		{/if}
		{#if groups.length}
			<p class="groups-label" id="offence-groups">{t('offence_group')}</p>
			<div class="groups" role="group" aria-labelledby="offence-groups">
				{#each groups as group (group)}
					<button
						type="button"
						class="button quiet"
						aria-label={groupName(group)}
						aria-pressed={offence === group}
						onclick={() => (offence = offence === group ? undefined : group)}
					>
						{group.startsWith('119') ? 't.' + group : group}
					</button>
				{/each}
			</div>
		{/if}
		{#each ['yellow', 'red', 'black'] as const as colour (colour)}
			<button
				type="button"
				class="choice"
				class:advised={advice === colour}
				disabled={(colour === 'yellow' && noYellow) ||
					(groupNeeded && groups.length > 0 && !offence)}
				onclick={() => give(carding, colour)}
			>
				<span class="penalty {colour}">{say(COLOURS[colour])}</span>
				{cardDescription(colour, carding)}
			</button>
		{/each}
		<button
			type="button"
			class="button quiet"
			onclick={() => {
				offence = undefined;
				oncancelcarding();
			}}
		>
			{t('no_card_a9fac8')}
		</button>
	</div>
{:else if ending}
	<form
		class="card"
		onsubmit={(submitted) => {
			submitted.preventDefault();
			if (lost === undefined && !problem && final[0] !== final[1])
				onsend(final[0] > final[1] ? 0 : 1);
		}}
	>
		<h2>{kept ? t('correct_the_result_605414') : t('the_result_366f22')}</h2>
		<div class="result">
			{#each sides as side, index (side.id)}
				<label>
					{side.name}
					<input type="number" min="0" max={target} inputmode="numeric" bind:value={typed[index]} />
				</label>
			{/each}
		</div>
		{#if stale}
			<p class="error" role="alert">{t('review_changed')}</p>
			{#if !kept}
				<p>{sides[0].name} {score[0]}–{score[1]} {sides[1].name}</p>
			{/if}
			<button type="button" class="button" onclick={onreview}>{t('ux_review')}</button>
		{:else if problem}
			<p class="error" role="alert">{problem}</p>
		{:else if lost !== undefined}
			{@const winner = lost === 0 ? 1 : 0}
			<p>
				{t('value1_has_a_bcd8a0', {
					value1: sides[lost].name,
					value2: sides[winner].name
				})}
			</p>
			<button type="button" class="button" onclick={() => onsend(winner)}>
				{t('send_it_value1_feb80d', { value1: sides[winner].name })}
			</button>
		{:else if final[0] === final[1]}
			<p>
				{t('level_at_value1_c77a29', { value1: final[0] })}
				{#if priority !== null}
					<strong>{t('ref_priority_winner_note', { value1: sides[priority].name })}</strong>
				{/if}
			</p>
			<p class="tools">
				{#each sides as side, index (side.id)}
					<button
						type="button"
						class="button"
						class:quiet={priority !== null && priority !== index}
						onclick={() => onsend(index as 0 | 1)}
					>
						{side.name}{#if priority === index}
							· {t('ref_priority_label')}{/if}
					</button>
				{/each}
			</p>
		{:else}
			<button class="button">
				{t('send_it_value1_54598e', {
					value1: sides[final[0] > final[1] ? 0 : 1].name,
					value2: Math.max(...final),
					value3: Math.min(...final)
				})}
			</button>
		{/if}
		{#if !kept && lost === undefined}
			<button type="button" class="link-button" onclick={onbacktobout}>
				{t('back_to_the_38011c')}
			</button>
		{:else if lost !== undefined}
			<button type="button" class="link-button" onclick={onundopblack}>
				{t('that_was_a_6ac95b')}
			</button>
		{/if}
	</form>
{/if}

<style>
	.tools {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.2rem), 1fr));
		align-items: stretch;
		gap: var(--space-2);
		margin: var(--space-1) 0 0;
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

	.choice.advised {
		border-color: var(--accent);
		background: var(--accent-soft);
	}

	.groups {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: var(--space-1);
		margin-bottom: var(--space-2);
	}

	.groups .button {
		min-height: 2.75rem;
		padding: 0.35rem 0.1rem;
		font-size: var(--text-sm);
	}

	.groups-label {
		margin-bottom: var(--space-1);
		font-size: var(--text-sm);
	}

	.groups .button[aria-pressed='true'],
	.groups .button[aria-pressed='true']:hover {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--card);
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

	form.card > .button {
		width: 100%;
	}

	form .link-button {
		display: block;
		margin-top: var(--space-3);
	}
</style>
