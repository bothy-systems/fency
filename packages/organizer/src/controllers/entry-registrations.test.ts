import { access } from '../entry-offer.ts';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntrySettingsData, RegistrationsData } from '../data/api.ts';
import { createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { createEntrySettingsController } from './entry-settings.svelte.ts';
import { createRegistrationsController, parseMinorAmount } from './registrations.svelte.ts';

async function tickAsync() {
	await Promise.resolve();
	await Promise.resolve();
	flushSync();
}

function makeFormHelpers() {
	class StubForm {
		entries: FormData;
		constructor(entries: FormData) {
			this.entries = entries;
		}
	}
	const OriginalFormData = globalThis.FormData;
	class StubFormData extends OriginalFormData {
		constructor(form?: HTMLFormElement) {
			super();
			if (form instanceof StubForm) {
				for (const [k, v] of form.entries.entries()) this.set(k, v);
			}
		}
	}
	vi.stubGlobal('HTMLFormElement', StubForm);
	vi.stubGlobal('FormData', StubFormData);

	return (entries: Record<string, string>): SubmitEvent => {
		const data = new OriginalFormData();
		for (const [k, v] of Object.entries(entries)) data.set(k, v);
		return {
			preventDefault: vi.fn(),
			currentTarget: new StubForm(data) as unknown as HTMLFormElement
		} as unknown as SubmitEvent;
	};
}

describe('parseMinorAmount', () => {
	it('parses decimal amounts into minor currency units and rejects invalid values', () => {
		expect(parseMinorAmount('12.50', 'gbp')).toBe('1250');
		expect(parseMinorAmount(' 5 ', 'eur')).toBe('500');
		expect(parseMinorAmount('1000', 'jpy')).toBe('1000');
		expect(parseMinorAmount('', 'gbp')).toBeNull();
		expect(parseMinorAmount('0', 'gbp')).toBeNull();
		expect(parseMinorAmount('0.001', 'gbp')).toBeNull();
		expect(parseMinorAmount('0.4', 'jpy')).toBeNull();
		expect(parseMinorAmount('-4', 'gbp')).toBeNull();
		expect(parseMinorAmount('abc', 'gbp')).toBeNull();
	});
});

describe('createEntrySettingsController', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('loads entry settings, syncs form inputs, switches payout currency, and submits event saves', async () => {
		const payload: EntrySettingsData = {
			settings: {
				payoutAccount: 'pa_1',
				entriesOpenAt: '2026-06-01T08:00:00.000Z',
				entriesCloseAt: '2026-06-20T18:00:00.000Z',
				currency: 'gbp',
				contactEmail: 'org@example.com',
				entryNote: '',
				refundPolicy: { kind: 'no_refunds', allowWithdraw: true }
			},
			attachedPayout: {
				id: 'pa_1',
				name: 'UK Club',
				country: 'GBR',
				currency: 'gbp',
				stripeReady: true,
				ownedByMe: true
			},
			payoutAccounts: [
				{ id: 'pa_1', name: 'UK Club', country: 'GBR', currency: 'gbp', stripeReady: true },
				{ id: 'pa_2', name: 'EU Club', country: 'FRA', currency: 'eur', stripeReady: true }
			],
			events: [
				{
					id: 'e1',
					weapon: 'foil',
					gender: 'men',
					category: 'Senior',
					entryFee: 2500,
					priceTiers: [{ kind: 'early', amount: 2000, until: '2026-06-10T00:00:00.000Z' }],
					capacity: 64,
					waitlistEnabled: true,
					waitlistMode: 'automatic',
					offerHours: 24,
					activePrice: { amount: 2500, tier: 'standard', next: null },
					counts: { confirmed: 10, pending: 0, offered: 0, waitlisted: 0 }
				},
				{
					id: 'e2',
					weapon: 'foil',
					gender: 'women',
					category: 'Senior',
					entryFee: null,
					priceTiers: null,
					capacity: null,
					waitlistEnabled: false,
					waitlistMode: 'manual',
					offerHours: 24,
					activePrice: null,
					counts: { confirmed: 0, pending: 0, offered: 0, waitlisted: 0 }
				}
			],
			stripeOn: true,
			stripeStub: false
		};

		const post = vi
			.fn()
			.mockResolvedValueOnce({ ok: true, answer: { done: 'event_saved' } })
			.mockResolvedValueOnce({ ok: false, answer: { problem: 'Invalid fee' } })
			.mockRejectedValueOnce(new Error('network error'));

		const { organizer } = createStubOrganizer({
			transport: {
				read: vi.fn().mockResolvedValue(payload),
				post
			}
		});
		const submitWith = makeFormHelpers();
		const review = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);

		const { value: ctrl, cleanup } = inRoot(() =>
			createEntrySettingsController(() => 'comp-1', organizer, review)
		);
		const stop = ctrl.connect();
		try {
			await tickAsync();

			ctrl.syncFromLoaded();
			const now = new Date('2026-06-08T12:00:00Z');
			const free = { ...payload.events[1]!, entryFee: 0 };
			const mixed = { ...payload, attachedPayout: null, events: [payload.events[0]!, free] };
			expect(access(mixed, '2026-06-21', now)).toMatchObject({
				available: false,
				blocked: true,
				state: 'open'
			});
			expect(access({ ...mixed, events: [] }, '2026-06-21', now)).toMatchObject({
				enabled: false,
				available: false,
				blocked: false
			});
			const scheduled = {
				...mixed,
				events: [
					{
						...free,
						priceTiers: [
							{ kind: 'early' as const, amount: 0, until: '2026-05-30T00:00:00Z' },
							{ kind: 'standard' as const, amount: 1500, until: null }
						]
					}
				]
			};
			expect(access(scheduled, '2026-06-21', new Date('2026-05-01'))).toMatchObject({
				state: 'upcoming',
				blocked: true,
				available: false
			});
			expect(access(payload, '2026-06-21', new Date('2026-06-22'))).toMatchObject({
				state: 'closed',
				available: false
			});
			expect(access({ ...mixed, events: [free] }, '2026-06-21', now).available).toBe(true);
			expect(access(payload, '2026-06-21', now).available).toBe(true);
			expect(access(payload, '2026-06-21', new Date('2026-05-01')).available).toBe(false);
			expect(ctrl.currency).toBe('gbp');
			expect(ctrl.hasPaidEvent).toBe(true);
			expect(ctrl.hasEnabledEvent).toBe(true);
			expect(ctrl.waitlistOn).toEqual({ e1: true, e2: false });
			expect(ctrl.priceSummary(payload.events[1]!)).toBe(
				organizer.i18n.t('entries_event_disabled')
			);
			expect(ctrl.priceSummary(payload.events[0]!)).toContain(
				organizer.i18n.t('entries_tiered_badge')
			);

			ctrl.selectPayoutAccount('pa_2');
			expect(ctrl.currency).toBe('eur');

			ctrl.setWaitlist('e2', true);
			expect(ctrl.waitlistOn.e2).toBe(true);

			await ctrl.submit('event', { eventId: 'e1' })(submitWith({ entryFee: '0' }));
			expect(review).toHaveBeenCalledOnce();
			expect(post).not.toHaveBeenCalled();
			expect(ctrl.busy).toBe(false);
			// Submit an event save: verifies FormData fields, records savedEventId + done, clears busy.
			await ctrl.submit('event', { eventId: 'e1' })(submitWith({ entryFee: '25.00' }));
			expect(post).toHaveBeenCalledWith('/competitions/comp-1/entries', expect.any(FormData), [
				'entries:comp-1',
				'competition:comp-1'
			]);
			const sentBody = post.mock.calls[0]?.[1] as FormData;
			expect(sentBody.get('action')).toBe('event');
			expect(sentBody.get('eventId')).toBe('e1');
			expect(sentBody.get('entryFee')).toBe('25.00');
			expect(ctrl.done).toBe('event_saved');
			expect(ctrl.savedEventId).toBe('e1');
			expect(ctrl.problem).toBeUndefined();
			expect(ctrl.busy).toBe(false);

			// Failed save surfaces problem and clears done/savedEventId.
			await ctrl.submit('event', { eventId: 'e1' })(submitWith({ entryFee: '-1' }));
			expect(ctrl.problem).toBe('Invalid fee');
			expect(ctrl.done).toBeUndefined();
			expect(ctrl.savedEventId).toBeUndefined();
			expect(ctrl.busy).toBe(false);

			// Rejected transport promise still resets busy in finally.
			await expect(
				ctrl.submit('event', { eventId: 'e1' })(submitWith({ entryFee: '10.00' }))
			).rejects.toThrow('network error');
			expect(ctrl.busy).toBe(false);
		} finally {
			stop();
			cleanup();
		}
	});
});

