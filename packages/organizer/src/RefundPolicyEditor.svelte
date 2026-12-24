<script lang="ts">
	// Flexible refund policy editor with 4 one-click presets, automatic vs manual approval mode,
	// tiered withdrawal deadlines, optional fee deduction, and organiser note. Emits a hidden
	// `refundPolicy` JSON input for the surrounding settings form.
	import { untrack } from 'svelte';
	import { SegmentedTabs, type SegmentedTab } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t, locale } = useI18n();
	import {
		describeRefundPolicy,
		presetRefundPolicy,
		REFUND_PRESETS,
		type Deadline,
		type FeeDeduction,
		type RefundPolicy,
		type RefundPreset,
		type RefundTier
	} from '@fency/rules/refund-policy';
	import { decimalMoney, formatMoney, minorUnitsOf } from '@fency/organizer/money';

	let {
		currency,
		initial,
		starts = '',
		entriesCloseAt = null
	}: {
		currency: string;
		initial: RefundPolicy;
		starts?: string;
		entriesCloseAt?: string | null;
	} = $props();

	let policy = $state<RefundPolicy>(untrack(() => structuredClone($state.snapshot(initial))));

	const stripMeta = (p: RefundPolicy) => {
		const { note: _ignored, allowSubstitutions: _sub, ...rest } = p;
		return JSON.stringify(rest);
	};

	const activePreset = $derived(
		REFUND_PRESETS.find((preset) => stripMeta(presetRefundPolicy(preset)) === stripMeta(policy)) ??
			null
	);

	const preview = $derived(
		starts ? describeRefundPolicy(policy, { starts, entriesCloseAt }) : null
	);

	const formatDay = (iso: string) =>
		new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });

	const applyPreset = (preset: RefundPreset) => {
		const note = policy.note;
		const allowSubstitutions = policy.allowSubstitutions;
		policy = {
			...presetRefundPolicy(preset),
			...(allowSubstitutions === false ? { allowSubstitutions: false } : {}),
			...(note ? { note } : {})
		};
	};

	const presetLabel = (preset: RefundPreset) => {
		switch (preset) {
			case 'full_until_close':
				return t('refund_preset_full_close');
			case 'tiered_14_7':
				return t('refund_preset_tiered');
			case 'organiser_approval':
				return t('refund_preset_approval');
			case 'no_refunds':
				return t('refund_preset_none');
		}
	};

	const deadlineDays = (d: Deadline | undefined) =>
		d?.kind === 'before_start' || d?.kind === 'before_close' ? (d.days ?? 0) : 0;

	const setTierDeadlineKind = (index: number, kind: 'before_close' | 'before_start') => {
		if (policy.kind !== 'tiered') return;
		const next = [...policy.tiers];
		const row = next[index];
		if (!row) return;
		next[index] = {
			...row,
			before:
				kind === 'before_close'
					? { kind: 'before_close', days: 0 }
					: { kind: 'before_start', days: 7 }
		};
		policy = { ...policy, tiers: next };
	};

	const setTierDays = (index: number, value: string) => {
		if (policy.kind !== 'tiered') return;
		const days = Math.max(0, Math.min(365, Math.round(Number(value) || 0)));
		const next = [...policy.tiers];
		const row = next[index];
		if (!row) return;
		const kind = row.before.kind === 'before_start' ? 'before_start' : 'before_close';
		next[index] = { ...row, before: { kind, days } };
		policy = { ...policy, tiers: next };
	};

	const setTierPercent = (index: number, value: string) => {
		if (policy.kind !== 'tiered') return;
		const percent = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
		const next = [...policy.tiers];
		const row = next[index];
		if (!row) return;
		next[index] = { ...row, percent };
		policy = { ...policy, tiers: next };
	};

	const addTier = () => {
		if (policy.kind !== 'tiered' || policy.tiers.length >= 6) return;
		const extra: RefundTier = { before: { kind: 'before_start', days: 7 }, percent: 50 };
		policy = { ...policy, tiers: [...policy.tiers, extra] };
	};

	const removeTier = (index: number) => {
		if (policy.kind !== 'tiered' || policy.tiers.length <= 1) return;
		policy = { ...policy, tiers: policy.tiers.filter((_, i) => i !== index) };
	};

	const setDeductKind = (kind: FeeDeduction['kind']) => {
		if (policy.kind === 'no_refunds') return;
		const deductFee: FeeDeduction =
			kind === 'none'
				? { kind: 'none' }
				: kind === 'fixed'
					? { kind: 'fixed', amount: 0 }
					: { kind: 'percent', percent: 3 };
		policy = { ...policy, deductFee };
	};

	const setFixedDeduction = (major: string) => {
		if (policy.kind === 'no_refunds') return;
		const parsed = Number(major);
		const amount =
			Number.isFinite(parsed) && parsed >= 0
				? Math.round(parsed * 10 ** minorUnitsOf(currency))
				: 0;
		policy = { ...policy, deductFee: { kind: 'fixed', amount } };
	};

	const setPercentDeduction = (value: string) => {
		if (policy.kind === 'no_refunds') return;
		const parsed = Number(value);
		const percent = Number.isFinite(parsed) ? Math.max(0, Math.min(50, parsed)) : 0;
		policy = { ...policy, deductFee: { kind: 'percent', percent } };
	};

	const presetTabs = $derived<SegmentedTab<RefundPreset | ''>[]>(
		REFUND_PRESETS.map((preset) => ({ value: preset, label: presetLabel(preset) }))
	);

	const step = $derived(minorUnitsOf(currency) === 0 ? '1' : '0.01');
