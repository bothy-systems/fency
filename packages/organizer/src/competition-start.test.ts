import { expect, it } from 'vitest';
import { duration, isToday, localDay, saturday } from './competition-start.ts';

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
