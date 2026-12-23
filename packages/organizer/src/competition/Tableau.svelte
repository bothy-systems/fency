<script lang="ts">
	// Rounds sit side by side on desktop and stack on phones. Winners advance as scores come in.
	import { bracketLabels, useI18n } from '../i18n/index.ts';
	const i18n = useI18n();
	const { label: say, t } = i18n;
	import { EliminationBracket, PriorityChoice, ScoreInput } from '@fency/design/ui';
	import './de-queue.css';
	import { checkScore } from '@fency/rules';
	import {
		tableauRounds,
		type Card,
		type Out,
		type tableau,
		type TableauSection,
		type Where
	} from '@fency/rules/competition';
	import { unfinishedFeeders } from '@fency/rules/pods';
	import { isTeamFormat, type CompetitionFormat } from '@fency/rules/events';
	import { relaySpecForHits } from '@fency/rules/team';
	import { continueScoring } from './score-navigation.ts';
	import { onMount } from 'svelte';
	import { deTab, deBoutAt } from './bouts.ts';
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
		format,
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
		format?: CompetitionFormat | null;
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

	// Keep early work visible when the director first opens a tableau.
	const viewPrefix = $derived('#' + deTab(ordinal) + '/round/');
	let view = $state('all');
	function readView() {
		view = location.hash.startsWith(viewPrefix) ? location.hash.slice(viewPrefix.length) : 'all';
	}
	onMount(readView);
	let printing = $state(false);
	function waiting(index: number) {
		const round = rounds[index];
		if (!round) return undefined;
		const count = round.bouts.filter(
			(bout) => !bout.bye && bout.top && bout.bottom && !bout.winner && !resting.has(bout.key)
		).length;
		return count
			? { count, label: t('tableau_round_waiting', { value1: say(round.name), value2: count }) }
			: undefined;
	}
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

<svelte:window
	onhashchange={readView}
	onpopstate={readView}
	onbeforeprint={() => (printing = true)}
	onafterprint={() => (printing = false)}
/>
<EliminationBracket
	{rounds}
	{say}
	labels={bracketLabels(t)}
	selected={view}
	every={queue || printing || view === 'all'}
	{printing}
	link={(value) => viewPrefix + (value ?? 'finals')}
	reset="all"
	{waiting}
	roundId={(index) => anchorPrefix + rounds[index]!.id}
	decided={(bout) => !!bout.winner}
	--round-width="clamp(17.5rem, 30cqi - 1rem, 20.5rem)"
>
	{#snippet legend()}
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
	{/snippet}
	{#snippet progress(index)}
		{@const round = rounds[index]!}
		{#if multiSection && rounds[index - 1]?.section !== round.section}
			<strong class="section-heading">{t(SECTION_KEY[round.section])}</strong>
		{/if}
		{@const bouts = round.bouts.filter((bout) => !bout.bye)}
		{@const complete = bouts.filter((bout) => bout.winner).length}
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
	{/snippet}
	{#snippet card(bout, index)}
		{@const round = rounds[index]!}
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
						<span class="fencer-info">
							<span class="name-row">
								<span class="name">{who ? who.fencer.name : bout.bye ? t('bye_128901') : '–'}</span>
								{#if favoured === index}<PBlackMark />{/if}
							</span>
							{#if who && (who.fencer.division || who.fencer.club)}
								<small class="aff"
									>{[who.fencer.division, who.fencer.club].filter(Boolean).join(' · ')}</small
								>
							{/if}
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
						<button type="button" class="button quiet" onclick={() => onopenmatch(bout, at)}>
							{format === 'best_of_9'
								? t('team_bout_sheet')
								: t('team_open_leg_sheet', { value1: relaySpecForHits(target).legs })}
						</button>
					</p>
				{/if}
				<div class="bout-penalties">
					<BoutCards
						fencers={[bout.top.fencer, bout.bottom.fencer]}
						cards={cards.filter((one) => one.at === at)}
						{at}
						team={Boolean(onopenmatch) || isTeamFormat(format)}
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
	{/snippet}
</EliminationBracket>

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
	.progress {
		margin-block: 0 var(--space-2);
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
		grid-template-columns: 1.85rem minmax(0, 1fr) auto;
		gap: 0.35rem;
		align-items: center;
		min-height: 2.65rem;
		padding: 0.18rem var(--space-1);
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

	.fencer-info {
		display: grid;
		min-width: 0;
		line-height: 1.2;
	}

	.name-row {
		display: inline-flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.aff {
		display: block;
		font-size: 0.6875rem;
		font-weight: 400;
		color: var(--ink-soft);
		line-height: 1.15;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@media screen {
		:global(.bracket) {
			padding-bottom: 4.5rem;
		}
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
		padding: 0.35rem var(--space-1);
		font-size: var(--text-sm);
		border-width: 1px 0 0;
		border-radius: 0;
	}

	.ask {
		border-top: 1px solid var(--rule);
	}
	.team-sheet-row {
		margin: 0;
		padding: 0.35rem var(--space-1);
		border-top: 1px solid var(--rule);
	}
	.team-sheet-row .button {
		width: 100%;
		min-height: 2.15rem;
		font-size: var(--text-sm);
	}
	.bout-penalties {
		padding: 0 var(--space-1) 0.25rem;
		border-top: 1px solid var(--rule);
	}

	@media print {
		.progress,
		.bout-penalties {
			display: none;
		}
		.bout {
			break-inside: avoid;
			font-size: 8.5pt;
		}
		form label {
			min-height: 1.9rem;
			padding: 0.12rem 0.35rem;
		}
		.aff {
			font-size: 7pt;
			white-space: normal;
		}
		.won {
			background: none;
		}
	}
</style>
