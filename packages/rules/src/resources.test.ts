import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys, put } from './competition.ts';
import { Log } from './log.ts';
import {
	availability,
	assignedResources,
	overlaps,
	sameResource,
	timetableReservations,
	type ResourceProfile
} from './resources.ts';
import type { TimetableEntry } from './schedule.ts';

const ref: ResourceProfile = { kind: 'official', id: 'r', label: 'Ana' };
const slot = { date: '2027-10-01', time: '09:00', minutes: 30 };
const hold = { slot, resources: [ref] };

test('resource IDs take precedence, with scoped fallback for older assignments', () => {
	const [piste, primary, assistant] = assignedResources(
		{ piste: '1', referee: '  ANA ', assistants: [{ role: 'A', official: 's', referee: 'Ana' }] },
		'east'
	);
	assert.ok(piste && primary && assistant);
	assert.ok(sameResource(primary, ref));
	const [oneOff] = assignedResources({ piste: '', referee: 'Ana', official: '' });
	assert.ok(oneOff);
	assert.ok(!sameResource(oneOff, ref));
	assert.ok(!sameResource(ref, oneOff));
	assert.ok(sameResource(oneOff, primary));
	assert.ok(!sameResource(oneOff, { ...oneOff, label: 'Someone else' }));
	assert.ok(!sameResource(assistant, ref));
	assert.ok(!sameResource(piste, { ...piste, venue: 'west' }));
	assert.ok(
		!sameResource({ kind: 'participant', label: 'Ana' }, { kind: 'participant', label: 'Ana' })
	);
});
test('calendar uses civil days across midnight, end exclusive, with legacy dates', () => {
	const late = { ...slot, time: '23:45' };
	assert.ok(overlaps(late, { ...slot, date: '2/10/2027', time: '00:14' }));
	assert.ok(!overlaps(late, { ...slot, date: '2/10/2027', time: '00:15' }));
	assert.ok(!overlaps(late, { ...slot, time: '00:10' }));
	assert.ok(overlaps(late, { ...slot, date: 'Saturday', time: '00:10' }));
});
test('adjacent openings combine, closures override and breaks apply either side', () => {
	const next = { ...slot, time: '09:30' };
	const shift = { ...ref, available: [next, slot] };
	const hour = { ...slot, minutes: 60 };
	assert.ok(availability(shift, hour, []).allowed);
	assert.ok(!availability({ ...shift, unavailable: [next] }, hour, []).allowed);
	assert.ok(!availability({ ...ref, available: [] }, slot, []).allowed);
	assert.ok(!availability({ ...ref, available: [{ ...slot, date: 'invalid' }] }, slot, []).allowed);
	for (const time of ['08:21', '09:39'])
		assert.deepEqual(
			availability({ ...ref, restMinutes: 10 }, { ...slot, time }, [hold]).findings,
			[{ reason: 'rest', level: 'required' }]
		);
	assert.ok(availability({ ...ref, restMinutes: 10 }, { ...slot, time: '09:40' }, [hold]).allowed);
});
test('capacity counts simultaneous reservations, never unrelated dates', () => {
	const venue = { kind: 'venue' as const, label: 'hall', capacity: 2 };
	const book = (time: string, date = slot.date) => ({
		resources: [venue],
		slot: { ...slot, time, date }
	});
	const hour = { ...slot, minutes: 60 };
	assert.ok(availability(venue, hour, [book('09:00'), book('09:30')]).allowed);
	assert.ok(!availability(venue, hour, [book('09:00'), book('09:29')]).allowed);
	const mixed = availability(venue, { time: '09:00', minutes: 60 }, [
		book('09:00'),
		book('09:00', '2027-10-02')
	]);
	assert.ok(!mixed.known && mixed.allowed);
	assert.throws(() => availability({ ...venue, capacity: 0 }, slot, []), RangeError);
	assert.throws(() => availability(ref, { ...slot, minutes: -1 }, []), RangeError);
});
test('capabilities, neutrality and incomplete information follow the supplied policy', () => {
	const person = { ...ref, capabilities: ['regional'], affiliations: ['East'] };
	const request = { ...slot, capabilities: ['national'], avoidAffiliations: ['East'] };
	assert.deepEqual(availability(person, request, []).findings, [
		{ reason: 'qualification', level: 'required' },
		{ reason: 'affiliation', level: 'preferred' }
	]);
	assert.ok(availability(person, request, [], { qualification: 'advisory' }).allowed);
	assert.ok(
		!availability(person, { ...request, capabilities: ['regional'] }, [], {
			affiliation: 'required'
		}).allowed
	);
	const untimed = { ...hold, slot: { minutes: 30 } };
	assert.ok(!availability(ref, slot, [untimed], { unknown: 'required' }).allowed);
	assert.ok(!availability(ref, { minutes: 30 }, []).known);
});

function pool(eventId: string, id = 'a'): TimetableEntry {
	return {
		eventId,
		eventName: eventId,
		kind: 'pool',
		...slot,
		piste: '1',
		label: 'Pool',
		detail: '',
		referee: '',
		done: false,
		assignment: {
			where: { piste: '1', referee: '' },
			participants: [id],
			ordinal: 1,
			pool: 1,
			minutes: 30
		}
	};
}
test('a later roster links earlier aliases in either order, including distinct team-local members', () => {
	const desk = new Log('desk');
	const person = { given: 'Ada', family: 'Alba', club: '', nation: 'GBR', rank: null };
	desk.write(keys.fencer('one', 'a'), { ...person, licence: '111' });
	desk.write(keys.fencer('two', 'a'), { ...person, licence: 'FIE222' });
	desk.write(
		...put('member', 'teams', 'a', 'm', {
			...person,
			licence: '111',
			federationKeys: ['GBR111', 'FIE222']
		})
	);
	desk.write(...put('member', 'teams', 'b', 'm', { ...person, licence: '333' }));
	const events = [
		{ id: 'one', name: 'A' },
		{ id: 'two', name: 'B' },
		{ id: 'teams', name: 'Teams', participants: 'team' as const }
	];
	const rows = [pool('one'), pool('two'), pool('teams'), pool('teams', 'b')];
	const ids = (list: typeof events) =>
		timetableReservations(rows, { events: list, state: desk.read() }).map(
			(b) => b.resources.find((r) => r.kind === 'participant')?.id
		);
	const result = ids(events);
	assert.deepEqual(result, ids(events.toReversed()));
	assert.ok(result[0] && result[0] === result[1] && result[1] === result[2]);
	assert.notEqual(result[2], result[3]);
	assert.doesNotMatch(JSON.stringify(result), /111|222|333/);
});
test('split lanes share participants within an activity and finished lanes release resources', () => {
	const a = pool('a');
	const bookings = timetableReservations([a, { ...a, piste: '2' }, { ...a, done: true }]);
	assert.equal(bookings.length, 2);
	const first = bookings[0];
	const participant = first?.resources.find((r) => r.kind === 'participant');
	assert.ok(first && participant);
	assert.ok(availability(participant, { ...slot, activity: first.activity }, bookings).allowed);
	assert.ok(!availability(participant, slot, bookings).allowed);
});
