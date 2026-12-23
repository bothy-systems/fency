<script lang="ts">
	// Cards recorded against one bout: compact badges for cards already given, plus an on-demand
	// inline form to note a yellow, red, black (or P-red/P-black in DE) card right on the bout.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import { COLOURS, type Card } from '@fency/rules/competition';

	type Side = { id: string; name: string };
	let {
		fencers,
		cards,
		at,
		team = false,
		pCards = false,
		disabled = false,
		oncard,
		onback
	}: {
		fencers: [Side, Side];
		cards: (Card & { id: string; name: string })[];
		at: string;
		team?: boolean;
		/** Whether P-cards (non-combativity, DE bouts) are offered alongside standard cards. */
		pCards?: boolean;
		disabled?: boolean;
		oncard: (fencer: string, colour: Card['colour'], at: string) => unknown;
		onback: (card: string) => unknown;
	} = $props();

	let open = $state(false);
	let pickedFencer = $state('');
	let pickedColour = $state<Card['colour']>('yellow');

	// FIE Technical t.124.3.e keeps P-red and P-black separate from ordinary
	// sanctions (t.162–163). Preserve historical P-yellow records for display only.
	const colours = $derived(
		(Object.entries(COLOURS) as [Card['colour'], string][]).filter(
			([colour]) => colour !== 'p-yellow' && (pCards || !colour.startsWith('p-'))
		)
	);

	function start() {
		pickedFencer = fencers[0].id;
		pickedColour = 'yellow';
		open = true;
	}

	function submit(submitted: SubmitEvent) {
		submitted.preventDefault();
		if (!pickedFencer) return;
		void oncard(pickedFencer, pickedColour, at);
		open = false;
	}
</script>

{#if !disabled || cards.length}
	<div class="bout-cards">
		{#if cards.length}
			<div class="given">
				{#each cards as one (one.id)}
					<span class="card-pill">
						<span class="penalty {one.colour}">{say(COLOURS[one.colour])}</span>
						<span class="who">{one.name}</span>
						<button
							type="button"
							class="remove"
							aria-label={t('take_back_value1s_8fcce9', {
								value1: one.name,
								value2: say(COLOURS[one.colour])
							})}
							onclick={() => onback(one.id)}>×</button
						>
					</span>
				{/each}
			</div>
		{/if}
		{#if !disabled}
			{#if open}
				<form class="add-card" onsubmit={submit}>
					<select
						aria-label={t(team ? 'fencer_team_column' : 'fencer_464e1e')}
						bind:value={pickedFencer}
						required
					>
						{#each fencers as fencer (fencer.id)}
							<option value={fencer.id}>{fencer.name}</option>
						{/each}
					</select>
					<select aria-label={t('card_be3702')} bind:value={pickedColour} required>
						{#each colours as [colour, label] (colour)}
							<option value={colour}>{say(label)}</option>
						{/each}
					</select>
					<button class="button quiet small">{t('note_this_card_06b121')}</button>
					<button type="button" class="link-button" onclick={() => (open = false)}
						>{t('card_cancel')}</button
					>
				</form>
			{:else}
				<button type="button" class="link-button trigger" onclick={start}>{t('card_add')}</button>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.bout-cards {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-0) var(--space-1);
		margin-top: 0.25rem;
		font-size: var(--text-sm);
	}
	.given {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-0) var(--space-1);
	}
	.card-pill {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		max-width: 100%;
		gap: 0.25rem;
	}
	.given .penalty {
		padding: 0 0.4em;
		font-size: var(--text-xs);
	}
	.who {
		min-width: 0;
		font-size: var(--text-xs);
		color: var(--ink-soft);
		overflow-wrap: anywhere;
	}
	.remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.5rem;
		min-height: 1.5rem;
		padding: 0 0.25rem;
		border: 0;
		background: none;
		color: var(--ink-soft);
		font: 700 0.9rem / 1 var(--font-body);
		cursor: pointer;
	}
	.remove:hover {
		color: var(--bad);
	}
	.trigger {
		font-size: var(--text-xs);
		color: var(--ink-soft);
		min-height: 1.5rem;
		padding-block: 0.15rem;
	}
	.bout-cards:hover .trigger,
	.bout-cards:focus-within .trigger,
	.trigger:hover,
	.trigger:focus-visible {
		color: var(--ink);
	}
	.add-card {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-0);
		width: 100%;
		padding-top: 0.25rem;
	}
	.add-card select {
		width: auto;
		max-width: 100%;
		min-height: 2rem;
		padding: 0.1em 1.85em 0.1em 0.5em;
		font-size: var(--text-sm);
	}
	.small {
		min-height: 2rem;
		padding: 0 0.7em;
		font-size: var(--text-sm);
	}
	@media print {
		.bout-cards {
			display: none;
		}
	}
</style>
