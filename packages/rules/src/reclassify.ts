// FIE t.149.2, t.150.2 (August 2026). Classification is a projection of the
// completed draw. A disciplinary correction never rewrites the bouts.
import type { Kept } from './kept.ts';

export type Decision = Kept<'classification'>;
type Row = { place: number; fencer: { id: string }; note: string };

export function classification<T extends Row>(
	rows: T[],
	removed: ReadonlySet<string>,
	order: ReadonlyMap<string, number>,
	requirePoints: boolean,
	saved?: Decision
) {
	const byId = new Map(rows.map((row) => [row.fencer.id, row]));
	// A correction or a redraw must not transfer a ruling to a different result.
	const basis = JSON.stringify(
		rows.map(({ place, fencer: { id }, note }) => [id, place, note, order.get(id), removed.has(id)])
	);
	const applicable =
		saved?.basis === basis && [...saved.excluded, ...saved.points].every((id) => byId.has(id));
	const excluded = new Set(removed);
	if (applicable) for (const id of saved.excluded) excluded.add(id);
	const recipients = new Set(applicable ? saved.points.filter((id) => !excluded.has(id)) : []);
	const vacancies = rows.filter((row) => excluded.has(row.fencer.id));
	const kept = rows.filter((row) => !excluded.has(row.fencer.id));
	const thirds = kept.filter((row) => row.place === 3);
	const higher = vacancies.filter((row) => row.place < 3).length;
	// Joint bronze only needs separating if a medal position opens above it.
	const candidates = thirds.filter((row) => recipients.has(row.fencer.id));
	let split: string | undefined;
	let unresolved = false;
	if (higher && thirds.length === 2 && candidates.length) {
		const [a, b] = candidates;
		if (a && !b) split = a.fencer.id;
		if (a && b) {
			const left = order.get(a.fencer.id);
			const right = order.get(b.fencer.id);
			if (left !== undefined && right !== undefined && left !== right)
				split = left < right ? a.fencer.id : b.fencer.id;
			else {
				unresolved = true;
				split = candidates.find((row) => row.fencer.id === saved?.bronze)?.fencer.id;
			}
		}
	}
	const pending =
		!!(saved && !applicable) ||
		(requirePoints &&
			vacancies.length > 0 &&
			!applicable &&
			kept.some((row) => vacancies.some((v) => v.place < row.place))) ||
		(unresolved && !split);
	const proposed = kept
		.map((row) => {
			if (pending || !recipients.has(row.fencer.id)) return row;
			const shifts = vacancies.filter((v) => v.place < row.place).length;
			const offset = split && row.place === 3 && row.fencer.id !== split ? 1 : 0;
			return shifts ? { ...row, place: row.place - shifts + offset } : row;
		})
		.toSorted((a, b) => a.place - b.place);
	// A missing points award above a promoted result must not manufacture a tie
	// or let that result leapfrog another competitor. Ask for review instead.
	const origins = new Map<number, number>();
	let highest = 0;
	const conflict = proposed.some((row) => {
		const original = byId.get(row.fencer.id)?.place ?? row.place;
		const prior = origins.get(row.place);
		origins.set(row.place, original);
		if (original < highest || (prior !== undefined && prior !== original)) return true;
		highest = original;
		return false;
	});
	return {
		places: conflict ? kept : proposed,
		vacancies,
		review: {
			basis,
			rows,
			order,
			removed: [...removed],
			// Older drafts may retain a choice after a change in eligibility.
			decision: applicable
				? {
						basis,
						excluded: saved.excluded,
						points: [...recipients],
						...(unresolved && split && !conflict && { bronze: split })
					}
				: undefined,
			conflict,
			pending: pending || conflict,
			unresolved,
			thirds
		}
	};
}
