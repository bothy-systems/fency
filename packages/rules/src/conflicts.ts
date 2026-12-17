// Conflicts are projections only. A faster-than-planned pace never releases a
// booked resource early, and actual completion removes the booking altogether.
import { timetableMinute, type Finish } from './forecast.ts';
import {
	overlaps,
	sameResource,
	resourceLabel,
	timetableReservations,
	type Resource
} from './resources.ts';
import type { TimetableEntry } from './schedule.ts';

export type ConflictPolicy = {
	/** Independently switch off checks for resources a competition does not share. */
	kinds?: readonly Resource['kind'][];
	/** Ignore small projected overruns, never a clash in the saved schedule. */
	toleranceMinutes?: number;
};
type Calendar = ReturnType<typeof timetableReservations>;
export type Clash = {
	other: TimetableEntry;
	projected: boolean;
	resources: Resource[];
};
export type TimetableIssue = {
	piste: boolean;
	officials: Set<string>;
	clashes: Clash[];
};

function identities(resource: Resource) {
	// Include the label for legacy appointments, then confirm with sameResource
	// so two officials with the same name but different IDs remain independent.
	const keys: string[] = [];
	if (resource.id) keys.push(resource.kind + '/id/' + resource.id);
	if (resource.kind !== 'participant' && resource.label.trim())
		keys.push(resource.kind + '/label/' + resourceLabel(resource.label));
	return keys;
}

/** Index by resource so a large tableau never compares every bout with every other.
 * Include both rows in the report even when the desk filters by event. */
export function calendarIssues(
	calendar: Calendar,
	ends: ReadonlyMap<TimetableEntry, Finish> = new Map(),
	policy: ConflictPolicy = {}
) {
	const kinds = new Set<Resource['kind']>(policy.kinds ?? ['piste', 'official', 'participant']);
	const tolerance = policy.toleranceMinutes ?? 0;
	if (!Number.isFinite(tolerance) || tolerance < 0)
		throw new RangeError('Invalid forecast tolerance');
	const issues = new Map<TimetableEntry, TimetableIssue>();
	type Booking = Calendar[number] & { start: number | undefined; minutes: number };
	const index = new Map<string, Set<Booking>>();
	function add(
		row: TimetableEntry,
		other: TimetableEntry,
		resources: Resource[],
		projected: boolean
	) {
		const issue: TimetableIssue = issues.get(row) ?? {
			piste: false,
			officials: new Set(),
			clashes: []
		};
		for (const item of resources) {
			if (item.kind === 'piste') issue.piste = true;
			if (item.kind === 'official') issue.officials.add(item.label);
		}
		issue.clashes.push({ other, resources, projected });
		issues.set(row, issue);
	}
	// Keep undated bookings first so dated expiry never drops a legacy comparison.
	const ordered = calendar
		.map((booking) => ({ ...booking, start: timetableMinute(booking.row) }))
		.toSorted((a, b) => (a.start ?? -Infinity) - (b.start ?? -Infinity));
	for (const booking of ordered) {
		const { row, slot, activity } = booking;
		if (!slot.time) continue;
		const resources = booking.resources.filter((r) => kinds.has(r.kind));
		const end = ends.get(row);
		const start = booking.start,
			finish = end && timetableMinute(end);
		const minutes =
			start !== undefined && finish !== undefined && finish > start + slot.minutes + tolerance
				? finish - start - tolerance
				: slot.minutes;
		const current = { ...booking, resources, minutes };
		const candidates = new Set<Booking>();
		for (const key of new Set(resources.flatMap(identities))) {
			const entries = index.get(key) ?? new Set<Booking>();
			for (const item of entries) {
				if (start !== undefined && item.start !== undefined && item.start + item.minutes <= start)
					entries.delete(item);
				else candidates.add(item);
			}
			entries.add(current);
			index.set(key, entries);
		}
		for (const previous of candidates) {
			const earlier = previous.start;
			const dated = start !== undefined && earlier !== undefined;
			const planned = dated
				? earlier + previous.slot.minutes > start
				: overlaps(slot, previous.slot);
			// A forecast concerns a specific day. A legacy undated row only
			// supports the existing conservative clock-based booking check.
			if (!dated && !planned) continue;
			const shared = (a: Resource[], b: Resource[]) =>
				a.filter(
					(r) =>
						(r.kind !== 'participant' || activity !== previous.activity) &&
						b.some((other) => sameResource(r, other))
				);
			const matches = shared(resources, previous.resources);
			if (!matches.length) continue;
			add(row, previous.row, matches, !planned);
			add(previous.row, row, shared(previous.resources, resources), !planned);
		}
	}
	return issues;
}
export function timetableIssues(rows: TimetableEntry[]) {
	return calendarIssues(timetableReservations(rows));
}
