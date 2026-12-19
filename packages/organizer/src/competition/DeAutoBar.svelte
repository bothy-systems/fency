<script lang="ts">
	// Live status bar, FIE rest-guard pills, and referee conflict notices for DE auto-assign.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { DispatchConfig } from '@fency/rules/kept';
	import { writePistes } from '@fency/rules/pistes';
	import type { ConflictNotice, RestingNotice } from '@fency/rules/pods';

	let {
		saved,
		open = false,
		activeRefCount = 0,
		resting = [],
		conflicts = [],
		onopen,
		onclose,
		onstop,
		oncallnow
	}: {
		saved: DispatchConfig;
		open?: boolean;
		activeRefCount?: number;
		resting?: RestingNotice[];
		conflicts?: ConflictNotice[];
		onopen: () => void;
		onclose: () => void;
		onstop: () => void;
		oncallnow?: (boutKey: string) => void;
	} = $props();

	const formatClock = (ms: number) =>
		new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
</script>

<div class="autopilot-bar">
	<div class="autopilot-summary" role="status">
		<span class="live-dot" aria-hidden="true"></span>
		<strong>{t('de_autopilot_active')}</strong>
		<span class="meta">
			{saved.pistes.length
				? t('de_autopilot_pistes_summary', { value1: writePistes(saved.pistes) })
				: t('de_autopilot_any_piste')}
		</span>
		{#if saved.autoRef !== false && activeRefCount > 0}
			<span class="meta">
				· {t('de_autopilot_refs_badge', { value1: activeRefCount })}
			</span>
		{/if}
		{#if (saved.restMinutes ?? 10) > 0}
			<span class="meta">
				· {t('de_autopilot_rest_badge', { value1: saved.restMinutes ?? 10 })}
			</span>
		{/if}
	</div>
	<div class="autopilot-actions">
		<button
			type="button"
			class="link-button"
			aria-expanded={open}
			onclick={open ? onclose : onopen}
		>
			{t('de_autopilot_settings')}
		</button>
		<button type="button" class="link-button" onclick={onstop}>
			{t('de_autopilot_stop')}
		</button>
	</div>
</div>

{#if resting.length}
	<ul data-resting tabindex="-1" class="notice-list" aria-label={t('de_autopilot_resting_heading')}>
		{#each resting as item (item.boutKey)}
			<li>
				<span>
					{t('de_autopilot_resting_item', {
						value1: item.fencerName,
						value2: formatClock(item.untilMs)
					})}
				</span>
				{#if oncallnow}<button
						type="button"
						class="link-button"
						onclick={() => oncallnow?.(item.boutKey)}
					>
						{t('de_autopilot_call_now')}
					</button>{/if}
			</li>
		{/each}
	</ul>
{/if}

{#if conflicts.length}
	<ul class="notice-list" aria-label={t('de_autopilot_conflicts_heading')}>
		{#each conflicts as item (item.boutKey)}
			<li>
				<span>
					{t('de_autopilot_conflict_item', {
						value1: item.refereeName,
						value2: item.fencerName,
						value3: item.piste
					})}
				</span>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.autopilot-bar,
	.autopilot-summary,
	.notice-list {
		display: flex;
		flex-wrap: wrap;
	}
	.autopilot-bar,
	.autopilot-summary {
		align-items: center;
	}
	.autopilot-bar,
	.notice-list {
		font-size: var(--text-sm);
	}
	.autopilot-bar {
		justify-content: space-between;
		gap: var(--space-2);
		padding: 0.6rem 0.9rem;
		margin-bottom: var(--space-2);
		background: var(--accent-soft);
		border: 1px solid var(--accent-border);
		border-radius: var(--radius);
	}
	.autopilot-summary {
		gap: 0.45rem;
		min-width: 0;
		color: var(--accent);
	}
	.live-dot {
		flex-shrink: 0;
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 50%;
		background: var(--accent);
	}
	.autopilot-summary .meta {
		color: var(--ink);
	}
	.autopilot-actions {
		display: flex;
		gap: var(--space-2);
		flex-shrink: 0;
	}
	.notice-list {
		gap: var(--space-1);
		margin: 0 0 var(--space-2);
		padding: 0;
		list-style: none;
	}
	.notice-list li {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.5rem;
		max-width: 100%;
		padding: 0.3rem 0.65rem;
		background: var(--sun-soft);
		border: 1px solid var(--sun-border);
		border-radius: var(--radius-sm);
		color: var(--sun-ink);
	}
	.notice-list button {
		flex-shrink: 0;
		white-space: nowrap;
	}
</style>
