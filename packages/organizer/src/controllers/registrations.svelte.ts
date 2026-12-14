// Reactive Svelte 5 controller for RegistrationsPanel.svelte.
// Owns registrations Resource, search/event filters, refund amount validation, and registration
// action mutations so RegistrationsPanel.svelte stays purely presentational.
import type { ReviewChange } from '../entry-offer.ts';
import { formatMoney, minorUnitsOf } from '@fency/organizer/money';
import { formPayload, organizerScope, type RegistrationItem } from '../data/api.ts';
import { Resource } from '../data/resource.svelte.ts';
import type { Provided } from '../organizer.ts';

export function parseMinorAmount(raw: FormDataEntryValue | null, currency: string): string | null {
	const trimmed = String(raw ?? '').trim();
	if (!trimmed) return null;
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed) || parsed <= 0) return null;
	const minor = Math.round(parsed * 10 ** minorUnitsOf(currency));
	return minor > 0 ? String(minor) : null;
}

export function createRegistrationsController(
	getId: () => string,
	organizer: Provided,
	review: ReviewChange
) {
	const { t, locale } = organizer.i18n;
	const id = $derived(getId());

	const resource = new Resource(
		() => organizer.api.competitions.getRegistrations(id),
		organizer.cache,
		() => [`registrations:${id}`, `competition:${id}`],
		() => `${id}|${organizerScope(organizer)}`
	);
	const data = $derived(resource.data);

	let problem = $state<string>();
	let done = $state<string>();
	let busy = $state(false);
	let search = $state('');
	let eventFilter = $state('');

	const doneLabels: Record<string, string> = {
		refund_issued: t('org_reg_done_refund_issued'),
		refund_declined: t('org_reg_done_refund_declined'),
		waitlist_offered: t('org_reg_done_waitlist_offered'),
		waitlist_removed: t('org_reg_done_waitlist_removed'),
		event_refunded: t('org_reg_done_event_refunded'),
		attention_cleared: t('org_reg_done_attention_cleared'),
		unconfirmed_confirmed: t('org_reg_done_unconfirmed_confirmed'),
		unconfirmed_resent: t('org_reg_done_unconfirmed_resent'),
		unconfirmed_dismissed: t('org_reg_done_unconfirmed_dismissed')
	};

	const connect = (): (() => void) => resource.connect();

	const money = (amount: number, currency = data?.currency ?? 'gbp'): string =>
		amount === 0 ? t('entry_free_label') : formatMoney(amount, currency, locale);

	const statusLabel = (status: string): string => {
		switch (status) {
			case 'confirmed':
				return t('order_status_confirmed');
			case 'withdrawn':
				return t('order_reg_withdrawn');
			case 'cancelled':
				return t('order_status_cancelled');
			case 'expired':
				return t('order_status_expired');
			case 'pending':
				return t('order_status_pending');
			default:
				return status;
		}
	};

	const refundLabel = (reg: RegistrationItem): string => {
		switch (reg.refundStatus) {
			case 'refunded':
				return reg.refunded > 0 && reg.refunded < reg.amount
					? t('org_reg_refund_partial')
					: t('org_reg_refund_full');
			case 'requested':
				return t('org_reg_refund_requested');
			case 'declined':
				return t('order_reg_refund_declined');
			default:
				return '';
		}
	};

	const submit =
		(action: string, opts: { amountField?: string } = {}) =>
		async (event: SubmitEvent) => {
			if (!data || busy) {
				event.preventDefault();
				return;
			}
			const currentId = id;
			const { body } = formPayload(event);
			const extra: Record<string, string> = {};
			if (opts.amountField) {
				const minor = parseMinorAmount(body.get(opts.amountField), data.currency);
				if (!minor) {
					problem = t('refund_error_invalid_amount');
					done = undefined;
					return;
				}
				extra.amount = minor;
			}
			busy = true;
			try {
				if (action === 'refund' || action === 'approve_refund') {
					const reg = [...data.registrations, ...data.refundRequests].find(
						(r) => r.id === body.get('registrationId')
					);
					const item = data.events.find((e) => e.id === reg?.eventId);
					const lines = [
						reg ? reg.given + ' ' + reg.family : '',
						item ? organizer.i18n.title(item) : '',
						formatMoney(Number(extra.amount), data.currency, locale)
					];
					if (body.has('withdraw')) lines.push(t('org_reg_withdraw_entrant_checkbox'));
					if (
						!(await review(
							action === 'refund'
								? t('org_reg_issue_refund_button')
								: t('org_reg_approve_refund_button'),
							lines.filter(Boolean)
						))
					)
						return;
				}
				if (action === 'cancel_event_refunds') {
					const item = data.events.find((e) => e.id === body.get('eventId'));
					if (
						!item ||
						!(await review(organizer.i18n.title(item), [t('org_reg_cancel_event_help')]))
					)
						return;
				}
				if (id !== currentId) return;
				const { ok, answer } = await organizer.api.competitions.registrationAction(
					currentId,
					action,
					body,
					extra
				);
				await (ok ? resource.settled() : resource.refresh());
				problem = ok ? undefined : answer?.problem;
				done = ok ? answer?.done : undefined;
			} finally {
				busy = false;
			}
		};

	const hasActivity = $derived(
		Boolean(
			data &&
			(data.registrations.length ||
				(data.unconfirmed?.length ?? 0) > 0 ||
				data.waitlist.length ||
				data.refundRequests.length ||
				data.attentionOrders.length)
		)
	);

	const showFilters = $derived(
		Boolean(data && (data.registrations.length >= 6 || data.events.length > 1))
	);

	const filteredRegistrations = $derived.by(() => {
		if (!data) return [];
		const q = search.trim().toLowerCase();
		return data.registrations.filter((reg) => {
			if (eventFilter && reg.eventId !== eventFilter) return false;
			if (!q) return true;
			return `${reg.given} ${reg.family} ${reg.club} ${reg.payerEmail}`.toLowerCase().includes(q);
		});
	});

	return {
		doneLabels,
		get data() {
			return data;
		},
		get problem() {
			return problem;
		},
		get done() {
			return done;
		},
		get busy() {
			return busy;
		},
		get search() {
			return search;
		},
		set search(value: string) {
			search = value;
		},
		get eventFilter() {
			return eventFilter;
		},
		set eventFilter(value: string) {
			eventFilter = value;
		},
		get hasActivity() {
			return hasActivity;
		},
		get showFilters() {
			return showFilters;
		},
		get filteredRegistrations() {
			return filteredRegistrations;
		},
		connect,
		money,
		statusLabel,
		refundLabel,
		submit
	};
}

export type RegistrationsController = ReturnType<typeof createRegistrationsController>;
