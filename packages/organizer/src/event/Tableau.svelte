<script lang="ts">
	// Rounds sit side by side on desktop and stack on phones. Winners advance as scores come in.
	import { useI18n } from '../i18n/index.ts';
	const i18n = useI18n();
	const { label: say, t } = i18n;
	import { PriorityChoice, ScoreInput } from '@fency/design/ui';
	import './de-queue.css';
	import { checkScore } from '@fency/rules';
	import {
		tableauRounds,
		type Card,
		type Out,
		type tableau,
		type TableauRound,
		type TableauSection,
		type Where
	} from '@fency/rules/competition';
	import { unfinishedFeeders } from '@fency/rules/pods';
	import { relaySpecForHits } from '@fency/rules/team';
	import { continueScoring } from './score-navigation.ts';
	import { deBoutAt } from './bouts.ts';
	import PBlackMark from './PBlackMark.svelte';
	import BoutCards from './BoutCards.svelte';
	import BoutWhere from './BoutWhere.svelte';

	type Table = NonNullable<ReturnType<typeof tableau>>;
	type Bout = Table['tables'][number]['bouts'][number];
	type Side = 'top' | 'bottom';
	let {
		advantage,
		table,
		resting,
		matches,
		queue,
		target = 15,
		ordinal = 1,
		totalDe = 1,
		videoFrom,
		cards = [],
		onscore,
		onwhere,
		onbranch,
		oncard,
		onback,
		onopenmatch
	}: {
		advantage: (bout: Bout) => 0 | 1 | null;
		table: Table;
		queue: boolean;
		resting: Set<string>;
		matches: Set<string>;
		target?: number;
		ordinal?: number;
		totalDe?: number;
		videoFrom?: number;
		cards?: (Card & { id: string; name: string })[];
		/** No hits and a winner: the other fencer withdrew or was excluded, as `out` says. */
		onscore: (bout: Bout, hits: [number, number] | null, winner?: Side, out?: Out) => void;
		onwhere: (bout: Bout, where: Where) => void;
		onbranch?: (bout: Bout) => void;
		oncard: (fencer: string, colour: Card['colour'], at: string) => unknown;
		onback: (card: string) => unknown;
		onopenmatch?: (bout: Bout, heading: string) => unknown;
	} = $props();

	const anchorPrefix = $derived(ordinal > 1 ? `de-${ordinal}-` : 'de-');
	const rounds = $derived(tableauRounds(table));
	const multiSection = $derived(table.repechage.length > 0 || table.placements.length > 1);
	const SECTION_KEY: Record<
		TableauSection,
		| 'tableau_section_main'
		| 'tableau_section_repechage'
		| 'tableau_section_final'
		| 'tableau_section_placement'
	> = {
		main: 'tableau_section_main',
		repechage: 'tableau_section_repechage',
		final: 'tableau_section_final',
		placement: 'tableau_section_placement'
	};
	const sections = $derived.by(() => {
		if (!multiSection) return [{ section: 'main' as TableauSection, rounds }];
		const groups: { section: TableauSection; rounds: TableauRound[] }[] = [];
		for (const round of rounds) {
			const last = groups.at(-1);
			if (last?.section === round.section) last.rounds.push(round);
			else groups.push({ section: round.section, rounds: [round] });
		}
		return groups;
	});

	// A bout typed level, waiting to hear who won on priority; and what's wrong with one, to say.
	let level = $state<Record<string, [number, number]>>({});
	let problems = $state<Record<string, string>>({});

	// Retain partial input through log merges. A result from another desk must
	// be reviewed before the local draft can change the recorded result.
	type Draft = { source: string; values: [string, string] };
	let drafts = $state<Record<string, Draft>>({});
	function signature(bout: Bout) {
		return JSON.stringify([
			table.id,
			bout.top?.fencer.id,
			bout.bottom?.fencer.id,
			bout.hits,
			bout.winner,
			bout.out
		]);
	}
	function clearDraft(key: string) {
		delete drafts[key];
		delete level[key];
		delete problems[key];
	}
	function typed(bout: Bout, form: HTMLFormElement, preview = false) {
		const [top, bottom] = [form.top.value, form.bottom.value];
		const source = drafts[bout.key]?.source ?? signature(bout);
		clearDraft(bout.key);
		drafts[bout.key] = { source, values: [top, bottom] };
		if (source !== signature(bout) || (preview && bout.winner)) return;
		if (!top && !bottom) delete drafts[bout.key];
		function restore() {
			if (!bout.winner) return;
			form.top.value = String(bout.hits?.[0] ?? '');
			form.bottom.value = String(bout.hits?.[1] ?? '');
		}
		if (top === '' && bottom === '') {
			restore();
			return bout.winner && onscore(bout, null);
		}
		if (top === '' || bottom === '') {
			// On leaving a completed score, a one-sided deletion is not a correction.
			// Keep partial input for a new score, including one replacing a withdrawal.
			if (bout.hits) {
				delete drafts[bout.key];
				restore();
			}
			return;
		}
		const hits: [number, number] = [Number(top), Number(bottom)];
		const problem = checkScore(hits, hits[0] >= hits[1] ? 'left' : 'right', target);
		if (problem) problems[bout.key] = problem;
		else if (preview) return;
		else if (hits[0] === hits[1]) level[bout.key] = hits;
		else {
			delete drafts[bout.key];
			restore();
			onscore(bout, hits, hits[0] > hits[1] ? 'top' : 'bottom');
		}
	}
	const sides = ['top', 'bottom'] as const;
	const other = (side: Side) => (side === 'top' ? 'bottom' : 'top');

	// "top withdrew" and the like: who left, and how. The other fencer goes on.
	function left(bout: Bout, choice: string) {
		const [side, out] = choice.split(' ') as [Side, Out];
		clearDraft(bout.key);
		if (choice) onscore(bout, null, other(side), out);
		else onscore(bout, null);
	}
