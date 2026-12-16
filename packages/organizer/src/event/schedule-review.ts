import type { WhereWrite } from '@fency/rules/pods';
import { createContext } from 'svelte';
import { eventsIn } from '@fency/rules/pistes';
import type { Where, DrawnTableau } from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import {
	buildTimetable,
	parseClock,
	type TimetableEntry,
	type TimetableEvent
} from '@fency/rules/schedule';

type Reservation = { name: string; where: Where; minutes: number };
type Person = Pick<Where, 'official' | 'referee'>;
export const [getReservations, setReservations] = createContext<() => Reservation[]>();
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const crew = (where: Where): Person[] =>
	[where, ...(where.assistants ?? [])].filter((p) => p.official || p.referee.trim());
const same = (a: Person, b: Person) =>
	a.official && b.official
		? a.official === b.official
		: !!key(a.referee) && key(a.referee) === key(b.referee);
const shared = (a: Where, b: Where) =>
	crew(a).filter((person) => crew(b).some((other) => same(person, other)));
function intersects(where: Where, minutes: number, other: Where, duration: number) {
	const start = parseClock(where.time ?? '');
	const then = parseClock(other.time ?? '');
	if (start === null || then === null) return false;
	const delta = then - start;
	const overlaps = (gap: number) => gap < minutes && gap > -duration;
	const offset = (Date.parse(other.date ?? '') - Date.parse(where.date ?? '')) / 60000;
	// Without both dates we cannot rule out an adjacent-day booking either.
	return Number.isFinite(offset)
		? overlaps(delta + offset)
		: overlaps(delta) || overlaps(delta + 1440) || overlaps(delta - 1440);
}
function reservation(row: TimetableEntry): Reservation | undefined {
	if (!row.assignment || row.done) return;
	return {
		name: row.eventName,
		minutes: row.assignment.minutes,
		where: { ...row.assignment.where, date: row.date }
	};
}

/** Saved assignments have start times only. Estimate their duration using the event format. */
export function otherReservations(
	log: State,
	event: string,
	events: TimetableEvent[],
	date: string
) {
	const others = [...eventsIn(log)]
		.filter((id) => id !== event)
		.map((id) => events.find((e) => e.id === id) ?? { id, name: '' });
	return buildTimetable(log, others, {
		defaultDate: date,
		includeHeld: true,
		includeAssignments: true
	}).flatMap((row) => reservation(row) ?? []);
}

export function availableOfficial(bookings: Reservation[], date?: string) {
	const byOfficial = new Map<string, Reservation[]>();
	return (ref: { id: string; label: string }, where: Where, minutes: number) => {
		let slots = byOfficial.get(ref.id);
		if (!slots) {
			slots = bookings.filter((slot) =>
				crew(slot.where).some((other) => same({ official: ref.id, referee: ref.label }, other))
			);
			byOfficial.set(ref.id, slots);
		}
		const scheduled = { ...where, date: where.date || date };
		return !slots.some((slot) => intersects(scheduled, minutes, slot.where, slot.minutes));
	};
}

/** Flag both sides so a filtered timetable never hides the other assignment. */
export function timetableIssues(rows: TimetableEntry[]) {
	const issues = new Map<TimetableEntry, { piste: boolean; officials: Set<string> }>();
	const slots = rows
		.flatMap((row) => {
			const slot = reservation(row);
			const start = parseClock(row.time);
			if (!slot || start === null) return [];
			// Sweep by clock so undated reservations still participate. At midnight
			// also include the tail of the previous evening, then check actual dates.
			const entry = { ...slot, where: { ...slot.where, time: row.time }, row, start };
			return start + slot.minutes > 1440 ? [entry, { ...entry, start: start - 1440 }] : [entry];
		})
		.toSorted((a, b) => a.start - b.start);
	let active: typeof slots = [];
	for (const a of slots) {
		active = active.filter((b) => b.start + b.minutes > a.start);
		for (const b of active) {
			if (a.row === b.row || !intersects(a.where, a.minutes, b.where, b.minutes)) continue;
			const piste = !!a.row.piste && key(a.row.piste) === key(b.row.piste);
			const officials = shared(a.where, b.where);
			if (!piste && !officials.length) continue;
			for (const row of [a.row, b.row]) {
				const issue = issues.get(row) ?? { piste: false, officials: new Set<string>() };
				issue.piste ||= piste;
				for (const person of row === a.row ? officials : shared(b.where, a.where))
					issue.officials.add(person.referee);
				issues.set(row, issue);
			}
		}
		active.push(a);
	}
	return issues;
}

