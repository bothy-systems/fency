// Pure flexible refund policy model, validation, deadline resolution, and calculation engine.
// Stored as JSONB on competitions/events and snapshotted immutably onto every entry_order at
// checkout so later organiser edits never retroactively worsen an entrant's agreed terms.

export type FeeDeduction =
	| { kind: 'none' }
	| { kind: 'fixed'; amount: number }
	| { kind: 'percent'; percent: number; fixed?: number };

export type Deadline =
	| { kind: 'before_close'; days?: number }
	| { kind: 'before_start'; days: number }
	| { kind: 'at'; date: string };

export type RefundTier = {
	before: Deadline;
	/** 0–100 integer percentage of the entry fee refundable before this deadline. */
	percent: number;
};

export type RefundPolicy =
	| {
			kind: 'no_refunds';
			allowWithdraw: boolean;
			allowSubstitutions?: boolean;
			cutoff?: Deadline;
			note?: string;
	  }
	| {
			kind: 'organiser_approval';
			allowSubstitutions?: boolean;
			cutoff: Deadline;
			suggestedTiers?: RefundTier[];
			deductFee: FeeDeduction;
			note?: string;
	  }
	| {
			kind: 'tiered';
			mode: 'automatic' | 'manual_approval';
			allowSubstitutions?: boolean;
			cutoff: Deadline;
			tiers: RefundTier[];
			deductFee: FeeDeduction;
			note?: string;
	  };

/** Self-service fencer substitution is enabled by default unless the organiser explicitly disables it. */
export const substitutionsAllowed = (policy: RefundPolicy): boolean =>
	policy.allowSubstitutions !== false;

export const REFUND_PRESETS = [
	'full_until_close',
	'tiered_14_7',
	'organiser_approval',
	'no_refunds'
] as const;
export type RefundPreset = (typeof REFUND_PRESETS)[number];

/** One-click organiser presets producing the exact same structured RefundPolicy model. */
export function presetRefundPolicy(preset: RefundPreset): RefundPolicy {
	switch (preset) {
		case 'full_until_close':
			return {
				kind: 'tiered',
				mode: 'automatic',
				cutoff: { kind: 'before_close', days: 0 },
				tiers: [{ before: { kind: 'before_close', days: 0 }, percent: 100 }],
				deductFee: { kind: 'none' }
			};
		case 'tiered_14_7':
			return {
				kind: 'tiered',
				mode: 'automatic',
				cutoff: { kind: 'before_close', days: 0 },
				tiers: [
					{ before: { kind: 'before_start', days: 14 }, percent: 100 },
					{ before: { kind: 'before_start', days: 7 }, percent: 50 }
				],
				deductFee: { kind: 'none' }
			};
		case 'organiser_approval':
			return {
				kind: 'organiser_approval',
				cutoff: { kind: 'before_close', days: 0 },
				deductFee: { kind: 'none' }
			};
		case 'no_refunds':
			return {
				kind: 'no_refunds',
				allowWithdraw: true,
				cutoff: { kind: 'before_close', days: 0 }
			};
	}
}

const DAY_MS = 86_400_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const cleanNote = (value: unknown): string | undefined => {
	if (value === undefined || value === null) return undefined;
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim().slice(0, 500);
	return trimmed || undefined;
};

function parseFeeDeduction(raw: unknown): FeeDeduction | null {
	if (!isRecord(raw) || typeof raw.kind !== 'string') return null;
	if (raw.kind === 'none') return { kind: 'none' };
	if (raw.kind === 'fixed') {
		if (
			typeof raw.amount !== 'number' ||
			!Number.isSafeInteger(raw.amount) ||
			raw.amount < 0 ||
			raw.amount > 100_000_000
		)
			return null;
		return { kind: 'fixed', amount: raw.amount };
	}
	if (raw.kind === 'percent') {
		if (
			typeof raw.percent !== 'number' ||
			!Number.isFinite(raw.percent) ||
			raw.percent < 0 ||
			raw.percent > 50
		)
			return null;
		const fixed =
			raw.fixed === undefined || raw.fixed === null
				? undefined
				: typeof raw.fixed === 'number' &&
					  Number.isSafeInteger(raw.fixed) &&
					  raw.fixed >= 0 &&
					  raw.fixed <= 100_000_000
					? raw.fixed
					: null;
		if (fixed === null) return null;
		return fixed !== undefined
			? { kind: 'percent', percent: raw.percent, fixed }
			: { kind: 'percent', percent: raw.percent };
	}
	return null;
}

