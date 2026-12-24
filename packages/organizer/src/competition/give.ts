// Giving the pools and bouts that have no referee yet one (EventPage's button): what to write
// for each, `where` it is with them. Pistes are given the same way by @fency/rules/pistes.
import { clubKey, nationKey, type PoolStage, type Where } from '@fency/rules/competition';
import type { CompetitionFormat, Weapon } from '@fency/rules/events';
import { drawPoolReferees, parseWeapons, type FieReferee } from '@fency/rules/referee-draw';
import { defaultPoolWaveMinutes } from '@fency/rules/schedule';
import { at, sure } from '@fency/rules/sure';

export type Place = {
	place: string;
	where: Where;
	fencers?: { club: string; nation?: string }[];
	top?: { fencer: { club: string; nation?: string } } | null;
	bottom?: { fencer: { club: string; nation?: string } } | null;
};
type Referee = {
	id: string;
	label: string;
	club: string;
	nation?: string;
	category?: string;
	weapons?: string;
};
type Placed = { where: Where } & (
	| { bouts: { annulled?: unknown; result?: unknown }[] }
	| { winner?: unknown }
);

/**
 * Each place with no referee, the referee here with the least to do, avoiding compatriots (FIE
 * t.50–52) and clubmates where another referee is free, counting what each still has on `places`.
 */
export function referees(places: Placed[], working: Referee[], wanting: Place[]) {
	const load = new Map(working.map((referee) => [referee, 0]));
	for (const place of places) {
		const open =
			'bouts' in place ? place.bouts.some((bout) => !bout.annulled && !bout.result) : !place.winner;
		const has = working.find((referee) => referee.id === place.where.official);
		if (open && has) load.set(has, sure(load.get(has)) + 1);
	}
	return wanting
		.filter(({ where }) => !where.referee)
		.map(({ place, where, fencers: inPool, top, bottom }) => {
			const people = [...(inPool ?? []), top?.fencer, bottom?.fencer];
			const clubs = new Set(people.map((one) => clubKey(one?.club ?? '')).filter(Boolean));
			const nations = new Set(people.map((one) => nationKey(one?.nation ?? '')).filter(Boolean));
			const lightest = [...load].toSorted((a, b) => a[1] - b[1]).map(([referee]) => referee);
			const nationOk = (one: Referee) => !one.nation || !nations.has(nationKey(one.nation));
			const clubOk = (one: Referee) => !one.club || !clubs.has(clubKey(one.club));
			const referee =
				lightest.find((one) => nationOk(one) && clubOk(one)) ??
				lightest.find(nationOk) ??
				lightest.find(clubOk) ??
				at(lightest, 0);
			load.set(referee, sure(load.get(referee)) + 1);
			return { place, where: { ...where, referee: referee.label, official: referee.id } };
		});
}

/**
 * Unified referee assignment for EventPage: uses the multi-trial wave-aware `drawPoolReferees`
 * engine for pool rounds, and `referees()` for ad-hoc DE ready bouts. `submitted` is there when
 * it was by lot, for the record of the draw.
 */
export function giveReferees(
	places: Placed[],
	poolStages: PoolStage[],
	working: Referee[],
	wanting: Place[],
	weapon?: Weapon,
	format?: CompetitionFormat | null
): { writes: { place: string; where: Where }[]; submitted?: FieReferee[] } {
	const poolDrawId = wanting[0]?.place.startsWith('pool/') ? wanting[0].place.split('/')[1] : '';
	const poolStage = poolDrawId
		? poolStages.find((stage) => stage.drawn?.draw === poolDrawId)
		: undefined;
	if (!poolStage?.drawn) return { writes: referees(places, working, wanting) };
	return drawPoolReferees(
		poolStage.drawn,
		working.map((ref) => ({ ...ref, weapons: parseWeapons(ref.weapons) })),
		{
			weapon,
			waveMinutes: defaultPoolWaveMinutes(
				poolStage.drawn.pools.reduce((max, p) => Math.max(max, p.fencers.length), 6),
				weapon,
				format
			)
		}
	);
}

/** What a draw for pools picked, as `refereeDrawWrite` records it. */
export const poolPicks = (writes: { place: string; where: Where }[]) =>
	writes.flatMap(({ place, where }) =>
		where.official ? [{ place, referee: where.official }] : []
	);
