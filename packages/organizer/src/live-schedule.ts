import { forecastTimetable } from '@fency/rules/forecast';
import { parseClock, type TimetableEntry } from '@fency/rules/schedule';
import { calendarIssues } from '@fency/rules/conflicts';
import type { timetableReservations } from '@fency/rules/resources';
import type { useI18n } from './i18n/index.ts';

type Translate = ReturnType<typeof useI18n>['t'];
type Flag = { row: TimetableEntry; reason: string; priority: number; includesPiste: boolean };

/** Times are local wall times entered at the desk. They are never evidence a bout has started. */
export function liveSchedule(
	rows: TimetableEntry[],
	calendar: ReturnType<typeof timetableReservations>,
	now: Date,
	t: Translate
) {
	const today = [
		now.getFullYear(),
		String(now.getMonth() + 1).padStart(2, '0'),
		String(now.getDate()).padStart(2, '0')
	].join('-');
	const minute = now.getHours() * 60 + now.getMinutes();
	const forecast = forecastTimetable(rows, now);
	const overlaps = calendarIssues(calendar, forecast.holds);
	const flags = new Map<TimetableEntry, string>();
	const events = new Map<string, Flag>();
	let next: TimetableEntry | undefined;
	for (const row of rows) {
		if (row.done) continue;
		const start = parseClock(row.time);
		if (start === null) continue;
		const elapsed = row.date === today ? minute - start : -1;
		if (!next && (row.date > today || (row.date === today && elapsed < 0))) next = row;
		const overlap = overlaps.get(row);
		const reasons: string[] = [];
		let priority = 0;
		if (elapsed >= 0 && row.assignment) {
			if (row.assignment.waiting) {
				reasons.push(t('desk_waiting_result'));
				priority = 3;
			} else if (elapsed > row.assignment.minutes) {
				reasons.push(
					t(forecast.ends.has(row) ? 'desk_past_plan' : 'desk_past_estimate', {
						value1: elapsed - row.assignment.minutes
					})
				);
				priority = 2;
			}
		}
		const delayed = forecast.delayedStarts.get(row);
		if (delayed) {
			reasons.push(
				t('desk_earliest_start', {
					value1: (delayed.date === row.date ? '' : delayed.date + ' ') + delayed.time
				})
			);
			priority = Math.max(priority, 1);
		}
		const includesPiste = !!overlap?.piste && !reasons.length;
		if (overlap) {
			const participants = new Set(
				overlap.clashes.flatMap((c) =>
					c.resources
						.filter((r) => r.kind === 'participant')
						.map((r) => r.label || t('pool_tool_col_fencer'))
				)
			);
			const resource = [
				overlap.piste ? t('timetable_col_piste') + ' ' + row.piste : '',
				overlap.officials.size ? t('timetable_col_referee') : '',
				...participants
			]
				.filter(Boolean)
				.join(' + ');
			reasons.push(
				t(overlap.clashes.every((c) => c.projected) ? 'desk_projected_overlap' : 'desk_overlap', {
					value1: resource
				})
			);
			priority = Math.max(priority, row.date && row.date < today ? 0 : 1);
		}
		const reason = reasons[0];
		if (!reason) continue;
		flags.set(row, reasons.join(' · '));
		const previous = events.get(row.eventId);
		if (!previous || priority > previous.priority)
			events.set(row.eventId, {
				row,
				reason,
				priority,
				includesPiste
			});
	}
	return { flags, events, next, today, issues: overlaps, ...forecast };
}

export type LiveSchedule = ReturnType<typeof liveSchedule>;