function parseDeadline(raw: unknown): Deadline | null {
	if (!isRecord(raw) || typeof raw.kind !== 'string') return null;
	if (raw.kind === 'before_close') {
		if (raw.days === undefined || raw.days === null) return { kind: 'before_close', days: 0 };
		if (
			typeof raw.days !== 'number' ||
			!Number.isInteger(raw.days) ||
			raw.days < 0 ||
			raw.days > 365
		)
			return null;
		return { kind: 'before_close', days: raw.days };
	}
	if (raw.kind === 'before_start') {
		if (
			typeof raw.days !== 'number' ||
			!Number.isInteger(raw.days) ||
			raw.days < 0 ||
			raw.days > 365
		)
			return null;
		return { kind: 'before_start', days: raw.days };
	}
	if (raw.kind === 'at') {
		if (typeof raw.date !== 'string' || !Number.isFinite(Date.parse(raw.date))) return null;
		return { kind: 'at', date: new Date(Date.parse(raw.date)).toISOString() };
	}
	return null;
}

function parseTiers(raw: unknown): RefundTier[] | null {
	if (!Array.isArray(raw) || raw.length === 0 || raw.length > 6) return null;
	const tiers: RefundTier[] = [];
	for (const item of raw) {
		if (!isRecord(item)) return null;
		const before = parseDeadline(item.before);
		if (!before) return null;
		if (
			typeof item.percent !== 'number' ||
			!Number.isInteger(item.percent) ||
			item.percent < 0 ||
			item.percent > 100
		)
			return null;
		tiers.push({ before, percent: item.percent });
	}
	return tiers;
}

/** Validates and normalizes an untrusted RefundPolicy object (from DB JSONB or organiser form). */
export function validateRefundPolicy(
	raw: unknown
): { ok: true; policy: RefundPolicy } | { ok: false; reason: string } {
	if (!isRecord(raw) || typeof raw.kind !== 'string') return { ok: false, reason: 'policy_shape' };
	const note = cleanNote(raw.note);
	if (raw.note !== undefined && raw.note !== null && typeof raw.note !== 'string')
		return { ok: false, reason: 'policy_note' };
	if (
		raw.allowSubstitutions !== undefined &&
		raw.allowSubstitutions !== null &&
		typeof raw.allowSubstitutions !== 'boolean'
	)
		return { ok: false, reason: 'allow_substitutions' };
	const subPatch = raw.allowSubstitutions === false ? { allowSubstitutions: false as const } : {};

	if (raw.kind === 'no_refunds') {
		if (typeof raw.allowWithdraw !== 'boolean') return { ok: false, reason: 'allow_withdraw' };
		const cutoff =
			raw.cutoff !== undefined && raw.cutoff !== null ? parseDeadline(raw.cutoff) : undefined;
		if (raw.cutoff !== undefined && raw.cutoff !== null && !cutoff)
			return { ok: false, reason: 'policy_cutoff' };
		return {
			ok: true,
			policy: {
				kind: 'no_refunds',
				allowWithdraw: raw.allowWithdraw,
				...subPatch,
				...(cutoff ? { cutoff } : {}),
				...(note ? { note } : {})
			}
		};
	}

	if (raw.kind === 'organiser_approval') {
		const cutoff = parseDeadline(raw.cutoff);
		const deductFee = parseFeeDeduction(raw.deductFee);
		if (!cutoff) return { ok: false, reason: 'policy_cutoff' };
		if (!deductFee) return { ok: false, reason: 'policy_fee' };
		let suggestedTiers: RefundTier[] | undefined;
		if (raw.suggestedTiers !== undefined && raw.suggestedTiers !== null) {
			const parsed = parseTiers(raw.suggestedTiers);
			if (!parsed) return { ok: false, reason: 'policy_tiers' };
			suggestedTiers = parsed;
		}
		return {
			ok: true,
			policy: {
				kind: 'organiser_approval',
				...subPatch,
				cutoff,
				...(suggestedTiers ? { suggestedTiers } : {}),
				deductFee,
				...(note ? { note } : {})
			}
		};
	}

	if (raw.kind === 'tiered') {
		if (raw.mode !== 'automatic' && raw.mode !== 'manual_approval')
			return { ok: false, reason: 'policy_mode' };
		const cutoff = parseDeadline(raw.cutoff);
		const tiers = parseTiers(raw.tiers);
		const deductFee = parseFeeDeduction(raw.deductFee);
		if (!cutoff) return { ok: false, reason: 'policy_cutoff' };
		if (!tiers) return { ok: false, reason: 'policy_tiers' };
		if (!deductFee) return { ok: false, reason: 'policy_fee' };
		return {
			ok: true,
			policy: {
				kind: 'tiered',
				mode: raw.mode,
				...subPatch,
				cutoff,
				tiers,
				deductFee,
				...(note ? { note } : {})
			}
		};
	}

	return { ok: false, reason: 'policy_kind' };
}

