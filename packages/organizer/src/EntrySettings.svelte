<script lang="ts">
	import { ConfirmChange } from '@fency/design/ui';
	let confirmChange: ConfirmChange;
	// Online entries configuration panel on a competition page: payout account, entry windows,
	// early/standard/late pricing tiers (with "apply dates to all events"), capacity, waiting list,
	// and flexible refund policy. Shown when the paid-entries feature flag is on for this organiser.
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, t, locale } = useI18n();
	import { SUPPORTED_CURRENCIES } from '@fency/rules/entry-pricing';
	import { localInputToIso } from '@fency/rules/local-datetime';
	import { createEntrySettingsController } from './controllers/entry-settings.svelte.ts';
	import { useOrganizer } from './organizer.ts';
	import EntryEventEditor from './EntryCompetitionEditor.svelte';
	import { access, entryMode, type EntryMode } from './entry-offer.ts';
	let modes = $state<Record<string, EntryMode>>({});
	let now = $state(new Date());
	$effect(() => {
		const timer = setInterval(() => (now = new Date()), 60000);
		return () => clearInterval(timer);
	});
	import RefundPolicyEditor from './RefundPolicyEditor.svelte';
	import ShareCompetition from './ShareTournament.svelte';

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
	const ctrl = createEntrySettingsController(
		() => id,
		organizer,
		(heading, lines) => confirmChange.ask(heading, lines)
	);

	$effect(() => ctrl.connect());
	$effect(() => ctrl.syncFromLoaded());
</script>

<ConfirmChange
	bind:this={confirmChange}
	cancel={t('warn_edit_cancel')}
	confirm={t('warn_edit_confirm')}
/>

{#if ctrl.data}
	{@const data = ctrl.data}
	{@const status = access(data, starts, now)}
	{@const pricing =
		ctrl.hasPaidEvent || data.events.some((e) => (modes[e.id] ?? entryMode(e)) === 'paid')}
	<div class="entry-settings" id="entries">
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

		{#if pricing && !status.ready}
			<p class="unpublished-banner" role="note">
				<span
					>{status.blocked && published && status.state === 'open'
						? t('offer_blocked_live')
						: t('offer_payout_draft')}</span
				>
				{#if data.attachedPayout && data.attachedPayout.ownedByMe && !data.attachedPayout.stripeReady}
					<a class="link-button" href={pagePath(`/payouts/${data.attachedPayout.id}`)}>
						{t('entries_stripe_finish_link')}
					</a>
				{:else if !data.attachedPayout && data.payoutAccounts.length}
					<a href="#entry-payout">{t('entries_payout_account_label')}</a>
				{:else if !data.attachedPayout}
					<a class="link-button" href={pagePath('/payouts/new')}>{t('payout_add')}</a>
				{/if}
			</p>
		{/if}

		{#if ctrl.done && ctrl.done in ctrl.doneLabels && !(ctrl.done === 'event_saved' && ctrl.savedEventId) && !ctrl.problem}
			<p class="note" role="status">{ctrl.doneLabels[ctrl.done]}</p>
		{/if}
		{#if ctrl.problem}<p class="error" role="alert">{say(ctrl.problem)}</p>{/if}

		{#if data.events.length}
			<section class="work-section" aria-labelledby="entries-pricing-heading">
				<h2 id="entries-pricing-heading">{t('entries_event_pricing_heading')}</h2>

				{#if data.events.length > 1 && ctrl.hasPaidEvent}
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
						<EntryEventEditor
							{event}
							{ctrl}
							{starts}
							{now}
							{data}
							mode={modes[event.id] ?? entryMode(event)}
							onchange={(mode) => (modes[event.id] = mode)}
						/>{/each}
				</div>
			</section>
		{/if}
		<section class="work-section" aria-label={t('entries_settings_heading')}>
			<form class="settings" oninput={ctrl.clearSaved} onsubmit={ctrl.submit('settings')}>
				{#if !pricing}<input type="hidden" name="currency" value={data.settings.currency} />{/if}
				{#if pricing}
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
				{/if}
				<p class="hint">{t('entries_timezone_hint', { tz: ctrl.tzLabel })}</p>
				<div class="grid aligned-fields">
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
						<input
							id="entries-close-at"
							type="datetime-local"
							bind:value={ctrl.closeAtInput}
							aria-describedby={starts && !ctrl.closeAtInput ? 'default-close' : undefined}
						/>
						{#if starts && !ctrl.closeAtInput}<small id="default-close" class="hint"
								>{t('entries_default_close')} · {new Date(starts + 'T23:59:59Z').toLocaleString(
									locale,
									{
										dateStyle: 'medium',
										timeStyle: 'short'
									}
								)}</small
							>{/if}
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

				<div class="field">
					<label for="entry-note">{t('entries_note_label')}</label>
					<textarea
						id="entry-note"
						name="entryNote"
						rows="2"
						maxlength="2000"
						defaultValue={data.settings.entryNote}></textarea>
				</div>

				{#if pricing}<RefundPolicyEditor
						currency={ctrl.currency}
						{starts}
						entriesCloseAt={localInputToIso(ctrl.closeAtInput)}
						initial={data.settings.refundPolicy}
					/>
				{/if}

				<button class="button" disabled={ctrl.busy}>{t('entries_save_settings_button')}</button>
			</form>
		</section>
		{#if published && slug && status.available}
			<section class="work-section" aria-labelledby="share-entries-heading">
				<h2 id="share-entries-heading">{t('share_entries_heading')}</h2>
				<p class="hint">{t('share_entries_help')}</p>
				<ShareCompetition {slug} {name} {dateLine} kind="entries" />
			</section>
		{/if}
	</div>
{/if}

<style>
	.entry-settings {
		display: grid;
		gap: var(--space-3);
	}
	.settings {
		max-width: var(--form);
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
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
		align-items: start;
		gap: var(--space-2);
	}
	.grid :global(.field) {
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
	}
	.grid input[type='datetime-local'] {
		min-width: 0;
	}
	@media (max-width: 40rem) {
		.payout-row {
			grid-template-columns: 1fr;
		}
	}
	.bulk {
		margin-bottom: var(--space-2);
	}
	.bulk form {
		display: grid;
		gap: var(--space-2);
	}
</style>
