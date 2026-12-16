import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Card } from '@fency/rules/competition';
import { createSignal, createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { createBoutController } from './bout-scorer.svelte.ts';

beforeEach(() => {
	const storage = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => storage.get(key) ?? null,
		setItem: (key: string, value: string) => storage.set(key, value),
		removeItem: (key: string) => storage.delete(key)
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
});

function phone() {
	const cards = createSignal<(Card & { id: string })[]>([]);
	const onresult = vi.fn(),
		onback = vi.fn();
	let now = 0;
	const { value: ctrl, cleanup } = inRoot(() =>
		createBoutController({
			sides: () => [
				{ id: 'a', name: 'Alice' },
				{ id: 'b', name: 'Bob' }
			],
			target: () => 5,
			seeds: () => [1, 2],
			kept: () => null,
			cards: () => cards.value,
			storage: 'appeal',
			t: createStubOrganizer().organizer.i18n.t,
			onresult,
			onback,
			onclose: vi.fn(),
			oncard: (id, fencer, colour) => {
				cards.value = [{ id, fencer, colour, at: 'pool', by: 'ref' }];
			},
			now: () => (now += 500)
		})
	);
	return { ctrl, cards, onresult, onback, cleanup };
}

it('blocks a reversed winning hit before the next render and retains manual corrections for review', () => {
	const { ctrl, cards, onresult, cleanup } = phone();
	try {
		for (let i = 0; i < 4; i++) ctrl.tap({ both: true });
		ctrl.give([1], 'red');
		expect(ctrl.ending).toBe(true);
		expect(ctrl.final).toEqual([5, 4]);
		cards.value = [];
		ctrl.send(0);
		expect(onresult).not.toHaveBeenCalled();
		expect(ctrl.stale).toBe(true);
		expect(ctrl.score).toEqual([4, 4]);
		ctrl.review();
		expect(ctrl.final).toEqual([4, 4]);
		ctrl.ending = false;
		ctrl.give([1], 'red');
		ctrl.typed[1] = '3';
		cards.value = [];
		flushSync();
		ctrl.send(0);
		expect(onresult).not.toHaveBeenCalled();
		ctrl.review();
		expect(ctrl.final).toEqual([4, 3]);
		ctrl.send(0);
		expect(onresult).toHaveBeenCalledExactlyOnceWith([4, 3], 0);
	} finally {
		cleanup();
	}
});

it('consumes a restored stale tap without deleting an overturned card or undoing an earlier hit', () => {
	const original = phone();
	original.ctrl.tap({ hit: 0 });
	original.ctrl.give([1], 'red');
	flushSync();
	original.cleanup();
	const { ctrl, onback, cards, cleanup } = phone();
	try {
		expect(ctrl.taps).toHaveLength(2);
		ctrl.undo();
		expect(ctrl.taps).toEqual([{ hit: 0 }]);
		expect(onback).not.toHaveBeenCalled();
		ctrl.give([1], 'yellow');
		cards.value[0]!.appeal = 'upheld';
		ctrl.undo();
		expect(onback).not.toHaveBeenCalled();
		ctrl.give([0], 'yellow');
		ctrl.undo();
		expect(onback).toHaveBeenCalledTimes(1);
	} finally {
		cleanup();
	}
});
