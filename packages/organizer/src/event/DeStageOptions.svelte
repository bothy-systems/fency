<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	import type { Round } from '@fency/rules/competition';
	const { t } = useI18n();
	let {
		stage,
		locked,
		onAlter
	}: {
		stage: Extract<Round, { kind: 'de' }>;
		locked: boolean;
		onAlter: (patch: Partial<Round>) => unknown;
	} = $props();
	const THRESHOLDS = [64, 32, 16, 8, 4, 2] as const;
</script>

<div class="more-row">
	<label>
		{t('de_video_from_label')}
		<select
			disabled={locked}
			value={stage.videoFrom ? String(stage.videoFrom) : ''}
			onchange={(picked) =>
				onAlter({
					judgesFrom: stage.judgesFrom ?? stage.videoFrom ?? 0,
					videoFrom: picked.currentTarget.value ? Number(picked.currentTarget.value) : undefined
				})}
		>
			<option value="">{t('de_threshold_off')}</option>
			{#each THRESHOLDS as size (size)}
				<option value={String(size)}>{`T${size}`}</option>
			{/each}
		</select>
	</label>
	<label>
		{t('de_judges_from')}
		<select
			disabled={locked}
			value={String(stage.judgesFrom ?? stage.videoFrom ?? 0)}
			onchange={(e) => onAlter({ judgesFrom: Number(e.currentTarget.value) })}
		>
			<option value="0">{t('de_threshold_off')}</option>
			{#each THRESHOLDS as size (size)}<option value={String(size)}>{`T${size}`}</option>{/each}
		</select>
	</label>
	<label
		>{t('de_call_room_from_label')}
		<select
			disabled={locked}
			value={stage.callRoomFrom ? String(stage.callRoomFrom) : ''}
			onchange={(picked) =>
				onAlter({
					callRoomFrom: picked.currentTarget.value ? Number(picked.currentTarget.value) : undefined
				})}
		>
			<option value="">{t('de_threshold_off')}</option>
			{#each THRESHOLDS as size (size)}
				<option value={String(size)}>{`T${size}`}</option>
			{/each}
		</select>
	</label>
	{#if stage.callRoomFrom}
		<label>
			{t('de_call_room_minutes_label')}
			<input
				type="number"
				min="5"
				max="90"
				disabled={locked}
				value={stage.callRoomMinutes ?? 20}
				onchange={(typed) =>
					onAlter({
						callRoomMinutes: Math.min(
							90,
							Math.max(5, Math.floor(Number(typed.currentTarget.value) || 20))
						)
					})}
			/>
		</label>
	{/if}

	<label
		>{t('de_minimum_rest')}<input
			type="number"
			min="0"
			max="120"
			disabled={locked}
			value={stage.minimumRest ?? 0}
			onchange={(e) => {
				const n = e.currentTarget.valueAsNumber;
				if (e.currentTarget.validity.valid && Number.isInteger(n))
					onAlter({ minimumRest: n || undefined });
				else e.currentTarget.value = String(stage.minimumRest ?? 0);
			}}
		/></label
	>
	<label class="inline-check"
		><input
			type="checkbox"
			disabled={locked}
			checked={!!stage.quarterNeutral}
			onchange={(e) => onAlter({ quarterNeutral: e.currentTarget.checked || undefined })}
		/>{t('de_quarter_neutral')}</label
	>
</div>

<style>
	.more-row {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
		align-items: end;
		gap: var(--space-2);
		margin-block: var(--space-2) var(--space-1);
	}
	label {
		display: grid;
		gap: var(--space-1);
		min-width: 0;
	}
	select,
	input[type='number'] {
		width: 100%;
		min-width: 0;
		min-height: max(var(--target), 2.5rem);
	}
	.inline-check {
		grid-column: 1/-1;
		display: flex;
		align-items: center;
	}
</style>
