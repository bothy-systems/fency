import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys, put } from './competition.ts';
import { Log } from './log.ts';
import { calendarIssues, timetableIssues } from './conflicts.ts';
import { timetableReservations } from './resources.ts';
import type { TimetableEntry } from './schedule.ts';

const date = '2027-06-05';
function row(eventId: string, time: string, piste = '1'): TimetableEntry {
	return {
		date,
		eventId,
		eventName: eventId,
		label: 'Pool 1',
		kind: 'pool',
		time,
		piste,
		detail: '',
		referee: '',
		done: false,
		assignment: {
			where: { piste, referee: '' },
			pool: 1,
			participants: ['a'],
			ordinal: 1,
			minutes: 30
		}
	};
}
test('a projected overrun warns both desks, keeps published bookings and clears on completion', () => {
	const one = row('foil', '09:00'),
		two = row('epee', '09:40');
	const ends = new Map([[one, { date, time: '09:45' }]]);
	const bookings = timetableReservations([two, one]);
	assert.equal(calendarIssues(bookings).size, 0);
	const risk = calendarIssues(bookings, ends);
	assert.equal(risk.size, 2);
	assert.equal(risk.get(two)?.clashes[0]?.other, one);
	assert.ok(risk.get(one)?.clashes[0]?.projected);
	assert.equal(calendarIssues(bookings, ends, { toleranceMinutes: 5 }).size, 0);
	assert.equal(calendarIssues(bookings, ends, { kinds: ['official'] }).size, 0);
	assert.throws(() => calendarIssues(bookings, ends, { toleranceMinutes: -1 }), RangeError);
	assert.equal(calendarIssues(timetableReservations([two, { ...one, done: true }]), ends).size, 0);
	const earlier = row('epee', '09:25');
	const planned = calendarIssues(
		timetableReservations([one, earlier]),
		new Map([[one, { date, time: '09:20' }]])
	);
	assert.equal(planned.get(one)?.clashes[0]?.projected, false);
	assert.equal(one.assignment?.minutes, 30);
});
test('a projected clash crosses midnight but ends at the first free minute', () => {
	const late = row('one', '23:30'),
		next = { ...row('two', '00:05'), date: '2027-06-06' };
	const risk = calendarIssues(
		timetableReservations([
			late,
			next,
			{ ...next, time: '00:06' },
			{ ...next, date: '2027-06-07' }
		]),
		new Map([[late, { date: next.date, time: '00:06' }]])
	);
	assert.deepEqual(
		risk.get(late)?.clashes.map((c) => c.other),
		[next]
	);
});
test('principal and assistant on different pistes share one conflict, not a namesake', () => {
	const one = row('one', '09:00'),
		two = row('two', '09:10', '2');
	assert.ok(one.assignment && two.assignment);
	one.assignment.where.assistants = [{ role: 'V', referee: 'Alex', official: 'alex' }];
	two.assignment.where.official = 'alex';
	two.assignment.where.referee = 'Alex';
	const report = timetableIssues([one, two]);
	assert.equal(report.get(one)?.clashes.length, 1);
	assert.ok(report.get(two)?.officials.has('Alex'));
	two.assignment.where.official = 'other';
	assert.equal(timetableIssues([one, two]).size, 0);
	delete two.assignment.where.official;
	assert.equal(timetableIssues([one, two]).size, 2);
});
test('linked squad member clashes with individual entry, without treating split lanes as opponents', () => {
	const desk = new Log('desk');
	const info = {
		given: 'Ada',
		family: 'Alba',
		nation: 'GBR',
		club: '',
		licence: '111',
		rank: null
	};
	desk.write(keys.fencer('one', 'a'), info);
	desk.write(
		...put('member', 'teams', 'a', 'one', {
			...info,
			licence: 'FIE222',
			federationKeys: ['GBR111', 'FIE222']
		})
	);
	desk.write(keys.fencer('other', 'a'), { ...info, licence: '333' });
	const events = [
		{ id: 'one', name: 'A' },
		{ id: 'teams', name: 'B', participants: 'team' as const },
		{ id: 'other', name: 'C' }
	];
	const first = row('one', '09:00'),
		second = row('one', '09:00', '2'),
		team = row('teams', '09:15', '3');
	const report = calendarIssues(
		timetableReservations([first, second, team, row('other', '09:15', '4')], {
			state: desk.read(),
			events
		})
	);
	assert.equal(report.size, 3);
	const clashes = report.get(first)?.clashes;
	assert.equal(clashes?.length, 1);
	assert.equal(clashes?.[0]?.other, team);
	assert.match(clashes?.[0]?.resources[0]?.label ?? '', /Ada/);
});
