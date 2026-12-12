<script lang="ts">
	// Pending refund requests list inside RegistrationsPanel.svelte.
	import { useI18n } from './i18n/index.ts';
	const { title, t } = useI18n();
	import type { Gender, Weapon } from '@fency/rules/events';
	import { decimalMoney } from '@fency/organizer/money';

	export type RefundRequestItem = {
		id: string;
		given: string;
		family: string;
		payerEmail: string;
		withdrawalReason: string;
		amount: number;
		refunded: number;
		refundRequestedAmount: number | null;
		weapon: Weapon;
		gender: Gender;
		category: string;
	};

	let {
		items,
		currency,
		busy,
		onApprove,
		onDecline
	}: {
		items: RefundRequestItem[];
		currency: string;
		busy: boolean;
		onApprove: (event: SubmitEvent) => Promise<void>;
		onDecline: (event: SubmitEvent) => Promise<void>;
	} = $props();
</script>

<div class="sub">
	<h3>{t('org_reg_refund_requests_heading')}</h3>
	<ul class="stack">
		{#each items as req (req.id)}
			<li class="request-card">
				<p class="row-title">
					<strong>{req.given} {req.family}</strong> · {title(req)} · {req.payerEmail}
				</p>
				{#if req.withdrawalReason}
					<p class="hint">{req.withdrawalReason}</p>
				{/if}
				<div class="inline-forms">
					<form onsubmit={onApprove}>
						<input type="hidden" name="registrationId" value={req.id} />
						<input
							name="amountMajor"
							type="number"
							step="any"
							min="0.01"
							defaultValue={decimalMoney(
								req.refundRequestedAmount ?? Math.max(0, req.amount - req.refunded),
								currency
							)}
							aria-label={t('org_reg_refund_amount_label')}
						/>
						<input
							name="note"
							maxlength="300"
							placeholder={t('org_reg_note_placeholder')}
							aria-label={t('org_reg_note_placeholder')}
						/>
						<button class="button small" disabled={busy}>
							{t('org_reg_approve_refund_button')}
						</button>
					</form>
					<form onsubmit={onDecline}>
						<input type="hidden" name="registrationId" value={req.id} />
						<input
							name="note"
							maxlength="300"
							placeholder={t('org_reg_decline_reason_placeholder')}
							aria-label={t('org_reg_decline_reason_placeholder')}
						/>
						<button class="button quiet small" disabled={busy}>
							{t('org_reg_decline_refund_button')}
						</button>
					</form>
				</div>
			</li>
		{/each}
	</ul>
</div>

<style>
	.sub {
		margin-top: var(--space-3);
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	h3 {
		margin: 0 0 var(--space-1);
		font-size: var(--text);
	}
	.stack {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.request-card {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-2);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
	}
	.row-title {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.inline-forms {
		display: grid;
		gap: var(--space-2);
	}
	.inline-forms form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.inline-forms input:not([type='number']) {
		width: auto;
		flex: 1 1 12rem;
		min-width: 0;
	}
	.inline-forms input[type='number'] {
		width: 6rem;
		flex: none;
	}
	.small {
		font-size: var(--text-sm);
		padding: var(--space-0) var(--space-2);
	}
</style>
