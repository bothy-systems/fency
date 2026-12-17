import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastTimetable } from './forecast.ts';
import type { TimetableEntry } from './schedule.ts';
const now = new Date(2027, 5, 5, 9, 15);
const stamp = (min: number) => new Date(2027, 5, 5, 9, min).toISOString();
function row(
	time: string,
	extra: Partial<NonNullable<TimetableEntry['assignment']>> = {}
): TimetableEntry {
	return {
		time,
		date: '2027-06-05',
		label: 'Pool',
		referee: '',
		eventId: 'e',
		eventName: 'Foil',
		detail: '',
		piste: '1',
		done: false,
		kind: extra.bout ? 'de' : 'pool',
		assignment: { where: { piste: '1', referee: '' }, ordinal: 1, minutes: 60, ...extra }
	};
}
test('parallel work takes the latest finish within its own stage, even overnight', () => {
	const a = row('23:15'),
		b = row('22:00'),
		c = row('23:30', { ordinal: 2 });
	const { ends, stageEnds } = forecastTimetable([b, c, a], now);
	assert.deepEqual(ends.get(a), { date: '2027-06-06', time: '00:15' });
	assert.deepEqual(stageEnds.get(b), ends.get(a));
	assert.equal(stageEnds.get(c)?.time, '00:30');
});
test('live pool pace blends distinct score intervals with configurable prior and caps outliers', () => {
	const progress = { total: 6, remaining: 4, recorded: [stamp(15), stamp(10)] };
	const pool = row('09:00', { progress });
	assert.equal(forecastTimetable([pool], now).ends.get(pool)?.time, '09:50');
	assert.equal(forecastTimetable([pool], now, { priorBouts: 0 }).ends.get(pool)?.time, '09:35');
	progress.recorded = [stamp(14), stamp(15)];
	assert.equal(forecastTimetable([pool], now, { priorBouts: 0 }).ends.get(pool)?.time, '09:35');
	progress.recorded = [stamp(15), stamp(15)];
	assert.equal(forecastTimetable([pool], now).ends.get(pool)?.time, '09:55');
	progress.recorded = ['bad', stamp(16)];
	assert.equal(forecastTimetable([pool], now).ends.get(pool)?.time, '10:00');
	assert.throws(() => forecastTimetable([pool], now, { paceLimit: 0 }), RangeError);
});
test('dependencies respect rest after the later feeder including scores and walkovers', () => {
	const a = row('09:00', { bout: 'a', minutes: 20 });
	const b = row('08:30', { bout: 'b', minutes: 60, scoredAt: stamp(14) });
	b.done = true;
	const final = row('09:15', { bout: 'f', feeders: ['a', 'b'], minimumRest: 10, minutes: 20 });
	const project = () => forecastTimetable([final, a, b], now).ends.get(final)?.time;
	assert.equal(project(), '09:50');
	a.done = true;
	if (a.assignment) a.assignment.walkover = true;
	assert.equal(project(), '09:44');
	assert.equal(final.time, '09:15');
	assert.equal(forecastTimetable([final, b], now).ends.size, 0);
});
test('missing or stale inputs do not create a fresh finish or a partial stage promise', () => {
	const timed = row('10:00');
	for (const other of [
		row(''),
		row('08:00'),
		row('10:00', { incompleteSchedule: true }),
		row('10:00', { bout: undefined, minutes: 0 })
	]) {
		const { stageEnds, ends } = forecastTimetable([timed, other], now);
		assert.equal(stageEnds.size, 0);
		assert.equal(ends.get(timed)?.time, '11:00');
	}
	const feeder = row('10:00', { bout: 'f' });
	const invalid = row('10:00', { bout: 'g', feeders: ['f'], minimumRest: 2e11 });
	assert.ok(!forecastTimetable([invalid, feeder], now).ends.has(invalid));
});
