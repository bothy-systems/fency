<script lang="ts" generics="Bout extends { key: string }">
	import type { Snippet } from 'svelte';
	import {
		type BracketRoundDescriptor,
		annotateBracketRounds,
		bracketTrees,
		defaultFinalRoundIndices,
		parseRoundSelection
	} from '@fency/rules/tableau';

	type Round = Omit<BracketRoundDescriptor, 'boutCount'> & { name: string; bouts: Bout[] };
	let {
		rounds,
		screen = false,
		every = false,
		printing = false,
		selected = null,
		explicitSelected = true,
		link,
		reset = null,
		labels,
		say,
		card,
		decided,
		legend,
		progress,
		roundId = (index) => 'table-' + index,
		waiting
	}: {
		rounds: Round[];
		screen?: boolean;
		every?: boolean;
		printing?: boolean;
		selected?: string | null;
		explicitSelected?: boolean;
		link: (value: string | null) => string;
		reset?: string | null;
		labels: {
			title: string;
			round: string;
			finals: string;
			all: string;
			hint: string;
			placement: string;
		};
		say: (name: string) => string;
		card: Snippet<[Bout, number]>;
		decided: (bout: Bout) => boolean;
		legend?: Snippet<[number[]]>;
		progress?: Snippet<[number]>;
		roundId?: (index: number) => string;
		waiting?: (index: number) => { count: number; label: string } | undefined;
	} = $props();
	const descriptors = $derived(
		rounds.map((round) => ({
			section: round.section,
			placement: round.placement,
			boutCount: round.bouts.length
		}))
	);
	const annotations = $derived(annotateBracketRounds(descriptors));
	const selection = $derived(parseRoundSelection(selected, rounds.length, annotations));
	const explicitSingle = $derived(
		!screen && !every && explicitSelected && selection?.kind === 'single'
	);
	const activeChain = $derived(
		explicitSingle && selection ? annotations[selection.from]?.chain : undefined
	);
	const hasRangePartner = $derived(
		explicitSingle &&
			activeChain !== undefined &&
			annotations.filter((a) => a.chain === activeChain).length > 1
	);

	const shownIndices = $derived.by(() => {
		if (screen || every) return rounds.map((_, index) => index);
		if (selection) {
			return Array.from(
				{ length: selection.to - selection.from + 1 },
				(_, i) => selection.from + i
			);
		}
		return defaultFinalRoundIndices(descriptors, annotations);
	});
	const compactSingle = $derived(!screen && !every && selection?.kind === 'single');
	const trees = $derived(bracketTrees(shownIndices, annotations));

	import { buildBracketPrintPages, partitionBracketNav } from './elimination-print.ts';
	const printPages = $derived(printing ? buildBracketPrintPages(rounds, trees, say) : null);

	const roundValue = (index: number) => {
		if (explicitSingle && selection) {
			if (index === selection.from) return reset;
			const from = Math.min(selection.from, index);
			const to = Math.max(selection.from, index);
			return `${from}..${to}`;
		}
		return String(index);
	};

	const isRoundCurrent = (index: number) =>
		!every && selection !== null && index >= selection.from && index <= selection.to;

	const isRoundDisabled = (index: number) =>
		explicitSingle && activeChain !== undefined && annotations[index]?.chain !== activeChain;

	const navPartition = $derived(partitionBracketNav(rounds.length, annotations));
	const primaryIndices = $derived(navPartition.primaryIndices);
	const placementGroups = $derived(navPartition.placementGroups);
	const placementCount = $derived(
		placementGroups.reduce((sum, group) => sum + group.indices.length, 0)
	);
	const placementSelected = $derived(
		!every &&
			selection !== null &&
			placementGroups.some((group) =>
				group.indices.some((index) => index >= selection.from && index <= selection.to)
			)
	);
</script>