export type PolicyContext = {
	/** Competition start date (YYYY-MM-DD). */
	starts: string;
	/** Entry close timestamp (ISO string or Date), if configured. */
	entriesCloseAt?: Date | string | null;
};

/** Resolves a policy deadline to a concrete UTC Date. */
export function resolveDeadline(deadline: Deadline, context: PolicyContext): Date | null {
	if (deadline.kind === 'at') {
		const ms = Date.parse(deadline.date);
		return Number.isFinite(ms) ? new Date(ms) : null;
	}
	const startMs = Date.parse(`${context.starts}T00:00:00Z`);
	if (deadline.kind === 'before_start') {
		return Number.isFinite(startMs) ? new Date(startMs - deadline.days * DAY_MS) : null;
	}
	// before_close: fall back to competition start if no explicit close timestamp is set.
	const closeMs =
		context.entriesCloseAt instanceof Date
			? context.entriesCloseAt.getTime()
			: context.entriesCloseAt
				? Date.parse(context.entriesCloseAt)
				: startMs;
	return Number.isFinite(closeMs) ? new Date(closeMs - (deadline.days ?? 0) * DAY_MS) : null;
}

/** Computes the fee deducted from a gross refund, clamped to [0, grossRefund]. */
export function calculateFeeDeduction(
	deductFee: FeeDeduction,
	grossRefund: number,
	originalAmount: number
): number {
	if (grossRefund <= 0 || originalAmount <= 0 || deductFee.kind === 'none') return 0;
	const raw =
		deductFee.kind === 'fixed'
			? deductFee.amount
			: Math.round((originalAmount * deductFee.percent) / 100) + (deductFee.fixed ?? 0);
	return Math.max(0, Math.min(grossRefund, raw));
}

export type RefundEvaluation = {
	canWithdraw: boolean;
	mode: 'automatic' | 'manual_approval' | 'none';
	grossRefund: number;
	feeDeducted: number;
	netRefund: number;
	appliedTier: { percent: number; until: string } | null;
};

function bestMatchingTier(
	tiers: RefundTier[],
	nowMs: number,
	context: PolicyContext
): { percent: number; until: string } | null {
	const resolved = tiers
		.flatMap((tier) => {
			const at = resolveDeadline(tier.before, context);
			return at ? [{ percent: tier.percent, atMs: at.getTime(), until: at.toISOString() }] : [];
		})
		// Earliest deadline first so generous early tiers win before tighter later tiers.
		.toSorted((a, b) => a.atMs - b.atMs || b.percent - a.percent);
	const matched = resolved.find((tier) => nowMs <= tier.atMs);
	return matched ? { percent: matched.percent, until: matched.until } : null;
}

/**
 * Evaluates whether a fencer can withdraw at `now` and what refund (if any) applies.
 */