</script>

<input type="hidden" name="refundPolicy" value={JSON.stringify(policy)} />

<fieldset class="policy-box">
	<legend>{t('refund_policy_heading')}</legend>

	<div class="presets">
		<SegmentedTabs
			items={presetTabs}
			value={activePreset ?? ''}
			label={t('refund_policy_heading')}
			onchange={(next) => {
				if (next) applyPreset(next);
			}}
		/>
	</div>

	{#if policy.kind === 'no_refunds'}
		<label class="check">
			<input type="checkbox" bind:checked={policy.allowWithdraw} />
			{t('refund_allow_withdraw_label')}
		</label>
	{:else}
		{#if policy.kind === 'tiered'}
			<div class="field">
				<label for="refund-mode">{t('refund_mode_label')}</label>
				<select id="refund-mode" bind:value={policy.mode}>
					<option value="automatic">{t('refund_mode_automatic')}</option>
					<option value="manual_approval">{t('refund_mode_manual')}</option>
				</select>
			</div>

			<div class="tiers">
				{#each policy.tiers as tier, index (index)}
					<div class="tier-row">
						<div class="field">
							<label for={`rt-pct-${index}`}>{t('refund_tier_percent_label')}</label>
							<input
								id={`rt-pct-${index}`}
								type="number"
								min="0"
								max="100"
								value={tier.percent}
								oninput={(e) => setTierPercent(index, e.currentTarget.value)}
							/>
						</div>
						<div class="field">
							<label for={`rt-kind-${index}`}>{t('refund_tier_deadline_label')}</label>
							<select
								id={`rt-kind-${index}`}
								value={tier.before.kind === 'before_start' ? 'before_start' : 'before_close'}
								onchange={(e) =>
									setTierDeadlineKind(
										index,
										e.currentTarget.value === 'before_start' ? 'before_start' : 'before_close'
									)}
							>
								<option value="before_close">{t('refund_deadline_before_close')}</option>
								<option value="before_start">{t('refund_deadline_before_start')}</option>
							</select>
						</div>
						<div class="field">
							<label for={`rt-days-${index}`}>{t('refund_tier_days_label')}</label>
							<input
								id={`rt-days-${index}`}
								type="number"
								min="0"
								max="365"
								value={deadlineDays(tier.before)}
								oninput={(e) => setTierDays(index, e.currentTarget.value)}
							/>
						</div>
						{#if policy.tiers.length > 1}
							<button type="button" class="link-button danger" onclick={() => removeTier(index)}>
								{t('remove_c3812f')}
							</button>
						{/if}
					</div>
				{/each}
				{#if policy.tiers.length < 6}
					<button type="button" class="button quiet" onclick={addTier}>
						{t('refund_add_tier_button')}
					</button>
				{/if}
			</div>
		{/if}

		<div class="deduction">
			<div class="field">
				<label for="refund-deduct-kind">{t('refund_deduction_label')}</label>
				<select
					id="refund-deduct-kind"
					value={policy.deductFee.kind}
					onchange={(e) => setDeductKind(e.currentTarget.value as FeeDeduction['kind'])}
				>
					<option value="none">{t('refund_deduction_none')}</option>
					<option value="fixed">{t('refund_deduction_fixed')}</option>
					<option value="percent">{t('refund_deduction_percent')}</option>
				</select>
			</div>
			{#if policy.deductFee.kind === 'fixed'}
				<div class="field">
					<label for="refund-deduct-fixed"
						>{t('refund_deduction_amount_label', { currency: currency.toUpperCase() })}</label
					>
					<input
						id="refund-deduct-fixed"
						type="number"
						min="0"
						{step}
						value={decimalMoney(policy.deductFee.amount, currency)}
						oninput={(e) => setFixedDeduction(e.currentTarget.value)}
					/>
				</div>
			{:else if policy.deductFee.kind === 'percent'}
				<div class="field">
					<label for="refund-deduct-pct">{t('refund_deduction_percent_label')}</label>
					<input
						id="refund-deduct-pct"
						type="number"
						min="0"
						max="50"
						step="0.5"
						value={policy.deductFee.percent}
						oninput={(e) => setPercentDeduction(e.currentTarget.value)}
					/>
				</div>
			{/if}
		</div>
	{/if}

	<label class="check">
		<input
			type="checkbox"
			checked={policy.allowSubstitutions !== false}
			onchange={(e) => {
				const allowed = e.currentTarget.checked;
				const { allowSubstitutions: _ignored, ...rest } = policy;
				policy = allowed ? rest : { ...rest, allowSubstitutions: false };
			}}
		/>
		{t('refund_allow_substitutions_label')}
	</label>

	<div class="field">
		<label for="refund-note">{t('refund_note_label')}</label>
		<input
			id="refund-note"
			type="text"
			maxlength="500"
			placeholder={t('refund_note_placeholder')}
			value={policy.note ?? ''}
			oninput={(e) => {
				const trimmed = e.currentTarget.value.trim();
				policy = { ...policy, note: trimmed || undefined };
			}}
		/>
	</div>

	{#if preview}
		<div class="preview" aria-live="polite">
			<span class="preview-title">{t('refund_preview_heading')}</span>
			<ul>
				{#if preview.kind === 'no_refunds'}
					<li>{t('refund_summary_no_refunds')}</li>
				{:else}
					{#each preview.tiers as tier (tier.until + ':' + tier.percent)}
						<li>
							{t('refund_summary_tier_line', {
								percent: String(tier.percent),
								date: formatDay(tier.until)
							})}
						</li>
					{/each}
					{#if preview.kind === 'organiser_approval' && !preview.tiers.length}
						<li>{t('refund_summary_organiser_approval')}</li>
					{:else if preview.mode === 'manual_approval'}
						<li>{t('refund_summary_manual_approval')}</li>
					{:else if preview.mode === 'automatic'}
						<li>{t('refund_summary_automatic')}</li>
					{/if}
					{#if preview.deductFee.kind === 'fixed' && preview.deductFee.amount > 0}
						<li>
							{t('refund_summary_fee_fixed', {
								amount: formatMoney(preview.deductFee.amount, currency, locale)
							})}
						</li>
					{:else if preview.deductFee.kind === 'percent' && preview.deductFee.percent > 0}
						<li>
							{t('refund_summary_fee_percent', { percent: String(preview.deductFee.percent) })}
						</li>
					{/if}
				{/if}
			</ul>
		</div>
	{/if}
</fieldset>

<style>
	.policy-box {
		min-inline-size: 0;
		margin: var(--space-3) 0;
		padding: var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
	}
	legend {
		padding-inline: var(--space-1);
		font-weight: 700;
	}
	.presets {
		margin-block: var(--space-2);
	}
	.tiers {
		display: grid;
		gap: var(--space-2);
		margin-block: var(--space-2);
	}
	.tier-row {
		display: grid;
		grid-template-columns: minmax(5.5rem, 0.7fr) minmax(14rem, 1.8fr) minmax(5rem, 0.6fr) auto;
		gap: var(--space-2);
		align-items: end;
	}
	.deduction {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		gap: var(--space-2);
		align-items: end;
	}
	.tier-row :global(.field),
	.deduction :global(.field) {
		margin: 0;
		min-width: 0;
	}
	.tier-row > .link-button {
		display: inline-flex;
		align-items: center;
		min-height: var(--target);
		justify-self: start;
	}
	@media (max-width: 60rem) {
		.tier-row {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 36rem) {
		.tier-row {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.preview {
		margin-top: var(--space-2);
		padding: var(--space-2);
		background: var(--surface);
		border-radius: var(--radius-sm);
		font-size: var(--text-sm);
	}
	.preview-title {
		display: block;
		font-weight: 600;
		color: var(--ink-soft);
		margin-bottom: 4px;
	}
	.preview ul {
		margin: 0;
		padding-inline-start: var(--space-3);
		display: grid;
		gap: 2px;
	}
</style>
