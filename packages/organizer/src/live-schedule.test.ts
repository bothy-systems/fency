import { expect, it } from 'vitest';
import type { TimetableEntry } from '@fency/rules/schedule';
import { createStubOrganizer } from './testing/harness.svelte.ts';
import { liveSchedule } from './live-schedule.ts';
import { timetableReservations } from '@fency/rules/resources';

const { t } = createStubOrganizer().organizer.i18n;
const now = new Date(2027, 5, 5, 10, 30);
function slot(time: string, eventId = 'foil', piste = '1', waiting = false): TimetableEntry {
	return {
		date: '2027-06-05',
		time,
		kind: 'de',
		eventId,
		eventName: eventId,
		label: 'Final',
		detail: '',
		referee: '',
		piste,
		done: false,
		assignment: { ordinal: 1, minutes: 25, waiting, where: { piste, referee: '', time } }
	};
}
const project = (rows: TimetableEntry[]) => liveSchedule(rows, timetableReservations(rows), now, t);
it('checks the estimated finish, never infers a start, and skips old, malformed or completed slots', () => {
	const end = slot('10:05'),
		past = slot('10:00'),
		next = slot('10:31');
	const rows = [
		{ ...slot('09:00'), date: '2027-06-04' },
		past,
		slot('10:05', 'foil', '2'),
		{ ...slot('10:30'), done: true },
		next,
		slot('35:85')
	];
	const live = project(rows);
	expect(live.next).toBe(next);
	expect(live.flags.size).toBe(1);
	expect(live.flags.get(past)).toBe('5 min past estimated finish');
	expect(project([end]).flags.size).toBe(0);
	expect(project([{ ...past, done: true }]).events.size).toBe(0);
});
it('distinguishes a missing earlier result from a late score and only raises it when due', () => {
	const waiting = slot('10:30', 'foil', '2', true);
	const later = slot('10:31', 'foil', '3', true);
	const live = project([slot('09:30'), waiting, later]);
	expect(live.events.get('foil')?.row).toBe(waiting);
	expect(live.flags.get(waiting)).toBe('Waiting for earlier result');
	expect(live.flags.has(later)).toBe(false);
	expect(live.next).toBe(later);
});
it('counts each event once and clears both sides of a clash when a score arrives', () => {
	const first = slot('10:15'),
		second = slot('10:30', 'sabre');
	const live = project([first, second]);
	expect(live.events.size).toBe(2);
	expect(live.flags.get(first)).toBe('Piste 1 · possible overlap');
	expect(project([{ ...first, done: true }, second]).flags.size).toBe(0);
});
it('prefers a current conflict to yesterday’s unfinished slots', () => {
	const past = [slot('09:00'), slot('09:00', 'sabre')].map((row) => ({
		...row,
		date: '2027-06-04'
	}));
	const current = slot('10:30');
	expect(project([...past, current, slot('10:35', 'sabre')]).events.get('foil')?.row).toBe(current);
});

import { competitionReadiness } from './tournament-readiness.ts';
import type { Readiness } from './competition/readiness.ts';

it('orders simultaneous exceptions once per event and keeps scheduled holds out of ready draws', () => {
	const events = ['review', 'late', 'conflict', 'ready', 'classification', 'results'].map((id) => ({
		id,
		weapon: 'foil' as const,
		gender: 'men' as const,
		category: 'Senior',
		uploaded: false
	}));
	const draw: Readiness = { part: 'pools', target: 'draw', say: 'Draw' };
	const tasks = new Map<string, Readiness>([
		['review', { ...draw, pendingReviews: 4, checkSeason: true }],
		['late', draw],
		['conflict', { part: 'settle', attention: true, say: 'Conflict' }],
		['ready', draw],
		['classification', { part: 'results', attention: true, say: 'Review' }],
		['results', { part: 'results', say: 'Finished' }]
	]);
	const schedule = project([slot('09:00', 'late')]);
	const groups = competitionReadiness(events, tasks, schedule);
	expect(groups.all).toBe(events);
	expect(groups.attention.map((e) => e.id)).toEqual([
		'conflict',
		'late',
		'review',
		'classification'
	]);
	expect(groups.finished.map((e) => e.id)).toEqual(['results']);
	expect(groups.running.map((e) => e.id)).toEqual(['classification']);
	const custom = competitionReadiness(events, tasks, schedule, [
		({ task }) => !!task?.pendingReviews
	]);
	expect(custom.attention.map((e) => e.id)).toEqual([
		'review',
		'conflict',
		'late',
		'classification'
	]);
	expect(custom.draw.map((e) => e.id)).toEqual(['ready']);
});

