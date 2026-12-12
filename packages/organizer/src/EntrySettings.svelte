<script lang="ts">
	// Online entries configuration panel on a competition page: payout account, entry windows,
	// early/standard/late pricing tiers (with "apply dates to all events"), capacity, waiting list,
	// and flexible refund policy. Shown when the paid-entries feature flag is on for this organiser.
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, title, t } = useI18n();
	import { SUPPORTED_CURRENCIES } from '@fency/rules/entry-pricing';
	import { localInputToIso } from '@fency/rules/local-datetime';
	import { createEntrySettingsController } from './controllers/entry-settings.svelte.ts';
	import { useOrganizer } from './organizer.ts';
	import PriceTiersEditor from './PriceTiersEditor.svelte';
	import RefundPolicyEditor from './RefundPolicyEditor.svelte';
	import ShareCompetition from './ShareCompetition.svelte';

	let {
		id,
		slug = '',
		name = '',
		dateLine = '',
		starts = '',
		published = true,
		onOpenLive
	}: {
		id: string;
		slug?: string;
		name?: string;
		dateLine?: string;
		starts?: string;
		published?: boolean;
		onOpenLive?: () => void;
	} = $props();
	const organizer = useOrganizer();
	const ctrl = createEntrySettingsController(() => id, organizer);

	$effect(() => ctrl.connect());
	$effect(() => ctrl.syncFromLoaded());
</script>

