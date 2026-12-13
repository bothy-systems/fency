import { expect, it } from 'vitest';
import type { TimetableEntry } from '@fency/rules/schedule';
import { findSlots, timetableIndex } from './timetable-search.ts';

const pool: TimetableEntry = {
	eventName: 'Senior Épée',
	eventId: 'e',
	kind: 'pool',
	date: '2026-12-13',
	time: '09:00',
	piste: '1',
	done: false,
	label: 'Pool 4',
	detail: '2 fencers',
	participantNames: ['Zoë MARTÍN', 'Ben LANE'],
	referee: 'Sam West',
	assignment: {
		minutes: 45,
		ordinal: 1,
		where: {
			referee: 'Sam West',
			piste: '1',
			assistants: [{ role: 'V', referee: 'Lou Green', official: 'ref-2' }]
		}
	}
};
const bout: TimetableEntry = {
	...pool,
	kind: 'de',
	time: '11:00',
	label: 'Final',
	piste: '11',
	detail: 'Ben LANE vs Jo EAST',
	participantNames: ['Ben LANE', 'Jo EAST'],
	assignment: undefined
};
const index = timetableIndex([pool, bout]);
const find = (query: string) => findSlots(index, query, 'Piste');

it('matches one participant in either name order with event context', () => {
	expect(find('martin zoe epee').get(pool)?.names).toEqual(['Zoë MARTÍN']);
	expect(find('Zoë Lane').size).toBe(0);
	expect([...find('ben lane').keys()]).toEqual([pool, bout]);
	expect(find('EAST').has(bout)).toBe(true);
});
it('matches the referee and surfaces otherwise hidden officials', () => {
	expect(find('west sam').size).toBe(2);
	expect(find('lou').get(pool)?.assistants).toEqual(['Lou Green']);
	expect(find('Green West').size).toBe(0);
});
it('distinguishes piste numbers from times and accepts localized piste labels', () => {
	expect([...find('1').keys()]).toEqual([pool]);
	expect([...find('Piste 11').keys()]).toEqual([bout]);
	expect([...findSlots(index, 'Bahn 1 zoe', 'Bahn').keys()]).toEqual([pool]);
	expect(find('11:00').has(bout)).toBe(true);
	expect(find('  ').size).toBe(2);
});

it('keeps round numbers and event names distinct from other schedule fields', () => {
	const target = { ...pool, label: 'R2 Pool 2 (P1)', eventName: 'Senior Men’s Foil' };
	const decoy = { ...pool, label: 'Pool 20', piste: '2', eventName: 'Senior Women’s Foil' };
	const rows = timetableIndex([target, decoy, pool]);
	expect([...findSlots(rows, 'Pool 2', 'Piste').keys()]).toEqual([target]);
	expect([...findSlots(rows, "men's foil", 'Piste').keys()]).toEqual([target]);
	expect(findSlots(rows, 'Pool 1', 'Piste').size).toBe(0);
});
