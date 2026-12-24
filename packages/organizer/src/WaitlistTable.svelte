<script module lang="ts">
	import type { Gender, Weapon } from '@fency/rules/events';

	export type WaitlistRow = {
		id: string;
		status: string;
		offerExpiresAt: string | null;
		given: string;
		family: string;
		payerEmail: string;
		weapon: Weapon;
		gender: Gender;
		category: string;
	};
</script>

<script lang="ts">
	// Organiser waiting list table with offer deadlines and manual offer/remove actions.
	import { useI18n } from './i18n/index.ts';
	const { title, t, locale } = useI18n();

	let {
		items,
		busy,
		onOffer,
		onRemove
	}: {
		items: WaitlistRow[];
		busy: boolean;
		onOffer: (event: SubmitEvent) => void;
		onRemove: (event: SubmitEvent) => void;
	} = $props();

	const formatDeadline = (iso: string) =>
		new Date(iso).toLocaleString(locale, {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		});
</script>

<div class="sub">
	<h3>{t('org_reg_waitlist_heading')}</h3>
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th scope="col">{t('entries_fencer_column')}</th>
					<th scope="col">{t('org_reg_event_column')}</th>
					<th scope="col">{t('org_reg_status_column')}</th>
					<th scope="col">{t('org_reg_actions_column')}</th>
				</tr>
			</thead>
			<tbody>
				{#each items as item (item.id)}
					<tr>
						<td>
							<strong>{item.given} {item.family}</strong>
							<small class="hint">{item.payerEmail}</small>
						</td>
						<td>{title(item)}</td>
						<td>
							{item.status === 'offered'
								? t('waitlist_status_offered')
								: t('waitlist_status_waitlisted')}
							{#if item.status === 'offered' && item.offerExpiresAt}
								<small class="hint">
									{t('waitlist_until_short', {
										deadline: formatDeadline(item.offerExpiresAt)
									})}
								</small>
							{/if}
						</td>
						<td>
							<div class="cell-actions">
								{#if item.status === 'waitlisted'}
									<form onsubmit={onOffer}>
										<input type="hidden" name="registrationId" value={item.id} />
										<button class="button quiet small" disabled={busy}>
											{t('org_reg_offer_place_button')}
										</button>
									</form>
								{/if}
								<form onsubmit={onRemove}>
									<input type="hidden" name="registrationId" value={item.id} />
									<button class="link-button danger" disabled={busy}>
										{t('org_reg_remove_waitlist_button')}
									</button>
								</form>
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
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
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	th,
	td {
		padding: var(--space-1);
		border-top: 1px solid var(--rule);
		text-align: start;
		vertical-align: top;
	}
	thead th {
		border-top: 0;
		color: var(--ink-soft);
	}
	td small {
		display: block;
		overflow-wrap: anywhere;
	}
	.cell-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		align-items: center;
	}
	.small {
		font-size: var(--text-sm);
		padding: var(--space-0) var(--space-2);
	}
</style>
