import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get, put, type Card } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { createSignal, createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { createBoutController } from './bout-scorer.svelte.ts';
import { createCountdownClock, formatClock } from './clock.svelte.ts';
import { createTeamBoutController } from './team-bout.svelte.ts';

function memoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => {
			map.set(key, value);
		},
		removeItem: (key: string) => {
			map.delete(key);
		},
		clear: () => map.clear()
	};
}

describe('referee controllers', () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', memoryStorage());
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('formats countdown clocks, preserves sub-tick halt precision, clamps clock skew, and guards clearStorage', () => {
		expect(formatClock(180_000)).toBe('3:00');
		expect(formatClock(61_001)).toBe('1:02');
		expect(formatClock(0)).toBe('0:00');

		vi.useFakeTimers();
		vi.setSystemTime(10_000);

		const { value: clock, cleanup } = inRoot(() =>
			createCountdownClock({ periodMs: 1_000, storageKey: 'bout-clock' })
		);
		try {
			flushSync();
			expect(localStorage.getItem('bout-clock')).toBe(JSON.stringify({ left: 1_000, since: 0 }));
			expect(clock.running).toBe(false);
			expect(clock.formatted).toBe('0:01');

			// Halting before the 200ms interval fires preserves exact remaining ms.
			clock.allez();
			flushSync();
			expect(clock.running).toBe(true);
			vi.advanceTimersByTime(150);
			clock.halt();
			flushSync();
			expect(clock.running).toBe(false);
			expect(clock.remainingMs).toBe(850);

			// Backward device clock skew cannot push remainingMs above state.left.
			clock.allez();
			flushSync();
			vi.setSystemTime(Date.now() - 5_000);
			vi.advanceTimersByTime(200);
			flushSync();
			expect(clock.remainingMs).toBe(850);

			// Advance past remaining 850ms: interval ticks and auto-halt stops the clock at 0.
			vi.setSystemTime(20_000);
			vi.advanceTimersByTime(200);
			flushSync();
			expect(clock.remainingMs).toBe(0);
			expect(clock.running).toBe(false);
			expect(clock.formatted).toBe('0:00');

			// Mutating state WITHOUT flushing first, then clearStorage() + flushSync(), must not resurrect storage.
			clock.reset(60_000);
			clock.clearStorage();
			flushSync();
			expect(localStorage.getItem('bout-clock')).toBeNull();

			// Halting a running clock after clearStorage() must also keep storage cleared.
			clock.allez();
			flushSync();
			expect(localStorage.getItem('bout-clock')).not.toBeNull();
			clock.clearStorage();
			clock.halt();
			flushSync();
			expect(localStorage.getItem('bout-clock')).toBeNull();

			// Subsequent reset() re-enables persistence.
			clock.reset(30_000);
			flushSync();
			expect(localStorage.getItem('bout-clock')).toBe(JSON.stringify({ left: 30_000, since: 0 }));
		} finally {
			cleanup();
		}
	});

	it('restores valid clock and bout tap state from localStorage and ignores malformed data', () => {
		vi.useFakeTimers();
		vi.setSystemTime(50_000);

		localStorage.setItem('restored-clock', JSON.stringify({ left: 10_000, since: 48_000 }));
		localStorage.setItem('broken-clock', '{not-json');
		localStorage.setItem(
			'restored-bout',
			JSON.stringify([{ hit: 0 }, { both: true }, { bogus: 1 }, { hit: 1 }])
		);
		localStorage.setItem('broken-bout', '"not-an-array"');

		const { organizer } = createStubOrganizer();
		const restoredClock = inRoot(() =>
			createCountdownClock({ periodMs: 180_000, storageKey: 'restored-clock' })
		);
		const brokenClock = inRoot(() =>
			createCountdownClock({ periodMs: 180_000, storageKey: 'broken-clock' })
		);
		const restoredBout = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'f1', name: 'Alice' },
					{ id: 'f2', name: 'Bob' }
				],
				target: () => 5,
				seeds: () => null,
				kept: () => null,
				cards: () => [],
				storage: 'restored-bout',
				t: organizer.i18n.t,
				onresult: vi.fn(),
				oncard: vi.fn(),
				onback: vi.fn(),
				onclose: vi.fn()
			})
		);
		const brokenBout = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'f1', name: 'Alice' },
					{ id: 'f2', name: 'Bob' }
				],
				target: () => 5,
				seeds: () => null,
				kept: () => null,
				cards: () => [],
				storage: 'broken-bout',
				t: organizer.i18n.t,
				onresult: vi.fn(),
				oncard: vi.fn(),
				onback: vi.fn(),
				onclose: vi.fn()
			})
		);
		try {
			expect(restoredClock.value.running).toBe(true);
			expect(restoredClock.value.remainingMs).toBe(8_000);
			expect(brokenClock.value.running).toBe(false);
			expect(brokenClock.value.remainingMs).toBe(180_000);
			expect(restoredBout.value.score).toEqual([2, 2]);
			expect(brokenBout.value.score).toEqual([0, 0]);
		} finally {
			restoredClock.cleanup();
			brokenClock.cleanup();
			restoredBout.cleanup();
			brokenBout.cleanup();
		}
	});

	it('finishes a four-leg pool relay on the phone without opening a fifth leg', () => {
		const desk = new Log('short-relay');
		const event = 'team';
		desk.write(...put('rounds', event, [{ kind: 'pools', hits: 20 }]));
		desk.write(...put('pools', event, 1, { id: 'draw', sizes: [2], order: ['a', 'b'] }));
		const signal = createSignal(desk.read());
		const onresult = vi.fn();
		const { value: ctrl, cleanup } = inRoot(() =>
			createTeamBoutController({
				eventId: () => event,
				matchId: () => 'event/team/bout/draw/a:b',
				sides: () => [
					{ id: 'a', name: 'A' },
					{ id: 'b', name: 'B' }
				],
				log: () => signal.value,
				onwrites: (writes) => {
					for (const [key, value] of writes) desk.write(key, value);
					signal.value = desk.read();
				},
				onresult,
				reserveShortLabel: () => 'R',
				subInvalidLabel: () => 'Invalid'
			})
		);
		try {
			expect(ctrl.legs).toBe(4);
			expect(ctrl.active.slots).toEqual([2, 5]);
			ctrl.recordTap({ side: 0 });
			for (let i = 1; i <= 4; i++) {
				expect(ctrl.currentLeg).toBe(i);
				expect(ctrl.target).toBe(i * 5);
				expect(onresult).not.toHaveBeenCalled();
				ctrl.commitLeg('time');
			}
			expect(onresult).toHaveBeenCalledExactlyOnceWith([1, 0], 0);
			expect(ctrl.evaluation.status).toBe('complete');
		} finally {
			cleanup();
		}
	});
	it('scores team relay legs, debounces taps, escalates P-cards, and handles substitutions', () => {
		const log = new Log('ref', []);
		const eventId = 'team-mf';
		const matchId = 'de1/2/1';
		const writeToLog = (writes: [string, unknown][]) => {
			for (const [key, value] of writes) log.write(key, value);
		};
		writeToLog([
			put('team', eventId, 't0', { name: 'Alpha', club: 'A', nation: 'GBR', rank: 1 }),
			put('team', eventId, 't1', { name: 'Beta', club: 'B', nation: 'FRA', rank: 2 }),
			put('member', eventId, 't0', 'a1', {
				given: 'A1',
				family: 'One',
				club: 'A',
				nation: 'GBR',
				licence: '',
				rank: null
			}),
			put('member', eventId, 't0', 'a2', {
				given: 'A2',
				family: 'Two',
				club: 'A',
				nation: 'GBR',
				licence: '',
				rank: null
			}),
			put('member', eventId, 't0', 'a3', {
				given: 'A3',
				family: 'Three',
				club: 'A',
				nation: 'GBR',
				licence: '',
				rank: null
			}),
			put('member', eventId, 't0', 'a4', {
				given: 'A4',
				family: 'Four',
				club: 'A',
				nation: 'GBR',
				licence: '',
				rank: null
			}),
			put('lineup', eventId, matchId, 0, {
				starters: ['a1', 'a2', 'a3'],
				reserve: 'a4',
				locked: false
			}),
			put('matchMeta', eventId, matchId, { slots123: 0, pBlackAdvantage: 0 })
		]);

		let clockNow = 1_000;
		const logSignal = createSignal(log.read());
		const onresult = vi.fn();

		const { value: ctrl, cleanup } = inRoot(() =>
			createTeamBoutController({
				eventId: () => eventId,
				matchId: () => matchId,
				sides: () => [
					{ id: 't0', name: 'Alpha' },
					{ id: 't1', name: 'Beta' }
				],
				log: () => logSignal.value,
				onwrites: (writes) => {
					writeToLog(writes);
					logSignal.value = log.read();
				},
				onresult,
				reserveShortLabel: () => 'Reserve',
				subInvalidLabel: () => 'Invalid sub',
				now: () => clockNow,
				random: () => 0.1
			})
		);

		let cleanupSub: (() => void) | undefined;
		try {
			expect(ctrl.currentLeg).toBe(1);
			expect(ctrl.target).toBe(5);
			expect(ctrl.activeNames[0]).toContain('A3');

			// Debounce duplicate tap within 300ms.
			ctrl.recordTap({ side: 0 });
			clockNow += 100;
			ctrl.recordTap({ side: 0 });
			expect(ctrl.score).toEqual([1, 0]);

			clockNow += 400;
			ctrl.recordTap({ side: 0 });
			expect(ctrl.score).toEqual([2, 0]);

			// First P-card gives P-red (+1/+1) in leg 1; commit leg 1 on time to advance to leg 2.
			clockNow += 400;
			ctrl.applyPCard();
			expect(ctrl.score).toEqual([3, 1]);
			expect(ctrl.pCardsSoFar).toBe(1);
			ctrl.applyPCard();
			expect(onresult).not.toHaveBeenCalled();
			ctrl.commitLeg('time');
			expect(get(log.read(), 'leg', eventId, matchId, 1)?.pRedAt).toEqual([2, 0]);
			expect(ctrl.currentLeg).toBe(2);
			expect(ctrl.target).toBe(10);
			expect(ctrl.baseScore).toEqual([3, 1]);

			// Second P-card in leg 2 escalates to P-black and ends the match cleanly.
			ctrl.applyPCard();
			expect(onresult).toHaveBeenCalledWith([3, 1], 0);
			expect(ctrl.evaluation.status).toBe('complete');

			// Two-tap substitution confirmation writes sub0 into matchMeta.
			const subLog = new Log('ref', []);
			const subStateSignal = createSignal(subLog.read());
			const writeSub = (writes: [string, unknown][]) => {
				for (const [key, value] of writes) subLog.write(key, value);
				subStateSignal.value = subLog.read();
			};
			writeSub([
				put('lineup', eventId, 'm2', 0, {
					starters: ['a1', 'a2', 'a3'],
					reserve: 'a4',
					locked: false
				}),
				put('lineup', eventId, 'm2', 1, {
					starters: ['b1', 'b2', 'b3'],
					reserve: 'b4',
					locked: false
				}),
				put('matchMeta', eventId, 'm2', { slots123: 0, pBlackAdvantage: 0 })
			]);
			const subRoot = inRoot(() =>
				createTeamBoutController({
					eventId: () => eventId,
					matchId: () => 'm2',
					sides: () => [
						{ id: 't0', name: 'Alpha' },
						{ id: 't1', name: 'Beta' }
					],
					log: () => subStateSignal.value,
					onwrites: writeSub,
					onresult: vi.fn(),
					reserveShortLabel: () => 'Reserve',
					subInvalidLabel: () => 'Invalid sub'
				})
			);
			cleanupSub = subRoot.cleanup;
			const subCtrl = subRoot.value;

			subCtrl.doSub(0);
			expect(subCtrl.pendingSub).toBeNull();
			for (let leg = 1; leg <= 3; leg++) subCtrl.commitLeg('time');
			subCtrl.doSub(0);
			expect(subCtrl.pendingSub).toBe(0);
			subCtrl.doSub(0);
			expect(subCtrl.pendingSub).toBeNull();
			expect(subCtrl.meta.sub0?.fromLeg).toBe(4);
			expect(subCtrl.maySub(0)).toBe(false);
			for (let leg = 4; leg < 9; leg++) subCtrl.commitLeg('time');
			expect(subCtrl.maySub(1)).toBe(true);
			vi.useFakeTimers();
			subCtrl.clock.allez();
			vi.advanceTimersByTime(1000);
			subCtrl.clock.halt();
			expect(subCtrl.maySub(1)).toBe(false);
			subCtrl.startOvertime();
			expect(subCtrl.overtime).toBe(true);
			expect(subCtrl.maySub(1)).toBe(false);
		} finally {
			cleanupSub?.();
			cleanup();
		}
	});

	it('t.38 cancels a double at 4–4 and still accepts a priority winner', () => {
		const { organizer } = createStubOrganizer();
		const onresult = vi.fn();
		let now = 1000;
		const { value: ctrl, cleanup } = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'a', name: 'A' },
					{ id: 'b', name: 'B' }
				],
				target: () => 5,
				seeds: () => [1, 2],
				kept: () => null,
				cards: () => [],
				storage: 'pool-double',
				t: organizer.i18n.t,
				onresult,
				oncard: vi.fn(),
				onback: vi.fn(),
				onclose: vi.fn(),
				now: () => (now += 500)
			})
		);
		try {
			for (let i = 0; i < 5; i++) ctrl.tap({ both: true });
			expect(ctrl.canDouble).toBe(false);
			expect(ctrl.score).toEqual([4, 4]);
			expect(ctrl.ending).toBe(false);
			ctrl.end();
			ctrl.send(1);
			expect(onresult).toHaveBeenCalledWith([4, 4], 1);
		} finally {
			cleanup();
		}
	});

	it('t.41.5 permits tied intermediate targets and just one decisive overtime hit', () => {
		const log = new Log('ref', []);
		const state = createSignal(log.read());
		const onresult = vi.fn();
		let now = 1000;
		const { value: ctrl, cleanup } = inRoot(() =>
			createTeamBoutController({
				eventId: () => 'e',
				matchId: () => 'm',
				sides: () => [
					{ id: 'a', name: 'A' },
					{ id: 'b', name: 'B' }
				],
				log: () => state.value,
				onwrites: (writes) => {
					for (const [k, v] of writes) log.write(k, v);
					state.value = log.read();
				},
				onresult,
				reserveShortLabel: () => '',
				subInvalidLabel: () => '',
				now: () => (now += 500)
			})
		);
		try {
			for (let leg = 1; leg <= 8; leg++) {
				for (let i = 0; i < 5; i++) ctrl.recordTap({ both: true });
				expect(ctrl.score).toEqual([leg * 5, leg * 5]);
				expect(ctrl.canPCard).toBe(false);
				ctrl.commitLeg('target');
			}
			for (let i = 0; i < 5; i++) ctrl.recordTap({ both: true });
			expect(ctrl.score).toEqual([44, 44]);
			ctrl.undoTap();
			ctrl.startOvertime();
			expect(ctrl.clock.remainingMs).toBe(60_000);
			ctrl.undoTap();
			ctrl.applyPCard();
			ctrl.recordTap({ both: true });
			expect(ctrl.score).toEqual([43, 43]);
			ctrl.recordTap({ side: 1 });
			ctrl.recordTap({ side: 0 });
			expect(ctrl.score).toEqual([43, 44]);
			ctrl.commitLeg('overtime_hit');
			expect(onresult).toHaveBeenCalledWith([43, 44], 1);
		} finally {
			cleanup();
		}
	});

	it('handles individual bout scoring, FIE t.124 non-combativity, undo, and localStorage cleanup', () => {
		let clockNow = 5_000;
		const seeds = createSignal<[number, number] | null>([1, 8]);
		const { organizer } = createStubOrganizer();
		const cardsSignal = createSignal<(Card & { id: string })[]>([]);
		const onresult = vi.fn();
		const onclose = vi.fn();

		const { value: ctrl, cleanup } = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'f1', name: 'Alice' },
					{ id: 'f2', name: 'Bob' }
				],
				target: () => 5,
				seeds: () => seeds.value,
				kept: () => null,
				cards: () => cardsSignal.value,
				storage: 'bout-test',
				t: organizer.i18n.t,
				onresult,
				oncard: (id, fencer, colour) => {
					cardsSignal.value = [...cardsSignal.value, { id, fencer, colour, at: 'p1', by: 'ref' }];
				},
				onback: (cardId) => {
					cardsSignal.value = cardsSignal.value.filter((card) => card.id !== cardId);
				},
				onclose,
				now: () => clockNow
			})
		);

		try {
			// t.37.1. Time spent considering a card must not consume fencing time.
			ctrl.clock.allez();
			ctrl.carding = 0;
			expect(ctrl.clock.running).toBe(false);
			ctrl.carding = null;
			ctrl.clock.allez();
			ctrl.stalling = true;
			expect(ctrl.clock.running).toBe(false);
			ctrl.stalling = false;
			expect(ctrl.clock.running).toBe(false);

			// First non-combativity call awards P-red to both and halts a running clock.
			ctrl.clock.allez();
			expect(ctrl.clock.running).toBe(true);
			expect(ctrl.stalled.colour).toBe('p-red');
			expect(ctrl.stalled.to).toEqual([0, 1]);
			ctrl.give(ctrl.stalled.to, 'p-red');
			expect(ctrl.clock.running).toBe(false);
			expect(ctrl.score).toEqual([1, 1]);

			// A missing initial order prevents a tie-break but does not prevent using a lead.
			seeds.value = null;
			expect(ctrl.stalled.to).toEqual([]);
			ctrl.tap({ hit: 1 });
			expect(ctrl.stalled.to).toEqual([0]);
			ctrl.undo();

			seeds.value = [1, 8];
			// Level at 1-1: lower seed (seed 8, index 1) gets P-black.
			expect(ctrl.stalled.colour).toBe('p-black');
			expect(ctrl.stalled.to).toEqual([1]);
			ctrl.give(ctrl.stalled.to, 'p-black');
			expect(ctrl.lost).toBe(1);
			expect(ctrl.ending).toBe(true);

			// A corrected score must not put the P-black loser ahead or exceed the target.
			ctrl.typed[1] = '6';
			ctrl.send(0);
			expect(onresult).not.toHaveBeenCalled();
			ctrl.typed[1] = '2';
			ctrl.send(0);
			expect(onresult).not.toHaveBeenCalled();

			// Undoing removes the P-black card.
			ctrl.undo();
			expect(ctrl.lost).toBeUndefined();

			// Persist an initial tap so both keys exist, then tap again WITHOUT flushing before send(0)
			// so the persistence $effect has dirty reactive state when flushSync() runs after send(0).
			clockNow += 500;
			ctrl.tap({ hit: 0 });
			flushSync();
			expect(localStorage.getItem('bout-test')).not.toBeNull();
			expect(localStorage.getItem('bout-test-clock')).not.toBeNull();

			for (let i = 0; i < 3; i++) {
				clockNow += 500;
				ctrl.tap({ hit: 0 });
			}
			expect(ctrl.score).toEqual([5, 1]);
			expect(ctrl.ending).toBe(true);
			expect(ctrl.problem).toBeNull();

			// Sending with dirty taps/clock removes both keys and keeps them removed across flushSync().
			ctrl.send(0);
			flushSync();
			expect(onresult).toHaveBeenCalledWith([5, 1], 0);
			expect(onclose).toHaveBeenCalled();
			expect(localStorage.getItem('bout-test')).toBeNull();
			expect(localStorage.getItem('bout-test-clock')).toBeNull();

			// A later tap re-enables persistence.
			clockNow += 500;
			ctrl.tap({ hit: 1 });
			flushSync();
			expect(localStorage.getItem('bout-test')).not.toBeNull();
		} finally {
			cleanup();
		}
	});
});