</script>

{#snippet useRecord(key: string)}
	<button type="button" class="link-button" onclick={() => clearDraft(key)}
		>{t('de_use_record')}</button
	>
{/snippet}

<nav class="choice-links" class:single={!multiSection} aria-label={t('direct_elimination_0df0c0')}>
	{#each rounds as round (round.id)}
		<!-- With how many of its bouts are ready to fence: where the work is, in a big tableau. -->
		{@const waiting = round.bouts.filter(
			(bout) => !bout.bye && bout.top && bout.bottom && !bout.winner && !resting.has(bout.key)
		).length}
		<a
			href="#{anchorPrefix}{round.id}"
			aria-label={waiting
				? t('tableau_round_waiting', { value1: say(round.name), value2: waiting })
				: undefined}
			>{say(round.name)}{#if waiting}<span class="waiting">{waiting}</span>{/if}</a
		>
	{/each}
</nav>
<PBlackMark legend inactive={!table.ready.some((bout) => advantage(bout) !== null)} />
{#if table.swaps.length}
	<ul class="hint swaps">
		{#each table.swaps as swap (`${swap.round}-${swap.moved.id}-${swap.swappedWith.id}`)}
			<li>
				{t('tableau_repeat_swap', {
					value1: say(swap.round),
					value2: swap.moved.name,
					value3: swap.swappedWith.name
				})}
			</li>
		{/each}
	</ul>
{/if}
{#each sections as group (group.section)}
	{#if multiSection}
		<h3 class="section-heading">{t(SECTION_KEY[group.section])}</h3>
	{/if}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide brackets horizontally.) -->
	<div
		dir="ltr"
		class="scroll"
		role="region"
		aria-label={multiSection ? t(SECTION_KEY[group.section]) : t('direct_elimination_0df0c0')}
		tabindex="0"
	>
		<div class="bracket">
			{#each group.rounds as round (round.id)}
				{@const bouts = round.bouts.filter((bout) => !bout.bye)}
				{@const complete = bouts.filter((bout) => bout.winner).length}
				<section id="{anchorPrefix}{round.id}" class="round" aria-label={say(round.name)}>
					<h3>{say(round.name)}</h3>
					{#if round.waiting}
						<p class="hint wait-note">{t('tableau_waiting_merge')}</p>
					{:else if bouts.length}
						<div class="progress">
							<span
								>{complete === bouts.length
									? complete === 1
										? t('tableau_bout_in')
										: t('pool_all_in', { value1: complete })
									: t('value1_of_value2_87ac7f', { value1: complete, value2: bouts.length })}</span
							>
							<progress value={complete} max={bouts.length} aria-label={say(round.name)}></progress>
						</div>
					{/if}
					<div class="bouts">
						{#each round.bouts as bout (bout.key)}
							{@const favoured = advantage(bout)}
							<div
								class="bout"
								class:review={!!drafts[bout.key] && drafts[bout.key]?.source !== signature(bout)}
								data-bout={bout.key}
								data-table={table.id}
								data-number={bout.number}
								class:resting={resting.has(bout.key)}
								class:listed={matches.has(bout.key) ||
									(!!bout.winner && (!!level[bout.key] || !!problems[bout.key]))}
								class:bye={bout.bye}
								class:ready={!bout.bye &&
									!!bout.top &&
									!!bout.bottom &&
									!bout.winner &&
									!resting.has(bout.key)}
							>
								<form
									data-correcting={bout.winner && drafts[bout.key] ? '' : undefined}
									oninput={(event) => typed(bout, event.currentTarget, true)}
									onfocusout={(change) => {
										if (
											change.relatedTarget instanceof Node &&
											change.currentTarget.contains(change.relatedTarget)
										)
											return;
										if (drafts[bout.key] && !level[bout.key]) typed(bout, change.currentTarget);
									}}
									onsubmit={(submit) => submit.preventDefault()}
								>
									{#each sides as side, index (side)}
										{@const who = bout[side]}
										<label class:won={bout.winner === side && !bout.bye}>
											<span class="seed">{who?.seed ?? ''}</span>
											<span class="name">
												{who ? who.fencer.name : bout.bye ? t('bye_128901') : '–'}
												{#if favoured === index}<PBlackMark />{/if}
											</span>
											{#if !bout.bye}
												<ScoreInput
													oncancel={() => clearDraft(bout.key)}
													invalidMessage={t('score_digits')}
													name={side}
													max={target}
													disabled={!bout.top || !bout.bottom}
													value={drafts[bout.key]?.values[index] ?? bout.hits?.[index] ?? ''}
												/>
											{/if}
										</label>
									{/each}
								</form>
								{#if drafts[bout.key] && drafts[bout.key]?.source !== signature(bout)}
									<p class="ask" role="alert" tabindex="-1">
										{t('de_received_change')}
										{bout.hits?.join(' – ')}
										{@render useRecord(bout.key)}
									</p>
								{:else if level[bout.key] && bout.top && bout.bottom}
									<PriorityChoice
										prompt={t('level_at_value1_c77a29', { value1: level[bout.key]![0] })}
										names={[bout.top.fencer.name, bout.bottom.fencer.name]}
										oncancel={(prompt) => {
											clearDraft(bout.key);
											void continueScoring(prompt, true);
										}}
										onpick={(index, prompt) => {
											onscore(bout, level[bout.key]!, sides[index]);
											clearDraft(bout.key);
											void continueScoring(prompt);
										}}
									/>
									{#if bout.winner}<p class="ask">{@render useRecord(bout.key)}</p>{/if}
								{:else if problems[bout.key]}
									<p class="error" role="alert">
										{problems[bout.key]}
										{#if bout.winner}{@render useRecord(bout.key)}{/if}
									</p>
								{:else if bout.hits && bout.hits[0] === bout.hits[1] && bout.winner}
									<p class="ask">
										{t('value1_won_on_02b8be', { value1: bout[bout.winner]!.fencer.name })}
									</p>
								{:else if bout.out && bout.winner}
									<p class="ask">
										{bout[other(bout.winner)]!.fencer.name}
										{bout.out === 'excluded' ? t('was_excluded_97e7e1') : t('withdrew_58eb34')}.
									</p>
								{/if}
								{#if bout.top && bout.bottom}
									{@const at = deBoutAt(i18n, bout, ordinal, totalDe)}
									{#if onopenmatch && !bout.bye}
										<p class="team-sheet-row">
											<button
												type="button"
												class="button quiet"
												onclick={() => onopenmatch(bout, at)}
											>
												{t('team_open_leg_sheet', { value1: relaySpecForHits(target).legs })}
											</button>
										</p>
									{/if}
									<div class="bout-penalties">
										<BoutCards
											fencers={[bout.top.fencer, bout.bottom.fencer]}
											cards={cards.filter((one) => one.at === at)}
											{at}
											pCards={true}
											{oncard}
											{onback}
										/>
									</div>
								{/if}
								{#if !bout.bye}
									<BoutWhere
										compact={queue}
										{bout}
										roundSize={round.policySize}
										judgesFrom={table.judgesFrom}
										{videoFrom}
										feeders={unfinishedFeeders(table, bout.key)}
										{onwhere}
										{onbranch}
										onleft={left}
									/>
								{/if}
							</div>
						{/each}
					</div>
				</section>
			{/each}
		</div>
	</div>
{/each}

<style>
	.section-heading {
		margin: var(--space-3) 0 var(--space-1);
		font-size: var(--text-lg);
	}
	.swaps {
		margin: 0 0 var(--space-2);
		padding-inline-start: 1.2rem;
	}
	.wait-note {
		margin: 0 0 var(--space-2);
	}
	/* A big tableau is wider than the page: it scrolls sideways in its own box. */
	.scroll {
		padding-bottom: var(--space-2);
	}

	.bracket {
		display: flex;
		gap: var(--space-2);
		min-width: 100%;
	}

	.round {
		display: flex;
		flex-direction: column;
		width: 15.5rem;
		min-width: 14rem;
	}

	h3 {
		margin-bottom: var(--space-1);
		font-size: var(--text);
	}
	nav {
		margin-bottom: var(--space-3);
	}
	.progress {
		margin-block: 0 var(--space-2);
	}

	/* Keep jump links for wide brackets and stacked phone layouts. */
	nav.single:not(:has(a:nth-child(2))) {
		display: none;
	}
	@media screen and (min-width: 40.01rem) {
		@container tableau (min-width: 29rem) {
			nav.single:not(:has(a:nth-child(3))) {
				display: none;
			}
		}
		@container tableau (min-width: 44rem) {
			nav.single:not(:has(a:nth-child(4))) {
				display: none;
			}
		}
		@container tableau (min-width: 59rem) {
			nav.single:not(:has(a:nth-child(5))) {
				display: none;
			}
		}
	}
	/* Each bout sits level with the two that feed it. */
	.bouts {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: space-around;
		gap: var(--space-2);
	}

	.bout {
		overflow: hidden;
		background: var(--card);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		box-shadow: var(--shadow);
	}

	/* Ready to fence: both fencers known, no score yet. What the eye looks for in a tableau. */
	.ready {
		border-color: var(--ink);
		box-shadow:
			inset 3px 0 0 var(--accent),
			var(--shadow);
	}
	.waiting {
		margin-inline-start: 0.4em;
		padding: 0.08em 0.45em;
		border: 1px solid var(--accent-border);
		border-radius: var(--radius-xs);
		background: var(--mint-soft);
		color: var(--good);
		font-size: 0.75em;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.bout:focus-within {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}
	/* A bye is one line, not a bout's two: a table that's mostly byes isn't screens of them. */
	.bye {
		color: var(--ink-soft);
		border-style: dashed;
	}

	.bye form {
		display: flex;
	}

	.bye form label {
		flex: 1;
		padding-block: 0.15rem;
		font-size: var(--text-sm);
		border: 0;
	}

	.bye form label:has(.seed:empty) {
		flex: none;
		grid-template-columns: auto;
	}

	.bye .seed:empty {
		display: none;
	}

	form label {
		display: grid;
		grid-template-columns: 2rem minmax(0, 1fr) auto;
		gap: 0.4rem;
		align-items: center;
		min-height: 3.3rem;
		padding: 0.2rem var(--space-1);
	}

	form label + label {
		border-top: 1px solid var(--rule);
	}

	.seed {
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		text-align: right;
		color: var(--ink-soft);
	}

	.name {
		overflow-wrap: anywhere;
	}

	.won {
		font-weight: 700;
		color: var(--good);
		background: var(--mint-soft);
	}

	.ask,
	.error {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		margin: 0;
		padding: 0.4rem var(--space-1);
		font-size: var(--text-sm);
		border-width: 1px 0 0;
		border-radius: 0;
	}

	.ask {
		border-top: 1px solid var(--rule);
	}
	.team-sheet-row {
		margin: 0;
		padding: 0.4rem var(--space-1);
		border-top: 1px solid var(--rule);
	}
	.team-sheet-row .button {
		width: 100%;
		min-height: 2.15rem;
		font-size: var(--text-sm);
	}
	.bout-penalties {
		padding: 0 var(--space-1) 0.3rem;
		border-top: 1px solid var(--rule);
	}

	@media screen and (max-width: 40rem) {
		.scroll {
			overflow: visible;
		}
		.bracket {
			display: grid;
			min-width: 0;
		}
		.round {
			width: auto;
			min-width: 0;
		}
		.bouts {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
			align-items: start;
		}
	}
	/* On paper: landscape bracket with columns sized to fit cleanly without right-edge clipping. */
	@media print {
		nav,
		.progress {
			display: none;
		}
		.bracket {
			gap: 0.65rem;
			min-width: 0;
			width: 100%;
		}
		.round {
			flex: 1 1 0;
			min-width: 8.5rem;
			width: auto;
		}
		.scroll {
			overflow: visible;
		}
		.bout {
			break-inside: avoid;
			font-size: 8.5pt;
		}
		.won {
			background: none;
		}
	}
</style>
