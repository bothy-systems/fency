import type { WhereWrite } from '@fency/rules/pods';
import { createContext } from 'svelte';
import { eventsIn } from '@fency/rules/pistes';
import { stages, tableauBouts, type Where } from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import {
	parseClock,
	defaultBoutMinutes,
	defaultPoolWaveMinutes,
	type TimetableEvent
} from '@fency/rules/schedule';

type Reservation = { name: string; where: Where; minutes: number };
export const [getReservations, setReservations] = createContext<() => Reservation[]>();
/** A saved start has no recorded duration. Use the other event’s defaults for advisory overlaps. */
export function otherReservations(
	log: State,
	event: string,
	events: TimetableEvent[],
	date: string
) {
	const result: Reservation[] = [];
	for (const id of eventsIn(log)) {
		if (id === event) continue;
		const other = events.find((e) => e.id === id);
		function add(where: Where, minutes: number) {
			if (where.time && where.piste)
				result.push({
					name: other?.name ?? '',
					minutes,
					where: { ...where, date: where.date || other?.date || date }
				});
		}
		for (const stage of stages(log, id)) {
			if (stage.kind === 'pools' && stage.drawn) {
				const minutes = defaultPoolWaveMinutes(
					Math.max(...stage.drawn.pools.map((pool) => pool.fencers.length)),
					other?.weapon,
					other?.format
				);
				for (const pool of stage.drawn.pools) {
					if (!pool.bouts.some((b) => !b.annulled && !b.result)) continue;
					add(pool.where, minutes);
					if (pool.second) add(pool.second.where, minutes);
				}
			} else if (stage.kind === 'de' && stage.table) {
				for (const bout of tableauBouts(stage.table))
					if (!bout.bye && !bout.winner)
						add(bout.where, defaultBoutMinutes(other?.weapon, other?.format));
			}
		}
	}
	return result;
}
export function reviewSchedule(
	proposals: WhereWrite[],
	current: WhereWrite[],
	keep: boolean,
	minutes: number,
	reserved: Reservation[] = []
) {
	const existing = new Map(current.map((row) => [row.place, row.where]));
	const changes = proposals.filter((row) => {
		const old = existing.get(row.place);
		return !keep || !(old?.time || old?.piste || old?.date);
	});
	const merged = new Map(existing);
	for (const row of changes) merged.set(row.place, row.where);
	const overlaps = new Set<string>();
	const collisions = new Set<string>();
	for (const row of changes) {
		const start = parseClock(row.where.time ?? '');
		if (start === null) continue;
		for (const slot of reserved) {
			const other = parseClock(slot.where.time ?? '');
			if (
				other === null ||
				slot.where.piste.trim().toLowerCase() !== row.where.piste.trim().toLowerCase() ||
				(slot.where.date && row.where.date && slot.where.date !== row.where.date)
			)
				continue;
			if (other < start + minutes && start < other + slot.minutes)
				overlaps.add(
					[slot.name, slot.where.piste, slot.where.time + ' / ' + row.where.time]
						.filter(Boolean)
						.join(' · ')
				);
		}
		for (const [place, where] of merged) {
			if (
				row.place === place ||
				!where.piste ||
				where.piste !== row.where.piste ||
				(where.date && row.where.date && where.date !== row.where.date)
			)
				continue;
			const other = parseClock(where.time ?? '');
			if (other !== null && Math.abs(start - other) < minutes)
				collisions.add(where.piste + ' · ' + where.time + ' / ' + row.where.time);
		}
	}
	return { changes, existing, overlaps: [...overlaps], collisions: [...collisions] };
}
