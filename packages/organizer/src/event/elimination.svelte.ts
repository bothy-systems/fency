import {
	hasDownstreamScores,
	put,
	stageSeeds,
	type DeStage,
	type DrawnTableau,
	type Fencer,
	type Out,
	type SeedingConfig
} from '@fency/rules/competition';
import { get, type State } from '@fency/rules/kept';
import { deTab } from './bouts.ts';

export type EliminationBout = DrawnTableau['ready'][number];

export type PendingDeScore = {
	bout: EliminationBout;
	pair: [string, string];
	hits: [number, number] | null;
	winner?: 'top' | 'bottom';
	out?: Out;
};

export type EliminationControllerOptions = {
	log: () => State;
	event: () => string;
	stage: () => DeStage;
	present: () => Fencer[];
	exemptNow: () => string[];
	sourceOrder: () => string[];
	seeding: () => SeedingConfig | undefined;
	isTeam: () => boolean;
	score: (
		key: string,
		pair: [string, string],
		hits: [number, number] | null,
		winner?: 'top' | 'bottom',
		out?: Out
	) => unknown;
	onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
	random?: () => number;
};

/**
 * Controller for direct elimination tableau actions (`Elimination.svelte`):
 * guarded score overwrites (when downstream bouts already exist) and FIE o.99.3 team side draws.
 */
export function createEliminationController(options: EliminationControllerOptions) {
	const random = options.random ?? Math.random;

	const table = $derived(options.stage().table);
	const before = $derived(options.stage().before);
	const target = $derived(options.stage().spec.hits);
	const tabId = $derived(deTab(options.stage().ordinal));
	const tag = $derived(options.stage().ordinal > 1 ? `-${options.stage().ordinal}` : '');
	const upcoming = $derived(
		stageSeeds(
			options.stage(),
			options.present(),
			options.exemptNow(),
			() => 0,
			options.sourceOrder(),
			options.seeding()
		)
	);
	const autopilotOn = $derived(
		!!(table && get(options.log(), 'dispatch', options.event(), table.id)?.active)
	);

	let asking = $state(false);
	let podsOpen = $state(false);
	let sidesDrawnCount = $state(0);
	let pendingScore = $state<PendingDeScore | null>(null);

	function guardedScore(
		bout: EliminationBout,
		hits: [number, number] | null,
		winner?: 'top' | 'bottom',
		out?: Out
	) {
		if (!table || !bout.top || !bout.bottom) return;
		const pair: [string, string] = [bout.top.fencer.id, bout.bottom.fencer.id];
		if (bout.winner && hasDownstreamScores(table, bout.key)) {
			pendingScore = { bout, pair, hits, winner, out };
		} else {
			void options.score(bout.key, pair, hits, winner, out);
		}
	}

	function confirmPendingScore() {
		const pending = pendingScore;
		if (!pending) return;
		pendingScore = null;
		void options.score(pending.bout.key, pending.pair, pending.hits, pending.winner, pending.out);
	}

	/** Coin-toss 1–2–3 vs 4–5–6 sides for every unstarted ready team match in the tableau (FIE o.99.3). */
	function drawReadySides() {
		if (!table || !options.isTeam()) return;
		const log = options.log();
		const eventId = options.event();
		const writes: [string, unknown][] = [];
		for (const bout of table.ready) {
			if (!bout.top || !bout.bottom) continue;
			const matchId = `${table.id}/${bout.key}`;
			if (get(log, 'leg', eventId, matchId, 1)) continue;
			const existing = get(log, 'matchMeta', eventId, matchId);
			const coin: 0 | 1 = random() < 0.5 ? 0 : 1;
			const pBlackAdvantage: 0 | 1 =
				existing?.pBlackAdvantage ?? (bout.top.seed <= bout.bottom.seed ? 0 : 1);
			writes.push(
				put('matchMeta', eventId, matchId, {
					...existing,
					slots123: coin,
					pBlackAdvantage
				})
			);
		}
		if (!writes.length) return;
		sidesDrawnCount = writes.length;
		void options.onwrites(writes);
	}

	return {
		get table() {
			return table;
		},
		get before() {
			return before;
		},
		get target() {
			return target;
		},
		get tabId() {
			return tabId;
		},
		get tag() {
			return tag;
		},
		get upcoming() {
			return upcoming;
		},
		get autopilotOn() {
			return autopilotOn;
		},
		get asking() {
			return asking;
		},
		set asking(v: boolean) {
			asking = v;
		},
		get podsOpen() {
			return podsOpen;
		},
		set podsOpen(v: boolean) {
			podsOpen = v;
		},
		get sidesDrawnCount() {
			return sidesDrawnCount;
		},
		get pendingScore() {
			return pendingScore;
		},
		set pendingScore(v: PendingDeScore | null) {
			pendingScore = v;
		},
		guardedScore,
		confirmPendingScore,
		drawReadySides
	};
}
