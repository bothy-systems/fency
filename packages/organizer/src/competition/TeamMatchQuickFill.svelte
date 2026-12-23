<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();

	let {
		pair,
		maxScore,
		kind,
		stopAtFiveWins = false,
		quickA = $bindable(),
		quickB = $bindable(),
		onsave
	}: {
		pair: [{ id: string; name: string }, { id: string; name: string }];
		maxScore: number;
		kind: 'relay' | 'best_of_9';
		stopAtFiveWins?: boolean;
		quickA?: number;
		quickB?: number;
		onsave: (score: [number, number], winner: 0 | 1) => void;
	} = $props();

	/** Why the typed final score can't be saved yet, once both boxes have a number. */
	const problem = $derived.by(() => {
		if (quickA === undefined || quickB === undefined) return '';
		if (
			!Number.isInteger(quickA) ||
			!Number.isInteger(quickB) ||
			Math.min(quickA, quickB) < 0 ||
			Math.max(quickA, quickB) > maxScore
		) {
			return t('team_quickfill_invalid_range', { value1: maxScore });
		}
		if (quickA === quickB) return t('team_quickfill_tied');
		if (kind === 'best_of_9') {
			const [low, high] = [Math.min(quickA, quickB), Math.max(quickA, quickB)];
			if (stopAtFiveWins && high !== 5) return t('team_quickfill_need_five');
			if (!stopAtFiveWins && low + high !== 9) return t('team_quickfill_total_nine');
		}
		return '';
	});

	/** Whether the typed final score is one this match can end on. */
	const canSave = $derived(quickA !== undefined && quickB !== undefined && !problem);

	function submit(submitted: SubmitEvent) {
		submitted.preventDefault();
		const a = Number(quickA);
		const b = Number(quickB);
		if (!canSave || !Number.isInteger(a) || !Number.isInteger(b)) return;
		onsave([a, b], a > b ? 0 : 1);
	}
</script>

<form class="no-print" onsubmit={submit}>
	<div class="quick-inputs aligned-fields dense">
		<label>
			{pair[0].name}
			<input type="number" min="0" max={maxScore} bind:value={quickA} required />
		</label>
		<label>
			{pair[1].name}
			<input type="number" min="0" max={maxScore} bind:value={quickB} required />
		</label>
		<div class="quick-actions">
			<button class="button field-action" disabled={!canSave}>{t('team_save_match_result')}</button>
		</div>
	</div>
	{#if problem}
		<p class="error quick-feedback" role="alert">{problem}</p>
	{:else if kind === 'best_of_9'}
		<p class="hint quick-feedback">
			{t(stopAtFiveWins ? 'team_quickfill_hint_first_to_five' : 'team_quickfill_hint_all')}
		</p>
	{/if}
</form>

<style>
	.quick-inputs {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-1);
	}
	.quick-inputs label {
		display: grid;
		overflow-wrap: anywhere;
		min-width: 0;
		max-width: 100%;
		gap: 0.2rem;
		font-size: var(--text-sm);
	}
	.quick-inputs input {
		width: 5.5rem;
		text-align: center;
	}
	.quick-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--target);
	}
	.quick-feedback {
		margin: var(--space-2) 0 0;
	}
</style>
