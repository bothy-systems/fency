import type { ChangeLine } from '@fency/design/ui';
import { scheduleTableau } from '@fency/rules/schedule';
import { put, tableau, keys, score, tableScore } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompetitionSession, CoordinatorCallbacks } from '../coordinator.ts';
import type { EventData } from '../data/api.ts';
import { createDesktopGateway } from '../data/desktop.ts';
import { CompetitionSessionStore } from '../stores/tournament-session.svelte.ts';
import { createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { createEventController } from './competition-controller.svelte.ts';

let captured: CoordinatorCallbacks | null = null;

vi.mock('../coordinator.ts', () => ({
	attachCompetition: (_org: unknown, _compId: string, handlers: CoordinatorCallbacks) => {
		captured = handlers;
		return vi.fn();
	}
}));

function makeEventData(): EventData {
	return {
		competition: {
			id: 'c1',
			name: 'Spring Open',
			slug: 'spring-open',
			starts: '2026-05-01',
			ends: '2026-05-02',
			venue: 'Arena',
			country: 'GBR',
			published: false,
			test: false,
			pistes: ['1', '2']
		},
		event: {
			id: 'e1',
			weapon: 'foil',
			gender: 'men',
			category: 'Senior',
			format: 'standard'
		},
		events: [],
		bf: false,
		referees: [{ id: 'r1', label: 'Ref One', club: 'Club A', here: true }]
	};
}

function makeInMemorySession(entries: [string, unknown][] = []): CompetitionSession {
	const log = new Log('dev-1', []);
	for (const [k, v] of entries) log.write(k, v);
	return {
		log,
		write: async (sets) => {
			for (const [k, v] of sets) log.write(k, v);
		},
		mergeLocal: () => false,
		sync: async () => undefined,
		events: () => ['e1'],
		authExpired: () => false,
		delivery: () => 'pending' as const,
		refused: () => 0,
		waiting: () => 0
	};
}

describe('createEventController', () => {
	beforeEach(() => {
		captured = null;
	});

	it('projects entered/present fencers, draws pools with pre-pool snapshot, scores bouts, and undoes', async () => {
		const review = vi.fn(async (_title: string, _lines: ChangeLine[]) => true);
		const snapshotNow = vi.fn(async () => null);
		const desktop = {
			...createDesktopGateway(false),
			available: true,
			vault: { ...createDesktopGateway(false).vault, snapshotNow }
		};
		const { organizer } = createStubOrganizer({
			desktop,
			account: { id: 'u1', email: 'a@example.com', name: 'Alice' }
		});
		const data = makeEventData();

		const { value, cleanup } = inRoot(() => {
			const session = new CompetitionSessionStore(organizer, 'c1');
			const ctrl = createEventController(
				() => data,
				organizer,
				() => session,
				review
			);
			return { session, ctrl };
		});

		const stop = value.session.connect();
		const seedWrites: [string, unknown][] = [
			put('fencer', 'e1', 'f1', {
				given: 'Alpha',
				family: 'One',
				club: 'Club A',
				nation: 'GBR',
				licence: '',
				rank: 1
			}),
			put('present', 'e1', 'f1', true),
			put('fencer', 'e1', 'f2', {
				given: 'Beta',
				family: 'Two',
				club: 'Club B',
				nation: 'GBR',
				licence: '',
				rank: 2
			}),
			put('present', 'e1', 'f2', true),
			put('fencer', 'e1', 'f3', {
				given: 'Gamma',
				family: 'Three',
				club: 'Club C',
				nation: 'GBR',
				licence: '',
				rank: 3
			}),
			put('present', 'e1', 'f3', true),
			put('fencer', 'e1', 'f4', {
				given: 'Delta',
				family: 'Four',
				club: 'Club D',
				nation: 'GBR',
				licence: '',
				rank: 4
			}),
			put('present', 'e1', 'f4', true)
		];
		captured?.onOpen(makeInMemorySession(seedWrites));
		flushSync();

		expect(value.ctrl.entered).toHaveLength(4);
		expect(value.ctrl.present).toHaveLength(4);
		expect(value.ctrl.showing).toBe('entries');

		// Draw pools stage 1.
		const poolStage = value.ctrl.poolStages[0];
		if (!poolStage) throw new Error('Expected pool stage');
		value.ctrl.draw(poolStage);
		flushSync();

		expect(snapshotNow).toHaveBeenCalledWith('c1', 'pre-pool-draw');
		expect(value.ctrl.showing).toBe('pools');
		const drawn = value.ctrl.poolStages[0]?.drawn;
		const firstBout = drawn?.pools[0]?.bouts[0];
		if (!drawn || !firstBout) throw new Error('Expected drawn pool bout');

		// Score first bout and verify undo reverts it.
		await value.ctrl.scorePoolBout(drawn.draw, firstBout, [5, 2], 'right');
		flushSync();
		expect(value.ctrl.poolStages[0]?.drawn?.pools[0]?.bouts[0]?.result?.hits).toEqual([5, 2]);
		expect(value.session.canUndo).toBe(true);

		expect(review).not.toHaveBeenCalled();
		expect(value.ctrl.undoing?.short).toContain('Pool 1');
		review.mockResolvedValueOnce(false);
		await value.ctrl.undo();
		expect(review.mock.calls[0]?.[0]).toContain('Pool 1');
		expect(JSON.stringify(review.mock.calls[0]?.[1])).toContain('5–2');
		expect(value.session.canUndo).toBe(true);
		data.competition.published = true;
		review.mockResolvedValueOnce(false);
		await value.ctrl.scorePoolBout(drawn.draw, firstBout, [2, 5], 'left');
		expect(review.mock.calls[1]?.[1].join(' ')).toContain('published results');
		expect(value.ctrl.poolStages[0]?.drawn?.pools[0]?.bouts[0]?.result?.hits).toEqual([5, 2]);
		await value.ctrl.undo();
		flushSync();
		expect(value.ctrl.poolStages[0]?.drawn?.pools[0]?.bouts[0]?.result).toBeNull();
		await value.ctrl.scorePoolBout(drawn.draw, firstBout, [5, 2], 'right');
		review.mockImplementationOnce(async () => {
			await value.session.write([[firstBout.key, { hits: [5, 4], winner: 0 }]], true);
			return true;
		});
		await value.ctrl.undo();
		flushSync();
		expect(value.ctrl.changed).toBe(true);
		expect(value.session.log.get(firstBout.key)?.[0]?.value).toEqual({ hits: [5, 4], winner: 0 });

		// The discarded draw includes hidden bouts, excludes cleared scores,
		// and cannot collect scores from another event or a similarly named draw.
		await value.session.write([
			score('e1', drawn.draw, 'moved', 'away', [5, 1], 'right'),
			score('e2', drawn.draw, 'a', 'b', [5, 1], 'right'),
			score('e1', drawn.draw + '2', 'a', 'b', [5, 1], 'right')
		]);
		expect(value.ctrl.savedPoolScores(drawn.draw)).toBe(2);
		await value.session.write([[firstBout.key, null]]);
		expect(value.ctrl.savedPoolScores(drawn.draw)).toBe(1);

		// Undoing a fresh draw leaves two different ways to recover a draw.
		await value.ctrl.discardPools(1);
		flushSync();
		expect(value.ctrl.discardedPoolScores(1)).toBe(1);
		expect(value.ctrl.undoing?.short).toContain('1 saved score');
		const freshStage = value.ctrl.poolStages[0];
		if (!freshStage) throw new Error('Expected pool stage');
		value.ctrl.draw(freshStage, false, true);
		flushSync();
		expect(value.ctrl.discardedPoolScores(1)).toBeUndefined();
		expect(value.ctrl.poolStages[0]?.drawn?.pools[0]?.where.piste).toBe('1');
		await value.ctrl.undo();
		flushSync();
		expect(value.ctrl.discardedPoolScores(1)).toBe(0);
		expect(value.ctrl.undoing?.short).toContain('1 saved score');

		stop();
		cleanup();
	});

	it('resolves an unassigned arrival before scoring or seeding the next stage', async () => {
		const { organizer } = createStubOrganizer();
		const data = makeEventData();
		const { value, cleanup } = inRoot(() => {
			const session = new CompetitionSessionStore(organizer, 'c1');
			const ctrl = createEventController(
				() => data,
				organizer,
				() => session
			);
			return { ctrl, session };
		});
		const { ctrl, session } = value;
		const stop = session.connect();
		const order = ['a', 'b', 'c', 'd'];
		const seed = makeInMemorySession();
		for (const id of [...order, 'exempt', 'late']) {
			seed.log.write(
				...put('fencer', 'e1', id, {
					given: id,
					family: 'Reed',
					club: '',
					nation: '',
					licence: '',
					rank: null
				})
			);
			seed.log.write(...put('present', 'e1', id, true));
		}
		seed.log.write(...put('pools', 'e1', 1, { id: 'draw', sizes: [4], order, exempt: ['exempt'] }));
		seed.log.write(...put('out', 'e1', 'draw', 'd', 'withdrew'));
		captured?.onOpen(seed);
		flushSync();
		const task = () => readiness(session.log, 'e1', false, organizer.i18n.t);
		expect(ctrl.progression.unassigned.map((f) => f.id)).toEqual(['late']);
		expect(task()).toMatchObject({ part: 'pools', target: 'late', attention: true });
		await ctrl.setLate('draw', 'late', 0);
		expect(task().target).toBe('score');
		await ctrl.setLate('draw', 'late', null);
		await session.write([
			score('e1', 'draw', 'a', 'b', [5, 1], 'right'),
			score('e1', 'draw', 'a', 'c', [5, 1], 'right'),
			score('e1', 'draw', 'b', 'c', [5, 1], 'right')
		]);
		expect(task().target).toBe('late');
		const stage = ctrl.deStages[0];
		if (!stage?.before?.complete) throw new Error('Expected completed pools');
		ctrl.make(stage);
		expect(ctrl.deStages[0]?.table).toBeNull();
		ctrl.markAbsent('late');
		expect(task()).toMatchObject({ part: 'elimination', target: 'draw' });
		ctrl.make(stage);
		const made = ctrl.deStages[0]?.table?.id;
		expect(made).toBeTruthy();
		// A delayed second click on the old proposal cannot replace the saved draw.
		ctrl.make(stage);
		expect(ctrl.deStages[0]?.table?.id).toBe(made);
		stop();
		cleanup();
	});

	it('records and removes disciplinary cards and manages deriving overlay', async () => {
		const { organizer } = createStubOrganizer({
			account: { id: 'u1', email: 'a@example.com', name: 'Alice' }
		});
		const data = makeEventData();

		const { value, cleanup } = inRoot(() => {
			const session = new CompetitionSessionStore(organizer, 'c1');
			const ctrl = createEventController(
				() => data,
				organizer,
				() => session
			);
			return { session, ctrl };
		});

		const stop = value.session.connect();
		captured?.onOpen(
			makeInMemorySession([
				put('fencer', 'e1', 'f1', {
					given: 'Alpha',
					family: 'One',
					club: 'Club A',
					nation: 'GBR',
					licence: '',
					rank: null
				})
			])
		);
		flushSync();

		await value.ctrl.recordCard('f1', 'yellow', 'Piste 1');
		flushSync();
		expect(value.ctrl.given).toHaveLength(1);
		expect(value.ctrl.given[0]?.colour).toBe('yellow');
		expect(value.ctrl.undoing?.short).toContain('Alpha');

		const cardId = value.ctrl.given[0]?.id;
		if (!cardId) throw new Error('Expected card id');
		await value.ctrl.removeCard(cardId);
		flushSync();
		expect(value.ctrl.given).toHaveLength(0);
		expect(value.ctrl.undoing?.short).toContain('Alpha');

		expect(value.ctrl.dismissOverlay()).toBe(false);
		value.ctrl.deriving = 'pools';
		expect(value.ctrl.dismissOverlay()).toBe(true);
		expect(value.ctrl.deriving).toBeNull();

		stop();
		cleanup();
	});
});

import { eventTasks } from './competition-list.ts';
import { readiness } from './readiness.ts';
import {
	reviewSchedule,
	restIssues,
	availableOfficial,
	timetableIssues
} from './schedule-review.ts';
it('refreshes just the affected event and omits imported events from next actions', () => {
	const { organizer } = createStubOrganizer();
	const { log } = makeInMemorySession();
	const project = eventTasks(organizer.i18n.t);
	const events = ['e1', 'e2', 'e3'].map((id) => ({
		...makeEventData().event,
		id,
		uploaded: id === 'e3'
	}));
	const before = project(log.read(), events);
	expect(before.size).toBe(2);
	const team = project(log.read(), [
		{ ...makeEventData().event, id: 'e1', participants: 'team', uploaded: false }
	]);
	expect(team.get('e1')?.short).toBe(organizer.i18n.t('team_add_button'));
	const restored = project(log.read(), events);
	log.write(
		...put('fencer', 'e2', 'a', {
			given: 'Anna',
			family: 'Smith',
			rank: null,
			club: '',
			licence: '',
			nation: ''
		})
	);
	const after = project(log.read(), events);
	expect(after.get('e1')).toBe(restored.get('e1'));
	expect(after.get('e2')).toMatchObject({ target: 'add', say: 'Pools · Add 2 more fencers' });
	expect(project(log.read(), events.slice(1)).has('e1')).toBe(false);
});
it('waits for a legal pool and reviews absences before recommending a draw', () => {
	const { organizer } = createStubOrganizer();
	const { log } = makeInMemorySession();
	const current = () => readiness(log.read(), 'e1', false, organizer.i18n.t);
	for (const id of ['a', 'b', 'c', 'd']) {
		log.write(
			...put('fencer', 'e1', id, {
				given: id,
				family: 'Example',
				rank: null,
				club: '',
				licence: '',
				nation: ''
			})
		);
		if (id === 'a' || id === 'b') log.write(...put('present', 'e1', id, true));
		if (id === 'a') {
			expect(current()).toMatchObject({ target: 'add', say: 'Pools · Add 2 more fencers' });
			expect(readiness(log.read(), 'e1', false, organizer.i18n.t, undefined, true).say).toBe(
				'Pools · Add 2 more teams'
			);
		}
		if (id === 'b')
			expect(current()).toMatchObject({ target: 'add', say: 'Pools · Add 1 more fencer' });
	}
	expect(current()).toMatchObject({ target: 'check', say: 'Pools · Check in 1 more fencer' });
	expect(readiness(log.read(), 'e1', false, organizer.i18n.t, undefined, true).say).toBe(
		'Pools · Check in 1 more team'
	);

	log.write(...put('present', 'e1', 'c', true));
	expect(current()).toMatchObject({
		part: 'entries',
		attention: true,
		say: 'Check-in · 3 here of 4 entered'
	});
	log.write(...put('present', 'e1', 'd', true));
	expect(current()).toMatchObject({ part: 'pools', target: 'draw' });
	log.write(...put('rounds', 'e1', [{ kind: 'de', hits: 15, third: false }]));
	for (const id of ['b', 'c', 'd']) log.write(...put('present', 'e1', id, false));
	expect(current()).toMatchObject({
		target: 'check',
		say: 'Direct elimination · Check in 1 more fencer'
	});
});
const row = (place: string, time: string) => ({
	place,
	where: { time, piste: '1', referee: '' }
});
it('keeps manually timed assignments and detects overlap with the retained slot', () => {
	const proposed = [row('a', '09:00'), row('b', '09:30')];
	const existing = [row('a', '09:15')];
	const preview = reviewSchedule(proposed, existing, true, 30);
	expect(preview.changes).toEqual([proposed[1]]);
	expect(preview.collisions).toHaveLength(1);
	expect(reviewSchedule(proposed, existing, false, 30).collisions).toEqual([]);
});
it('warns about another event only when intervals on the same piste and day intersect', () => {
	const slot = {
		name: 'Junior',
		minutes: 75,
		where: { ...row('x', '09:00').where, date: '2027-10-01' }
	};
	const review = (time: string, date = '2027-10-01', piste = '1') =>
		reviewSchedule([{ place: 'a', where: { time, date, piste, referee: '' } }], [], true, 30, [
			slot
		]);
	expect(review('10:14').overlaps).toEqual(['Junior · 1 · 09:00 / 10:14']);
	expect(review('10:15').overlaps).toEqual([]);
	expect(review('08:30').overlaps).toEqual([]);
	expect(review('09:00', '2027-10-02').overlaps).toEqual([]);
	expect(review('09:00', undefined, '2').overlaps).toEqual([]);
});

it('uses a free piste at the same time while retaining existing assignments and officials', () => {
	const proposal = row('a', '09:00');
	const slot = {
		name: 'Junior',
		minutes: 60,
		where: { ...proposal.where, piste: ' 1 ', referee: 'Ana', official: 'r1' }
	};
	const result = reviewSchedule([proposal], [row('b', '09:15')], true, 40, [slot], ['1', '2']);
	expect(result.changes[0]?.where.piste).toBe('2');
	expect(result.overlaps).toHaveLength(0);
	expect(result.collisions).toHaveLength(0);
	expect(proposal.where.piste).toBe('1');
	expect(reviewSchedule([proposal], [], true, 40, [slot], ['1']).overlaps).toHaveLength(1);
	const free = availableOfficial([slot]);
	expect(free({ id: 'r1', label: 'Updated' }, proposal.where, 15)).toBe(false);
	expect(free({ id: 'r2', label: 'Ana' }, proposal.where, 15)).toBe(true);
	expect(free({ id: 'r1', label: 'Ana' }, row('a', '10:00').where, 15)).toBe(true);
});
const timetablePool = (time: string, piste: string) => ({
	eventName: 'Senior',
	eventId: 'e1',
	kind: 'pool' as const,
	date: '2026-12-12',
	time,
	piste,
	done: false,
	label: 'Pool',
	detail: '',
	referee: 'Ana',
	assignment: { ordinal: 1, minutes: 30, where: { time, piste, referee: 'Ana' } }
});
it('marks both sides of a referee overlap even on different pistes and skips finished slots', () => {
	const a = timetablePool('10:00', '1'),
		b = timetablePool('10:15', '2'),
		c = timetablePool('10:45', '1');
	const issues = timetableIssues([c, a, b, { ...a, done: true }, { ...a, date: '2026-12-13' }]);
	expect(issues.size).toBe(2);
	expect(issues.get(a)?.officials.has('Ana')).toBe(true);
	expect(issues.get(b)?.piste).toBe(false);
});
it('accounts for retained semi-final times when checking rest before both medal bouts', () => {
	const log = new Log('desk');
	const seeds = ['a', 'b', 'c', 'd'];
	for (const id of seeds) {
		log.write(
			...put('fencer', 'e1', id, {
				given: id,
				family: 'Smith',
				rank: null,
				club: '',
				licence: '',
				nation: ''
			})
		);
		log.write(...put('present', 'e1', id, true));
	}
	log.write(keys.rounds('e1'), [{ kind: 'de', hits: 15, third: true }]);
	log.write(keys.tableau('e1', 1), { id: 't1', pools: '', seeds, third: true });
	log.write(...put('where', 'e1', 'de/t1/4/1', row('s', '10:10').where));
	const table = tableau(log.read(), 'e1', 1)!;
	const finals = [table.tables.at(-1)!.bouts[0]!, table.third!];
	expect(
		restIssues(
			table,
			finals.map((b) => row(b.place, '10:39')),
			20,
			10
		)
	).toHaveLength(2);
	expect(
		restIssues(
			table,
			finals.map((b) => row(b.place, '10:40')),
			20,
			10
		)
	).toHaveLength(0);
});

it('respects recorded finishes on rescheduling both medal bouts, including a midnight rollover', () => {
	const log = new Log('desk');
	const seeds = ['a', 'b', 'c', 'd'];
	for (const id of seeds) {
		log.write(
			...put('fencer', 'e1', id, {
				given: id,
				family: 'Test',
				rank: null,
				club: '',
				nation: '',
				licence: ''
			})
		);
		log.write(...put('present', 'e1', id, true));
	}
	log.write(keys.rounds('e1'), [{ kind: 'de', hits: 15, third: true, minimumRest: 10 }]);
	log.write(keys.tableau('e1'), { id: 't1', pools: '', seeds, third: true });
	const semis = tableau(log.read(), 'e1')!.tables[0]!.bouts;
	for (const b of semis) {
		log.write(...put('where', 'e1', b.place, row('s', '10:00').where));
		log.write(
			...tableScore('e1', 't1', b.key, [b.top!.fencer.id, b.bottom!.fencer.id], [15, 8], 'top'),
			new Date('2026-06-12T10:20:00').toISOString()
		);
	}
	const schedule = (startTime: string) => {
		const table = tableau(log.read(), 'e1')!;
		const date = '2026-06-12';
		const changes = scheduleTableau(table, ['1', '2'], { date, startTime, restMinutes: 0 });
		expect(changes).toHaveLength(2);
		expect(restIssues(table, changes, 20, 0, date)).toEqual([]);
		expect(
			restIssues(
				table,
				changes.map((w) => row(w.place, startTime)),
				20,
				0,
				date
			)
		).toHaveLength(2);
		return changes.map((w) => [w.where.date, w.where.time]);
	};
	expect(schedule('10:21')).toEqual(Array(2).fill(['2026-06-12', '10:30']));
	const late = semis[1]!;
	log.write(
		...tableScore(
			'e1',
			't1',
			late.key,
			[late.top!.fencer.id, late.bottom!.fencer.id],
			[15, 9],
			'top'
		),
		new Date('2026-06-12T23:57:01').toISOString()
	);
	expect(schedule('23:58')).toEqual(Array(2).fill(['2026-06-13', '00:08']));
});

it('checks both medal matches against the actual repêchage semi-finals, even across midnight', () => {
	const log = new Log('desk');
	const seeds = Array.from({ length: 16 }, (_, i) => 'f' + i);
	for (const id of seeds) {
		log.write(
			...put('fencer', 'e1', id, {
				given: id,
				family: 'Test',
				rank: null,
				club: '',
				nation: '',
				licence: ''
			})
		);
		log.write(...put('present', 'e1', id, true));
	}
	const spec = { third: true, repechage: 16 as const };
	log.write(keys.rounds('e1'), [{ kind: 'de', hits: 15, ...spec, minimumRest: 10 }]);
	log.write(keys.tableau('e1', 1), { id: 't1', pools: '', seeds, ...spec });
	const read = () => tableau(log.read(), 'e1')!;
	const date = '2026-06-12';
	const finishWave = (time: string) => {
		for (const b of read().ready)
			log.write(
				...tableScore('e1', 't1', b.key, [b.top!.fencer.id, b.bottom!.fencer.id], [15, 9], 'top'),
				new Date(date + 'T' + time).toISOString()
			);
	};
	for (let wave = 0; wave < 4; wave++) finishWave('09:00:00');
	const semis = read().ready;
	expect(semis.map((b) => b.key)).toEqual(['f/4/1', 'f/4/2']);
	finishWave('10:20:00');
	const check = (startTime: string, day: string, earliest: string) => {
		const table = read();
		const changes = scheduleTableau(table, ['1', '2'], { date, startTime, restMinutes: 0 });
		expect(changes.map((c) => [c.where.date, c.where.time])).toEqual(
			Array(2).fill([day, earliest])
		);
		expect(restIssues(table, changes, 20, 0, date)).toEqual([]);
		expect(
			restIssues(
				table,
				changes.map((c) => row(c.place, startTime)),
				20,
				0,
				date
			)
		).toHaveLength(2);
	};
	check('10:21', date, '10:30');
	const late = semis[1]!;
	log.write(
		...tableScore(
			'e1',
			't1',
			late.key,
			[late.top!.fencer.id, late.bottom!.fencer.id],
			[15, 8],
			'top'
		),
		new Date(date + 'T23:57:01').toISOString()
	);
	check('23:58', '2026-06-13', '00:08');
});
