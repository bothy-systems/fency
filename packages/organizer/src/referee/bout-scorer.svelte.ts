import { untrack } from 'svelte';
import { checkScore } from '@fency/rules';
import type { Card } from '@fency/rules/competition';
import type { Weapon } from '@fency/rules/events';
import { randomId } from '@fency/rules/id';
import { pBlackSide } from '../p-black.ts';
import type { useI18n } from '../i18n/index.ts';
import { createCountdownClock } from './clock.svelte.ts';

export type BoutFencer = { id: string; name: string };
export type BoutCardColour = Card['colour'];
export type BoutTap = { hit: 0 | 1 } | { both: true } | { cards: string[] };
export type BoutPhase = 'regulation' | 'break' | 'overtime';

/** FIE Technical Rules (December 2026), t.38.2, t.39.1, t.40 and t.42. */
export const BOUT_PERIOD_MS = 180_000;
export const BOUT_OVERTIME_MS = 60_000;
export const BOUT_BREAK_MS = 60_000;
export const BOUT_PASSIVITY_MS = 60_000;

export type BoutTranslate = ReturnType<typeof useI18n>['t'];

export type BoutControllerOptions = {
	sides: () => [BoutFencer, BoutFencer];
	target: () => number;
	weapon?: () => Weapon;
	isDe?: () => boolean;
	seeds: () => [number, number] | null;
	poolRanks?: () => [number | null, number | null] | undefined;
	kept: () => { hits: [number, number]; winner: 0 | 1 } | null;
	cards: () => (Card & { id: string })[];
	storage: string;
	t: BoutTranslate;
	onresult: (hits: [number, number], winner: 0 | 1) => void;
	/** `offence` is the group the referee gave for it, which goes on the score sheet (t.163). */
	oncard: (id: string, fencer: string, colour: BoutCardColour, offence?: Card['offence']) => void;
	onback: (card: string) => void;
	onclose: () => void;
	onTimeUp?: (phase: BoutPhase) => void;
	/** Whether this bout is fenced with P-cards. Without them the passivity minute stops nothing. */
	pCards?: () => boolean;
	/** A minute passed without a hit, and the bout's clock has been halted for it. */
	onPassivityUp?: () => void;
	now?: () => number;
	random?: () => number;
};

type BoutMeta = {
	phase: BoutPhase;
	period: number;
	priority: 0 | 1 | null;
	sabreBreakDone: boolean;
	/** What the clock read when the sabre break began, to go back to if that hit is undone. */
	sabreBreakLeft?: number;
};

const defaultMeta = (): BoutMeta => ({
	phase: 'regulation',
	period: 1,
	priority: null,
	sabreBreakDone: false
});

/**
 * Controller for the referee phone individual bout scorer (`Bout.svelte`).
 * Persists taps, period/priority metadata, and countdown clocks in `localStorage`,
 * handles FIE 1:00 priority overtime, DE periods & 1:00 rest breaks, passivity
 * sub-timer, FIE t.124 non-combativity (P-red then P-black), thumb debounce,
 * and result confirmation.
 */
