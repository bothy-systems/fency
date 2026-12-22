import { expect, it } from 'vitest';
import {
	duration,
	repeatName,
	isToday,
	localDay,
	saturday,
	setupDay,
	setupPeriod
} from './tournament-start.ts';

it('keeps Saturday as the default but gives Next Saturday a distinct date across years', () => {
	const date = new Date(2022, 11, 31, 23, 59);
	expect(localDay(date)).toBe('2022-12-31');
	expect(saturday(date)).toBe('2022-12-31');
	expect(saturday(date, true)).toBe('2023-01-07');
	expect(saturday(new Date(2023, 0, 1), true)).toBe('2023-01-07');
});
it('includes both days of a weekend even across a daylight saving change', () => {
	const period = { starts: '2026-03-28', ends: '2026-03-29' };
	expect(duration(period)).toBe(2);
	expect(isToday(period, period.starts)).toBe(true);
	expect(isToday(period, period.ends)).toBe(true);
	expect(isToday(period, '2026-03-30')).toBe(false);
	expect(duration({ ...period, ends: '' })).toBe(1);
});

it('suggests local club dates, tournament Saturdays and completed weekends', () => {
	const now = new Date(2027, 0, 1, 0, 15);
	expect(setupDay(now, false, false)).toBe('2027-01-02');
	expect(setupDay(now, false, true)).toBe('2027-01-01');
	expect(setupDay(now, true, false, undefined, 2)).toBe('2026-12-30');
});
it('repeats the same weekday without suggesting the original weekend', () => {
	const source = { starts: '2026-12-19', ends: '2026-12-20' };
	expect(setupDay(new Date(2026, 11, 13), false, false, source)).toBe('2026-12-26');
	expect(setupDay(new Date(2026, 11, 26), false, false, source)).toBe('2026-12-26');
	expect(setupDay(new Date(2026, 11, 13), false, true, { starts: '2026-12-09', ends: '' })).toBe(
		'2026-12-16'
	);
});
it('previews an inclusive calendar range only for valid durations', () => {
	expect(setupPeriod('2028-02-28', 3)?.ends).toBe('2028-03-01');
	expect(setupPeriod('2026-12-31', 2)?.ends).toBe('2027-01-01');
	for (const days of [undefined, 0, 32, 1.5])
		expect(setupPeriod('2026-12-01', days)).toBeUndefined();
	expect(setupPeriod('', 2)).toBeUndefined();
});

it('gives repeated editions a single date and distinguishes same-day copies within the name limit', () => {
	const name = repeatName('Club · 2026-12-01', '2027-01-01', []);
	expect(name).toBe('Club · 2027-01-01');
	expect(repeatName(name, '2027-01-01', [name])).toBe(name + ' (2)');
	const long = repeatName('A'.repeat(100), '2027-01-01', []);
	expect(long).toHaveLength(100);
	expect(long.endsWith(' · 2027-01-01')).toBe(true);
});
