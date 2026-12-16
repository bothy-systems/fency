import { expect, it } from 'vitest';
import type { TimetableEntry } from '@fency/rules/schedule';
import { availableOfficial, timetableIssues, reviewSchedule } from './schedule-review.ts';

function slot(date: string, time: string, minutes: number) {
	const where = { date, time, piste: '1', referee: 'R', official: 'r' };
	const row: TimetableEntry = {
		...where,
		kind: 'de',
		eventId: 'one',
		eventName: 'One',
		label: 'Final',
		detail: '',
		done: false,
		assignment: { where, minutes, ordinal: 1 }
	};
	return { row, where, minutes, name: 'One' };
}

it('flags both assignments and reserves the official across midnight', () => {
	const late = slot('2026-12-31', '23:50', 30);
	const next = slot('2027-01-01', '00:05', 20);
	const official = { id: 'r', label: 'R' };
	const free = availableOfficial([late]);
	expect(free(official, next.where, 20)).toBe(false);
	expect(availableOfficial([next])(official, late.where, 30)).toBe(false);
	expect(
		reviewSchedule([{ place: 'final', where: next.where }], [], false, 20, [late], ['1', '2'])
			.changes[0]?.where.piste
	).toBe('2');
	const issues = timetableIssues([next.row, late.row]);
	for (const row of [late.row, next.row])
		expect(issues.get(row)).toEqual({ piste: true, officials: new Set(['R']) });
	for (const other of [
		slot('2027-01-01', '00:20', 20),
		slot('2027-01-02', '00:05', 20),
		slot('2026-12-31', '00:05', 20)
	]) {
		expect(free(official, other.where, 20)).toBe(true);
		expect(timetableIssues([late.row, other.row]).size).toBe(0);
	}
});
it('treats missing dates conservatively on either side of midnight', () => {
	const late = slot('', '23:50', 30);
	const next = slot('2027-01-01', '00:05', 20);
	expect(availableOfficial([late])({ id: 'r', label: 'R' }, next.where, 20)).toBe(false);
	expect(timetableIssues([late.row, next.row]).size).toBe(2);
});
