import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	drawBasis,
	fencers,
	formatWrite,
	get,
	keys,
	LOCAL_RULES,
	plan,
	put,
	type Card
} from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { BEST_OF_9_RULES, TEAM_FORMAT_PRESETS, type LegNumber } from '@fency/rules/team';
import { createSignal, createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { createBestOfNineBoutController } from './best-of-nine-bout.svelte.ts';
import { createBoutController } from './bout-scorer.svelte.ts';
import { createCountdownClock, formatClock } from './clock.svelte.ts';
import { refereeViewData } from './jobs.ts';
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

const passivityBout = (storage: string, target = 5, pCards = true) => {
	const { organizer } = createStubOrganizer();
	const onTimeUp = vi.fn();
	const onPassivityUp = vi.fn();
	const { value: ctrl, cleanup } = inRoot(() =>
		createBoutController({
			sides: () => [
				{ id: 'a', name: 'A' },
				{ id: 'b', name: 'B' }
			],
			target: () => target,
			seeds: () => [1, 2],
			kept: () => null,
			cards: () => [],
			storage,
			t: organizer.i18n.t,
			onresult: vi.fn(),
			oncard: vi.fn(),
			onback: vi.fn(),
			onclose: vi.fn(),
			onTimeUp,
			pCards: () => pCards,
			onPassivityUp
		})
	);
	return { ctrl, cleanup, onTimeUp, onPassivityUp };
};
const runFor = (ms: number) => {
	flushSync();
	vi.advanceTimersByTime(ms);
	flushSync();
};

const deBout = (weapon: 'foil' | 'epee' | 'sabre', target: number) => {
	const { organizer } = createStubOrganizer();
	let at = 0;
	const cards = createSignal<(Card & { id: string })[]>([]);
	const { value: ctrl, cleanup } = inRoot(() =>
		createBoutController({
			sides: () => [
				{ id: 'a', name: 'A' },
				{ id: 'b', name: 'B' }
			],
			target: () => target,
			weapon: () => weapon,
			isDe: () => true,
			seeds: () => [1, 2],
			kept: () => null,
			cards: () => cards.value,
			storage: `periods-${weapon}-${target}`,
			t: organizer.i18n.t,
			onresult: vi.fn(),
			oncard: (id, fencer, colour, offence) => {
				cards.value = [...cards.value, { id, fencer, colour, offence, at: '', by: '' }];
			},
			onback: (id) => {
				cards.value = cards.value.filter((card) => card.id !== id);
			},
			onclose: vi.fn(),
			now: () => (at += 1_000)
		})
	);
	const expire = () => {
		ctrl.clock.set(500);
		ctrl.clock.allez();
		runFor(700);
	};
	const hits = (side: 0 | 1, count: number) => {
		for (let i = 0; i < count; i++) ctrl.tap({ hit: side });
		flushSync();
	};
	return { ctrl, cleanup, expire, hits, cards };
};

describe('referee controllers', () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', memoryStorage());
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('formats countdown clocks with tenths under 10s, supports adjust/set/onZero, preserves sub-tick halt precision, clamps clock skew, and guards clearStorage', () => {
		expect(formatClock(180_000)).toBe('3:00');
		expect(formatClock(61_001)).toBe('1:02');
		expect(formatClock(10_000)).toBe('0:10');
		expect(formatClock(9_950)).toBe('0:10');
		expect(formatClock(9_900)).toBe('0:09.9');
		expect(formatClock(1_000)).toBe('0:01.0');
		expect(formatClock(850)).toBe('0:00.9');
		expect(formatClock(0)).toBe('0:00');
		// Material m.42.10 (December 2026): hundredths once stopped, in the last ten seconds only.
		expect(formatClock(9_870, true)).toBe('0:09.87');
		expect(formatClock(1_234, true)).toBe('0:01.24');
		expect(formatClock(9_999, true)).toBe('0:10');
		expect(formatClock(61_001, true)).toBe('1:02');
		expect(formatClock(0, true)).toBe('0:00');

		vi.useFakeTimers();
		vi.setSystemTime(10_000);
		const onZero = vi.fn();

		const { value: clock, cleanup } = inRoot(() =>
			createCountdownClock({ periodMs: 1_000, storageKey: 'bout-clock', onZero })
		);
		try {
			flushSync();
			expect(localStorage.getItem('bout-clock')).toBe(JSON.stringify({ left: 1_000, since: 0 }));
			expect(clock.running).toBe(false);
			expect(clock.formatted).toBe('0:01.00');

			// Halting before the 100ms interval fires preserves exact remaining ms.
			clock.allez();
			flushSync();
			expect(clock.running).toBe(true);
			vi.advanceTimersByTime(50);
			clock.halt();
			flushSync();
			expect(clock.running).toBe(false);
			expect(clock.remainingMs).toBe(950);

			// Backward device clock skew cannot push remainingMs above state.left.
			clock.allez();
			flushSync();
			vi.setSystemTime(Date.now() - 5_000);
			vi.advanceTimersByTime(100);
			flushSync();
			expect(clock.remainingMs).toBe(950);

			// Advance past remaining 950ms: interval ticks, auto-halts at 0, and fires onZero once.
			vi.setSystemTime(20_000);
			vi.advanceTimersByTime(100);
			flushSync();
			expect(clock.remainingMs).toBe(0);
			expect(clock.running).toBe(false);
			expect(clock.formatted).toBe('0:00');
			expect(onZero).toHaveBeenCalledTimes(1);

			// allez() at 0:00 is a no-op.
			clock.allez();
			flushSync();
			expect(clock.running).toBe(false);

			// adjust() and set() halt, clamp to [0, 9:59], and do not fire onZero when manually set to 0.
			clock.set(95_000);
			flushSync();
			expect(clock.formatted).toBe('1:35');
			clock.allez();
			flushSync();
			clock.adjust(-10_000);
			flushSync();
			expect(clock.running).toBe(false);
			expect(clock.remainingMs).toBe(85_000);
			clock.adjust(1_000_000);
			flushSync();
			expect(clock.remainingMs).toBe(599_000);
			clock.set(0);
			flushSync();
			expect(onZero).toHaveBeenCalledTimes(1);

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
			expect(ctrl.pBlackAdvantage).toBeNull();
			expect(ctrl.stalled.to).toEqual([]);
			ctrl.tap({ hit: 1 });
			expect(ctrl.stalled.to).toEqual([0]);
			ctrl.undo();

			seeds.value = [1, 8];
			expect(ctrl.pBlackAdvantage).toBe(0);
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

	it('runs individual 1:00 priority overtime with random/manual draw, blocks epee doubles in OT, and auto-ends on expiry', () => {
		vi.useFakeTimers();
		vi.setSystemTime(100_000);
		const { organizer } = createStubOrganizer();
		const onresult = vi.fn();
		const onTimeUp = vi.fn();
		let tNow = 100_000;

		const { value: ctrl, cleanup } = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'f1', name: 'Alice' },
					{ id: 'f2', name: 'Bob' }
				],
				target: () => 5,
				weapon: () => 'epee',
				isDe: () => false,
				seeds: () => [1, 2],
				kept: () => null,
				cards: () => [],
				storage: 'bout-ot',
				t: organizer.i18n.t,
				onresult,
				oncard: vi.fn(),
				onback: vi.fn(),
				onclose: vi.fn(),
				onTimeUp,
				now: () => tNow,
				random: () => 0.2
			})
		);
		try {
			// Tie at 3-3, run regulation clock to 0:00 -> opens priority sheet automatically.
			ctrl.tap({ both: true });
			tNow += 400;
			ctrl.tap({ both: true });
			tNow += 400;
			ctrl.tap({ both: true });
			expect(ctrl.score).toEqual([3, 3]);
			ctrl.clock.set(1_000);
			ctrl.clock.allez();
			flushSync();
			vi.advanceTimersByTime(1_100);
			flushSync();
			expect(onTimeUp).toHaveBeenCalledWith('regulation');
			expect(ctrl.priorityOpen).toBe(true);

			// Draw random priority (0.2 -> side 0) and set 1:00 overtime clock.
			ctrl.drawPriority();
			flushSync();
			expect(ctrl.overtime).toBe(true);
			expect(ctrl.priority).toBe(0);
			expect(ctrl.clock.remainingMs).toBe(60_000);
			expect(ctrl.canDouble).toBe(false);

			// Manual override to mirror a scoring box (side 1).
			ctrl.drawPriority(1);
			flushSync();
			expect(ctrl.priority).toBe(1);
			expect(ctrl.clock.remainingMs).toBe(60_000);

			// Expire 1:00 still tied -> opens result confirmation with priority holder preserved.
			ctrl.clock.set(500);
			ctrl.clock.allez();
			flushSync();
			vi.advanceTimersByTime(600);
			flushSync();
			expect(onTimeUp).toHaveBeenCalledWith('overtime');
			expect(ctrl.ending).toBe(true);
			expect(ctrl.final).toEqual([3, 3]);
			ctrl.send(1);
			flushSync();
			expect(onresult).toHaveBeenCalledWith([3, 3], 1);
			expect(localStorage.getItem('bout-ot-meta')).toBeNull();
			expect(localStorage.getItem('bout-ot-passivity')).toBeNull();
		} finally {
			cleanup();
		}
	});

	it('handles DE multi-period breaks, Sabre 8-hit break + undo, and synced 1:00 passivity timer', () => {
		vi.useFakeTimers();
		vi.setSystemTime(200_000);
		const { organizer } = createStubOrganizer();
		let tNow = 200_000;

		const foil = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'a', name: 'A' },
					{ id: 'b', name: 'B' }
				],
				target: () => 15,
				weapon: () => 'foil',
				isDe: () => true,
				seeds: () => [1, 2],
				kept: () => null,
				cards: () => [],
				storage: 'bout-foil-de',
				t: organizer.i18n.t,
				onresult: vi.fn(),
				oncard: vi.fn(),
				onback: vi.fn(),
				onclose: vi.fn(),
				now: () => tNow
			})
		);
		const sabre = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'c', name: 'C' },
					{ id: 'd', name: 'D' }
				],
				target: () => 15,
				weapon: () => 'sabre',
				isDe: () => true,
				seeds: () => [1, 2],
				kept: () => null,
				cards: () => [],
				storage: 'bout-sabre-de',
				t: organizer.i18n.t,
				onresult: vi.fn(),
				oncard: vi.fn(),
				onback: vi.fn(),
				onclose: vi.fn(),
				now: () => tNow
			})
		);
		try {
			expect(foil.value.totalPeriods).toBe(3);
			expect(foil.value.period).toBe(1);

			// Passivity timer ticks with the bout clock and resets on hit or manual reset.
			foil.value.clock.allez();
			flushSync();
			vi.advanceTimersByTime(5_000);
			flushSync();
			foil.value.clock.halt();
			flushSync();
			expect(foil.value.passivity.remainingMs).toBe(55_000);
			foil.value.resetPassivity();
			expect(foil.value.passivity.remainingMs).toBe(60_000);

			// 1:00 rest break blocks taps and advances to Period 2 when it expires.
			foil.value.startBreak();
			flushSync();
			expect(foil.value.onBreak).toBe(true);
			expect(foil.value.clock.remainingMs).toBe(60_000);
			tNow += 500;
			foil.value.tap({ hit: 0 });
			expect(foil.value.score).toEqual([0, 0]);
			foil.value.clock.set(500);
			foil.value.clock.allez();
			flushSync();
			vi.advanceTimersByTime(600);
			flushSync();
			expect(foil.value.onBreak).toBe(false);
			expect(foil.value.period).toBe(2);
			expect(foil.value.clock.remainingMs).toBe(180_000);

			// Sabre DE auto-loads 1:00 break at 8 hits, and undo exits the break. It has the same
			// three periods as the others (Technical t.39.1, December 2026).
			expect(sabre.value.totalPeriods).toBe(3);
			for (let i = 0; i < 8; i++) {
				tNow += 500;
				sabre.value.tap({ hit: 0 });
			}
			expect(sabre.value.score).toEqual([8, 0]);
			expect(sabre.value.onBreak).toBe(true);
			expect(sabre.value.clock.remainingMs).toBe(60_000);
			sabre.value.undo();
			expect(sabre.value.score).toEqual([7, 0]);
			expect(sabre.value.onBreak).toBe(false);
		} finally {
			foil.cleanup();
			sabre.cleanup();
		}
	});

	describe('direct elimination periods (Technical t.39–42, December 2026)', () => {
		beforeEach(() => {
			vi.useFakeTimers();
			vi.setSystemTime(300_000);
		});
		it.each([
			['foil', 15, 3],
			['epee', 15, 3],
			['sabre', 15, 3],
			['foil', 10, 2],
			['epee', 10, 2],
			['sabre', 10, 2]
		] as const)('%s to %i: priority only after period %i', (weapon, target, periods) => {
			const { ctrl, cleanup, expire, hits } = deBout(weapon, target);
			try {
				hits(0, 1);
				hits(1, 1);
				for (let period = 1; period < periods; period++) {
					expect([ctrl.period, ctrl.totalPeriods]).toEqual([period, periods]);
					expire();
					expect(ctrl.priorityOpen).toBe(false);
					ctrl.startBreak();
					expire();
				}
				expect([ctrl.period, ctrl.phase]).toEqual([periods, 'regulation']);
				expire();
				expect(ctrl.priorityOpen).toBe(true);
			} finally {
				cleanup();
			}
		});

		it.each([
			[15, 8],
			[10, 5]
		])('sabre to %i breaks at %i hits, in the first period only', (target, at) => {
			const early = deBout('sabre', target);
			try {
				early.ctrl.clock.set(100_000);
				early.hits(0, at - 1);
				expect(early.ctrl.onBreak).toBe(false);
				early.hits(0, 1);
				expect(early.ctrl.onSabreBreak).toBe(true);
				// The hit undone, the period goes on from the time it had left.
				early.ctrl.undo();
				flushSync();
				expect([early.ctrl.period, early.ctrl.phase]).toEqual([1, 'regulation']);
				expect(early.ctrl.clock.remainingMs).toBe(100_000);
			} finally {
				early.cleanup();
			}
			localStorage.clear();
			const late = deBout('sabre', target);
			try {
				late.hits(0, 1);
				late.expire();
				late.ctrl.startBreak();
				late.expire();
				late.hits(0, at - 1);
				expect([late.ctrl.period, late.ctrl.phase]).toEqual([2, 'regulation']);
			} finally {
				late.cleanup();
			}
		});

		it('breaks when a penalty hit is the eighth, and undoes it with the card (t.162.2)', () => {
			const { ctrl, cleanup, hits, cards } = deBout('sabre', 15);
			try {
				hits(0, 7);
				ctrl.give([1], 'red', '2');
				flushSync();
				expect(ctrl.score).toEqual([8, 0]);
				expect(ctrl.onBreak).toBe(true);
				expect(cards.value[0]?.offence).toBe('2');
				ctrl.undo();
				flushSync();
				expect(ctrl.score).toEqual([7, 0]);
				expect(ctrl.onBreak).toBe(false);
			} finally {
				cleanup();
			}
		});
	});

	describe('when the passivity minute runs out', () => {
		beforeEach(() => {
			vi.useFakeTimers();
			vi.setSystemTime(300_000);
		});

		it('halts the bout and signals once, and Allez carries on', () => {
			const { ctrl, cleanup, onTimeUp, onPassivityUp } = passivityBout('passivity');
			try {
				ctrl.clock.allez();
				runFor(59_900);
				expect(ctrl.clock.running).toBe(true);
				runFor(100);
				expect(ctrl.clock.running).toBe(false);
				expect(ctrl.clock.remainingMs).toBe(120_000);
				expect(ctrl.passivity.remainingMs).toBe(0);
				expect(onPassivityUp).toHaveBeenCalledTimes(1);

				ctrl.clock.allez();
				runFor(5_000);
				expect(ctrl.clock.running).toBe(true);
				expect(onPassivityUp).toHaveBeenCalledTimes(1);
				expect(onTimeUp).not.toHaveBeenCalled();
			} finally {
				cleanup();
			}
		});

		it('leaves the bout running without P-cards, or at the last hit where none can be given', () => {
			const without = passivityBout('no-p-cards', 5, false);
			const lastHit = passivityBout('last-hit', 1);
			try {
				for (const { ctrl, onPassivityUp } of [without, lastHit]) {
					ctrl.clock.allez();
					runFor(61_000);
					expect(ctrl.clock.running).toBe(true);
					expect(onPassivityUp).not.toHaveBeenCalled();
				}
			} finally {
				without.cleanup();
				lastHit.cleanup();
			}
		});

		it('ends the period, and only that, when both run out together', () => {
			const { ctrl, cleanup, onTimeUp, onPassivityUp } = passivityBout('both');
			try {
				ctrl.clock.set(60_000);
				ctrl.clock.allez();
				runFor(60_100);
				expect(onTimeUp).toHaveBeenCalledExactlyOnceWith('regulation');
				expect(onPassivityUp).not.toHaveBeenCalled();
				expect(ctrl.priorityOpen).toBe(true);
			} finally {
				cleanup();
			}
		});

		it('still ends the priority minute when Halt lands just after 0:00', () => {
			const { ctrl, cleanup, onTimeUp } = passivityBout('late-halt');
			try {
				ctrl.drawPriority(0);
				ctrl.clock.allez();
				runFor(59_900);
				// Past zero, before the clock's next tick.
				vi.setSystemTime(Date.now() + 150);
				ctrl.clock.toggle();
				runFor(0);
				expect(onTimeUp).toHaveBeenCalledExactlyOnceWith('overtime');
				expect(ctrl.ending).toBe(true);
			} finally {
				cleanup();
			}
		});
	});
});