{#if ctrl.data}
	{@const data = ctrl.data}
	<div class="entry-settings" id="entries">
		{#if published && slug && ctrl.hasEnabledEvent}
			<section class="panel" aria-labelledby="share-entries-heading">
				<h2 id="share-entries-heading">{t('share_entries_heading')}</h2>
				<p class="hint">{t('share_entries_help')}</p>
				<ShareCompetition {slug} {name} {dateLine} kind="entries" />
			</section>
		{/if}

		{#if !published}
			<p class="unpublished-banner" role="note">
				<span>{t('entries_unpublished_notice')}</span>
				{#if onOpenLive}
					<button type="button" class="link-button" onclick={onOpenLive}>
						{t('entries_go_publish')}
					</button>
				{/if}
			</p>
		{/if}

		{#if ctrl.hasPaidEvent && !data.attachedPayout?.stripeReady}
			<p class="unpublished-banner" role="note">
				{#if data.attachedPayout && data.attachedPayout.ownedByMe}
					<span>{t('entries_stripe_pending_notice', { name: data.attachedPayout.name })}</span>
					<a class="link-button" href={pagePath(`/payouts/${data.attachedPayout.id}`)}>
						{t('entries_stripe_finish_link')}
					</a>
				{:else}
					<span>{t('entries_stripe_missing_notice')}</span>
					<a class="link-button" href={pagePath('/payouts/new')}>{t('payout_add')}</a>
				{/if}
			</p>
		{/if}

		{#if ctrl.done && ctrl.done in ctrl.doneLabels && !(ctrl.done === 'event_saved' && ctrl.savedEventId) && !ctrl.problem}
			<p class="note" role="status">{ctrl.doneLabels[ctrl.done]}</p>
		{/if}
		{#if ctrl.problem}<p class="error" role="alert">{say(ctrl.problem)}</p>{/if}

		<section class="panel" aria-labelledby="entries-heading">
			<h2 id="entries-heading">{t('entries_settings_heading')}</h2>

			<form onsubmit={ctrl.submit('settings')}>
				<details open={!!data.settings.payoutAccount || !!data.payoutAccounts.length}>
					<summary>{t('entries_payout_account_label')} · {t('payout_currency_label')}</summary>
					<div class="payout-row">
						<div class="field">
							<label for="entry-payout">{t('entries_payout_account_label')}</label>
							{#if data.attachedPayout && !data.attachedPayout.ownedByMe}
								<p class="hint">
									{t('entries_payout_other_owner', { name: data.attachedPayout.name })}
								</p>
							{:else}
								<select
									id="entry-payout"
									name="payoutAccount"
									value={data.settings.payoutAccount ?? ''}
									onchange={(e) => ctrl.selectPayoutAccount(e.currentTarget.value)}
								>
									<option value="">{t('entries_payout_none')}</option>
									{#each data.payoutAccounts as account (account.id)}
										<option value={account.id}>
											{account.name} ({account.currency.toUpperCase()} · {account.stripeReady
												? t('payout_status_ready')
												: t('payout_status_pending')})
										</option>
									{/each}
								</select>
								<small class="hint">
									{t('entries_payout_free_hint')} ·
									<a href={pagePath('/payouts/new')}>{t('payout_add')}</a>
								</small>
							{/if}
						</div>

						<div class="field">
							<label for="entry-currency">{t('payout_currency_label')}</label>
							<select id="entry-currency" name="currency" bind:value={ctrl.currency}>
								{#each SUPPORTED_CURRENCIES as code (code)}
									<option value={code}>{code.toUpperCase()}</option>
								{/each}
							</select>
						</div>
					</div>
				</details>
				<div class="grid">
					<div class="field">
						<label for="entries-open-at">{t('entries_open_at_label')}</label>
						<input id="entries-open-at" type="datetime-local" bind:value={ctrl.openAtInput} />
						<input
							type="hidden"
							name="entriesOpenAt"
							value={localInputToIso(ctrl.openAtInput) ?? ''}
						/>
					</div>

					<div class="field">
						<label for="entries-close-at">{t('entries_close_at_label')}</label>
						<input id="entries-close-at" type="datetime-local" bind:value={ctrl.closeAtInput} />
						<input
							type="hidden"
							name="entriesCloseAt"
							value={localInputToIso(ctrl.closeAtInput) ?? ''}
						/>
					</div>

					<div class="field">
						<label for="entry-contact">{t('entries_contact_email_label')}</label>
						<input
							id="entry-contact"
							name="contactEmail"
							type="email"
							autocomplete="email"
							maxlength="160"
							defaultValue={data.settings.contactEmail}
						/>
					</div>
				</div>
				<p class="hint tz-hint">{t('entries_timezone_hint', { tz: ctrl.tzLabel })}</p>

				<div class="field">
					<label for="entry-note">{t('entries_note_label')}</label>
					<textarea
						id="entry-note"
						name="entryNote"
						rows="2"
						maxlength="2000"
						defaultValue={data.settings.entryNote}></textarea>
				</div>

				<RefundPolicyEditor
					currency={ctrl.currency}
					{starts}
					entriesCloseAt={localInputToIso(ctrl.closeAtInput)}
					initial={data.settings.refundPolicy}
				/>

				<button class="button" disabled={ctrl.busy}>{t('entries_save_settings_button')}</button>
			</form>
		</section>

		{#if data.events.length}
			<section class="panel" aria-labelledby="entries-pricing-heading">
				<h2 id="entries-pricing-heading">{t('entries_event_pricing_heading')}</h2>

				{#if data.events.length > 1}
					<details class="bulk">
						<summary>{t('entries_apply_dates_heading')}</summary>
						<form onsubmit={ctrl.submit('apply_dates')}>
							<p class="hint">
								{t('entries_apply_dates_help')} · {t('entries_timezone_hint', { tz: ctrl.tzLabel })}
							</p>
							<div class="grid">
								<div class="field">
									<label for="bulk-early-until">{t('entries_early_until_label')}</label>
									<input
										id="bulk-early-until"
										type="datetime-local"
										bind:value={ctrl.bulkEarlyInput}
									/>
									<input
										type="hidden"
										name="earlyUntil"
										value={localInputToIso(ctrl.bulkEarlyInput) ?? ''}
									/>
								</div>
								<div class="field">
									<label for="bulk-standard-until">{t('entries_standard_until_label')}</label>
									<input
										id="bulk-standard-until"
										type="datetime-local"
										bind:value={ctrl.bulkStandardInput}
									/>
									<input
										type="hidden"
										name="standardUntil"
										value={localInputToIso(ctrl.bulkStandardInput) ?? ''}
									/>
								</div>
							</div>
							<button class="button quiet" disabled={ctrl.busy}
								>{t('entries_apply_dates_button')}</button
							>
						</form>
					</details>
				{/if}

				<div class="event-list">
					{#each data.events as event (event.id)}
						{@const wlEnabled = ctrl.waitlistOn[event.id] ?? event.waitlistEnabled}
						<details class="event-card">
							<summary>
								<span class="event-name">{title(event)}</span>
								<span class="meta">
									{ctrl.priceSummary(event)}
									{#if event.capacity !== null}
										· {t('entries_capacity_summary', {
											taken: String(
												event.counts.confirmed + event.counts.offered + event.counts.pending
											),
											capacity: String(event.capacity)
										})}
									{:else if event.counts.confirmed > 0}
										· {t('entries_confirmed_count', { count: String(event.counts.confirmed) })}
									{/if}
								</span>
							</summary>
							<form onsubmit={ctrl.submit('event', { eventId: event.id })}>
								<PriceTiersEditor
									idPrefix={`ev-${event.id}`}
									currency={ctrl.currency}
									initialFee={event.entryFee}
									initialTiers={event.priceTiers}
								/>
								<div class="field capacity-field">
									<label for={`cap-${event.id}`}>{t('entries_capacity_label')}</label>
									<input
										id={`cap-${event.id}`}
										name="capacity"
										type="number"
										min="1"
										max="10000"
										placeholder={t('entries_capacity_unlimited')}
										defaultValue={event.capacity !== null ? String(event.capacity) : ''}
									/>
								</div>
								<label class="check">
									<input
										type="checkbox"
										name="waitlistEnabled"
										value="yes"
										checked={wlEnabled}
										onchange={(e) => ctrl.setWaitlist(event.id, e.currentTarget.checked)}
									/>
									{t('entries_waitlist_enable_label')}
								</label>
								{#if wlEnabled}
									<div class="waitlist-grid">
										<div class="field">
											<label for={`wl-mode-${event.id}`}>{t('entries_waitlist_mode_label')}</label>
											<select
												id={`wl-mode-${event.id}`}
												name="waitlistMode"
												value={event.waitlistMode}
											>
												<option value="automatic">{t('entries_waitlist_automatic')}</option>
												<option value="manual">{t('entries_waitlist_manual')}</option>
											</select>
										</div>
										<div class="field">
											<label for={`wl-hours-${event.id}`}>{t('entries_offer_hours_label')}</label>
											<input
												id={`wl-hours-${event.id}`}
												name="offerHours"
												type="number"
												min="1"
												max="336"
												defaultValue={String(event.offerHours)}
											/>
										</div>
									</div>
								{:else}
									<input type="hidden" name="waitlistMode" value={event.waitlistMode} />
									<input type="hidden" name="offerHours" value={String(event.offerHours)} />
								{/if}
								<div class="event-actions">
									<button class="button quiet" disabled={ctrl.busy}
										>{t('entries_save_event_button')}</button
									>
									{#if ctrl.savedEventId === event.id && !ctrl.problem}
										<span class="saved-inline" role="status">{t('entries_event_saved')}</span>
									{/if}
								</div>
							</form>
						</details>
					{/each}
				</div>
			</section>
		{/if}
	</div>
{/if}

<style>
	.entry-settings {
		display: grid;
		gap: var(--space-3);
	}
	.unpublished-banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		max-width: none;
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.unpublished-banner .link-button {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--ink);
	}
	h2 {
		margin: 0 0 var(--space-2);
	}
	.payout-row {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		align-items: start;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		align-items: start;
		gap: var(--space-2);
	}
	.grid :global(.field) {
		min-width: 0;
	}
	.capacity-field {
		max-width: 14rem;
	}
	.waitlist-grid {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		align-items: start;
		gap: var(--space-2);
	}
	@media (max-width: 40rem) {
		.payout-row,
		.waitlist-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.bulk,
	.event-card {
		margin-top: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
	}
	.event-card summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		cursor: pointer;
		list-style: none;
	}
	.event-card summary::-webkit-details-marker {
		display: none;
	}
	.event-name {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-weight: 700;
	}
	.event-name::before {
		content: '▸';
		color: var(--ink-soft);
		font-size: 0.85em;
		transition: transform 0.12s ease;
	}
	.event-card[open] .event-name::before {
		transform: rotate(90deg);
	}
	.meta {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.event-card form,
	.bulk form {
		margin-top: var(--space-3);
		display: grid;
		gap: var(--space-2);
	}
	.event-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.saved-inline {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--good);
	}
</style>
