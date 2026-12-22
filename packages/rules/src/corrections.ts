import type { Kept } from './kept.ts';
import { promoted } from './ranking.ts';
import type { TableBout } from './tableau.ts';

type Ranking = { id: string; place: number };
type Feeder = {
	complete: boolean;
	ranking: Ranking[];
	lateIds?: readonly string[];
};

/** FIE o.73.3. Recheck a saved draw against the new qualification order.
 * Equal places preserve the original lot. A stale stage cannot feed another draw. */
export function drawStatus(before: Feeder | null, seeds: string[], cut: number | null) {
	if (!before) return 'current';
	if (!before.complete) return 'blocked';
	const { ranking, lateIds = [] } = before;
	const qualified = promoted(ranking, cut ?? seeds.length).toSorted((a, b) => a.place - b.place);
	const places = new Map(ranking.map((row) => [row.id, row.place]));
	if (
		qualified.length !== seeds.length ||
		seeds.some((id, i) => places.get(id) !== qualified[i]?.place)
	)
		return 'reseed';
	if (cut === null && lateIds.length) {
		const inDraw = new Set(seeds);
		if (lateIds.some((id) => places.has(id) && !inDraw.has(id))) return 'reseed';
	}
	return 'current';
}

type Result = Kept<'de'>;
type Decision =
	| { kind: 'bye' | 'waiting' | 'ready' | 'invalidated' }
	| { kind: 'scored'; result: Result };

/** A recorded winner can still be present after the opponent changes.
 * Keep the original score in the log, but only apply it to the ordered pair. */
function decide(bout: TableBout, read: (key: string) => Result | undefined): Decision {
	if (bout.bye) return { kind: 'bye' };
	const [top, bottom] = bout.fencers;
	if (!top || !bottom) return { kind: 'waiting' };
	const result = read(bout.key);
	if (!result) return { kind: 'ready' };
	if (result.fencers[0] !== top || result.fencers[1] !== bottom) return { kind: 'invalidated' };
	return { kind: 'scored', result };
}

export type CorrectionState = {
	kind: 'propagating' | 'settled';
	winners: Record<string, string>;
	decisions: ReadonlyMap<string, Decision>;
};

export function initialCorrections(): CorrectionState {
	return { kind: 'propagating', winners: {}, decisions: new Map() };
}

/** One propagation step for all DE paths, including loser-fed placement
 * rounds. Rebuild the winner set so a missing or superseded result retracts
 * its advancement. A changed set requires another draw evaluation. */
export function advanceCorrections(
	previous: CorrectionState,
	bouts: readonly TableBout[],
	read: (key: string) => Result | undefined
): CorrectionState {
	const winners: Record<string, string> = {};
	const decisions = new Map<string, Decision>();
	for (const bout of bouts) {
		const decision = decide(bout, read);
		decisions.set(bout.key, decision);
		if (decision.kind === 'scored') {
			const { fencers, winner } = decision.result;
			winners[bout.key] = fencers[winner];
		}
	}
	const keys = Object.keys(winners);
	const stable =
		keys.length === Object.keys(previous.winners).length &&
		keys.every((key) => winners[key] === previous.winners[key]);
	return { kind: stable ? 'settled' : 'propagating', winners, decisions };
}