export function evaluateRefund(
	policy: RefundPolicy,
	input: PolicyContext & { amount: number; now?: Date }
): RefundEvaluation {
	const nowMs = (input.now ?? new Date()).getTime();
	const amount = Math.max(0, Math.trunc(input.amount));

	if (policy.kind === 'no_refunds') {
		const cutoffAt = policy.cutoff ? resolveDeadline(policy.cutoff, input) : null;
		const beforeCutoff = cutoffAt === null || nowMs <= cutoffAt.getTime();
		return {
			canWithdraw: policy.allowWithdraw && beforeCutoff,
			mode: 'none',
			grossRefund: 0,
			feeDeducted: 0,
			netRefund: 0,
			appliedTier: null
		};
	}

	const cutoffAt = resolveDeadline(policy.cutoff, input);
	const canWithdraw = cutoffAt !== null && nowMs <= cutoffAt.getTime();
	if (!canWithdraw || amount === 0) {
		return {
			canWithdraw,
			mode: 'none',
			grossRefund: 0,
			feeDeducted: 0,
			netRefund: 0,
			appliedTier: null
		};
	}

	if (policy.kind === 'organiser_approval') {
		const matched = policy.suggestedTiers?.length
			? bestMatchingTier(policy.suggestedTiers, nowMs, input)
			: null;
		const percent = policy.suggestedTiers?.length ? (matched?.percent ?? 0) : 100;
		const grossRefund = Math.round((amount * percent) / 100);
		const feeDeducted = calculateFeeDeduction(policy.deductFee, grossRefund, amount);
		return {
			canWithdraw: true,
			mode: 'manual_approval',
			grossRefund,
			feeDeducted,
			netRefund: Math.max(0, grossRefund - feeDeducted),
			appliedTier: matched
		};
	}

	const matched = bestMatchingTier(policy.tiers, nowMs, input);
	if (!matched || matched.percent === 0) {
		return {
			canWithdraw: true,
			mode: 'none',
			grossRefund: 0,
			feeDeducted: 0,
			netRefund: 0,
			appliedTier: matched
		};
	}
	const grossRefund = Math.round((amount * matched.percent) / 100);
	const feeDeducted = calculateFeeDeduction(policy.deductFee, grossRefund, amount);
	const netRefund = Math.max(0, grossRefund - feeDeducted);
	return {
		canWithdraw: true,
		mode: netRefund > 0 ? policy.mode : 'none',
		grossRefund,
		feeDeducted,
		netRefund,
		appliedTier: matched
	};
}

export type PolicySummary = {
	kind: RefundPolicy['kind'];
	mode: 'automatic' | 'manual_approval' | 'none';
	allowWithdraw: boolean;
	allowSubstitutions: boolean;
	cutoffAt: string | null;
	tiers: { percent: number; until: string }[];
	deductFee: FeeDeduction;
	note: string | null;
};

/** Resolves a policy into concrete dates and clauses for localised UI and email receipts. */
export function describeRefundPolicy(policy: RefundPolicy, context: PolicyContext): PolicySummary {
	const allowSubstitutions = substitutionsAllowed(policy);
	const resolveList = (tiers: RefundTier[]) =>
		tiers
			.flatMap((tier) => {
				const at = resolveDeadline(tier.before, context);
				return at ? [{ percent: tier.percent, until: at.toISOString(), atMs: at.getTime() }] : [];
			})
			.toSorted((a, b) => a.atMs - b.atMs || b.percent - a.percent)
			.map(({ percent, until }) => ({ percent, until }));

	if (policy.kind === 'no_refunds') {
		const cutoffAt = policy.cutoff ? resolveDeadline(policy.cutoff, context) : null;
		return {
			kind: 'no_refunds',
			mode: 'none',
			allowWithdraw: policy.allowWithdraw,
			allowSubstitutions,
			cutoffAt: cutoffAt?.toISOString() ?? null,
			tiers: [],
			deductFee: { kind: 'none' },
			note: policy.note ?? null
		};
	}

	const cutoffAt = resolveDeadline(policy.cutoff, context);
	if (policy.kind === 'organiser_approval') {
		return {
			kind: 'organiser_approval',
			mode: 'manual_approval',
			allowWithdraw: true,
			allowSubstitutions,
			cutoffAt: cutoffAt?.toISOString() ?? null,
			tiers: policy.suggestedTiers ? resolveList(policy.suggestedTiers) : [],
			deductFee: policy.deductFee,
			note: policy.note ?? null
		};
	}

	return {
		kind: 'tiered',
		mode: policy.mode,
		allowWithdraw: true,
		allowSubstitutions,
		cutoffAt: cutoffAt?.toISOString() ?? null,
		tiers: resolveList(policy.tiers),
		deductFee: policy.deductFee,
		note: policy.note ?? null
	};
}
