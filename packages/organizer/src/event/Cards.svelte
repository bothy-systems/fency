<script lang="ts">
	// FIE Technical t.149–150 and t.159 distinguish disciplinary exclusion from a
	// P-black loss (t.124.3.b). Only an ordinary black card prompts exclusion here.
	// The cards given in the event: the list, a black card that hasn't yet excluded its fencer, and
	// a form to note one a referee didn't send. The page keeps the log.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import { COLOURS, type Card, type Fencer } from '@fency/rules/competition';
	import type { BoutChoice } from './bouts.ts';

	let {
		given,
		excluded,
		present,
		bouts = [],
		exclude,
		note,
		back
	}: {
		given: (Card & { id: string; name: string })[];
		/** Those already out of the event for a black card. */
		excluded: Set<string>;
		present: Fencer[];
		bouts?: BoutChoice[];
		exclude: (fencer: string) => unknown;
		note: (fencer: string, colour: Card['colour'], at: string) => unknown;
		/** Takes a card back. */
		back: (card: string) => unknown;
	} = $props();

	let chosenFencer = $state('');
	let chosenAt = $state('');
	const relevantBouts = $derived(
		chosenFencer ? bouts.filter((bout) => bout.fencers.includes(chosenFencer)) : bouts
	);

	const colours = Object.entries(COLOURS) as [Card['colour'], string][];
	function noted(submitted: SubmitEvent) {
		submitted.preventDefault();
		const form = submitted.currentTarget as HTMLFormElement;
		const colour = colours.find(([one]) => one === form.colour.value)?.[0];
		if (colour) void note(form.carded.value, colour, chosenAt);
		chosenFencer = '';
		chosenAt = '';
		form.reset();
	}
</script>

<h2 id="cards" class="ranked tab-heading">{t('cards_a52fcb')}</h2>
<div class="work-section discipline">
	{#each given.filter((one) => one.colour === 'black' && !excluded.has(one.fencer)) as one (one.id)}
		<div class="error">
			<span role="alert">
				{t('value1_has_a_f17fe9', {
					value1: one.name,
					value2: one.at ? ` (${one.at})` : ''
				})}
			</span>
			<button class="button quiet" onclick={() => exclude(one.fencer)}>
				{t('exclude_value1_d36c44', { value1: one.name })}
			</button>
		</div>
	{/each}
	{#if given.length}
		<ul class="card-log">
			{#each given as one (one.id)}
				<li>
					<div>
						<div class="fencer">
							<strong>{one.name}</strong><span class="penalty {one.colour}"
								>{say(COLOURS[one.colour])}</span
							>
						</div>
						<small>{[one.at, one.by].filter(Boolean).join(' · ')}</small>
					</div>
					<button
						class="link-button"
						aria-label={t('take_back_value1s_8fcce9', {
							value1: one.name,
							value2: say(COLOURS[one.colour])
						})}
						onclick={() => back(one.id)}>{t('take_back_7d2a64')}</button
					>
				</li>
			{/each}
		</ul>
	{:else}
		<p>{t('no_cards_yet_14d124')}</p>
	{/if}
	<form class="carding" onsubmit={noted}>
		<div class="field">
			<label for="carded">{t('fencer_464e1e')}</label>
			<select
				id="carded"
				name="carded"
				required
				bind:value={chosenFencer}
				onchange={() => {
					if (chosenAt && !relevantBouts.some((bout) => bout.at === chosenAt)) chosenAt = '';
				}}
			>
				<option value=""></option>
				{#each present as fencer (fencer.id)}
					<option value={fencer.id}>{fencer.name}</option>
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="colour">{t('card_be3702')}</label>
			<select id="colour" name="colour" required>
				<!-- No P-yellow for a new card: it went in 2026 (FIE t.124). Old ones keep the name. -->
				{#each colours as [colour, label] (colour)}
					{#if colour !== 'p-yellow'}<option value={colour}>{say(label)}</option>{/if}
				{/each}
			</select>
		</div>
		{#if bouts.length}
			<div class="field bout-field">
				<label for="card-bout">{t('card_bout_optional')}</label>
				<select id="card-bout" name="at" bind:value={chosenAt}>
					<option value="">{t('card_bout_none')}</option>
					{#each relevantBouts as bout (bout.at)}
						<option value={bout.at}>{bout.label}</option>
					{/each}
				</select>
			</div>
		{/if}
		<button class="button">{t('note_this_card_06b121')}</button>
	</form>
</div>

<style>
	.ranked {
		margin-top: var(--space-4);
	}
	.discipline {
		max-width: 48rem;
		padding: var(--space-2);
	}
	.carding {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 9rem) auto;
		gap: var(--space-1);
		align-items: end;
		padding-top: var(--space-2);
	}
	.carding .bout-field {
		grid-column: 1 / -1;
	}
	.carding .field {
		min-width: 0;
		margin: 0;
	}
	.card-log {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card-log li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-1);
		padding-block: 0.75rem;
		border-bottom: 1px solid var(--rule);
	}
	.card-log small {
		display: block;
		color: var(--ink-soft);
	}
	.card-log strong,
	.card-log small {
		overflow-wrap: anywhere;
	}
	@media (max-width: 40rem) {
		.carding {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
		.carding button {
			grid-column: 1 / -1;
		}
	}
	.fencer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.error {
		padding: 0.75rem;
		margin-bottom: var(--space-1);
	}
</style>
