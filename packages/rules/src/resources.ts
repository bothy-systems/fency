// Local civil minutes, like the published timetable. No host time zone or wall clock.
import { fencers, type Where } from './competition.ts';
import { fencerKey, fullDate, isTeamCompetition } from './events.ts';
import type { State } from './kept.ts';
import { resourceLabel } from './pistes.ts';
import { teamMembers } from './team.ts';
import { parseClock, type TimetableCompetition, type TimetableEntry } from './schedule.ts';

export type Slot = { date?: string; time?: string; minutes: number };
export type Resource = {
	kind: 'venue' | 'piste' | 'official' | 'participant' | 'equipment';
	id?: string;
	venue?: string;
	label: string;
};
export type ResourceProfile = Resource & {
	/** Absent means unrestricted. An empty list closes the resource. */
	available?: readonly Slot[];
	unavailable?: readonly Slot[];
	capabilities?: readonly string[];
	affiliations?: readonly string[];
	capacity?: number;
	restMinutes?: number;
};
export type Reservation = { activity?: string; slot: Slot; resources: readonly Resource[] };
export type ConstraintLevel = 'required' | 'preferred' | 'advisory';
const defaults = {
	capacity: 'required',
	closed: 'required',
	qualification: 'required',
	rest: 'required',
	affiliation: 'preferred',
	unknown: 'advisory'
} as const;
export type ResourcePolicy = Partial<Record<keyof typeof defaults, ConstraintLevel>>;
export type ResourceRequest = Slot & {
	/** Exclude other lanes of this same pool when checking a participant. */
	activity?: string;
	capabilities?: readonly string[];
	avoidAffiliations?: readonly string[];
};

export { resourceLabel };

/** Legacy assignments sometimes have only a referee label. Never merge two different IDs. */
export function sameResource(a: Resource, b: Resource) {
	if (a.kind !== b.kind) return false;
	if (a.kind === 'piste' && a.venue && b.venue && a.venue !== b.venue) return false;
	if (a.id && b.id) return a.id === b.id;
	// Empty means an explicit one-off, unlike a legacy assignment with no ID field.
	if (a.kind === 'official' && a.id !== undefined && b.id !== undefined && a.id !== b.id)
		return false;
	return (
		a.kind !== 'participant' &&
		!!resourceLabel(a.label) &&
		resourceLabel(a.label) === resourceLabel(b.label)
	);
}

export function assignedResources(where: Where, venue?: string): Resource[] {
	const resources: Resource[] = [];
	if (where.piste.trim()) resources.push({ kind: 'piste', label: where.piste, venue });
	for (const person of [where, ...(where.assistants ?? [])]) {
		if (person.official || person.referee.trim())
			resources.push({ kind: 'official', id: person.official, label: person.referee });
	}
	return resources;
}

/** Resolve roster links only in memory. A bare number or a name is not a competition identity. */
function rosterLinks(state: State, events: readonly TimetableCompetition[]) {
	const people = new Map<string, Resource[]>();
	const byKey = new Map<string, string>();
	// Link components before returning any IDs. The last event can bridge two earlier rosters.
	const parent = new Map<string, string>();
	function root(id: string) {
		let next = parent.get(id);
		while (next) {
			id = next;
			next = parent.get(id);
		}
		return id;
	}
	for (const event of events) {
		const team = isTeamCompetition(event);
		const entries = team ? teamMembers(state, event.id) : fencers(state, event.id);
		for (const entry of entries) {
			const local = JSON.stringify(
				'teamId' in entry ? [event.id, entry.teamId, entry.id] : [event.id, entry.id]
			);
			const owner = 'teamId' in entry ? JSON.stringify([event.id, entry.teamId]) : local;
			const keys = (entry.federationKeys ?? [fencerKey(entry)]).filter((key) =>
				/^[A-Z]{3}\d{1,21}$/.test(key)
			);
			for (const key of keys) {
				const previous = byKey.get(key);
				if (!previous) {
					byKey.set(key, local);
					continue;
				}
				const a = root(previous),
					b = root(local);
				if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
			}
			const ids = people.get(owner) ?? [];
			ids.push({ kind: 'participant', id: local, label: entry.name });
			people.set(owner, ids);
		}
	}
	for (const entries of people.values())
		for (const entry of entries) if (entry.id) entry.id = root(entry.id);
	return people;
}

export type ResourceContext = {
	state: State;
	events: readonly TimetableCompetition[];
	venue?: string | null;
};

