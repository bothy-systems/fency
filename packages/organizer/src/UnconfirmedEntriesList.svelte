<script lang="ts">
	// Organiser list of guest free entries awaiting email confirmation or expired before clicking,
	// with one-click Confirm entry, Resend email, and Dismiss controls.
	import type { UnconfirmedRegistration } from './data/api.ts';
	import { useI18n } from './i18n/index.ts';

	const { t, title, locale } = useI18n();

	let {
		items,
		busy,
		onConfirm,
		onResend,
		onDismiss
	}: {
		items: UnconfirmedRegistration[];
		busy: boolean;
		onConfirm: (event: SubmitEvent) => void;
		onResend: (event: SubmitEvent) => void;
		onDismiss: (event: SubmitEvent) => void;
	} = $props();

	const formatTime = (iso: string) =>
		new Date(iso).toLocaleString(locale, {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		});
</script>

<div class="sub unconfirmed">
	<h3>{t('org_reg_unconfirmed_heading', { count: String(items.length) })}</h3>
	<p class="hint">{t('org_reg_unconfirmed_help')}</p>
	<ul class="stack">
		{#each items as item (item.id)}
			<li class="row">
				<div class="who">
					<strong>{item.given} {item.family}</strong>
					<span class="badge" class:expired={item.expired}>
						{item.expired ? t('org_reg_unconfirmed_expired') : t('org_reg_unconfirmed_awaiting')}
					</span>
					<small class="hint">
						{[title(item), item.club, item.payerEmail, formatTime(item.created)]
							.filter(Boolean)
							.join(' · ')}
					</small>
				</div>
				<div class="actions">
					<form onsubmit={onConfirm}>
						<input type="hidden" name="orderId" value={item.orderId} />
						<button class="button small" disabled={busy}>
							{t('org_reg_confirm_button')}
						</button>
					</form>
					{#if item.canResend}
						<form onsubmit={onResend}>
							<input type="hidden" name="orderId" value={item.orderId} />
							<button class="button quiet small" disabled={busy}>
								{t('org_reg_resend_button')}
							</button>
						</form>
					{/if}
					<form onsubmit={onDismiss}>
						<input type="hidden" name="orderId" value={item.orderId} />
						<button class="button quiet small" disabled={busy}>
							{t('org_reg_dismiss_button')}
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
	.unconfirmed > .hint {
		margin: 0 0 var(--space-2);
	}
	.stack {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2);
		border: 1px solid var(--rule);
		border-inline-start: 4px solid var(--warn, #b45309);
		border-radius: var(--radius-xs);
		background: var(--surface);
	}
	.who {
		min-width: 0;
		flex: 1 1 16rem;
	}
	.who small {
		display: block;
		margin-top: 2px;
		overflow-wrap: anywhere;
	}
	.badge {
		display: inline-block;
		margin-inline-start: var(--space-1);
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		font-size: var(--text-xs);
		font-weight: 700;
		color: var(--warn, #b45309);
		background: var(--warn-soft, #fffbeb);
	}
	.badge.expired {
		color: var(--bad);
		background: var(--surface);
		border: 1px solid var(--rule);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
	}
	.actions form {
		margin: 0;
	}
	.small {
		font-size: var(--text-sm);
		padding: var(--space-0) var(--space-2);
	}
</style>
