<script lang="ts">
	import { untrack } from 'svelte';
	import { SegmentedTabs } from '@fency/design/ui';
	import { formatMoney } from '@fency/organizer/money';

	import { useI18n } from './i18n/index.ts';
	import type { EntrySettingsController } from './controllers/entry-settings.svelte.ts';
	import type { EntryEventConfig, EntrySettingsData } from './data/api.ts';
	import { entryOffer, taken, type Price, type EntryMode } from './entry-offer.ts';
	import PriceTiersEditor from './PriceTiersEditor.svelte';
	const { title, t, locale } = useI18n();
	let {
		event,
		ctrl,
		starts,
		now,
		data,
		mode,
		onchange
	}: {
		event: EntryEventConfig;
		ctrl: EntrySettingsController;
		starts: string;
		now: Date;
		data: EntrySettingsData;
		mode: EntryMode;
		onchange: (mode: EntryMode) => void;
	} = $props();
	const wlEnabled = $derived(ctrl.waitlistOn[event.id] ?? event.waitlistEnabled);
	let capacity = $state<number | undefined>(untrack(() => event.capacity ?? undefined));
	let draft = $state<Price | null>(null);
	const price = $derived(
		mode === 'free' ? { entryFee: 0, priceTiers: null } : mode === 'paid' ? draft : null
	);
	const offer = $derived(
		price
			? entryOffer(
					price,
					capacity ?? null,
					event.counts,
					wlEnabled,
					{ ...data.settings, starts },
					now
				)
			: null
	);
	const currency = $derived(data.settings.currency);
	const needsSave = $derived(mode === 'paid' && ctrl.currency !== currency);
	const money = (amount: number) =>
		amount === 0 ? t('entry_free_label') : formatMoney(amount, currency, locale);
	const date = (iso: string) =>
		new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
</script>

<details class="event-card">
	<summary>
		<span class="event-name">{title(event)}</span>
		<span class="meta"
			><span class="saved-label">{t('offer_saved')} ·&nbsp;</span>{ctrl.priceSummary(
				event,
				now
			)}</span
		><span class="meta"
			>{#if event.capacity !== null}
				{t('entries_capacity_summary', {
					taken: String(taken(event.counts)),
					capacity: String(event.capacity)
				})}
			{:else if event.counts.confirmed > 0}
				{t('entries_confirmed_count', { count: String(event.counts.confirmed) })}
			{/if}
		</span>
	</summary>
	<form oninput={ctrl.clearSaved} onsubmit={ctrl.submit('event', { eventId: event.id })}>
		<SegmentedTabs
			label={t('entries_settings_heading')}
			items={[
				{ value: 'off', label: t('entries_event_disabled') },
				{ value: 'free', label: t('entry_free_label') },
				{ value: 'paid', label: t('payment_badge_paid') }
			]}
			value={mode}
			onchange={(next: EntryMode) => {
				ctrl.clearSaved();
				onchange(next);
			}}
		/>
		<fieldset disabled={mode !== 'paid'} hidden={mode !== 'paid'} class="fees">
			{#key JSON.stringify([event.entryFee, event.priceTiers, currency])}
				<PriceTiersEditor
					idPrefix={`ev-${event.id}`}
					{currency}
					initialFee={event.entryFee || null}
					initialTiers={event.priceTiers}
					bind:draft
				/>
			{/key}
		</fieldset>
		{#if mode !== 'paid'}
			<input type="hidden" name="entryFee" value={mode === 'free' ? '0' : ''} />
			<input type="hidden" name="priceTiers" value="" />
		{/if}
		<fieldset class="limits" hidden={mode === 'off'} disabled={mode === 'off'}>
			<div class="places">
				<div class="field capacity-field">
					<label for={`cap-${event.id}`}>{t('entries_capacity_label')}</label>
					<input
						id={`cap-${event.id}`}
						name="capacity"
						type="number"
						min="1"
						max="10000"
						placeholder={t('entries_capacity_unlimited')}
						bind:value={capacity}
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
			</div>
			{#if wlEnabled}
				<div class="waitlist-grid">
					<div class="field">
						<label for={`wl-mode-${event.id}`}>{t('entries_waitlist_mode_label')}</label>
						<select id={`wl-mode-${event.id}`} name="waitlistMode" value={event.waitlistMode}>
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
		</fieldset>
		{#if mode === 'off'}
			<input type="hidden" name="capacity" value={event.capacity ?? ''} />
			<input type="hidden" name="waitlistMode" value={event.waitlistMode} />
			<input type="hidden" name="offerHours" value={event.offerHours} />
			{#if event.waitlistEnabled}<input type="hidden" name="waitlistEnabled" value="yes" />{/if}
		{/if}
		<div class="event-actions">
			{#if mode !== 'off'}
				<div class="preview" aria-live="polite">
					<strong>{t('ux_preview')}</strong>
					{#if needsSave}
						<span>{t('entries_save_settings_button')} · {ctrl.currency.toUpperCase()}</span>
					{:else if offer?.current}
						<strong>{money(offer.current.amount)}</strong>
						<span
							>{offer.remaining === null
								? t('entries_capacity_unlimited')
								: offer.waiting
									? t('org_reg_waitlist_heading')
									: offer.remaining === 0
										? t('offer_full')
										: t('ux_remaining', { value1: String(offer.remaining) })}</span
						>
						{#if offer.state === 'closed'}<span>{t('offer_closed')}</span>
						{:else}
							{#if offer.state === 'upcoming' && data.settings.entriesOpenAt}<span
									>{t('entries_open_at_label')} · {date(data.settings.entriesOpenAt)}</span
								>{/if}
							{#if offer.current.next}<span
									>{date(offer.current.next.at)} → {money(offer.current.next.amount)}</span
								>{/if}
						{/if}
					{:else}<span>{t('offer_invalid')}</span>{/if}
				</div>
			{/if}
			<button class="button" disabled={ctrl.busy || needsSave}
				>{t('entries_save_event_button')}</button
			>
			{#if ctrl.savedEventId === event.id && !ctrl.problem}
				<span class="saved-inline" role="status">{t('entries_event_saved')}</span>
			{/if}
		</div>
	</form>
</details>

<style>
	.event-card:not([open]) .saved-label {
		display: none;
	}
	.fees,
	.limits {
		border: 0;
		padding: 0;
		margin: 0;
		min-width: 0;
	}
	.fees[hidden],
	.limits[hidden] {
		display: none;
	}
	.places {
		align-items: flex-end;
	}
	.places .field {
		margin: 0;
	}
	.places .check {
		min-height: var(--target);
		display: flex;
		align-items: center;
		margin: 0;
		gap: var(--space-1);
	}
	.waitlist-grid {
		margin-top: var(--space-2);
	}

	.event-card {
		container-type: inline-size;
		overflow-wrap: anywhere;
		font-variant-numeric: tabular-nums;
	}
	.places,
	.preview {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.preview {
		flex: 1 1 20rem;
		align-items: center;

		padding: var(--space-2) 0;
		font-size: var(--text-sm);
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
		.waitlist-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.event-card {
		padding: var(--space-2) var(--space-3);
		border-top: 1px solid var(--rule);
	}
	.event-card summary {
		display: grid;
		grid-template-columns: minmax(0, 1.6fr) minmax(0, 1.4fr) minmax(0, 1fr);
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
	.event-card form {
		margin-top: var(--space-2);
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
	@container (max-width:34rem) {
		.event-card summary {
			grid-template-columns: 1fr 1fr;
		}
		.event-name {
			grid-column: 1/-1;
		}
		.waitlist-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
