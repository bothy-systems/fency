import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	calculateFeeDeduction,
	describeRefundPolicy,
	evaluateRefund,
	presetRefundPolicy,
	REFUND_PRESETS,
	validateRefundPolicy,
	type RefundPolicy
} from './refund-policy.ts';

const context = {
	starts: '2027-05-20',
	entriesCloseAt: '2027-05-15T23:59:59Z'
};

test('all built-in presets pass validation', () => {
	for (const preset of REFUND_PRESETS) {
		const policy = presetRefundPolicy(preset);
		const checked = validateRefundPolicy(policy);
		assert.equal(checked.ok, true, preset);
	}
});

test('validateRefundPolicy rejects invalid shapes, percentages, and fees', () => {
	assert.equal(validateRefundPolicy(null).ok, false);
	assert.equal(validateRefundPolicy({ kind: 'unknown' }).ok, false);
	assert.equal(
		validateRefundPolicy({
			kind: 'tiered',
			mode: 'automatic',
			cutoff: { kind: 'before_close' },
			tiers: [{ before: { kind: 'before_start', days: 7 }, percent: 150 }],
			deductFee: { kind: 'none' }
		}).ok,
		false
	);
	assert.equal(
		validateRefundPolicy({
			kind: 'tiered',
			mode: 'automatic',
			cutoff: { kind: 'before_close' },
			tiers: [{ before: { kind: 'before_start', days: 7 }, percent: 50 }],
			deductFee: { kind: 'percent', percent: 75 }
		}).ok,
		false
	);
	assert.equal(
		validateRefundPolicy({
			kind: 'no_refunds',
			allowWithdraw: 'yes'
		}).ok,
		false
	);
});

test('tiered automatic policy applies the earliest matching deadline and optional fee deduction', () => {
	const policy: RefundPolicy = {
		kind: 'tiered',
		mode: 'automatic',
		cutoff: { kind: 'before_close', days: 0 },
		tiers: [
			{ before: { kind: 'before_start', days: 7 }, percent: 50 },
			{ before: { kind: 'before_start', days: 14 }, percent: 100 }
		],
		deductFee: { kind: 'percent', percent: 2.5, fixed: 20 }
	};

	// 20 days before start (30 Apr) → 100% tier minus (2.5% of 4000 + 20 = 120)
	const early = evaluateRefund(policy, {
		...context,
		amount: 4000,
		now: new Date('2027-04-30T12:00:00Z')
	});
	assert.equal(early.canWithdraw, true);
	assert.equal(early.mode, 'automatic');
	assert.equal(early.grossRefund, 4000);
	assert.equal(early.feeDeducted, 120);
	assert.equal(early.netRefund, 3880);

	// 10 days before start (10 May) → 50% tier (2000) minus 120 = 1880
	const mid = evaluateRefund(policy, {
		...context,
		amount: 4000,
		now: new Date('2027-05-10T12:00:00Z')
	});
	assert.equal(mid.canWithdraw, true);
	assert.equal(mid.mode, 'automatic');
	assert.equal(mid.grossRefund, 2000);
	assert.equal(mid.feeDeducted, 120);
	assert.equal(mid.netRefund, 1880);

	// 6 days before start (14 May, still before close on 15 May) → can withdraw, 0 refund
	const late = evaluateRefund(policy, {
		...context,
		amount: 4000,
		now: new Date('2027-05-14T12:00:00Z')
	});
	assert.equal(late.canWithdraw, true);
	assert.equal(late.mode, 'none');
	assert.equal(late.netRefund, 0);

	// After close (16 May) → cannot self-withdraw
	const closed = evaluateRefund(policy, {
		...context,
		amount: 4000,
		now: new Date('2027-05-16T01:00:00Z')
	});
	assert.equal(closed.canWithdraw, false);
	assert.equal(closed.mode, 'none');
	assert.equal(closed.netRefund, 0);
});

test('organiser_approval returns manual_approval with suggested amount, and no_refunds never refunds', () => {
	const approval: RefundPolicy = {
		kind: 'organiser_approval',
		cutoff: { kind: 'before_close', days: 0 },
		deductFee: { kind: 'fixed', amount: 150 }
	};
	const evaluated = evaluateRefund(approval, {
		...context,
		amount: 3500,
		now: new Date('2027-05-01T12:00:00Z')
	});
	assert.equal(evaluated.canWithdraw, true);
	assert.equal(evaluated.mode, 'manual_approval');
	assert.equal(evaluated.grossRefund, 3500);
	assert.equal(evaluated.feeDeducted, 150);
	assert.equal(evaluated.netRefund, 3350);

	const noRefunds = presetRefundPolicy('no_refunds');
	const nr = evaluateRefund(noRefunds, {
		...context,
		amount: 3500,
		now: new Date('2027-05-01T12:00:00Z')
	});
	assert.equal(nr.canWithdraw, true);
	assert.equal(nr.mode, 'none');
	assert.equal(nr.netRefund, 0);
});

test('fee deduction never produces a negative refund and describeRefundPolicy orders clauses cleanly', () => {
	assert.equal(calculateFeeDeduction({ kind: 'fixed', amount: 500 }, 200, 200), 200);
	const summary = describeRefundPolicy(presetRefundPolicy('tiered_14_7'), context);
	assert.equal(summary.kind, 'tiered');
	assert.equal(summary.mode, 'automatic');
	assert.equal(summary.allowSubstitutions, true);
	assert.equal(summary.cutoffAt, '2027-05-15T23:59:59.000Z');
	assert.deepEqual(summary.tiers, [
		{ percent: 100, until: '2027-05-06T00:00:00.000Z' },
		{ percent: 50, until: '2027-05-13T00:00:00.000Z' }
	]);
});

test('allowSubstitutions defaults to true and validates explicit false cleanly', () => {
	const disabled = validateRefundPolicy({
		...presetRefundPolicy('no_refunds'),
		allowSubstitutions: false
	});
	assert.equal(disabled.ok, true);
	if (disabled.ok) {
		assert.equal(disabled.policy.allowSubstitutions, false);
		assert.equal(describeRefundPolicy(disabled.policy, context).allowSubstitutions, false);
	}
	assert.equal(
		validateRefundPolicy({
			...presetRefundPolicy('no_refunds'),
			allowSubstitutions: 'no'
		}).ok,
		false
	);
});
