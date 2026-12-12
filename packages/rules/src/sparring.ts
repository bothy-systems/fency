// Open sparring events: ad-hoc individual bouts (with rematches, custom touch targets, and live
// session standings) recorded directly in the competition log without pools or DE brackets.
import { fencers, type Fencer } from './competition.ts';
import { get, keyOf, put, type SparringBoutRecord, type State } from './kept.ts';

export type { SparringBoutRecord } from './kept.ts';

export type SparringBout = {
	id: string;
	key: string;
	a: Fencer;
	b: Fencer;
	hits: [number, number];
	winner: 0 | 1;
	at: string;
	target?: number;
	round: string;
	piste?: string;
	referee?: string;
};

export type SparringStandingRow = {
	fencer: Fencer;
	place: number;
	bouts: number;
	victories: number;
	losses: number;
	ratio: number;
	scored: number;
	received: number;
	indicator: number;
};

export type SparringStandings = {
	final: false;
	boutCount: number;
	rows: SparringStandingRow[];
	places: { fencer: Fencer; place: number; note: string }[];
	unplaced: { fencer: Fencer; note: string }[];
};

/** Default round label persisted on sparring bouts when the organiser does not name a session. */
export function sparringRoundLabel(record: Pick<SparringBoutRecord, 'round' | 'target'>): string {
	const named = record.round?.trim();
	if (named) return named;
	if (record.target && record.target > 0) return `${record.target}-touch sparring`;
	return 'Sparring';
}

/** Log write helper for recording, editing, or deleting (`null`) an open-sparring bout. */
export const sparringWrite = (
	event: string,
	boutId: string,
	record: SparringBoutRecord | null
): [string, unknown] => put('sparring', event, boutId, record);

/** Every recorded sparring bout in an event, newest first (deterministic by timestamp then id). */
export function sparringBouts(state: State, event: string): SparringBout[] {
	const roster = new Map(fencers(state, event).map((fencer) => [fencer.id, fencer]));
	const prefix = keyOf('sparring', event, '');
	const out: SparringBout[] = [];
	for (const key of state.keys()) {
		if (!key.startsWith(prefix)) continue;
		const id = key.slice(prefix.length);
		if (!id) continue;
		const record = get(state, 'sparring', event, id);
		if (!record || !record.a || !record.b || record.a === record.b) continue;
		const a = roster.get(record.a);
		const b = roster.get(record.b);
		if (!a || !b) continue;
		out.push({
			id,
			key,
			a,
			b,
			hits: record.hits,
			winner: record.winner,
			at: record.at,
			...(record.target !== undefined && { target: record.target }),
			round: sparringRoundLabel(record),
			...(record.piste ? { piste: record.piste } : {}),
			...(record.referee ? { referee: record.referee } : {})
		});
	}
	return out.toSorted((x, y) => y.at.localeCompare(x.at) || y.id.localeCompare(x.id));
}

/** Live open-sparring standings ordered by V/M, hit indicator, hits scored, and victories. */
export function sparringStandings(state: State, event: string): SparringStandings {
	const entered = fencers(state, event);
	const bouts = sparringBouts(state, event);
	const stats = new Map<
		string,
		{ fencer: Fencer; bouts: number; victories: number; scored: number; received: number }
	>(
		entered.map((fencer) => [fencer.id, { fencer, bouts: 0, victories: 0, scored: 0, received: 0 }])
	);

	for (const bout of bouts) {
		const a = stats.get(bout.a.id);
		const b = stats.get(bout.b.id);
		if (!a || !b) continue;
		a.bouts++;
		b.bouts++;
		if (bout.winner === 0) a.victories++;
		else b.victories++;
		a.scored += bout.hits[0];
		a.received += bout.hits[1];
		b.scored += bout.hits[1];
		b.received += bout.hits[0];
	}

	const active = [...stats.values()]
		.filter((row) => row.bouts > 0)
		.map((row) => ({
			fencer: row.fencer,
			bouts: row.bouts,
			victories: row.victories,
			losses: row.bouts - row.victories,
			ratio: row.victories / row.bouts,
			scored: row.scored,
			received: row.received,
			indicator: row.scored - row.received
		}))
		.toSorted(
			(x, y) =>
				y.victories * x.bouts - x.victories * y.bouts ||
				y.indicator - x.indicator ||
				y.scored - x.scored ||
				y.victories - x.victories ||
				x.fencer.name.localeCompare(y.fencer.name)
		);

	const rows: SparringStandingRow[] = [];
	for (const [index, row] of active.entries()) {
		const prev = index > 0 ? rows[index - 1] : undefined;
		const tied =
			prev !== undefined &&
			prev.victories * row.bouts === row.victories * prev.bouts &&
			prev.indicator === row.indicator &&
			prev.scored === row.scored &&
			prev.victories === row.victories;
		rows.push({
			...row,
			place: tied && prev ? prev.place : index + 1
		});
	}

	const places = rows.map((row) => ({ fencer: row.fencer, place: row.place, note: '' }));
	const unplaced = [...stats.values()]
		.filter((row) => row.bouts === 0)
		.map((row) => ({ fencer: row.fencer, note: '' }));

	return {
		final: false,
		boutCount: bouts.length,
		rows,
		places,
		unplaced
	};
}