{#snippet choice(value: string | null, current: boolean, name: string, index?: number)}
	{@const ready = index === undefined ? undefined : waiting?.(index)}
	{#if index !== undefined && isRoundDisabled(index)}
		<span class="seg-disabled" aria-disabled="true">{name}</span>
	{:else}
		<a href={link(value)} aria-current={current ? 'page' : undefined} aria-label={ready?.label}
			>{name}{#if ready}<span class="waiting">{ready.count}</span>{/if}</a
		>
	{/if}
{/snippet}
{#if !screen}
	<nav class="rounds-nav" aria-label={labels.round} data-sveltekit-noscroll>
		<div class="rounds-bar">
			<div class="segmented-links rounds-views">
				{@render choice(null, !every && selection === null, labels.finals)}
				{@render choice('all', every, labels.all)}
			</div>
			{#if primaryIndices.length > 0}
				<div class="segmented-links rounds-strip">
					{#each primaryIndices as index, pos (rounds[index]?.name + '-' + index)}
						{@const round = rounds[index]}
						{#if round}
							{#if pos > 0 && annotations[index]?.dividerBefore}
								<span class="seg-sep" aria-hidden="true"></span>
							{/if}
							{@render choice(roundValue(index), isRoundCurrent(index), say(round.name), index)}
						{/if}
					{/each}
				</div>
			{/if}
		</div>
		{#if placementCount > 0}
			<details class="placement-nav" open={placementSelected}>
				<summary>
					{labels.placement}
					<span class="placement-count">{placementCount}</span>
				</summary>
				<div class="placement-groups">
					{#each placementGroups as group (group.key)}
						<div class="segmented-links rounds-strip">
							{#each group.indices as index (rounds[index]?.name + '-' + index)}
								{@const round = rounds[index]}
								{#if round}
									{@render choice(roundValue(index), isRoundCurrent(index), say(round.name), index)}
								{/if}
							{/each}
						</div>
					{/each}
				</div>
			</details>
		{/if}
		{#if hasRangePartner}
			<p class="range-hint">{labels.hint}</p>
		{/if}
	</nav>
{/if}

{@render legend?.(shownIndices)}
{#snippet columnSlots(
	bouts: readonly Bout[],
	roundIndex: number,
	span: number,
	hasPrev: boolean,
	hasNext: boolean,
	compact: boolean
)}
	<div class="bouts">
		{#each bouts as bout, boutIndex (bout.key)}
			{@const finished = decided(bout)}
			<div
				class="slot"
				class:has-feeder={hasPrev}
				class:feeder-top={hasNext && boutIndex % 2 === 0}
				class:feeder-bottom={hasNext && boutIndex % 2 === 1}
				class:decided={finished}
				style:grid-row={compact ? undefined : `${boutIndex * span + 2} / span ${span}`}
			>
				{@render card(bout, roundIndex)}
			</div>
		{/each}
	</div>
{/snippet}
<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide brackets horizontally.) -->
<div dir="ltr" class="scroll" class:screen role="region" aria-label={labels.title} tabindex="0">
	{#if printPages}
		<div class="print-pages">
			{#each printPages as section (section.key)}
				<div class="print-page">
					{#if section.label}<p class="print-section-label">{section.label}</p>{/if}
					<div class="bracket">
						<div class="tree" style:--cols={section.columns.length} style:--lanes={section.lanes}>
							{#each section.columns as column, col (column.roundIndex)}
								{@const span = Math.max(
									1,
									Math.round(section.lanes / Math.max(1, column.bouts.length))
								)}
								<section class="round" aria-label={say(column.name)} style:grid-column={col + 1}>
									<header class="tree-head"><h3>{say(column.name)}</h3></header>
									{@render columnSlots(
										column.bouts,
										column.roundIndex,
										span,
										col > 0,
										col < section.columns.length - 1,
										false
									)}
								</section>
							{/each}
						</div>
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="bracket" class:picked={compactSingle}>
			{#each trees as tree, treeIndex (tree.indices.join('-') + '-' + treeIndex)}
				{@const lanes = Math.max(1, rounds[tree.indices[0] ?? 0]?.bouts.length ?? 1)}
				{#if tree.dividerBefore}
					<div class="tree-divider" aria-hidden="true"></div>
				{/if}
				<div class="tree" style:--cols={tree.indices.length} style:--lanes={lanes}>
					{#each tree.indices as roundIndex, col (roundIndex)}
						{@const round = rounds[roundIndex]}
						{#if round}
							{@const span = Math.max(1, Math.round(lanes / Math.max(1, round.bouts.length)))}
							<section
								class="round"
								id={roundId(roundIndex)}
								aria-label={say(round.name)}
								style:grid-column={col + 1}
							>
								<header class="tree-head" class:sr-only={compactSingle && !progress}>
									<h3>{say(round.name)}</h3>
									{@render progress?.(roundIndex)}
								</header>
								{@render columnSlots(
									round.bouts,
									roundIndex,
									span,
									col > 0,
									col < tree.indices.length - 1,
									compactSingle
								)}
							</section>
						{/if}
					{/each}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.bracket {
		--conn: 2rem;
		--conn-color: var(--rule);
		--conn-done: var(--ink-soft);
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		min-width: max-content;
		padding-bottom: var(--space-2);
	}
	.tree {
		display: grid;
		grid-template-columns: repeat(var(--cols), var(--round-width, 14.5rem));
		grid-template-rows: auto repeat(var(--lanes), minmax(5.2rem, auto));
		column-gap: var(--conn);
		align-items: stretch;
	}
	/* Each round shares its feeder rows. Expanding a score editor only grows the affected lanes. */
	.tree > .round {
		display: grid;
		grid-row: 1/-1;
		grid-template-rows: subgrid;
		grid-template-columns: minmax(0, 1fr);
	}
	.bouts {
		display: contents;
	}
	.tree-divider {
		align-self: stretch;
		width: 2px;
		flex-shrink: 0;
		background: var(--rule);
	}
	h3 {
		margin: 0 0 var(--space-2);
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.slot {
		position: relative;
		display: flex;
		flex-direction: column;
		justify-content: center;
		padding-block: 0.35rem;
	}
	/* Exact orthogonal bracket lines joining pairs (2i, 2i+1) to bout i in the next column. */
	.slot.feeder-top::after,
	.slot.feeder-bottom::after {
		content: '';
		position: absolute;
		left: 100%;
		width: calc(var(--conn) / 2);
		height: 50%;
		box-sizing: border-box;
		border-right: 2px solid var(--conn-color);
		pointer-events: none;
	}
	.slot.feeder-top::after {
		top: 50%;
		border-top: 2px solid var(--conn-color);
		border-top-right-radius: 3px;
	}
	.slot.feeder-bottom::after {
		top: 0;
		border-bottom: 2px solid var(--conn-color);
		border-bottom-right-radius: 3px;
	}
	.slot.decided.feeder-top::after,
	.slot.decided.feeder-bottom::after {
		border-color: var(--conn-done);
	}
	.slot.has-feeder::before {
		content: '';
		position: absolute;
		right: 100%;
		top: 50%;
		width: calc(var(--conn) / 2);
		border-top: 2px solid var(--conn-color);
		transform: translateY(-1px);
		pointer-events: none;
	}
	.slot.decided.has-feeder::before {
		border-top-color: var(--conn-done);
	}
	.rounds-nav {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
		margin-bottom: var(--space-3);
	}
	.rounds-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		max-width: 100%;
	}
	.rounds-strip {
		flex-wrap: nowrap;
		overflow-x: auto;
		max-width: 100%;
		scrollbar-width: thin;
	}

	.rounds-strip > a,
	.rounds-strip > .seg-disabled {
		flex: 0 0 auto;
	}
	.seg-sep {
		flex: 0 0 auto;
		width: 1px;
		height: 1.15rem;
		margin-inline: 0.15rem;
		background: var(--rule);
	}
	.seg-disabled {
		display: inline-flex;
		align-items: center;
		min-height: 2rem;
		padding: 0.25rem 0.7rem;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 1.4;
		color: var(--ink-soft);
		opacity: 0.35;
		white-space: nowrap;
		cursor: not-allowed;
		user-select: none;
	}
	.placement-nav {
		max-width: 100%;
	}
	.placement-nav summary {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--ink-soft);
		cursor: pointer;
		list-style: none;
		user-select: none;
	}
	.placement-nav summary::-webkit-details-marker {
		display: none;
	}
	.placement-nav summary::before {
		content: '▸';
		font-size: 0.8em;
		transition: transform 120ms ease;
	}
	.placement-nav[open] summary::before {
		transform: rotate(90deg);
	}
	.placement-nav summary:hover {
		color: var(--ink);
	}
	.placement-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.35em;
		padding: 0 0.4em;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--rule);
		font-size: 0.8em;
		font-weight: 700;
		color: var(--ink-soft);
	}
	.placement-groups {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-2);
		max-width: 100%;
	}
	.range-hint {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.picked {
		min-width: 0;
		width: 100%;
	}
	.picked .tree,
	.picked .round {
		display: block;
		width: 100%;
	}
	.picked .bouts {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr));
		gap: var(--space-2);
	}
	.picked .slot {
		justify-content: flex-start;
		padding-block: 0;
	}
	/* A phone: keep rounds readable as a stacked list without cramped connector lines. */
	@media (max-width: 40rem) {
		.rounds-bar {
			width: 100%;
		}
		.rounds-views {
			width: auto;
		}
		.rounds-strip {
			width: 100%;
			scrollbar-width: none;
		}
		.bracket:not(.picked) {
			flex-direction: column;
			min-width: 0;
			width: 100%;
		}
		.tree {
			display: flex;
			flex-direction: column;
			gap: var(--space-2);
			width: 100%;
		}
		.tree-divider {
			width: 100%;
			height: 2px;
		}
		.tree-head {
			margin-top: var(--space-2);
			margin-bottom: 0;
		}
		.tree > .round {
			display: flex;
			flex-direction: column;
			gap: var(--space-2);
		}
		.tree > .round:first-child .tree-head {
			margin-top: 0;
		}
		.slot {
			padding-block: 0;
		}
		.slot::before,
		.slot::after {
			display: none;
		}
	}
	/* On a venue's screen: connected trees flex proportionally across 16:9 width. */
	.screen .bracket {
		--conn: clamp(0.75rem, 1.4vw, 1.5rem);
		min-width: 0;
		width: 100%;
		gap: clamp(0.75rem, 1.4vw, 1.5rem);
	}
	.screen .tree {
		flex: var(--cols) 1 0;
		min-width: 0;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		grid-template-rows: auto repeat(var(--lanes), minmax(3.4em, 1fr));
	}
	.screen .tree-head,
	.screen h3 {
		font-size: 0.72em;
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

	.print-section-label {
		margin: 0 0 0.4rem;
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-soft);
	}

	@media print {
		.rounds-nav {
			display: none;
		}
		.scroll {
			overflow: visible;
		}
		.print-page {
			break-after: page;
			page-break-after: always;
		}
		.print-page:last-child {
			break-after: auto;
			page-break-after: auto;
		}
		.bracket {
			min-width: 0;
			width: 100%;
			--conn: 1rem;
		}
		.tree {
			flex: var(--cols) 1 0;
			min-width: 0;
			grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
			grid-template-rows: auto repeat(var(--lanes), minmax(3.2rem, auto));
		}
		.slot {
			padding-block: 0.18rem;
		}
	}
</style>
