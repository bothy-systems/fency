<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { focusTask, type Readiness } from './readiness.ts';
	import { tick } from 'svelte';
	import { useOrganizer } from '../organizer.ts';
	const organizer = useOrganizer();
	let {
		undo,
		label,
		showing,
		changed,
		clashes,
		next,
		onadd,
		onopen
	}: {
		undo?: Snippet;
		label?: string;
		showing: string;
		changed: boolean;
		clashes: number;
		next: Readiness;
		onadd: () => void;
		onopen: (part: string) => void;
	} = $props();
	async function follow(event: MouseEvent) {
		const pool = showing === next.part ? next.pool : undefined;
		// A native fragment jump after the tab opens would steal focus from the score field.
		if (next.target === 'score' && event.currentTarget instanceof HTMLAnchorElement) {
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			event.preventDefault();
			await organizer.goto(event.currentTarget.hash);
		}
		onopen(next.part);
		await tick();
		focusTask(next, pool);
	}
</script>

<aside class="event-actions no-print" aria-label={t('next_label')}>
	<div class="actions">
		{#if clashes}
			<a class="settle" href="#settle"
				>{t('value1_to_settle_99b84c', { value1: clashes })} <span aria-hidden="true">↑</span></a
			>
		{:else if label}
			<div class="recommendation" class:scoring={next.target === 'score'}>
				<strong class="work-action" aria-live="polite" aria-atomic="true">{next.say}</strong>
				{#if showing !== next.part}
					<a
						class="button compact"
						href="#{next.part}"
						aria-label={next.target === 'score'
							? t('shell_score') + ' · ' + label
							: t('event_go_to', { value1: label })}
						onclick={follow}
						>{next.target === 'score' ? t('shell_score') : label}
						<span class="forward-arrow" aria-hidden="true">→</span></a
					>
				{:else if next.target === 'score' || next.target === 'barrage'}
					<button class="button compact" onclick={follow}
						>{next.pool ? t('pool_value1_29a55d', { value1: next.pool }) : t('ux_score')}
						<span class="forward-arrow" aria-hidden="true">→</span></button
					>
				{:else if next.target === 'add'}
					<button class="button compact" onclick={onadd}>{t('add_this_fencer_858b00')}</button>
				{:else if next.target === 'check' && next.attention}
					<button
						class="button compact"
						onclick={() => {
							window.dispatchEvent(new Event('fency-review-absence'));
							focusTask(next);
						}}>{t('ux_review')}</button
					>
				{/if}
			</div>
		{/if}
		{#if changed}<span role="alert">{t('review_changed')}</span>{/if}
		{#if undo}<div class="undo">{@render undo()}</div>{/if}
	</div>
</aside>

<style>
	.event-actions {
		position: sticky;
		bottom: var(--status-height, 0px);
		z-index: 2;
		margin-top: auto;
		background: var(--paper);
		border-top: 1px solid var(--rule);

		container-type: inline-size;
	}
	.actions,
	.recommendation,
	.settle {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}
	.actions {
		padding: var(--space-1) var(--pane-edge, var(--space-5));
		font-size: var(--text-sm);
		line-height: 1.25;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		overflow-wrap: anywhere;
	}
	.recommendation {
		flex: 1 1 15rem;
		min-width: 0;
		min-height: var(--target);
		gap: var(--space-2);
	}
	strong {
		text-wrap: balance;
		font-variant-numeric: tabular-nums;
	}
	strong::first-letter {
		text-transform: uppercase;
	}
	.button.compact {
		flex-shrink: 0;
		max-width: 60%;
		text-align: center;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: inherit;
		line-height: inherit;
		min-height: var(--target);
	}
	.scoring .button {
		order: -1;
	}
	.undo {
		margin-inline-start: auto;
		flex: 0 1 min(48%, 30rem);
		min-width: 0;
	}
	.settle {
		color: var(--bad);
		background: var(--bad-soft);
		font-weight: 700;
		padding: var(--space-1) var(--space-2);
	}
	@container (max-width: 48rem) {
		.recommendation {
			gap: var(--space-1);
		}
	}
	@container (max-width: 36rem) {
		.undo {
			flex-basis: 9.25rem;
		}

		.actions,
		.recommendation {
			gap: var(--space-1);
		}
		.actions {
			padding: var(--space-1) var(--space-2);
		}
		.recommendation {
			flex-basis: 10rem;
		}
	}
	@container (max-width: 27rem) {
		.undo {
			flex-basis: 5.5rem;
		}
		.undo:has(:global(button:only-of-type)) {
			flex-basis: var(--target);
		}
	}
</style>