const bestOfNineLineup = (side: 'a' | 'b', reserve: string | null = null) => ({
	starters: [`${side}1`, `${side}2`, `${side}3`] as [string, string, string],
	reserve,
	locked: false
});

describe('best-of-9 scorer', () => {
	const event = 'team';
	const match = 'event/team/bout/draw/a:b';

	/** One desk log with a phone open on it. `hits` is the stage's: 9 for all bouts, 5 to stop at five wins. */
	function phone(hits: 5 | 9, desk = new Log('nine')) {
		desk.write(...formatWrite(event, [{ kind: 'pools', hits }], BEST_OF_9_RULES));
		desk.write(...put('pools', event, 1, { id: 'draw', sizes: [2], order: ['a', 'b'] }));
		const signal = createSignal(desk.read());
		const onresult = vi.fn();
		let at = 0;
		const write = (...writes: [string, unknown][]) => {
			for (const [key, value] of writes) desk.write(key, value);
			signal.value = desk.read();
		};
		const open = () =>
			inRoot(() =>
				createBestOfNineBoutController({
					eventId: () => event,
					matchId: () => match,
					stageHits: () => hits,
					sides: () => [
						{ id: 'a', name: 'Alpha' },
						{ id: 'b', name: 'Beta' }
					],
					log: () => signal.value,
					onwrites: (writes) => write(...writes),
					onresult,
					now: () => (at += 1_000),
					random: () => 0.9
				})
			);
		const { value: ctrl, cleanup } = open();
		const fence = (bout: LegNumber, side: 0 | 1, count = 5) => {
			ctrl.pick(bout);
			for (let i = 0; i < count; i++) ctrl.recordTap({ side });
			ctrl.commit();
		};
		return { ctrl, cleanup, desk, write, onresult, fence };
	}
	const kept = (desk: Log, bout: LegNumber) => get(desk.read(), 'boutLeg', event, match, bout);

	it('fences nine bouts in any order and sends bouts won, not hits', () => {
		const { ctrl, cleanup, desk, onresult, fence } = phone(9);
		try {
			expect(ctrl.current).toBe(1);
			const order = [7, 3, 9, 1, 5, 2, 8, 4, 6] as const;
			for (const [index, bout] of order.entries()) {
				expect(onresult).not.toHaveBeenCalled();
				fence(bout, index < 5 ? 1 : 0);
				expect(kept(desk, bout)).toEqual(
					index < 5 ? { hits: [0, 5], winner: 1 } : { hits: [5, 0], winner: 0 }
				);
			}
			expect(onresult).toHaveBeenCalledExactlyOnceWith([4, 5], 1);
			expect(ctrl.current).toBeNull();
			// A leg record would be read as a relay.
			expect([...desk.read().keys()].some((key) => key.includes('/leg/'))).toBe(false);
		} finally {
			cleanup();
		}
	});

	it('stops at five wins and refuses a correction that would reopen the match', () => {
		const { ctrl, cleanup, desk, onresult, fence } = phone(5);
		try {
			for (const bout of [9, 8, 7, 6] as const) fence(bout, 0);
			fence(1, 1);
			expect(onresult).not.toHaveBeenCalled();
			fence(2, 0);
			expect(onresult).toHaveBeenCalledExactlyOnceWith([5, 1], 0);
			ctrl.pick(3);
			expect(ctrl.current, 'no more bouts are fenced').toBeNull();

			fence(2, 1);
			expect(ctrl.reopens).toBe(true);
			expect(kept(desk, 2)?.winner).toBe(0);
			// Correcting only the hits is fine, and sends the result again.
			for (let i = 0; i < 5; i++) ctrl.undoTap();
			fence(2, 0, 3);
			expect(kept(desk, 2)).toEqual({ hits: [3, 0], winner: 0 });
			expect(onresult).toHaveBeenLastCalledWith([5, 1], 0);
		} finally {
			cleanup();
		}
	});

	it('caps a bout at five hits and settles a level one on priority', () => {
		const { ctrl, cleanup, desk } = phone(9);
		try {
			for (let i = 0; i < 4; i++) ctrl.recordTap({ both: true });
			expect(ctrl.score).toEqual([4, 4]);
			ctrl.recordTap({ both: true });
			expect(ctrl.score, 'a double at 4–4 does not count').toEqual([4, 4]);
			ctrl.commit();
			expect(kept(desk, 1), 'a level bout is not over').toBeUndefined();
			ctrl.startOvertime();
			expect(ctrl.prioritySide).toBe(1);
			ctrl.commit();
			expect(kept(desk, 1)).toEqual({ hits: [4, 4], winner: 1 });

			expect(ctrl.current).toBe(2);
			expect(ctrl.score, 'every bout starts from nothing').toEqual([0, 0]);
			for (let i = 0; i < 7; i++) ctrl.recordTap({ side: 0 });
			expect(ctrl.score).toEqual([5, 0]);
		} finally {
			cleanup();
		}
	});

	it('stays on its bout when another phone saves one, and asks before dropping hits', () => {
		const { ctrl, cleanup, write } = phone(9);
		try {
			ctrl.recordTap({ side: 0 });
			write(put('boutLeg', event, match, 1, { hits: [2, 5], winner: 1 }));
			expect(ctrl.current).toBe(1);
			expect(ctrl.score).toEqual([1, 0]);

			ctrl.pick(4);
			expect([ctrl.current, ctrl.pendingPick]).toEqual([1, 4]);
			ctrl.pick(4);
			expect([ctrl.current, ctrl.score]).toEqual([4, [0, 0]]);
		} finally {
			cleanup();
		}
	});

	it('brings in the reserve after the starter has fenced, then lets that starter back once', () => {
		const { ctrl, cleanup, desk, write, fence } = phone(9);
		try {
			write(
				put('lineup', event, match, 0, bestOfNineLineup('a', 'aR')),
				put('lineup', event, match, 1, bestOfNineLineup('b'))
			);
			// Alpha's third starter fences bouts 1, 5 and 9.
			expect(ctrl.maySub(0)).toBe(false);
			fence(1, 0);
			ctrl.pick(5);
			expect([ctrl.maySub(0), ctrl.maySub(1)]).toEqual([true, false]);
			ctrl.doSub(0);
			expect(get(desk.read(), 'matchMeta', event, match)?.sub0).toBeUndefined();
			ctrl.doSub(0);
			expect(get(desk.read(), 'matchMeta', event, match)?.sub0).toMatchObject({ fromLeg: 5 });
			fence(5, 0);
			expect(ctrl.kept.get(5)?.isReserve).toEqual([true, false]);
			expect(ctrl.kept.get(1)?.isReserve).toEqual([false, false]);

			// The starter comes back once, for the last bout in that slot and no other.
			for (const bout of [6, 7, 8] as const) {
				ctrl.pick(bout);
				expect(ctrl.maySub(0)).toBe(false);
			}
			ctrl.pick(9);
			expect([ctrl.maySub(0), ctrl.returning(0)]).toEqual([true, true]);
			ctrl.doSub(0);
			ctrl.doSub(0);
			expect(get(desk.read(), 'matchMeta', event, match)?.sub0).toMatchObject({
				fromLeg: 5,
				returnLeg: 9
			});
			expect(ctrl.maySub(0)).toBe(false);
			fence(9, 0);
			expect(ctrl.kept.get(9)?.members[0]).toBe('a3');
			expect(ctrl.evaluation.errors).toEqual([]);
		} finally {
			cleanup();
		}
	});

	it('offers a veteran team both reserves, one use each, and keeps the older age group (o.119)', () => {
		const desk = new Log('veterans');
		const rules = TEAM_FORMAT_PRESETS.find((one) => one.id === 'team_veterans')?.regulations;
		desk.write(...formatWrite(event, [{ kind: 'pools', hits: 45 }], rules));
		desk.write(...put('pools', event, 1, { id: 'draw', sizes: [2], order: ['a', 'b'] }));
		const born = { a1: 1970, a2: 1985, a3: 1985, aR: 1984, aS: 1975 };
		for (const [id, year] of Object.entries(born))
			desk.write(
				...put('member', event, 'a', id, {
					given: id,
					family: '',
					club: '',
					nation: '',
					licence: '',
					rank: null,
					dob: String(year)
				})
			);
		desk.write(
			...put('lineup', event, match, 0, {
				starters: ['a1', 'a2', 'a3'],
				reserve: 'aR',
				reserve2: 'aS',
				locked: true
			})
		);
		desk.write(...put('matchMeta', event, match, { slots123: 0, pBlackAdvantage: 0 }));
		const signal = createSignal(desk.read());
		const { value: ctrl, cleanup } = inRoot(() =>
			createTeamBoutController({
				eventId: () => event,
				matchId: () => match,
				sides: () => [
					{ id: 'a', name: 'Alpha' },
					{ id: 'b', name: 'Beta' }
				],
				log: () => signal.value,
				onwrites: (writes) => {
					for (const [key, value] of writes) desk.write(key, value);
					signal.value = desk.read();
				},
				onresult: vi.fn(),
				now: () => Date.parse('2027-10-05T12:00:00Z'),
				reserveShortLabel: () => 'R',
				subInvalidLabel: () => 'Invalid',
				olderLabel: (age) => `needs ${age}`
			})
		);
		const twice = (member: string) => {
			for (let tap = 0; tap < 2; tap++) {
				const choice = ctrl.choices(0).find((one) => one.member === member);
				if (choice) ctrl.doSub(0, choice);
			}
		};
		const until = (member: string) => {
			while (ctrl.active.members[0] !== member) ctrl.commitLeg('time');
		};
		try {
			ctrl.commitLeg('time');
			until('a1');
			ctrl.commitLeg('time');
			until('a1');
			// a1 is the only one in the 50–59 group, so aR can't take that place but aS can.
			expect(ctrl.choices(0).map((one) => one.member)).toEqual(['aR', 'aS']);
			twice('aR');
			expect(ctrl.subAlert).toBe('needs 50');
			expect(ctrl.active.members[0]).toBe('a1');
			// Changing the choice asks again rather than confirming the other one.
			const [first, second] = ctrl.choices(0);
			ctrl.doSub(0, first);
			ctrl.doSub(0, second);
			expect(ctrl.active.members[0]).toBe('a1');
			ctrl.doSub(0, second);
			expect(ctrl.active.members[0]).toBe('aS');
			ctrl.commitLeg('time');
			until('a2');
			expect(ctrl.choices(0).map((one) => [one.member, one.returning])).toEqual([['aR', false]]);
			twice('aR');
			expect(ctrl.active.members[0]).toBe('aR');
			expect(ctrl.meta.again0).toMatchObject({ fromLeg: ctrl.currentLeg });
			expect(ctrl.maySub(0)).toBe(false);
			expect(ctrl.evaluation.errors).toEqual([]);
		} finally {
			cleanup();
		}
	});

	it('pBlackAdvantage prefers distinct pool ranks over drawn seeds and clears when poolPCards is false', () => {
		const { organizer } = createStubOrganizer();
		const ranks = createSignal<[number | null, number | null]>([40, 12]);
		const pCards = createSignal(true);
		const { value: ctrl, cleanup } = inRoot(() =>
			createBoutController({
				sides: () => [
					{ id: 'a', name: 'A' },
					{ id: 'b', name: 'B' }
				],
				target: () => 5,
				seeds: () => [1, 2],
				poolRanks: () => ranks.value,
				pCards: () => pCards.value,
				kept: () => null,
				cards: () => [],
				storage: 'pblack-advantage-test',
				t: organizer.i18n.t,
				onresult: vi.fn(),
				oncard: vi.fn(),
				onback: vi.fn(),
				onclose: vi.fn()
			})
		);
		try {
			// Side 1 has better entry ranking (12 < 40) even though side 0 has drawn seed 1.
			expect(ctrl.pBlackAdvantage).toBe(1);
			// Equal or missing pool ranks fall back to drawn seeds (side 0 has seed 1 < 2).
			ranks.value = [12, 12];
			expect(ctrl.pBlackAdvantage).toBe(0);
			ranks.value = [null, 12];
			expect(ctrl.pBlackAdvantage).toBe(0);
			// Disabling pool P-cards clears the P+ indicator.
			pCards.value = false;
			expect(ctrl.pBlackAdvantage).toBeNull();
		} finally {
			cleanup();
		}
	});

	it('refereeViewData computes pBlackAdvantage for pools, DE bouts, poolPCards=false, and team events', () => {
		const { organizer } = createStubOrganizer();
		const desk = new Log('desk');
		const ev = 'ind-epee';
		const teamEv = 'team-epee';
		const entries: [string, number | null][] = [
			['a', 40],
			['b', 12],
			['c', null],
			['d', null]
		];
		for (const [id, rank] of entries) {
			desk.write(
				...put('fencer', ev, id, {
					given: id.toUpperCase(),
					family: 'Fencer',
					club: '',
					nation: 'USA',
					licence: '',
					rank
				})
			);
			desk.write(...put('present', ev, id, true));
		}
		desk.write(...put('pools', ev, 1, { id: 'd1', sizes: [4], order: ['a', 'b', 'c', 'd'] }));
		desk.write(...put('where', ev, 'pool/d1/1', { piste: '1', referee: 'Ref', official: 'ref1' }));
		desk.write(...put('tableau', ev, 1, { id: 't1', pools: 'd1', seeds: ['d', 'c', 'b', 'a'] }));
		desk.write(...put('where', ev, 'de/t1/4/1', { piste: '2', referee: 'Ref', official: 'ref1' }));
		desk.write(...put('where', ev, 'de/t1/4/2', { piste: '3', referee: 'Ref', official: 'ref1' }));

		// Team competition with same referee assigned to both pool and DE bout.
		for (const [id, rank] of [
			['t1', 1],
			['t2', 2],
			['t3', 3]
		] as const) {
			desk.write(
				...put('team', teamEv, id, { name: id.toUpperCase(), club: '', nation: 'USA', rank })
			);
			desk.write(...put('present', teamEv, id, true));
		}
		desk.write(...put('pools', teamEv, 1, { id: 'td1', sizes: [3], order: ['t1', 't2', 't3'] }));
		desk.write(
			...put('where', teamEv, 'pool/td1/1', { piste: '4', referee: 'Ref', official: 'ref1' })
		);
		desk.write(...put('tableau', teamEv, 1, { id: 'tt1', pools: 'td1', seeds: ['t1', 't2'] }));
		desk.write(
			...put('where', teamEv, 'de/tt1/2/1', { piste: '5', referee: 'Ref', official: 'ref1' })
		);

		const indEvent = {
			id: ev,
			weapon: 'epee' as const,
			gender: 'mixed' as const,
			category: 'Open'
		};
		const teamEvent = {
			id: teamEv,
			weapon: 'epee' as const,
			gender: 'mixed' as const,
			category: 'Open',
			format: 'relay' as const
		};

		const view = refereeViewData(
			desk.read(),
			[indEvent, teamEvent],
			{ id: 'ref1', label: 'Ref' },
			(v) => v,
			organizer.i18n.t
		);

		const poolJob = view.jobs.find((j) => j.event.id === ev && j.id === 'pool/d1/1');
		expect(poolJob).toBeDefined();
		const abBout = poolJob!.bouts.find(
			(b) => b.sides.some((s) => s.id === 'a') && b.sides.some((s) => s.id === 'b')
		)!;
		// Rank 12 (b) beats rank 40 (a) even though a has drawn seed 1 < 2.
		expect(abBout.pBlackAdvantage).toBe(abBout.sides.findIndex((s) => s.id === 'b'));

		const cdBout = poolJob!.bouts.find(
			(b) => b.sides.some((s) => s.id === 'c') && b.sides.some((s) => s.id === 'd')
		)!;
		// Unranked pair falls back to drawn seeds (c has seed 3 < d seed 4).
		expect(cdBout.pBlackAdvantage).toBe(cdBout.sides.findIndex((s) => s.id === 'c'));

		const deJobs = view.jobs.filter((j) => j.event.id === ev && j.id.startsWith('de/t1/'));
		expect(deJobs).toHaveLength(2);
		for (const job of deJobs) {
			const bout = job.bouts[0]!;
			expect(bout.isDe).toBe(true);
			expect(bout.seeds).not.toBeNull();
			expect(bout.pBlackAdvantage).toBe(bout.seeds![0] < bout.seeds![1] ? 0 : 1);
		}

		// Team competitions never set individual pBlackAdvantage on pool or DE runs.
		const teamJobs = view.jobs.filter((j) => j.event.id === teamEv);
		expect(teamJobs).toHaveLength(2);
		for (const job of teamJobs) {
			for (const bout of job.bouts) expect(bout.pBlackAdvantage).toBeNull();
		}

		// Disabling poolPCards on the pool draw clears pBlackAdvantage on every pool bout.
		const list = plan(desk.read(), ev);
		desk.write(...formatWrite(ev, list, { ...LOCAL_RULES, poolPCards: false }));
		const state = desk.read();
		const basis = drawBasis(state, ev, 'Open', fencers(state, ev), [], []);
		desk.write(keys.pools(ev), { ...get(state, 'pools', ev, 1), basis });
		const noPCardView = refereeViewData(
			desk.read(),
			[indEvent],
			{ id: 'ref1', label: 'Ref' },
			(v) => v,
			organizer.i18n.t
		);
		const noPCardPool = noPCardView.jobs.find((j) => j.id === 'pool/d1/1')!;
		for (const bout of noPCardPool.bouts) expect(bout.pBlackAdvantage).toBeNull();
	});

	it('refereeViewData uses initial pre-competition seeds for Round 2 pool P-black advantage', () => {
		const { organizer } = createStubOrganizer();
		const desk = new Log('desk');
		const ev = 'r2-epee';
		for (const [id, rank] of [
			['ranked', 2],
			['u1', null],
			['u2', null],
			['u3', null]
		] as const) {
			desk.write(
				...put('fencer', ev, id, {
					given: id.toUpperCase(),
					family: 'Fencer',
					club: '',
					nation: 'GBR',
					licence: '',
					rank
				})
			);
			desk.write(...put('present', ev, id, true));
		}
		desk.write(keys.rounds(ev), [
			{ kind: 'pools', hits: 5 },
			{ kind: 'pools', hits: 5 },
			{ kind: 'de', hits: 15, third: false }
		]);
		// Round 1 frozen initial order: ranked=1, u1=2, u2=3, u3=4.
		desk.write(
			...put('pools', ev, 1, { id: 'r1', sizes: [4], order: ['ranked', 'u1', 'u2', 'u3'] })
		);
		// Round 2 draw reverses the order (u3=1, u2=2, u1=3, ranked=4), as if unranked fencers won R1.
		desk.write(
			...put('pools', ev, 2, {
				id: 'r2',
				after: 'r1',
				sizes: [4],
				order: ['u3', 'u2', 'u1', 'ranked']
			})
		);
		desk.write(...put('where', ev, 'pool/r2/1', { piste: '1', referee: 'Ref', official: 'ref1' }));

		const view = refereeViewData(
			desk.read(),
			[{ id: ev, weapon: 'epee', gender: 'mixed', category: 'Open' }],
			{ id: 'ref1', label: 'Ref' },
			(v) => v,
			organizer.i18n.t
		);
		const r2Pool = view.jobs.find((j) => j.id === 'pool/r2/1');
		expect(r2Pool).toBeDefined();

		// Ranked (#1 initial) still holds P+ over u3 (#4 initial), even though u3 is seed 1 in Round 2.
		const rankedVsU3 = r2Pool!.bouts.find(
			(b) => b.sides.some((s) => s.id === 'ranked') && b.sides.some((s) => s.id === 'u3')
		)!;
		expect(rankedVsU3.pBlackAdvantage).toBe(rankedVsU3.sides.findIndex((s) => s.id === 'ranked'));
		expect(rankedVsU3.seeds).toEqual(rankedVsU3.sides.map((s) => (s.id === 'ranked' ? 1 : 4)));

		// Two unranked fencers (u1 #2 initial vs u2 #3 initial) still break ties by initial lot order.
		const u1VsU2 = r2Pool!.bouts.find(
			(b) => b.sides.some((s) => s.id === 'u1') && b.sides.some((s) => s.id === 'u2')
		)!;
		expect(u1VsU2.pBlackAdvantage).toBe(u1VsU2.sides.findIndex((s) => s.id === 'u1'));
		expect(u1VsU2.seeds).toEqual(u1VsU2.sides.map((s) => (s.id === 'u1' ? 2 : 3)));
	});
});