it('keeps the original delay separate from the revised finish', () => {
	const pool = slot('09:00');
	pool.kind = 'pool';
	if (!pool.assignment) throw new Error('missing assignment');
	pool.assignment.minutes = 60;
	pool.assignment.progress = {
		total: 6,
		remaining: 5,
		recorded: [new Date(2027, 5, 5, 10, 5).toISOString()]
	};
	const live = project([pool]);
	expect(live.flags.get(pool)).toBe('30 min past planned finish');
	expect(live.ends.get(pool)?.time).toBe('10:55');
});

it('flags the next booking before it starts and clears it as the pool finishes', () => {
	const pool = slot('10:00');
	pool.kind = 'pool';
	if (!pool.assignment) throw new Error('missing assignment');
	pool.assignment.progress = {
		total: 5,
		remaining: 4,
		recorded: [new Date(2027, 5, 5, 10, 29).toISOString()]
	};
	const next = slot('10:40', 'sabre');
	const live = project([pool, next]);
	expect(live.events.get('sabre')?.row).toBe(next);
	expect(live.issues.get(next)?.clashes[0]?.projected).toBe(true);
	expect(project([{ ...pool, done: true }, next]).flags.size).toBe(0);
});
it('announces a rest constraint even when the later bout uses a different piste', () => {
	const semi = slot('10:20'),
		final = slot('10:46', 'foil', '2', true);
	if (!semi.assignment || !final.assignment) throw new Error('missing assignment');
	semi.assignment.bout = 'sf';
	final.assignment.feeders = ['sf'];
	final.assignment.minimumRest = 10;
	expect(project([final, semi]).flags.get(final)).toBe('Earliest start 10:55');
	final.time = '10:55';
	expect(project([final, semi]).flags.size).toBe(0);
});
it('keeps a scored but unfinished lane busy when the estimate expires without displaying a stale ETA', () => {
	const pool = slot('09:00');
	pool.kind = 'pool';
	if (!pool.assignment) throw new Error('missing assignment');
	pool.assignment.progress = {
		total: 3,
		remaining: 2,
		recorded: [new Date(2027, 5, 5, 9, 55).toISOString()]
	};
	pool.assignment.minutes = 60;
	const other = slot('10:25', 'sabre');
	const rows = [pool, other];
	const at = (minute: number) =>
		liveSchedule(rows, timetableReservations(rows), new Date(2027, 5, 5, 10, minute), t);
	expect(at(34).ends.get(pool)?.time).toBe('10:35');
	expect(at(35).ends.has(pool)).toBe(false);
	expect(at(35).flags.get(other)).toBe('Piste 1 · projected overlap');
	pool.done = true;
	expect(at(36).flags.has(other)).toBe(false);
});
it('keeps the piste in the overview when an earlier result delays a shared slot', () => {
	const semi = slot('10:20', 'foil', '2'),
		final = slot('10:46', 'foil', '1', true);
	if (!semi.assignment || !final.assignment) throw new Error('missing assignment');
	semi.assignment.bout = 'sf';
	final.assignment.feeders = ['sf'];
	final.assignment.minimumRest = 10;
	const live = project([semi, final, slot('10:50', 'sabre')]);
	expect(live.events.get('foil')?.includesPiste).toBe(false);
	expect(live.flags.get(final)).toContain('Piste 1');
});
