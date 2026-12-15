import { untrack } from 'svelte';
import { checkScore } from '@fency/rules';
import type { Card } from '@fency/rules/competition';
import { randomId } from '@fency/rules/id';
import { pBlackSide } from '../p-black.ts';
import type { useI18n } from '../i18n/index.ts';
import { createCountdownClock } from './clock.svelte.ts';

export type BoutFencer = { id: string; name: string };
export type BoutCardColour = Card['colour'];
export type BoutTap = { hit: 0 | 1 } | { both: true } | { cards: string[] };

export const BOUT_PERIOD_MS = 180_000;

export type BoutTranslate = ReturnType<typeof useI18n>['t'];

export type BoutControllerOptions = {
	sides: () => [BoutFencer, BoutFencer];
	target: () => number;
	seeds: () => [number, number] | null;
	poolRanks?: () => [number | null, number | null] | undefined;
	kept: () => { hits: [number, number]; winner: 0 | 1 } | null;
	cards: () => (Card & { id: string })[];
	storage: string;
	t: BoutTranslate;
	onresult: (hits: [number, number], winner: 0 | 1) => void;
	oncard: (id: string, fencer: string, colour: BoutCardColour) => void;
	onback: (card: string) => void;
	onclose: () => void;
	now?: () => number;
};

/**
 * Controller for the referee phone individual bout scorer (`Bout.svelte`).
 * Persists taps and clock in `localStorage`, enforces FIE t.124 non-combativity
 * (P-red then P-black), debounces thumb bounces, and handles result confirmation.
 */
export function createBoutController(options: BoutControllerOptions) {
	const now = options.now ?? Date.now;
	const storageKey = options.storage;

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

	let taps = $state<BoutTap[]>(readTaps());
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

	const clock = createCountdownClock({
		periodMs: BOUT_PERIOD_MS,
		storageKey: `${storageKey}-clock`
	});

	const held = (side: 0 | 1, colour: BoutCardColour) =>
		options
			.cards()
			.filter((card) => card.fencer === options.sides()[side].id && card.colour === colour).length;

	const scoreFor = (side: 0 | 1) =>
		taps.filter((made) => 'both' in made || ('hit' in made && made.hit === side)).length +
		held(side === 0 ? 1 : 0, 'red') +
		held(side === 0 ? 1 : 0, 'p-red');

	const score = $derived<[number, number]>([scoreFor(0), scoreFor(1)]);

	const excluded = $derived(([0, 1] as const).find((side) => held(side, 'black')));
	const lost = $derived(([0, 1] as const).find((side) => held(side, 'p-black')));

	// Non-combativity, a minute with no hit (t.124). First both get a P-red, a hit against each.
	// At equal scores DE uses initial seeding. Pool bouts retain their entry ranking rule.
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
		if (!by) return { says: '', to: [] as (0 | 1)[] };
		const behind = level ? (pBlackSide(by) === 0 ? 1 : 0) : score[0] < score[1] ? 0 : 1;
		const against = options.t('value1_against_value2_46ddcc', {
			value1: by[behind],
			value2: by[behind === 0 ? 1 : 0]
		});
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
	const sent = untrack(() => options.kept());
	let ending = $state(sent !== null);
	let typed = $state<[string, string]>(
		sent ? [String(sent.hits[0]), String(sent.hits[1])] : ['', '']
	);

	function end() {
		clock.halt();
		typed = [String(score[0]), String(score[1])];
		ending = true;
	}

	let tapped = { what: '', at: 0 };
	function tap(made: BoutTap) {
		const current = { what: JSON.stringify(made), at: now() };
		const bounced = current.what === tapped.what && current.at - tapped.at < 300;
		tapped = current;
		if (bounced) return;
		cleared = false;
		clock.halt();
		taps.push(made);
		if (Math.max(...score) >= options.target()) end();
	}

	function undo() {
		const last = taps.pop();
		if (last && 'cards' in last) last.cards.forEach(options.onback);
	}

	/** Gives a card to one fencer, or the same to both: one tap to undo. */
	function give(to: (0 | 1)[], colour: BoutCardColour) {
		cleared = false;
		clock.halt();
		const sides = options.sides();
		const given = to.map((side) => {
			const id = `${new Date(now()).toISOString()}-${randomId().slice(0, 8)}`;
			options.oncard(id, sides[side].id, colour);
			return id;
		});
		taps.push({ cards: given });
		carding = null;
		stalling = false;
		if (colour === 'p-black' || Math.max(...score) >= options.target()) end();
	}

	const final = $derived<[number, number]>([Number(typed[0]), Number(typed[1])]);
	const problem = $derived(
		typed.some((hits) => hits === '')
			? options.t('type_both_scores_8d5186')
			: checkScore(final, final[0] >= final[1] ? 'left' : 'right', options.target())
	);

	function send(winner: 0 | 1) {
		cleared = true;
		options.onresult(final, winner);
		try {
			localStorage.removeItem(storageKey);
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
		held,
		get taps() {
			return taps;
		},
		get score() {
			return score;
		},
		get excluded() {
			return excluded;
		},
		get lost() {
			return lost;
		},
		get stalled() {
			return stalled;
		},
		get stalling() {
			return stalling;
		},
		set stalling(v: boolean) {
			stalling = v;
		},
		get carding() {
			return carding;
		},
		set carding(v: 0 | 1 | null) {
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
		get problem() {
			return problem;
		},
		end,
		tap,
		undo,
		give,
		send,
		cardDescription
	};
}
