<script lang="ts">
	import { ConfirmChange, EmptyState } from '@fency/design/ui';
	let confirmChange: ConfirmChange;
	// Organiser dashboard panel for online registrations, waiting lists, refund requests,
	// discretionary/event-cancellation refunds, dispute alerts, and CSV export.
	import { useI18n } from './i18n/index.ts';
	const { title, t, locale, path: pagePath } = useI18n();
	import { decimalMoney, formatMoney } from '@fency/organizer/money';
	import { createRegistrationsController } from './controllers/registrations.svelte.ts';
	import { useOrganizer } from './organizer.ts';
	import RefundRequestsList from './RefundRequestsList.svelte';

	import { access } from './entry-offer.ts';
	import { Resource } from './data/resource.svelte.ts';
	import { organizerScope } from './data/api.ts';
	import ShareCompetition from './ShareTournament.svelte';
	import UnconfirmedEntriesList from './UnconfirmedEntriesList.svelte';
	import WaitlistTable from './WaitlistTable.svelte';

	let {
		id,
		starts,
		published = false,
		slug = '',
		name = '',
		dateLine = '',
		onOpenEntries
	}: {
		id: string;
		starts: string;
		published?: boolean;
		slug?: string;
		name?: string;
		dateLine?: string;
		onOpenEntries?: () => void;
	} = $props();
	const organizer = useOrganizer();
	const ctrl = createRegistrationsController(
		() => id,
		organizer,
		(heading, lines) => confirmChange.ask(heading, lines)
	);

	$effect(() => ctrl.connect());
	let now = $state(new Date());
	const entries = new Resource(
		() => organizer.api.competitions.getEntries(id),
		organizer.cache,
		() => [`entries:${id}`, `competition:${id}`],
		() => `${id}|${organizerScope(organizer)}`
	);
	$effect(() => {
		if (!published || !slug) return;
		const stop = entries.connect();
		const timer = setInterval(() => (now = new Date()), 60000);
		return () => {
			clearInterval(timer);
			stop();
		};
	});
</script>

<ConfirmChange
	bind:this={confirmChange}
	cancel={t('warn_edit_cancel')}
	confirm={t('warn_edit_confirm')}
/>

