<script lang="ts">
	import { Icon } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { focusTask, type Readiness } from './readiness.ts';
	import { tick } from 'svelte';
	let {
		undoing,
		eventTitle,
		changed,
		clashes,
		onundo,
		next,
		parts,
		showing,
		onopen
	}: {
		undoing: { detail: string; short: string } | null;
		eventTitle: string;
		changed: boolean;
		clashes: number;
		onundo: () => void;
		next: Readiness;
		parts: readonly (readonly [string, string, ...unknown[]])[];
		showing: string;
		onopen: (part: string) => void;
	} = $props();
	async function follow() {
		onopen(next.part);
		await tick();
		focusTask(next);
	}
	const label = $derived(parts.find(([part]) => part === next.part)?.[1]);
	// Keep useful live counts on the active tab, but don't repeat check-in or final results.
	const recommend = $derived(
		!clashes &&
			label &&
			(showing !== next.part ||
				(next.part !== 'results' && (next.part !== 'entries' || next.attention)))
	);
	const mac =
		typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
</script>

{#if clashes || recommend || undoing || changed}
	<aside class="event-actions no-print" aria-label={t('next_label')}>
		<div class="actions">
			{#if clashes}
				<a class="settle" href="#settle"
					>{t('value1_to_settle_99b84c', { value1: clashes })} <span aria-hidden="true">↑</span></a
				>
			{:else if recommend}
				<div class="recommendation">
					<span class="symbol">
						{#if next.progress}
							<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
								<circle cx="12" cy="12" r="9" opacity=".2" />
								<circle
									cx="12"
									cy="12"
									r="9"
									pathLength="1"
									stroke-dasharray="{next.progress.fenced / next.progress.bouts} 1"
									transform="rotate(-90 12 12)"
								/>
							</svg>
						{:else}
							<Icon
								name={next.part === 'results'
									? 'results'
									: next.part === 'entries'
										? 'fencers'
										: 'list'}
								size={20}
							/>
						{/if}
					</span>
					<strong aria-live="polite" aria-atomic="true">{next.say}</strong>
					{#if label && showing !== next.part}
						<a
							class="button compact"
							href="#{next.part}"
							aria-label={t('event_go_to', { value1: label })}
							onclick={follow}>{label} <span aria-hidden="true">→</span></a
						>
					{:else if next.target === 'score' || next.target === 'barrage'}
						<button class="button compact" onclick={follow}
							>{next.pool ? t('pool_value1_29a55d', { value1: next.pool }) : t('ux_score')} →</button
						>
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
			{#if undoing}
				<button
					type="button"
					class="undo"
					title={t('undo_value1_77c6d6', { value1: undoing.detail + ' · ' + eventTitle })}
					aria-label={t('undo_value1_77c6d6', { value1: undoing.detail + ' · ' + eventTitle })}
					onclick={onundo}
					aria-keyshortcuts={mac ? 'Meta+Z' : 'Control+Z'}
				>
					<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"
						><path d="M9 4 3 10l6 6M3 10h11a7 7 0 0 1 7 7v2" /></svg
					>
					<span class="undo-label"
						>{t('undo_a8283a')}<span class="subject"> · {undoing.short}</span></span
					>
					<kbd aria-hidden="true">{mac ? '⌘Z' : 'Ctrl Z'}</kbd>
				</button>
			{/if}
		</div>
	</aside>
{/if}

<style>
	.event-actions {
		position: sticky;
		bottom: var(--status-height, 0px);
		z-index: 2;
		margin-top: auto;
		background: var(--paper);
		border-top: 1px solid var(--rule);
		box-shadow: 0 -4px 16px rgb(0 0 0 / 5%);
		container-type: inline-size;
	}
	.actions,
	.recommendation,
	.undo,
	.settle {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}
	.actions {
		padding: 0.65rem var(--pane-edge, var(--space-5));
		font-size: var(--text-sm);
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		overflow-wrap: anywhere;
	}
	.recommendation {
		flex: 1 1 20rem;
		min-width: 0;
		min-height: var(--target);
		gap: var(--space-2);
	}
	.symbol {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.25rem;
		height: 2.25rem;
		color: var(--accent);
		background: var(--accent-soft);
		border-radius: 50%;
	}
	svg {
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	circle {
		stroke-linecap: butt;
		stroke-width: 3;
	}
	strong::first-letter {
		text-transform: uppercase;
	}
	.button.compact {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: inherit;
		min-height: var(--target);
	}
	.undo-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.undo {
		max-width: min(44%, 26rem);
		margin-left: auto;
		padding: 0.35rem 0.6rem;
		min-height: var(--target);
		border: 0;

		background: var(--paper);
		color: var(--ink);
		font: inherit;
		cursor: pointer;
	}
	.undo:hover {
		background: var(--hover);
	}
	kbd {
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-xs);
	}
	.settle {
		color: var(--bad);
		background: var(--bad-soft);
		font-weight: 700;
		padding: var(--space-1) var(--space-2);
	}
	@container (max-width: 42rem) {
		.subject,
		kbd,
		.symbol {
			display: none;
		}
		.actions,
		.recommendation {
			gap: var(--space-1);
		}
		.actions {
			padding: var(--space-1) var(--space-2);
		}
		.recommendation {
			flex-basis: 15rem;
		}
	}
</style>
