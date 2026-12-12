// Reactive Svelte 5 controller for EntrySettings.svelte.
// Owns the entries Resource, currency/window/waitlist form state, and typed saveEntries mutations
// so EntrySettings.svelte stays purely presentational.
import { paid, priceLines, readPrice, type ReviewChange } from '../entry-offer.ts';
import { isoToLocalInput } from '@fency/rules/local-datetime';
import { activePrice, datedPriceTiers } from '@fency/rules/entry-pricing';
import { formatMoney } from '@fency/organizer/money';
import { formPayload, organizerScope, type EntryEventConfig } from '../data/api.ts';
import { Resource } from '../data/resource.svelte.ts';
import type { Provided } from '../organizer.ts';

export function createEntrySettingsController(
	getId: () => string,
	organizer: Provided,
	review: ReviewChange
) {
	const { t, locale } = organizer.i18n;
	const id = $derived(getId());

	const resource = new Resource(
		() => organizer.api.competitions.getEntries(id),
		organizer.cache,
		() => [`entries:${id}`, `competition:${id}`],
		() => `${id}|${organizerScope(organizer)}`
	);
	const data = $derived(resource.data);

	let problem = $state<string>();
	let done = $state<string>();
	let savedEventId = $state<string>();
	let busy = $state(false);
	let currency = $state('gbp');
	let openAtInput = $state('');
	let closeAtInput = $state('');
	let bulkEarlyInput = $state('');
	let bulkStandardInput = $state('');
	let waitlistOn = $state<Record<string, boolean>>({});
	const tzLabel = $derived(Intl.DateTimeFormat().resolvedOptions().timeZone);

	const doneLabels: Record<string, string> = {
		settings_saved: t('entries_settings_saved'),
		event_saved: t('entries_event_saved'),
		dates_applied: t('entries_dates_applied')
	};

	const connect = (): (() => void) => resource.connect();

	let loadedId = '';
	const syncFromLoaded = (): void => {
		const loaded = resource.data;
		if (!loaded || loadedId === id) return;
		loadedId = id;
		currency = loaded.settings.currency;
		openAtInput = isoToLocalInput(loaded.settings.entriesOpenAt);
		closeAtInput = isoToLocalInput(loaded.settings.entriesCloseAt);
		waitlistOn = Object.fromEntries(
			loaded.events.map((event) => [event.id, event.waitlistEnabled])
		);
	};

	const selectPayoutAccount = (payoutId: string): void => {
		const chosen = data?.payoutAccounts.find((p) => p.id === payoutId);
		if (chosen) currency = chosen.currency;
	};

	const submit = (action: string, extra?: Record<string, string>) => async (event: SubmitEvent) => {
		const currentId = id;
		const { body } = formPayload(event);
		if (busy || !data) return;
		busy = true;
		try {
			const item = data.events.find((e) => e.id === extra?.eventId);
			const off = t('entries_event_disabled');
			if (action === 'event' && item) {
				const next = readPrice(body);
				if (!next) {
					problem = t('offer_invalid');
					return;
				}
				const before = priceLines(item, data.settings.currency, off, locale);
				const after = priceLines(next, data.settings.currency, off, locale);
				if (
					before !== after ||
					item.priceTiers?.length !== next.priceTiers?.length ||
					item.priceTiers?.some(
						(tier, i) =>
							tier.kind !== next.priceTiers?.[i]?.kind ||
							tier.until !== next.priceTiers?.[i]?.until ||
							tier.amount !== next.priceTiers?.[i]?.amount
					)
				) {
					const lines = [t('offer_saved') + ' · ' + before, t('ux_preview') + ' · ' + after];
					if (paid(next) && !data.attachedPayout?.stripeReady) lines.push(t('offer_blocked'));
					if (!(await review(organizer.i18n.title(item), lines))) return;
				}
			}
			if (action === 'settings' && data.events.some(paid)) {
				const lines: string[] = [];
				if (currency !== data.settings.currency) {
					lines.push(data.settings.currency.toUpperCase() + ' → ' + currency.toUpperCase());
					for (const ev of data.events.filter(paid))
						lines.push(
							organizer.i18n.title(ev) +
								' · ' +
								priceLines(ev, data.settings.currency, off, locale) +
								' → ' +
								priceLines(ev, currency, off, locale)
						);
				}
				if (
					body.has('payoutAccount') &&
					body.get('payoutAccount') !== (data.settings.payoutAccount ?? '')
				) {
					const payout = data.payoutAccounts.find((p) => p.id === body.get('payoutAccount'));
					lines.push(
						(data.attachedPayout?.name ?? t('entries_payout_none')) +
							' → ' +
							(payout?.name ?? t('entries_payout_none'))
					);
					if (!payout?.stripeReady) lines.push(t('offer_blocked'));
				}
				if (lines.length && !(await review(t('entries_settings_heading'), lines))) return;
			}
			if (action === 'apply_dates') {
				const early = body.get('earlyUntil') ? new Date(String(body.get('earlyUntil'))) : null;
				const standard = body.get('standardUntil')
					? new Date(String(body.get('standardUntil')))
					: null;
				if ((!early && !standard) || (early && standard && early >= standard)) {
					problem = t('offer_invalid');
					return;
				}
				const lines = [t('entries_timezone_hint', { tz: tzLabel })];
				for (const ev of data.events) {
					const priceTiers = datedPriceTiers(ev, early, standard);
					if (priceTiers)
						lines.push(
							organizer.i18n.title(ev) +
								' · ' +
								priceLines({ priceTiers, entryFee: null }, data.settings.currency, off, locale)
						);
				}
				if (!(await review(t('entries_apply_dates_heading'), lines))) return;
			}
			if (id !== currentId) return;
			const { ok, answer } = await organizer.api.competitions.saveEntries(
				currentId,
				action,
				body,
				extra
			);
			if (ok) await resource.settled();
			problem = ok ? undefined : answer?.problem;
			done = ok ? answer?.done : undefined;
			savedEventId = ok && action === 'event' ? extra?.eventId : undefined;
		} finally {
			busy = false;
		}
	};

	const priceSummary = (event: EntryEventConfig, now = new Date()): string => {
		const current = activePrice(event, now);
		if (!current) return t('entries_event_disabled');
		const label =
			current.amount === 0
				? t('entry_free_label')
				: formatMoney(current.amount, data?.settings.currency ?? currency, locale);
		return event.priceTiers?.length ? `${label} (${t('entries_tiered_badge')})` : label;
	};

	const hasPaidEvent = $derived(data?.events.some(paid) ?? false);
	const hasEnabledEvent = $derived(
		data?.events.some((event) => event.activePrice !== null) ?? false
	);

	return {
		doneLabels,
		clearSaved() {
			savedEventId = undefined;
			done = undefined;
		},
		get data() {
			return data;
		},
		get problem() {
			return problem;
		},
		get done() {
			return done;
		},
		get savedEventId() {
			return savedEventId;
		},
		get busy() {
			return busy;
		},
		get currency() {
			return currency;
		},
		set currency(value: string) {
			currency = value;
		},
		get openAtInput() {
			return openAtInput;
		},
		set openAtInput(value: string) {
			openAtInput = value;
		},
		get closeAtInput() {
			return closeAtInput;
		},
		set closeAtInput(value: string) {
			closeAtInput = value;
		},
		get bulkEarlyInput() {
			return bulkEarlyInput;
		},
		set bulkEarlyInput(value: string) {
			bulkEarlyInput = value;
		},
		get bulkStandardInput() {
			return bulkStandardInput;
		},
		set bulkStandardInput(value: string) {
			bulkStandardInput = value;
		},
		get waitlistOn() {
			return waitlistOn;
		},
		get tzLabel() {
			return tzLabel;
		},
		get hasPaidEvent() {
			return hasPaidEvent;
		},
		get hasEnabledEvent() {
			return hasEnabledEvent;
		},
		connect,
		syncFromLoaded,
		selectPayoutAccount,
		setWaitlist(eventId: string, enabled: boolean) {
			waitlistOn = { ...waitlistOn, [eventId]: enabled };
		},
		submit,
		priceSummary
	};
}

export type EntrySettingsController = ReturnType<typeof createEntrySettingsController>;