export function createBoutController(options: BoutControllerOptions) {
	const now = options.now ?? Date.now;
	const random = options.random ?? Math.random;
	const storageKey = options.storage;
	const metaKey = `${storageKey}-meta`;

	const readTaps = (): BoutTap[] => {
		try {
			const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
			if (!Array.isArray(parsed)) return [];
			const valid: BoutTap[] = [];
			for (const item of parsed) {
				if (typeof item !== 'object' || item === null) continue;
				if ('hit' in item && (item.hit === 0 || item.hit === 1)) {
					valid.push({ hit: item.hit });
				} else if ('both' in item && item.both === true) {
					valid.push({ both: true });
				} else if (
					'cards' in item &&
					Array.isArray(item.cards) &&
					item.cards.every((c: unknown): c is string => typeof c === 'string')
				) {
					valid.push({ cards: item.cards });
				}
			}
			return valid;
		} catch {
			return [];
		}
	};

	const readMeta = (): BoutMeta => {
		try {
			const parsed: unknown = JSON.parse(localStorage.getItem(metaKey) ?? '');
			if (typeof parsed !== 'object' || parsed === null) return defaultMeta();
			const rawPhase = 'phase' in parsed ? parsed.phase : undefined;
			const rawPeriod = 'period' in parsed ? parsed.period : undefined;
			const rawPriority = 'priority' in parsed ? parsed.priority : undefined;
			const rawSabre = 'sabreBreakDone' in parsed ? parsed.sabreBreakDone : undefined;
			const phase: BoutPhase =
				rawPhase === 'break' || rawPhase === 'overtime' ? rawPhase : 'regulation';
			const period =
				typeof rawPeriod === 'number' && Number.isInteger(rawPeriod) && rawPeriod >= 1
					? Math.min(3, rawPeriod)
					: 1;
			const priority: 0 | 1 | null = rawPriority === 0 || rawPriority === 1 ? rawPriority : null;
			const sabreBreakDone = rawSabre === true;
			const rawLeft = 'sabreBreakLeft' in parsed ? parsed.sabreBreakLeft : undefined;
			const sabreBreakLeft =
				typeof rawLeft === 'number' && Number.isFinite(rawLeft) ? rawLeft : undefined;
			return { phase, period, priority, sabreBreakDone, sabreBreakLeft };
		} catch {
			return defaultMeta();
		}
	};

	let taps = $state<BoutTap[]>(readTaps());
	let meta = $state<BoutMeta>(readMeta());
	let cleared = false;

	$effect(() => {
		const serialized = JSON.stringify(taps);
		if (cleared) return;
		try {
			localStorage.setItem(storageKey, serialized);
		} catch {
			// Ignore storage errors.
		}
	});

	$effect(() => {
		const serialized = JSON.stringify(meta);
		if (cleared) return;
		try {
			localStorage.setItem(metaKey, serialized);
		} catch {
			// Ignore storage errors.
		}
	});

	const weapon = $derived<Weapon>(options.weapon?.() ?? 'foil');
	const isDe = $derived(options.isDe?.() ?? false);
	// t.39.1 and t.40.1: three periods for 15 hits, at every weapon. t.42: two for 10.
	const totalPeriods = $derived(
		!isDe || options.target() <= 5 ? 1 : options.target() <= 10 ? 2 : 3
	);
	// At sabre only the first period can end on hits: 8 of 15 (t.39.1) or 5 of 10 (t.42).
	const sabreBreakAt = $derived(
		weapon !== 'sabre' || !isDe
			? null
			: options.target() >= 15
				? 8
				: options.target() === 10
					? 5
					: null
	);

	const passivityClock = createCountdownClock({
		periodMs: BOUT_PASSIVITY_MS,
		storageKey: `${storageKey}-passivity`,
		onZero: () => handlePassivityZero()
	});

	const boutClock = createCountdownClock({
		periodMs: BOUT_PERIOD_MS,
		storageKey: `${storageKey}-clock`,
		onZero: () => handleClockZero()
	});

	const clock = {
		get running() {
			return boutClock.running;
		},
		get remainingMs() {
			return boutClock.remainingMs;
		},
		get formatted() {
			return boutClock.formatted;
		},
		halt() {
			boutClock.halt();
			passivityClock.halt();
		},
		allez() {
			if (boutClock.remainingMs <= 0) return;
			boutClock.allez();
			if (meta.phase === 'regulation' && passivityClock.remainingMs > 0) passivityClock.allez();
		},
		toggle() {
			if (boutClock.running) {
				passivityClock.halt();
				boutClock.stop();
			} else clock.allez();
		},
		reset(ms = BOUT_PERIOD_MS) {
			boutClock.reset(ms);
			passivityClock.halt();
		},
		set(ms: number) {
			boutClock.set(ms);
			passivityClock.halt();
		},
		adjust(deltaMs: number) {
			boutClock.adjust(deltaMs);
			passivityClock.halt();
		},
		clearStorage() {
			boutClock.clearStorage();
			passivityClock.clearStorage();
		}
	};

	const held = (side: 0 | 1, colour: BoutCardColour) =>
		options
			.cards()
			.filter((card) => card.fencer === options.sides()[side].id && card.colour === colour).length;

	const scoreFor = (side: 0 | 1) =>
		taps.filter((made) => 'both' in made || ('hit' in made && made.hit === side)).length +
		held(side === 0 ? 1 : 0, 'red') +
		held(side === 0 ? 1 : 0, 'p-red');

	const score = $derived<[number, number]>([scoreFor(0), scoreFor(1)]);
	const overtime = $derived(meta.phase === 'overtime');
	const onBreak = $derived(meta.phase === 'break');

	// FIE t.38.1.b (pool épée at 4–4) and t.40.3 (priority minute).
	// A double cannot end a bout tied at target or change the score during priority OT.
	const canDouble = $derived(
		!onBreak &&
			!overtime &&
			score.every((hits) => hits < options.target()) &&
			!score.every((hits) => hits === options.target() - 1)
	);

	const excluded = $derived(([0, 1] as const).find((side) => held(side, 'black')));
	const lost = $derived(([0, 1] as const).find((side) => held(side, 'p-black')));

	// FIE t.124.1.b (August/December 2026): higher initial seed (or distinct entry ranking in
	// pools) holds the P-black tie-break advantage (`P+`).
	const pBlackAdvantage = $derived.by<0 | 1 | null>(() => {
		if (options.pCards && !options.pCards()) return null;
		const [rank0, rank1] = options.poolRanks?.() ?? [null, null];
		const ranked = rank0 !== null && rank1 !== null && rank0 !== rank1;
		const by: [number, number] | null = ranked ? [rank0, rank1] : options.seeds();
		if (!by || by[0] === by[1]) return null;
		return pBlackSide(by);
	});

	// FIE t.124.1 and t.124.3.a,d (August 2026, pp. 40–41). The referee judges
	// the minute, including resets for off-target and annulled hits.
	const stalled = $derived.by(() => {
		const target = options.target();
		const sides = options.sides();
		const [rank0, rank1] = options.poolRanks?.() ?? [null, null];
		const seeds = options.seeds();
		if (score[0] === target - 1 && score[1] === target - 1)
			return {
				says: options.t('no_pcards_at_3d0f73', {
					value1: score[0],
					value2: score[1]
				}),
				to: [] as (0 | 1)[]
			};
		if (!held(0, 'p-red'))
			return {
				says: options.t('a_minute_with_e70454', { value1: score[0] + 1, value2: score[1] + 1 }),
				button: options.t('give_both_a_43e71d'),
				colour: 'p-red' as const,
				to: [0, 1] as (0 | 1)[]
			};
		const level = score[0] === score[1];
		const ranked = rank0 !== null && rank1 !== null && rank0 !== rank1;
		const by: [number, number] | null = ranked ? [rank0, rank1] : seeds;
		// FIE t.124.1.b only needs the initial order to break a tie.
		if (level && pBlackAdvantage === null) return { says: '', to: [] as (0 | 1)[] };
		const behind = level ? (pBlackAdvantage === 0 ? 1 : 0) : score[0] < score[1] ? 0 : 1;
		const against =
			by && level
				? options.t('value1_against_value2_46ddcc', {
						value1: by[behind],
						value2: by[behind === 0 ? 1 : 0]
					})
				: '';
		const why = !level
			? options.t('is_behind_c96b7d')
			: ranked
				? options.t('is_ranked_lower_06afdd', { value1: against })
				: options.t('is_the_lower_c9eccb', { value1: against });
		return {
			says: options.t('a_second_minute_f1124c', {
				value1: sides[behind].name,
				value2: why,
				value3: sides[behind === 0 ? 1 : 0].name
			}),
			button: options.t('give_value1_a_637b85', { value1: sides[behind].name }),
			colour: 'p-black' as const,
			to: [behind] as (0 | 1)[]
		};
	});

	let stalling = $state(false);
	let carding = $state<0 | 1 | null>(null);
	let priorityOpen = $state(false);
	const sent = untrack(() => options.kept());
	let ending = $state(sent !== null);
	let typed = $state<[string, string]>(
		sent ? [String(sent.hits[0]), String(sent.hits[1])] : ['', '']
	);

	// The confirmation is editable. If a penalty changes while it is open,
	// require a fresh review before dispatching even a manually corrected result.
	const basis = $derived(`${score[0]},${score[1]},${lost},${excluded}`);
	let confirmed = $state(untrack(() => basis));
	let original = $state<[number, number] | null>(null);
	const stale = $derived(ending && confirmed !== basis);
	function review() {
		if (!stale) return;
		for (const side of [0, 1] as const) {
			if (original && typed[side] === String(original[side])) typed[side] = String(score[side]);
		}
		if (original) original = [...score];
		confirmed = basis;
	}

	function end() {
		clock.halt();
		priorityOpen = false;
		confirmed = basis;
		original = [...score];
		typed = [String(score[0]), String(score[1])];
		ending = true;
	}

	function startBreak() {
		cleared = false;
		clock.halt();
		priorityOpen = false;
		meta = { ...meta, phase: 'break' };
		boutClock.reset(BOUT_BREAK_MS);
	}

	function finishBreak() {
		cleared = false;
		clock.halt();
		const next = meta.period < totalPeriods ? meta.period + 1 : meta.period;
		meta = { ...meta, phase: 'regulation', period: next };
		boutClock.reset(BOUT_PERIOD_MS);
		passivityClock.reset(BOUT_PASSIVITY_MS);
	}

	function setPeriod(period: number) {
		const clamped = Math.max(1, Math.min(totalPeriods, period));
		cleared = false;
		clock.halt();
		priorityOpen = false;
		meta = { ...meta, phase: 'regulation', period: clamped, priority: null };
		boutClock.reset(BOUT_PERIOD_MS);
		passivityClock.reset(BOUT_PASSIVITY_MS);
	}

	function drawPriority(side?: 0 | 1) {
		if (score[0] !== score[1]) return;
		cleared = false;
		clock.halt();
		const chosen: 0 | 1 = side ?? (random() < 0.5 ? 0 : 1);
		meta = { ...meta, phase: 'overtime', priority: chosen };
		priorityOpen = false;
		boutClock.reset(BOUT_OVERTIME_MS);
		passivityClock.reset(BOUT_PASSIVITY_MS);
	}

	function exitOvertime() {
		cleared = false;
		clock.halt();
		meta = { ...meta, phase: 'regulation', priority: null };
		boutClock.reset(BOUT_PERIOD_MS);
		passivityClock.reset(BOUT_PASSIVITY_MS);
	}

	function resetPassivity() {
		const shouldRun = boutClock.running && meta.phase === 'regulation';
		passivityClock.reset(BOUT_PASSIVITY_MS);
		if (shouldRun) passivityClock.allez();
	}

	/** FIE t.124.1. A minute without a hit: halt, so the referee can give the P-cards. */
	function handlePassivityZero() {
		if (!boutClock.running || !(options.pCards?.() ?? true) || !stalled.to.length) return;
		// Both can run out together, and then it's the period's end that counts.
		boutClock.stop();
		if (boutClock.remainingMs) options.onPassivityUp?.();
	}

	function handleClockZero() {
		passivityClock.halt();
		const phaseAtZero = meta.phase;
		options.onTimeUp?.(phaseAtZero);
		if (phaseAtZero === 'break') {
			finishBreak();
			return;
		}
		if (phaseAtZero === 'overtime') {
			if (meta.priority !== null) end();
			return;
		}
		// t.40.3: priority is only for a tie at the end of the last period.
		if (meta.period < totalPeriods) return;
		if (score[0] === score[1]) {
			priorityOpen = true;
		}
	}

	/** A hit or a penalty hit can end the first period at sabre (t.39.1, t.42, t.162.2). */
	function breakForSabre() {
		if (
			sabreBreakAt === null ||
			meta.sabreBreakDone ||
			meta.phase !== 'regulation' ||
			meta.period !== 1 ||
			Math.max(...score) < sabreBreakAt
		)
			return;
		meta = { ...meta, sabreBreakDone: true, sabreBreakLeft: boutClock.remainingMs };
		startBreak();
	}

	let tapped = { what: '', at: 0 };
	function tap(made: BoutTap) {
		if (onBreak) return;
		if ('both' in made && !canDouble) return;
		const current = { what: JSON.stringify(made), at: now() };
		const bounced = current.what === tapped.what && current.at - tapped.at < 300;
		tapped = current;
		if (bounced) return;
		cleared = false;
		clock.halt();
		passivityClock.reset(BOUT_PASSIVITY_MS);
		taps.push(made);
		if (meta.phase === 'overtime') {
			end();
			return;
		}
		if (Math.max(...score) >= options.target()) {
			end();
			return;
		}
		breakForSabre();
	}

	function undo() {
		tapped = { what: '', at: 0 };
		const last = taps.pop();
		if (last && 'cards' in last) {
			// A restored tap can outlive the active card. Consume just this tap,
			// never the preceding hit or a card with a recorded decision.
			for (const id of last.cards) {
				const card = options.cards().find((one) => one.id === id);
				if (card && !card.appeal && !card.reported) options.onback(id);
			}
		}
		if (sabreBreakAt !== null && meta.sabreBreakDone && Math.max(...score) < sabreBreakAt) {
			const left = meta.sabreBreakLeft ?? BOUT_PERIOD_MS;
			meta = { ...defaultMeta() };
			boutClock.reset(left);
		}
	}

	/** Gives a card to one fencer, or the same to both: one tap to undo. */
	function give(to: (0 | 1)[], colour: BoutCardColour, offence?: Card['offence']) {
		cleared = false;
		clock.halt();
		if (colour === 'red' || colour === 'p-red') passivityClock.reset(BOUT_PASSIVITY_MS);
		const sides = options.sides();
		const given = to.map((side) => {
			const id = `${new Date(now()).toISOString()}-${randomId().slice(0, 8)}`;
			options.oncard(id, sides[side].id, colour, offence);
			return id;
		});
		taps.push({ cards: given });
		carding = null;
		stalling = false;
		if (colour === 'p-black' || Math.max(...score) >= options.target()) end();
		else breakForSabre();
	}

	const final = $derived<[number, number]>([Number(typed[0]), Number(typed[1])]);
	const problem = $derived(
		typed.some((hits) => hits === '' || hits == null)
			? options.t('type_both_scores_8d5186')
			: checkScore(
					final,
					(lost === undefined ? final[0] >= final[1] : lost === 1) ? 'left' : 'right',
					options.target()
				)
	);

	// t.38.2.b–c and t.40.3–4. A priority result preserves the actual tied score.
	function send(winner: 0 | 1) {
		if (
			!ending ||
			stale ||
			excluded !== undefined ||
			problem ||
			lost === winner ||
			final[winner] < final[winner === 0 ? 1 : 0]
		)
			return;
		cleared = true;
		options.onresult(final, winner);
		try {
			localStorage.removeItem(storageKey);
			localStorage.removeItem(metaKey);
		} catch {
			// Ignore storage errors.
		}
		clock.clearStorage();
		options.onclose();
	}

	function cardDescription(colour: 'yellow' | 'red' | 'black', side: 0 | 1): string {
		if (colour === 'yellow') return options.t('a_warning_for_bd961e');
		if (colour === 'black') return options.t('exclusion_it_ends_36265d');
		const other = side === 0 ? 1 : 0;
		return options.t('a_penalty_hit_7b17aa', {
			value1: options.sides()[other].name,
			value2: score[other],
			value3: score[other] + 1
		});
	}

	return {
		clock,
		passivity: passivityClock,
		held,
		get taps() {
			return taps;
		},
		get score() {
			return score;
		},
		get phase() {
			return meta.phase;
		},
		get period() {
			return meta.period;
		},
		get totalPeriods() {
			return totalPeriods;
		},
		get priority() {
			return meta.priority;
		},
		get overtime() {
			return overtime;
		},
		get onBreak() {
			return onBreak;
		},
		/** The break that ended the first period on hits, not on time. */
		get onSabreBreak() {
			return onBreak && meta.period === 1 && meta.sabreBreakDone;
		},
		get priorityOpen() {
			return priorityOpen;
		},
		set priorityOpen(v: boolean) {
			if (v) clock.halt();
			priorityOpen = v;
		},
		get canStartOvertime() {
			return !overtime && !onBreak && score[0] === score[1] && !ending;
		},
		get canDouble() {
			return canDouble;
		},
		get excluded() {
			return excluded;
		},
		get lost() {
			return lost;
		},
		get pBlackAdvantage() {
			return pBlackAdvantage;
		},
		get stalled() {
			return stalled;
		},
		get stalling() {
			return stalling;
		},
		set stalling(v: boolean) {
			// t.37.1 and t.124. The halt precedes the referee's choice of sanction.
			if (v) clock.halt();
			stalling = v;
		},
		get carding() {
			return carding;
		},
		set carding(v: 0 | 1 | null) {
			if (v !== null) clock.halt();
			carding = v;
		},
		get ending() {
			return ending;
		},
		set ending(v: boolean) {
			ending = v;
		},
		get typed() {
			return typed;
		},
		get final() {
			return final;
		},
		get stale() {
			return stale;
		},
		review,
		get problem() {
			return problem;
		},
		end,
		tap,
		undo,
		give,
		send,
		drawPriority,
		exitOvertime,
		startBreak,
		finishBreak,
		setPeriod,
		resetPassivity,
		cardDescription
	};
}
