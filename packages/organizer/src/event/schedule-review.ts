import type { WhereWrite } from '@fency/rules/pods';
import { createContext } from 'svelte';
import { eventsIn } from '@fency/rules/pistes';
import type { Where, DrawnTableau } from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import {
	buildTimetable,
	slotMinutes,
	earliestAfterFeeder,
	scheduleBouts,
	formatClock,
	parseClock,
	type TimetableEntry,
	type TimetableEvent
} from '@fency/rules/schedule';

import {
	assignedResources,
	availability,
	overlaps as slotsOverlap,
	resourceLabel as key,
	sameResource,
	timetableReservations,
	type Resource,
	type ResourceProfile,
	type ResourcePolicy
} from '@fency/rules/resources';

type Reservation = { resources?: Resource[]; name: string; where: Where; minutes: number };

export const [getReservations, setReservations] = createContext<() => Reservation[]>();
const shared = (a: Resource[], b: Resource[]) =>
	a.filter(
		(person) => person.kind === 'official' && b.some((other) => sameResource(person, other))
	);
const intersects = (where: Where, minutes: number, other: Where, duration: number) =>
	slotsOverlap({ ...where, minutes }, { ...other, minutes: duration });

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
	return timetableReservations(
		buildTimetable(log, others, {
			defaultDate: date,
			includeHeld: true,
			includeAssignments: true
		})
	).map(({ row, slot, where, resources }) => ({
		name: row.eventName,
		minutes: slot.minutes,
		where,
		resources
	}));
}

export function availableOfficial(
	bookings: Reservation[],
	date?: string,
	profiles: ReadonlyMap<string, ResourceProfile> = new Map(),
	policy?: ResourcePolicy
) {
	const calendar = bookings.map(({ where, minutes, resources }) => ({
		resources: resources ?? assignedResources(where),
		slot: { ...where, minutes }
	}));

	const byOfficial = new Map<string, typeof calendar>();
	return (ref: { id: string; label: string }, where: Where, minutes: number) => {
		const official: ResourceProfile = {
			...profiles.get(ref.id),
			kind: 'official',
			id: ref.id,
			label: ref.label
		};
		const identity = JSON.stringify([ref.id, ref.label]);
		let slots = byOfficial.get(identity);
		if (!slots) {
			slots = calendar.filter((b) => b.resources.some((r) => sameResource(r, official)));
			byOfficial.set(identity, slots);
		}
		return availability(
			official,
			{ time: where.time, date: where.date || date, minutes: slotMinutes(where, minutes) },
			slots,
			policy
		).allowed;
	};
}

/** Flag both sides so a filtered timetable never hides the other assignment. */
export function timetableIssues(rows: TimetableEntry[]) {
	const issues = new Map<TimetableEntry, { piste: boolean; officials: Set<string> }>();
	const slots = timetableReservations(rows)
		.flatMap(({ row, slot, resources }) => {
			const start = parseClock(row.time);
			if (start === null) return [];
			// Sweep by clock so undated reservations still participate. At midnight
			// also include the tail of the previous evening, then check actual dates.
			const entry = { slot, resources, row, start };
			return start + slot.minutes > 1440 ? [entry, { ...entry, start: start - 1440 }] : [entry];
		})
		.toSorted((a, b) => a.start - b.start);
	let active: typeof slots = [];
	for (const a of slots) {
		active = active.filter((b) => b.start + b.slot.minutes > a.start);
		for (const b of active) {
			if (a.row === b.row || !slotsOverlap(a.slot, b.slot)) continue;
			const piste = !!a.row.piste && key(a.row.piste) === key(b.row.piste);
			const officials = shared(a.resources, b.resources);
			if (!piste && !officials.length) continue;
			for (const row of [a.row, b.row]) {
				const issue = issues.get(row) ?? { piste: false, officials: new Set<string>() };
				issue.piste ||= piste;
				for (const person of row === a.row ? officials : shared(b.resources, a.resources))
					issue.officials.add(person.label);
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
	const planned = proposals
		.map((row) =>
			!row.where.date && defaultDate ? { ...row, where: { ...row.where, date: defaultDate } } : row
		)
		.filter((row) => {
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
			if (intersects(where, slotMinutes(where, minutes), slot.where, slot.minutes))
				busy.add(key(slot.where.piste));
		for (const [other, saved] of merged)
			if (
				place !== other &&
				intersects(where, slotMinutes(where, minutes), saved, slotMinutes(saved, minutes))
			)
				busy.add(key(saved.piste));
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
			if (
				!where.time ||
				!other.time ||
				!intersects(where, slotMinutes(where, minutes), other, duration)
			)
				return;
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
			for (const ref of shared(assignedResources(where), assignedResources(other)))
				officials.add(
					[
						name,
						ref.label,
						[other.time, where.time].toSorted((a, b) => a.localeCompare(b)).join(' / ')
					]
						.filter(Boolean)
						.join(' · ')
				);
		}
		for (const slot of reserved) compare(slot.where, slot.minutes, slot.name);
		for (const [place, other] of merged)
			if (place !== row.place) compare(other, slotMinutes(other, minutes));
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
	const issues = new Set<string>();
	for (const { bout, feeders } of scheduleBouts(table)) {
		if (bout.bye || bout.winner) continue;
		const next = pending.get(bout.place) ?? bout.where;
		const start = parseClock(next.time ?? '');
		if (start === null) continue;
		for (const feeder of feeders) {
			if (!pending.has(feeder.place) && !pending.has(bout.place)) continue;
			const previous = pending.get(feeder.place) ?? feeder.where;
			const deadline = earliestAfterFeeder(
				feeder,
				{ ...previous, date: previous.date || defaultDate },
				minutes,
				Math.max(next.restMinutes ?? rest, table.minimumRest ?? 0),
				next.date || defaultDate
			);
			if (deadline !== null && start < deadline)
				issues.add(
					feeder.name + ' → ' + bout.name + ' ' + next.time + ' < ' + formatClock(deadline)
				);
		}
	}
	return [...issues];
}
