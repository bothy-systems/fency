<script lang="ts">
	// Event referee rotation picker + one-click "Fill referees" control for DE piste assignment.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { WorkingReferee } from '@fency/rules/pods';

	let {
		workingRefs,
		selectedIds,
		canFill = false,
		ontoggle,
		onfill
	}: {
		workingRefs: WorkingReferee[];
		selectedIds: Set<string>;
		canFill?: boolean;
		ontoggle: (id: string) => void;
		onfill: () => void;
	} = $props();
</script>

<div class="field">
	<span class="label-text">{t('de_pods_refs_label')}</span>
	<div class="ref-pills" role="group" aria-label={t('de_pods_refs_label')}>
		{#each workingRefs as ref (ref.id)}
			<label class="ref-pill" class:checked={selectedIds.has(ref.id)}>
				<input
					type="checkbox"
					checked={selectedIds.has(ref.id)}
					onchange={() => ontoggle(ref.id)}
				/>
				<span>{ref.label}</span>
				{#if ref.club}<small>{ref.club}</small>{/if}
			</label>
		{/each}
		{#if canFill}
			<button type="button" class="button quiet" disabled={selectedIds.size === 0} onclick={onfill}>
				{t('de_pods_fill_refs')}
			</button>
		{/if}
	</div>
</div>

<style>
	.label-text {
		display: block;
		font-weight: 700;
		font-size: var(--text-sm);
		margin-bottom: 0.35rem;
	}
	.ref-pills {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.ref-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.4rem 0.7rem;
		font: 400 var(--text-sm) / 1.2 var(--font-body);
		color: var(--ink);
		background: var(--card);
		border: 1px solid var(--control-border);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.ref-pill small {
		color: var(--ink-soft);
	}
	.ref-pill.checked {
		color: var(--accent);
		background: var(--accent-soft);
		border-color: var(--accent-border);
	}
</style>
