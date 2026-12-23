<script lang="ts">
	import { PriorityChoice } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	import { continueScoring } from './score-navigation.ts';
	import type { Card, pools } from '@fency/rules/competition';
	import BoutCards from './BoutCards.svelte';
	const { t } = useI18n();
	type Bout = NonNullable<ReturnType<typeof pools>>['pools'][number]['bouts'][number];
	let {
		bout,
		at,
		team = false,
		level,
		problem,
		cards,
		resetScore,
		onscore,
		oncard,
		onback
	}: {
		bout: Bout;
		at: string;
		team?: boolean;
		level?: [number, number];
		problem?: string;
		cards: (Card & { id: string; name: string })[];
		resetScore: (bout: Bout, element: HTMLElement) => void;
		onscore: (bout: Bout, hits: [number, number], winner: 'right' | 'left') => void;
		oncard: (fencer: string, colour: Card['colour'], at: string) => unknown;
		onback: (card: string) => unknown;
	} = $props();
</script>

<div class="bout-tools">
	{#if bout.annulled && bout.result}
		<strong class="ask">{t('pool_annulled')}</strong>
	{:else if !bout.annulled && level}
		<PriorityChoice
			compact
			prompt={t('level_at_value1_c77a29', { value1: level![0] })}
			names={[bout.right.name, bout.left.name]}
			oncancel={(prompt) => {
				resetScore(bout, prompt);
				void continueScoring(prompt, true);
			}}
			onpick={(index, prompt) => {
				void continueScoring(prompt);
				const hits = level!;
				resetScore(bout, prompt);
				onscore(bout, hits, index === 0 ? 'right' : 'left');
			}}
		/>
	{:else if !bout.annulled && problem}
		<p class="error" role="alert">{problem}</p>
	{:else if bout.result && bout.result.hits[0] === bout.result.hits[1]}
		<p class="ask">
			{t('value1_won_on_02b8be', {
				value1: bout.result.winner === 'right' ? bout.right.name : bout.left.name
			})}
		</p>
	{/if}
	{#if !bout.annulled && bout.result && (level || problem)}
		<p class="ask">
			<button
				type="button"
				class="link-button"
				onclick={(event) => resetScore(bout, event.currentTarget)}>{t('de_use_record')}</button
			>
		</p>
	{/if}
	<BoutCards
		fencers={[bout.right, bout.left]}
		cards={cards.filter((one) => one.at === at)}
		{at}
		{team}
		pCards={bout.poolPCards}
		disabled={bout.annulled}
		{oncard}
		{onback}
	/>
</div>

<style>
	@media screen {
		.bout-tools {
			display: flex;
			align-items: center;
			flex-wrap: wrap;
			gap: var(--space-1);
			min-height: 2.25rem;
			margin-top: 0;
		}
		.bout-tools .ask,
		.bout-tools .error {
			font-size: var(--text-xs);
			margin: 0;
			padding: 0;
			border: 0;
			background: transparent;
		}
		.bout-tools :global(.bout-cards) {
			margin-top: 0;
		}
		.bout-tools:has(:global(.priority-choice)) :global(.bout-cards:has(> .trigger:only-child)) {
			display: none;
		}
	}
	@media print {
		.bout-tools {
			display: none;
		}
	}
</style>
