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

	/** Whether the typed final score is one this match can end on. */
	const canSave = $derived.by(() => {
		if (
			quickA === undefined ||
			quickB === undefined ||
			!Number.isInteger(quickA) ||
			!Number.isInteger(quickB) ||
			quickA === quickB
		)
			return false;
		const [low, high] = [Math.min(quickA, quickB), Math.max(quickA, quickB)];
		if (low < 0 || high > maxScore) return false;
		if (kind === 'relay') return true;
		return stopAtFiveWins ? high === 5 : low + high === 9;
	});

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
</style>