export function reviewSchedule(
	proposals: WhereWrite[],
	current: WhereWrite[],
	keep: boolean,
	minutes: number,
	reserved: Reservation[] = [],
	pistes: string[] = [],
	defaultDate?: string
) {
	const existing = new Map(current.map((row) => [row.place, row.where]));
	const planned = proposals.filter((row) => {
		const old = existing.get(row.place);
		return !keep || !(old?.time || old?.piste || old?.date);
	});
	const merged = new Map<string, Where>(
		current.map(
			({ place, where }) => [place, { ...where, date: where.date || defaultDate }] as const
		)
	);
	for (const row of planned) merged.set(row.place, row.where);
	const overlaps = new Set<string>(),
		collisions = new Set<string>(),
		officials = new Set<string>();
	const moved = new Map<string, string>();
	const changes = planned.map((row) => {
		const { where, place } = row;
		if (!where.piste || !pistes.length) return row;
		const busy = new Set<string>();
		for (const slot of reserved)
			if (intersects(where, minutes, slot.where, slot.minutes)) busy.add(key(slot.where.piste));
		for (const [other, saved] of merged)
			if (place !== other && intersects(where, minutes, saved, minutes)) busy.add(key(saved.piste));
		if (!busy.has(key(where.piste))) return row;
		const free = pistes.find((p) => p.trim() && !busy.has(key(p)));
		if (!free) return row;
		const next = { ...where, piste: free };
		moved.set(place, where.piste);
		merged.set(place, next);
		return { place, where: next };
	});
	for (const row of changes) {
		const { where } = row;
		function compare(other: Where, duration: number, name?: string) {
			if (!where.time || !other.time || !intersects(where, minutes, other, duration)) return;
			const times = other.time + ' / ' + where.time;
			if (where.piste && key(other.piste) === key(where.piste)) {
				if (name === undefined)
					collisions.add(
						where.piste +
							' · ' +
							[other.time, where.time].toSorted((a, b) => a.localeCompare(b)).join(' / ')
					);
				else overlaps.add([name, other.piste, times].filter(Boolean).join(' · '));
			}
			for (const ref of shared(where, other))
				officials.add(
					[
						name,
						ref.referee,
						[other.time, where.time].toSorted((a, b) => a.localeCompare(b)).join(' / ')
					]
						.filter(Boolean)
						.join(' · ')
				);
		}
		for (const slot of reserved) compare(slot.where, slot.minutes, slot.name);
		for (const [place, other] of merged) if (place !== row.place) compare(other, minutes);
	}
	return {
		changes,
		existing,
		moved,
		officials: [...officials],
		overlaps: [...overlaps],
		collisions: [...collisions]
	};
}

/** Validate the actual mix of retained and proposed times, including the bronze bout. */
export function restIssues(
	table: DrawnTableau,
	changes: WhereWrite[],
	minutes: number,
	rest: number,
	defaultDate?: string
) {
	if (!changes.length) return [];
	const pending = new Map(changes.map((row) => [row.place, row.where]));
	const rounds = table.tables;
	const issues = new Set<string>();
	for (const [index, round] of rounds.entries()) {
		const prior = rounds[index - 1];
		if (!prior) continue;
		for (const bout of round.size === 2 && table.third
			? [...round.bouts, table.third]
			: round.bouts) {
			if (bout.bye || bout.winner) continue;
			const next = pending.get(bout.place) ?? bout.where;
			const start = parseClock(next.time ?? '');
			if (start === null) continue;
			const number = bout === table.third ? 1 : bout.number;
			for (const feeder of prior.bouts.slice((number - 1) * 2, number * 2)) {
				if (feeder.bye || feeder.winner || (!pending.has(feeder.place) && !pending.has(bout.place)))
					continue;
				const previous = pending.get(feeder.place) ?? feeder.where;
				const time = parseClock(previous.time ?? '');
				if (time === null) continue;
				const from = previous.date || defaultDate,
					to = next.date || defaultDate;
				const offset = from && to ? (Date.parse(to) - Date.parse(from)) / 60000 : 0;
				if (start + offset < time + minutes + rest)
					issues.add(feeder.name + ' ' + previous.time + ' → ' + bout.name + ' ' + next.time);
			}
		}
	}
	return [...issues];
}