/** Completed rows free their resources. Untimed work is retained without inventing a start. */
export function timetableReservations(rows: readonly TimetableEntry[], context?: ResourceContext) {
	const links = context ? rosterLinks(context.state, context.events) : undefined;
	return rows.flatMap((row) => {
		const a = row.assignment;
		if (!a || row.done) return [];
		const where = { ...a.where, piste: row.piste, time: row.time, date: row.date };
		const resources = assignedResources(where, context?.venue ?? undefined);
		const activity = JSON.stringify([row.eventId, row.kind, a.ordinal, a.pool ?? a.bout]);
		if (context?.venue) resources.push({ kind: 'venue', id: context.venue, label: '' });
		for (const entry of a.participants ?? []) {
			const local = JSON.stringify([row.eventId, entry]);
			resources.push(
				...(links?.get(local) ?? [{ kind: 'participant' as const, id: local, label: '' }])
			);
		}
		return [
			{
				row,
				where,
				activity,
				slot: { date: row.date, time: row.time, minutes: a.minutes },
				resources
			}
		];
	});
}

function day(slot: Slot) {
	return slot.date ? fullDate(slot.date.trim()) : undefined;
}

function start(slot: Slot) {
	return Number.isFinite(slot.minutes) && slot.minutes > 0 ? parseClock(slot.time ?? '') : null;
}

// Local days, independent of DST. Legacy free-text dates fall back to clock overlap.
function offsets(a: Slot, b: Slot) {
	const left = start(a),
		right = start(b);
	if (left === null || right === null) return [];
	const first = day(a),
		second = day(b),
		gap = right - left;
	if (first && second) return [gap + (Date.parse(second) - Date.parse(first)) / 60000];
	return [gap, gap - 1440, gap + 1440];
}

export function overlaps(a: Slot, b: Slot) {
	return offsets(a, b).some((gap) => gap < a.minutes && gap > -b.minutes);
}

function covers(request: Slot, windows: readonly Slot[]) {
	const intervals = windows
		.flatMap((open) =>
			open.date && (!day(request) || !day(open))
				? []
				: offsets(request, open).map((from) => ({ from, to: from + open.minutes }))
		)
		.toSorted((a, b) => a.from - b.from);
	let through = 0;
	for (const { from, to } of intervals) {
		if (from > through) break;
		through = Math.max(through, to);
	}
	return through >= request.minutes;
}

/** Evaluate one candidate against its existing calendar. The caller chooses the
 * severity of each constraint. Unknown time is never proof of availability. */
export function availability(
	resource: ResourceProfile,
	request: ResourceRequest,
	bookings: readonly Reservation[],
	policy: ResourcePolicy = {}
) {
	if (!Number.isFinite(request.minutes) || request.minutes <= 0)
		throw new RangeError('Invalid request duration');
	const issues = new Set<keyof typeof defaults>();
	const rest = resource.restMinutes ?? 0,
		capacity = resource.capacity ?? 1;
	if (!Number.isInteger(capacity) || capacity < 1 || !Number.isFinite(rest) || rest < 0)
		throw new RangeError('Invalid resource capacity or rest');
	if (request.capabilities?.some((c) => !resource.capabilities?.includes(c)))
		issues.add('qualification');
	if (request.avoidAffiliations?.some((c) => resource.affiliations?.includes(c)))
		issues.add('affiliation');
	if (start(request) === null || (request.date && !day(request))) issues.add('unknown');
	if (resource.available && !covers(request, resource.available)) issues.add('closed');
	if (resource.unavailable?.some((block) => start(block) === null || overlaps(request, block)))
		issues.add('closed');
	const edges: [number, number][] = [];
	for (const booking of bookings) {
		if (!booking.resources.some((item) => sameResource(item, resource))) continue;
		if (
			resource.kind === 'participant' &&
			request.activity &&
			booking.activity === request.activity
		)
			continue;
		const slot = booking.slot;
		if (slot.date && !day(slot)) issues.add('unknown');
		if (start(slot) === null) {
			issues.add('unknown');
			continue;
		}
		const gaps = offsets(request, slot);
		const gap = gaps.find((d) => d < request.minutes && d > -slot.minutes);
		if (
			!!day(slot) !== !!day(request) &&
			(gap !== undefined ||
				gaps.some((d) => d < request.minutes + rest && d > -slot.minutes - rest))
		) {
			issues.add('unknown');
			// No common day on which to sum capacity. A single exclusive hold still conflicts.
			if (capacity > 1) continue;
		}
		if (gap !== undefined) {
			edges.push([gap, 1], [gap + slot.minutes, -1]);
		} else if (gaps.some((d) => d < request.minutes + rest && d > -slot.minutes - rest))
			issues.add('rest');
	}
	// End before start at the same instant. Two consecutive bookings consume one unit.
	let occupied = 0;
	for (const [, change] of edges.toSorted(([a, x], [b, y]) => a - b || x - y)) {
		occupied += change;
		if (occupied >= capacity) {
			issues.add('capacity');
			break;
		}
	}
	const findings = [...issues].map((reason) => ({
		reason,
		level: policy[reason] ?? defaults[reason]
	}));
	return {
		allowed: !findings.some((item) => item.level === 'required'),
		known: !issues.has('unknown'),
		findings
	};
}
