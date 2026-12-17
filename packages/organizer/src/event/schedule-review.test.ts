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
		expect(issues.get(row)).toEqual({
			piste: true,
			officials: new Set(['R']),
			clashes: [
				{
					other: row === late.row ? next.row : late.row,
					projected: false,
					resources: expect.arrayContaining([
						expect.objectContaining({ kind: 'official' }),
						expect.objectContaining({ kind: 'piste' })
					])
				}
			]
		});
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

it('uses configured breaks and tolerates legacy dates in assignment previews', () => {
	const prior = slot('31/12/2026', '09:00', 30);
	const next = slot('', '09:30', 30);
	const official = { id: 'r', label: 'R' };
	const profiles = new Map([['r', { ...official, kind: 'official' as const, restMinutes: 10 }]]);
	expect(availableOfficial([prior], '2026-12-31', profiles)(official, next.where, 30)).toBe(false);
	expect(
		availableOfficial([prior], '2026-12-31', profiles, { rest: 'preferred' })(
			official,
			next.where,
			30
		)
	).toBe(true);
	const proposal = { place: 'final', where: { ...next.where, time: '09:15' } };
	expect(
		reviewSchedule([proposal], [], false, 30, [prior], ['1', '2'], '2027-01-01').changes[0]?.where
			.piste
	).toBe('1');
	expect(
		reviewSchedule([proposal], [], false, 30, [prior], ['1', '2'], 'Thursday').changes[0]?.where
			.piste
	).toBe('2');
	expect(proposal.where.date).toBe('');
});

it('keeps long saved slots busy when proposing shorter slots', () => {
	const existing = {
		place: 'first',
		where: { ...slot('2027-06-05', '10:00', 60).where, durationMinutes: 60 }
	};
	const proposal = {
		place: 'second',
		where: { ...existing.where, durationMinutes: 20, time: '10:30' }
	};
	const result = reviewSchedule([proposal], [existing], true, 20, [], ['1', '2']);
	expect(result.changes[0]?.where.piste).toBe('2');
	expect(result.officials).toHaveLength(1);
	expect(reviewSchedule([proposal], [existing], true, 20).collisions).toHaveLength(1);
});

it('a one-off assignment leaves both rostered namesakes available in another event', () => {
	const booked = slot('2027-01-01', '09:00', 30);
	const free = availableOfficial([
		{ ...booked, where: { ...booked.where, referee: 'Sam Lee', official: '' } }
	]);
	for (const id of ['a', 'b']) expect(free({ id, label: 'Sam Lee' }, booked.where, 30)).toBe(true);
});