describe('createRegistrationsController', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('loads registrations, filters by search and event, and validates partial refund amounts', async () => {
		const payload: RegistrationsData = {
			currency: 'gbp',
			totals: {
				gross: 5000,
				refunded: 1000,
				platformFee: 200,
				net: 3800,
				confirmed: 1,
				waitlisted: 0,
				offered: 0,
				pendingRefunds: 0
			},
			events: [
				{ id: 'e1', weapon: 'foil', gender: 'men', category: 'Senior' },
				{ id: 'e2', weapon: 'foil', gender: 'women', category: 'Senior' }
			],
			registrations: [
				{
					id: 'r1',
					orderId: 'o1',
					eventId: 'e1',
					status: 'confirmed',
					refundStatus: '',
					priceTier: 'Standard',
					amount: 2500,
					refunded: 0,
					refundRequestedAmount: null,
					offerExpiresAt: null,
					given: 'Alice',
					family: 'Smith',
					club: 'London FC',
					nation: 'GBR',
					payerEmail: 'alice@example.com',
					withdrawalReason: '',
					refundNote: '',
					weapon: 'foil',
					gender: 'men',
					category: 'Senior',
					disputeStatus: null
				},
				{
					id: 'r2',
					orderId: 'o2',
					eventId: 'e2',
					status: 'withdrawn',
					refundStatus: 'refunded',
					priceTier: 'Standard',
					amount: 2500,
					refunded: 1000,
					refundRequestedAmount: null,
					offerExpiresAt: null,
					given: 'Bob',
					family: 'Jones',
					club: 'Bristol FC',
					nation: 'GBR',
					payerEmail: 'bob@example.com',
					withdrawalReason: '',
					refundNote: '',
					weapon: 'foil',
					gender: 'women',
					category: 'Senior',
					disputeStatus: null
				}
			],
			waitlist: [],
			refundRequests: [],
			attentionOrders: []
		};

		const read = vi.fn().mockResolvedValue(payload);
		const post = vi
			.fn()
			.mockResolvedValueOnce({ ok: true, answer: { done: 'refund_issued' } })
			.mockResolvedValueOnce({ ok: false, answer: { problem: 'Already refunded' } });
		const { organizer } = createStubOrganizer({
			transport: { read, post }
		});
		const submitWith = makeFormHelpers();
		const review = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);

		const { value: ctrl, cleanup } = inRoot(() =>
			createRegistrationsController(() => 'comp-1', organizer, review)
		);
		const stop = ctrl.connect();
		try {
			await tickAsync();

			expect(ctrl.hasActivity).toBe(true);
			expect(ctrl.showFilters).toBe(true);
			expect(ctrl.filteredRegistrations).toHaveLength(2);
			expect(ctrl.statusLabel('confirmed')).toBe(organizer.i18n.t('order_status_confirmed'));
			expect(ctrl.refundLabel(payload.registrations[1]!)).toBe(
				organizer.i18n.t('org_reg_refund_partial')
			);

			ctrl.eventFilter = 'e1';
			expect(ctrl.filteredRegistrations.map((r) => r.id)).toEqual(['r1']);

			ctrl.eventFilter = '';
			ctrl.search = 'bristol';
			expect(ctrl.filteredRegistrations.map((r) => r.id)).toEqual(['r2']);

			await ctrl.submit('refund', { amountField: 'partial' })(submitWith({ partial: '-5' }));
			expect(ctrl.problem).toBe(organizer.i18n.t('refund_error_invalid_amount'));
			expect(post).not.toHaveBeenCalled();

			await ctrl.submit('refund', { amountField: 'partial' })(
				submitWith({ partial: '10.50', registrationId: 'r1' })
			);
			expect(review).toHaveBeenCalledOnce();
			expect(post).not.toHaveBeenCalled();
			expect(ctrl.busy).toBe(false);
			await ctrl.submit('refund', { amountField: 'partial' })(
				submitWith({ partial: '10.50', registrationId: 'r1' })
			);
			expect(post).toHaveBeenCalledWith(
				'/competitions/comp-1/registrations',
				expect.any(FormData),
				['registrations:comp-1', 'entries:comp-1', 'competition:comp-1']
			);
			const sentBody = post.mock.calls[0]?.[1] as FormData;
			expect(sentBody.get('action')).toBe('refund');
			expect(sentBody.get('amount')).toBe('1050');
			expect(ctrl.done).toBe('refund_issued');
			expect(ctrl.problem).toBeUndefined();

			// Failed action surfaces problem, clears done, and refreshes registrations.
			const readsBefore = read.mock.calls.length;
			await ctrl.submit('refund', { amountField: 'partial' })(submitWith({ partial: '5.00' }));
			expect(ctrl.problem).toBe('Already refunded');
			expect(ctrl.done).toBeUndefined();
			expect(ctrl.busy).toBe(false);
			expect(read.mock.calls.length).toBeGreaterThan(readsBefore);
		} finally {
			stop();
			cleanup();
		}
	});
});
