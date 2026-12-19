// A venue's pistes, and which are free: a competition at a saved venue puts its pools and its
// tableau's bouts on pistes nothing else is being fenced on, in any of its events, so two events
// at once never share one unless an organiser puts them there.
import { stages, tableauBouts } from './competition.ts';
import type { State } from './kept.ts';

export const MAX_PISTES = 100;
export const resourceLabel = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** Keep the first spelling of each physical piste, in venue order. */
export function distinctPistes(pistes: string[]) {
	const kept = new Map<string, string>();
	for (const name of pistes) {
		const key = resourceLabel(name);
		if (key && !kept.has(key)) kept.set(key, name.trim());
	}
	return [...kept.values()];
}

/**
 * Pistes as an organiser types them: names or numbers, one to a line or with commas between,
 * and runs of numbers as "1-12". Each once, in the order given.
 */
export function readPistes(text: string) {
	const named = text.split(/[,\n]/).flatMap((part) => {
		const run = /^\s*(\d{1,3})\s*[-–]\s*(\d{1,3})\s*$/.exec(part);
		if (!run) return [part.trim()];
		const [from, to] = [Number(run[1]), Number(run[2])];
		return to < from || to - from >= MAX_PISTES
			? [part.trim()]
			: Array.from({ length: to - from + 1 }, (_, index) =>
					String(from + index).padStart(run[1]?.length ?? 1, '0')
				);
	});
	return distinctPistes(named.filter((piste) => piste.length <= 40)).slice(0, MAX_PISTES);
}

const number = (piste: string | undefined) =>
	/^(?:0|[1-9]\d{0,2})$/.test(piste ?? '') ? Number(piste) : NaN;

export type VenueScreen = {
	id: string;
	name: string;
	pistes: string[];
	mirror?: boolean;
};

/** Validates a hall screen preset's name and piste list; returns null if the name is blank. */
export function readScreen(
	name: string,
	pistesText: string,
	mirror = false,
	id = ''
): VenueScreen | null {
	const clean = name.trim().slice(0, 80);
	if (!clean) return null;
	return {
		id,
		name: clean,
		pistes: readPistes(pistesText),
		...(mirror ? { mirror: true } : {})
	};
}

/** Query string for opening a hall screen preset (e.g. `?pistes=1,2,3,4&mirror=1`). */
export function screenQuery(screen: Pick<VenueScreen, 'pistes' | 'mirror'>, kiosk = false) {
	const params = new URLSearchParams();
	if (screen.pistes.length) params.set('pistes', screen.pistes.join(','));
	if (screen.mirror) params.set('mirror', '1');
	if (kiosk) params.set('kiosk', '1');
	const query = params.toString();
	return query ? `?${query}` : '';
}

/** Pistes as they're shown to be changed: runs of three numbers or more as "1-12", the rest by name. */
export function writePistes(pistes: string[]) {
	const parts: string[] = [];
	for (let from = 0; from < pistes.length;) {
		let to = from;
		while (number(pistes[to + 1]) === number(pistes[to]) + 1) to++;
		parts.push(
			...(to - from >= 2 ? [`${pistes[from]}-${pistes[to]}`] : pistes.slice(from, to + 1))
		);
		from = to + 1;
	}
	return parts.join(', ');
}

/** The events the log has anything for. */
export const competitionsIn = (state: State) =>
	new Set([...state.keys()].flatMap((key) => /^event\/([^/]+)\//.exec(key)?.[1] ?? []));

/** Every pool and tableau bout in the log, with its piste and whether it's still to be fenced. */
function placesIn(state: State) {
	return [...competitionsIn(state)].flatMap((event) =>
		stages(state, event).flatMap((stage) => {
			if (stage.kind === 'pools') {
				return (
					stage.drawn?.pools.flatMap((pool) => [
						{
							piste: pool.where.piste,
							open: pool.bouts.some(
								(bout) => (!pool.second || bout.piste === 1) && !bout.annulled && !bout.result
							)
						},
						...(pool.second
							? [
									{
										piste: pool.second.where.piste,
										open: pool.bouts.some(
											(bout) => bout.piste === 2 && !bout.annulled && !bout.result
										)
									}
								]
							: [])
					]) ?? []
				);
			}
			const table = stage.table;
			return (table ? tableauBouts(table) : []).map((bout) => ({
				piste: bout.where.piste,
				open: !bout.bye && !bout.winner
			}));
		})
	);
}

/** The pistes the pools and the tableau's bouts are given, as they're written, each once. */
export function pistesGiven(state: State) {
	const pistes = new Map(
		placesIn(state)
			.map(({ piste }) => piste.trim())
			.filter(Boolean)
			.map((piste) => [resourceLabel(piste), piste])
	);
	return [...pistes.values()].toSorted((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** The venue's pistes nothing is still to be fenced on, in any event, in the venue's order. */
export function freePistes(state: State, pistes: string[]) {
	const busy = new Set(
		placesIn(state)
			.filter(({ open, piste }) => open && piste.trim())
			.map(({ piste }) => resourceLabel(piste))
	);
	return distinctPistes(pistes).filter((piste) => !busy.has(resourceLabel(piste)));
}

/**
 * Puts each of the places with no piste yet on a free one, in order, for as many as there are
 * free pistes: what to write for each, its piste and the rest of where it is as it was.
 */
export function onFreePistes<W extends { piste: string }>(
	state: State,
	pistes: string[],
	wanting: { place: string; where: W }[]
) {
	const free = freePistes(state, pistes);
	return wanting
		.filter(({ where }) => !where.piste.trim())
		.slice(0, free.length)
		.map(({ place, where }, index) => ({
			place,
			where: { ...where, piste: free[index] ?? '' }
		}));
}
