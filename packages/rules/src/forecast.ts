// A read-only forecast. Scheduled slots stay fixed even when a result arrives late.
import { at } from './sure.ts';
import { fullDate } from './events.ts';
import { formatClock, parseClock, type TimetableEntry } from './schedule.ts';

export type ForecastPolicy = {
	/** Number of typical bouts to blend with the observed pace. */
	priorBouts?: number;
	/** Limit the influence of pauses and bulk score entry relative to the planned pace. */
	paceLimit?: number;
};
export type Finish = { date: string; time: string };

function civil(date: Date) {
	return (
		Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 60000 +
		date.getHours() * 60 +
		date.getMinutes()
	);
}
function finish(minute: number): Finish {
	return { date: new Date(minute * 60000).toISOString().slice(0, 10), time: formatClock(minute) };
}
export function stageKey(row: TimetableEntry) {
	const a = row.assignment;
	return JSON.stringify([row.eventId, row.kind, a?.stage ?? a?.ordinal]);
}
export function timetableMinute(row: Finish) {
	const date = fullDate(row.date),
		time = parseClock(row.time);
	return date && time !== null ? Date.parse(date) / 60000 + time : undefined;
}

/** Return a forecast only for dated work. Parallel lanes finish at their maximum.
 * Missing starts or unresolved dependencies suppress a whole-stage promise.
 * All clock readings are local to the desk, like earliestAfterFeeder. */
export function forecastTimetable(
	rows: readonly TimetableEntry[],
	now: Date,
	policy: ForecastPolicy = {}
) {
	const prior = policy.priorBouts ?? 3,
		limit = policy.paceLimit ?? 2;
	if (!Number.isFinite(prior) || prior < 0 || !Number.isFinite(limit) || limit < 1)
		throw new RangeError('Invalid forecast policy');
	const current = civil(now);
	const recorded = (stamp: string) => {
		const date = new Date(stamp);
		if (!Number.isFinite(date.getTime()) || date > now) return;
		return civil(date) + (date.getSeconds() || date.getMilliseconds() ? 1 : 0);
	};
	const stages = new Map<string, TimetableEntry[]>();
	for (const row of rows) {
		const a = row.assignment;
		if (!a) continue;
		const key = stageKey(row);
		const group = stages.get(key) ?? [];
		group.push(row);
		stages.set(key, group);
	}
	const delayedStarts = new Map<TimetableEntry, Finish>();
	const holds = new Map<TimetableEntry, Finish>();
	const ends = new Map<TimetableEntry, Finish>();
	const stageEnds = new Map<TimetableEntry, Finish>();
	for (const group of stages.values()) {
		const byBout = new Map(
			group.flatMap((row) => (row.assignment?.bout ? [[row.assignment.bout, row] as const] : []))
		);
		const resolved = new Map<TimetableEntry, number | undefined>();
		function estimate(row: TimetableEntry): number | undefined {
			if (resolved.has(row)) return resolved.get(row);
			resolved.set(row, undefined);
			const a = row.assignment;
			const scheduled = timetableMinute(row);
			if (
				!a ||
				scheduled === undefined ||
				!Number.isSafeInteger(a.minutes) ||
				a.minutes <= 0 ||
				a.minutes > 1440
			)
				return;
			let from = scheduled;
			for (const key of a.feeders ?? []) {
				const feeder = byBout.get(key);
				if (!feeder) return;
				if (feeder.assignment?.walkover) continue;
				const stamp = feeder.assignment?.scoredAt;
				const end = (feeder.done && stamp ? recorded(stamp) : undefined) ?? estimate(feeder);
				if (end === undefined) return;
				from = Math.max(from, end + (a.minimumRest ?? 0));
			}
			let end = from + a.minutes;
			const p = a.progress;
			if (p && p.remaining > 0 && p.remaining < p.total) {
				// Do not infer a start from the planned time. Use only intervals between
				// distinct score entries, so a pasted sheet cannot imply a zero-minute bout.
				const times = [
					...new Set(
						p.recorded.flatMap((stamp) => {
							const minute = recorded(stamp);
							return minute !== undefined &&
								minute >= scheduled - 1440 &&
								minute <= scheduled + 1440
								? [minute]
								: [];
						})
					)
				].toSorted((x, y) => x - y);
				const last = times.at(-1);
				if (last !== undefined) {
					const typical = a.minutes / p.total;
					let sum = prior * typical;
					for (let i = 1; i < times.length; i++) {
						const gap = at(times, i) - at(times, i - 1);
						sum += Math.min(typical * limit, Math.max(typical / limit, gap));
					}
					const pace = times.length > 1 ? sum / (prior + times.length - 1) : typical;
					end = last + Math.ceil(pace * p.remaining);
					// A missed estimate is not completion. Keep a recently scored,
					// unfinished lane occupied through this minute without posting a new ETA.
					if (end <= current && current - last < 1440) holds.set(row, finish(current + 1));
				}
			}
			if (
				!Number.isSafeInteger(end) ||
				end > Date.UTC(9999, 11, 31, 23, 59) / 60000 ||
				(!row.done && end <= current)
			)
				return;
			if (!row.done && from > scheduled && from > current) delayedStarts.set(row, finish(from));
			resolved.set(row, end);
			return end;
		}
		const active = group.filter((row) => !row.done);
		let latest = -Infinity,
			complete = true;
		for (const row of active) {
			const end = estimate(row);
			if (row.assignment?.incompleteSchedule || end === undefined) complete = false;
			if (end === undefined) continue;
			const value = finish(end);
			ends.set(row, value);
			holds.set(row, value);
			latest = Math.max(latest, end);
		}
		if (complete && active.length) {
			const value = finish(latest);
			for (const row of active) stageEnds.set(row, value);
		}
	}
	return { ends, stageEnds, delayedStarts, holds };
}
