// Pool scores, the ranking after the pools, and the cut (FIE o.72 to o.74, t.38).

import { at } from './sure.ts';

export type Bout = {
	left: string;
	right: string;
	score: [number, number];
	/** Under t.38 a tie after the extra minute stays level on the sheet. Priority supplies the winner. */
	winner: 'left' | 'right';
};

export type Line = {
	id: string;
	victories: number;
	bouts: number;
	scored: number;
	received: number;
	indicator: number;
	/** Shared by fencers level on everything, whom only lots separate. */
	place: number;
};

/** What's wrong with a bout's score, in words for whoever typed it, or null. */
export function checkScore(
	score: [number, number],
	winner: 'left' | 'right',
	target = 5
): string | null {
	const [won, lost] = winner === 'left' ? score : [score[1], score[0]];
	if (!score.every((hits) => Number.isInteger(hits) && hits >= 0))
		return 'A score is a whole number of hits.';
	if (won > target) return `This bout is to ${target} hits.`;
	if (lost > won) return 'The winner has fewer hits than the loser.';
	// FIE Technical Rules (August 2026), t.38.1.b and t.38.2.b–c, p.14:
	// a priority win retains the tied score. A double at 4–4 cannot make it 5–5.
	if (lost === won && won === target) return `A bout to ${target} hits can’t end ${won}–${lost}.`;
	return null;
}

/** One box of a pool sheet as typed: a fencer's hits, and V or D where typed. */
export type Half = { hits: number; won?: boolean };

/** One box as typed: null if it's empty, undefined if it can't be read. */
export function parseBox(text: string, target = 5): Half | null | undefined {
	const read = /^\s*([vdsn])?\s*(\d{1,2})?\s*$/i.exec(text);
	if (!read) return undefined;
	const [, mark, digits] = read;
	if (!mark && !digits) return null;
	const lower = mark?.toLowerCase();
	const won = lower ? lower === 'v' || lower === 's' : undefined;
	if (!digits && !won) return undefined;
	return { hits: digits ? Number(digits) : target, ...(won !== undefined && { won }) };
}

/** What's wrong with a single pool-sheet box on its own, or null. */
export function checkBox(box: Half, target = 5): string | null {
	if (!Number.isInteger(box.hits) || box.hits < 0) return 'A score is a whole number of hits.';
	if (box.hits > target) return `This bout is to ${target} hits.`;
	if (box.won === false && box.hits === target)
		return `A bout to ${target} hits can’t end ${target}–${target}.`;
	return null;
}

/**
 * Resolves two boxes of a pool bout (right then left, as the sheet orders them) into a score,
 * a priority prompt (winner undefined when level with no V/D), or a problem.
 */
export function resolveBoxes(
	right: Half,
	left: Half,
	target = 5
): { hits: [number, number]; winner?: 'right' | 'left'; problem?: string } {
	const hits: [number, number] = [right.hits, left.hits];
	if (right.won !== undefined && left.won !== undefined && right.won === left.won) {
		return {
			hits,
			problem: right.won ? 'Only one fencer can win a bout.' : 'One fencer must win the bout.'
		};
	}
	const winner: 'right' | 'left' | undefined =
		right.won === true || left.won === false
			? 'right'
			: left.won === true || right.won === false
				? 'left'
				: hits[0] === hits[1]
					? undefined
					: hits[0] > hits[1]
						? 'right'
						: 'left';
	// checkScore takes [left, right] with winner 'left' | 'right'.
	const problem = checkScore([left.hits, right.hits], winner ?? 'left', target);
	if (problem) return { hits, problem };
	return winner ? { hits, winner } : { hits };
}

/**
 * The ranking after the pools: victories over bouts fenced, then hits scored less hits received,
 * then hits scored (o.73.1–2.e, pp.25–26). Keep full ties together for the o.73.3
 * qualification cut. The caller draws lots for seeding under o.73.2.f.
 *
 * Those `out` (did not start, withdrew, excluded) have no line, and their bouts count for nobody
 * (o.74.1–3). Annulment for exclusion is explicit in o.74.3. For a withdrawal
 * during the pool we interpret scratching under o.74.2 the same way.
 * Bouts from several rounds of pools add up.
 */
export function rank(fencers: string[], bouts: Bout[], out: string[] = []): Line[] {
	const lines = new Map<string, Line>();
	for (const id of fencers) {
		if (!out.includes(id))
			lines.set(id, { id, victories: 0, bouts: 0, scored: 0, received: 0, indicator: 0, place: 0 });
	}
	for (const bout of bouts) {
		// A bout with a fencer who is out counts for nobody. One against a fencer not ranked here
		// (cut after an earlier round) still counts for the one who is.
		if (out.includes(bout.left) || out.includes(bout.right)) continue;
		[lines.get(bout.left), lines.get(bout.right)].forEach((line, side) => {
			if (!line) return;
			line.bouts++;
			line.scored += at(bout.score, side);
			line.received += at(bout.score, 1 - side);
			line.indicator = line.scored - line.received;
			if ((bout.winner === 'left') === (side === 0)) line.victories++;
		});
	}
	// Compare V/M exactly by cross multiplication. For a provisional ranking,
	// represent a fencer yet to fence as none won of one.
	const compare = (a: Line, b: Line) =>
		b.victories * (a.bouts || 1) - a.victories * (b.bouts || 1) ||
		b.indicator - a.indicator ||
		b.scored - a.scored;
	const ranked = [...lines.values()].toSorted(compare);
	ranked.forEach((line, index) => {
		const above = ranked[index - 1];
		line.place = above && compare(above, line) === 0 ? above.place : index + 1;
	});
	return ranked;
}

/** Who goes through when `count` should: fencers level at the cut all do (o.73.3). */
export function promoted<Placed extends { place: number }>(ranking: Placed[], count: number) {
	if (count <= 0) return [];
	const last = ranking[count - 1];
	return last ? ranking.filter((line) => line.place <= last.place) : ranking;
}

/**
 * Ordinary FIE qualification uses o.73.3 above. A fixed exemption boundary
 * (o.86.2) or an explicitly configured fence-off is a separate decision.
 * When an exact-number cut (`count`) splits a tied place group, returns that tied group and how
 * many qualifying spots remain for them to fence off in a barrage; otherwise returns null.
 */
export function barrageNeeded<Placed extends { id: string; place: number }>(
	ranking: Placed[],
	count: number
): { place: number; spots: number; above: Placed[]; tied: Placed[] } | null {
	if (count <= 0 || count >= ranking.length) return null;
	const atCut = ranking[count - 1];
	const next = ranking[count];
	if (!atCut || !next || atCut.place !== next.place) return null;
	const place = atCut.place;
	const above = ranking.filter((line) => line.place < place);
	const tied = ranking.filter((line) => line.place === place);
	const spots = count - above.length;
	return spots > 0 && spots < tied.length ? { place, spots, above, tied } : null;
}
