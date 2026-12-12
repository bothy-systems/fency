import { expect, it } from 'vitest';
import { pisteActivity, recent } from './venue-activity.ts';

it('counts scoring traffic separately from contact and expires stale scores', () => {
	const feed = {
		heardAt: { '1': 100000, '2': 99500, '3': 99500 },
		infoAt: { '1': 99999, '3': 1000 },
		opp2Status: undefined,
		opp2Live: {},
		opp2Warnings: {},
		opp2HeardAt: { '1': 99990 }
	};
	expect(pisteActivity(feed, 100000).map((p) => [p.piste, p.active])).toEqual([
		['1', true],
		['2', false],
		['3', false]
	]);
	expect(pisteActivity(feed, 190000).filter((p) => p.active)).toEqual([]);
	expect(pisteActivity(null, 100000)).toEqual([]);
});
it('does not treat unknown or old peer contact as current', () => {
	expect(recent(Date.parse(''), 100000)).toBe(false);
	expect(recent(10000, 100000)).toBe(true);
	expect(recent(9999, 100000)).toBe(false);
});