{#snippet share()}
	<details class="share-toggle">
		<summary>{t('share_entries_heading')}</summary>
		<div class="share-inner">
			<a
				href={`${organizer.base}${pagePath('/live/' + slug + '/enter')}`}
				target={organizer.base && '_blank'}>{t('entries_enter_online_button')}</a
			>
			<ShareCompetition {slug} {name} {dateLine} kind="entries" compact />
		</div>
	</details>
{/snippet}

{#if ctrl.data}
	{@const config = published && slug && entries.status === 'ready' ? entries.data : undefined}
	{@const offer = config && access(config, starts, now)}
	{@const data = ctrl.data}
	{#if ctrl.hasActivity}
		<section class="work-section" id="registrations" aria-labelledby="registrations-heading">
			<div class="top-row">
				<h2 id="registrations-heading">{t('org_reg_heading')}</h2>
				<a
					class="button quiet small"
					href={`${organizer.base}/api/tournaments/${id}/registrations?format=csv`}
					download
				>
					{t('org_reg_csv_download')}
				</a>
			</div>

			{#if offer?.available}{@render share()}{/if}
			{#if ctrl.done && ctrl.done in ctrl.doneLabels && !ctrl.problem}
				<p class="note" role="status">{ctrl.doneLabels[ctrl.done]}</p>
			{/if}
			{#if ctrl.problem}
				<p class="error" role="alert">{ctrl.problem}</p>
			{/if}

			<dl class="metrics">
				<div>
					<dt>{t('org_reg_gross_label')}</dt>
					<dd>{formatMoney(data.totals.gross, data.currency, locale)}</dd>
				</div>
				<div>
					<dt>{t('org_reg_refunded_label')}</dt>
					<dd>{formatMoney(data.totals.refunded, data.currency, locale)}</dd>
				</div>
				<div>
					<dt>{t('org_reg_platform_fee_label')}</dt>
					<dd>{formatMoney(data.totals.platformFee, data.currency, locale)}</dd>
				</div>
				<div>
					<dt>{t('org_reg_net_label')}</dt>
					<dd>
						<strong>{formatMoney(data.totals.net, data.currency, locale)}</strong>
						<small class="hint metric-note">{t('org_reg_net_before_stripe')}</small>
					</dd>
				</div>
			</dl>

			{#if data.attentionOrders.length}
				<div class="sub">
					<h3>{t('org_reg_alerts_heading')}</h3>
					<ul class="stack">
						{#each data.attentionOrders as order (order.id)}
							<li class="alert-row">
								<span>
									<strong>{order.payerEmail}</strong> · {formatMoney(
										order.total,
										order.currency,
										locale
									)}
									{#if order.disputeStatus}
										· {t('org_reg_dispute_badge', { status: order.disputeStatus })}
									{:else}
										· {t('order_status_attention')}
									{/if}
								</span>
								{#if order.needsAttention}
									<form onsubmit={ctrl.submit('clear_attention')}>
										<input type="hidden" name="orderId" value={order.id} />
										<button class="button quiet small" disabled={ctrl.busy}>
											{t('org_reg_mark_reviewed')}
										</button>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			{#if data.unconfirmed?.length}
				<UnconfirmedEntriesList
					items={data.unconfirmed}
					busy={ctrl.busy}
					onConfirm={ctrl.submit('confirm_unconfirmed')}
					onResend={ctrl.submit('resend_unconfirmed')}
					onDismiss={ctrl.submit('dismiss_unconfirmed')}
				/>
			{/if}

			{#if data.refundRequests.length}
				<RefundRequestsList
					items={data.refundRequests}
					currency={data.currency}
					busy={ctrl.busy}
					onApprove={ctrl.submit('approve_refund', { amountField: 'amountMajor' })}
					onDecline={ctrl.submit('decline_refund')}
				/>
			{/if}

			{#if data.waitlist.length}
				<WaitlistTable
					items={data.waitlist}
					busy={ctrl.busy}
					onOffer={ctrl.submit('offer_waitlist')}
					onRemove={ctrl.submit('remove_waitlist')}
				/>
			{/if}

			{#if data.registrations.length}
				<div class="sub">
					<h3>{t('org_reg_entrants_heading', { count: String(data.totals.confirmed) })}</h3>
					{#if ctrl.showFilters}
						<div class="reg-filters">
							<input
								type="search"
								bind:value={ctrl.search}
								placeholder={t('org_reg_search_placeholder')}
								aria-label={t('org_reg_search_placeholder')}
							/>
							{#if data.events.length > 1}
								<select bind:value={ctrl.eventFilter} aria-label={t('org_reg_event_column')}>
									<option value="">{t('org_reg_all_events')}</option>
									{#each data.events as ev (ev.id)}
										<option value={ev.id}>{title(ev)}</option>
									{/each}
								</select>
							{/if}
						</div>
					{/if}
					{#if ctrl.filteredRegistrations.length}
						<div class="scroll">
							<table>
								<thead>
									<tr>
										<th scope="col">{t('entries_fencer_column')}</th>
										<th scope="col">{t('org_reg_event_column')}</th>
										<th scope="col" class="right">{t('entries_fee_column')}</th>
										<th scope="col">{t('org_reg_status_column')}</th>
									</tr>
								</thead>
								<tbody>
									{#each ctrl.filteredRegistrations as reg (reg.id)}
										{@const refundable = Math.max(0, reg.amount - reg.refunded)}
										{@const refLabel = ctrl.refundLabel(reg)}
										<tr>
											<td>
												<strong>{reg.given} {reg.family}</strong>
												<small class="hint">
													{[reg.club, reg.payerEmail].filter(Boolean).join(' · ')}
												</small>
											</td>
											<td>{title(reg)}</td>
											<td class="right">
												{ctrl.money(reg.amount)}
												{#if reg.refunded > 0}
													<small class="hint">
														-{formatMoney(reg.refunded, data.currency, locale)}
													</small>
												{/if}
											</td>
											<td>
												<span>{ctrl.statusLabel(reg.status)}</span>
												{#if refLabel}
													<small class="hint">{refLabel}</small>
												{/if}
												{#if refundable > 0 && reg.orderId}
													<details class="refund-box">
														<summary aria-controls={`refund-row-${reg.id}`}
															>{t('org_reg_refund_toggle')}</summary
														>
													</details>
												{/if}
											</td>
										</tr>
										{#if refundable > 0 && reg.orderId}
											<tr class="refund-row" id={`refund-row-${reg.id}`}>
												<td colspan="4">
													<div class="refund-panel">
														<form
															onsubmit={ctrl.submit('refund', { amountField: 'amountMajor' })}
															class="refund-form"
														>
															<input type="hidden" name="registrationId" value={reg.id} />
															<input
																name="amountMajor"
																type="number"
																step="any"
																min="0.01"
																defaultValue={decimalMoney(refundable, data.currency)}
																aria-label={t('org_reg_refund_amount_label')}
															/>
															<input
																name="note"
																maxlength="300"
																placeholder={t('org_reg_note_placeholder')}
																aria-label={t('org_reg_note_placeholder')}
															/>
															{#if reg.status === 'confirmed'}
																<label class="check">
																	<input type="checkbox" name="withdraw" value="yes" checked />
																	{t('org_reg_withdraw_entrant_checkbox')}
																</label>
															{/if}
															<button class="button quiet small" disabled={ctrl.busy}>
																{t('org_reg_issue_refund_button')}
															</button>
														</form>
													</div>
												</td>
											</tr>
										{/if}
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						<p class="hint">{t('org_reg_no_matches')}</p>
					{/if}
				</div>
			{/if}

			{#if data.events.length && data.totals.confirmed > 0}
				<details class="sub cancel-event">
					<summary>{t('org_reg_cancel_event_toggle')}</summary>
					<p class="hint">{t('org_reg_cancel_event_help')}</p>
					<form onsubmit={ctrl.submit('cancel_event_refunds')} class="inline-forms">
						<select name="eventId" required aria-label={t('org_reg_event_column')}>
							{#each data.events as ev (ev.id)}
								<option value={ev.id}>{title(ev)}</option>
							{/each}
						</select>
						<input
							name="note"
							maxlength="300"
							placeholder={t('org_reg_note_placeholder')}
							aria-label={t('org_reg_note_placeholder')}
						/>
						<button class="button quiet small" disabled={ctrl.busy}>
							{t('org_reg_cancel_event_button')}
						</button>
					</form>
				</details>
			{/if}
		</section>
	{:else}
		<section class="work-section" id="registrations" aria-label={t('org_reg_heading')}>
			<EmptyState title={t('org_reg_empty')}>
				{#if offer?.available}
					{@render share()}
				{:else if !published || !slug || entries.status !== 'loading'}
					{#if offer?.enabled && offer.state === 'closed'}
						<p class="hint">{t('offer_closed')}</p>
					{:else if offer?.blocked}
						<p class="hint">
							{offer.state === 'open' ? t('offer_blocked_live') : t('offer_payout_draft')}
						</p>
					{:else if offer?.enabled && offer.state === 'upcoming' && config?.settings.entriesOpenAt}
						<p class="hint">
							{t('entries_open_at_label')} · {new Date(
								config.settings.entriesOpenAt
							).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
						</p>
					{/if}
					{#if onOpenEntries}
						<button type="button" class="button quiet" onclick={onOpenEntries}>
							{t('org_reg_empty_setup')}
						</button>
					{/if}
				{/if}
			</EmptyState>
		</section>
	{/if}
{/if}

<style>
	.share-toggle {
		margin-top: var(--space-2);
	}
	.share-toggle summary {
		cursor: pointer;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--accent);
	}
	.share-inner {
		margin-top: var(--space-2);
	}
	.top-row {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
	}
	h2,
	h3 {
		margin: 0;
	}
	h3 {
		font-size: var(--text);
		margin-bottom: var(--space-1);
	}
	.metrics {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
		gap: var(--space-2);
		margin: var(--space-3) 0;
		padding: var(--space-2);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
	}
	.metrics dt {
		font-size: var(--text-xs);
		color: var(--ink-soft);
	}
	.metrics dd {
		margin: 2px 0 0;
		font-size: var(--text-lg);
		font-variant-numeric: tabular-nums;
	}
	.metric-note {
		display: block;
		margin-top: 2px;
		font-weight: 400;
	}
	.reg-filters {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin-bottom: var(--space-2);
	}
	.reg-filters input {
		flex: 1 1 14rem;
		min-width: 0;
	}
	.reg-filters select {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.sub {
		margin-top: var(--space-3);
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.stack {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.alert-row {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
	}
	.alert-row > span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.inline-forms {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.inline-forms select,
	.inline-forms input {
		width: auto;
		flex: 1 1 12rem;
		min-width: 0;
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
	.right {
		text-align: end;
		white-space: nowrap;
	}
	td small {
		display: block;
		overflow-wrap: anywhere;
	}
	.refund-box {
		margin-top: 4px;
	}
	.refund-row {
		display: none;
	}
	tr:has(.refund-box[open]) + .refund-row {
		display: table-row;
	}
	.refund-row td {
		border-top: 0;
		padding-top: 0;
	}
	.refund-panel {
		contain: inline-size;
	}
	.refund-form {
		display: grid;
		gap: 4px;
		margin-top: 4px;
		max-width: 18rem;
	}
	.small {
		font-size: var(--text-sm);
		padding: var(--space-0) var(--space-2);
	}
</style>
