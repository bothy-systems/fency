import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	annotateBracketRounds,
	bracketTrees,
	defaultFinalRoundIndices,
	initialPair,
	parseRoundSelection,
	pBlackSide,
	poolPBlackSide,
	roundsConnect,
	tableauSectionGroup,
	type BracketRoundDescriptor
} from './tableau.ts';

test('initialPair and pBlackSide resolve FIE t.124 tiebreak advantage from initial draw', () => {
	const seeds = new Map([
		['a', 12],
		['b', 3],
		['c', 7]
	]);
	assert.deepEqual(initialPair(seeds, 'a', 'b'), [12, 3]);
	assert.equal(pBlackSide(initialPair(seeds, 'a', 'b')), 1);
	assert.equal(pBlackSide(initialPair(seeds, 'b', 'a')), 0);
	assert.equal(pBlackSide(initialPair(seeds, 'a', 'unknown')), null);
	assert.equal(pBlackSide(initialPair(seeds, 'a', 'a')), null);
});

test('poolPBlackSide uses distinct entry rankings ahead of drawn seeds and respects poolPCards', () => {
	assert.equal(poolPBlackSide({ rank: 4, seed: 10 }, { rank: 9, seed: 2 }), 0);
	assert.equal(poolPBlackSide({ rank: 9, seed: 2 }, { rank: 4, seed: 10 }), 1);
	assert.equal(poolPBlackSide({ rank: 5, seed: 8 }, { rank: 5, seed: 3 }), 1);
	assert.equal(poolPBlackSide({ rank: null, seed: 3 }, { rank: 2, seed: 7 }), 0);
	assert.equal(poolPBlackSide({ rank: null, seed: 5 }, { rank: null, seed: 5 }), null);
	assert.equal(poolPBlackSide({ rank: 1, seed: 1 }, { rank: 2, seed: 2 }, false), null);
	// In Round 2+ pools, initial event seeds (entrySeeds) override the later round's drawn order:
	// e.g. ranked #2 (initSeed 2, R2 seed 7) still holds P+ over unranked (initSeed 25, R2 seed 3),
	// and two unranked fencers still break ties by their frozen pre-pool lot order.
	const initial = new Map([
		['ranked', 2],
		['unranked-a', 25],
		['unranked-b', 31]
	]);
	assert.equal(
		poolPBlackSide(
			{ id: 'unranked-a', rank: null, seed: 3 },
			{ id: 'ranked', rank: 2, seed: 7 },
			true,
			initial
		),
		1
	);
	assert.equal(
		poolPBlackSide(
			{ id: 'unranked-b', rank: null, seed: 4 },
			{ id: 'unranked-a', rank: null, seed: 9 },
			true,
			initial
		),
		1
	);
});

test('annotateBracketRounds groups main, 3rd place, 5-8th, and 9-16th placement branches with dividers and chains', () => {
	const rounds: BracketRoundDescriptor[] = [
		{ section: 'main', boutCount: 8 }, // 0: T16
		{ section: 'main', boutCount: 4 }, // 1: QF (Top 8)
		{ section: 'main', boutCount: 2 }, // 2: SF
		{ section: 'main', boutCount: 1 }, // 3: Final
		{ section: 'placement', placement: { from: 3, to: 4 }, boutCount: 1 }, // 4: 3rd place
		{ section: 'placement', placement: { from: 5, to: 8 }, boutCount: 2 }, // 5: 5th-8th SF
		{ section: 'placement', placement: { from: 5, to: 6 }, boutCount: 1 }, // 6: 5th-6th
		{ section: 'placement', placement: { from: 7, to: 8 }, boutCount: 1 }, // 7: 7th-8th
		{ section: 'placement', placement: { from: 9, to: 16 }, boutCount: 4 }, // 8: 9th-16th QF
		{ section: 'placement', placement: { from: 9, to: 12 }, boutCount: 2 }, // 9: 9th-12th SF
		{ section: 'placement', placement: { from: 9, to: 10 }, boutCount: 1 }, // 10: 9th-10th
		{ section: 'placement', placement: { from: 11, to: 12 }, boutCount: 1 } // 11: 11th-12th
	];

	assert.equal(tableauSectionGroup(rounds[0]!), 'main');
	assert.equal(tableauSectionGroup(rounds[4]!), 'placement-3-4');
	assert.equal(tableauSectionGroup(rounds[5]!), 'placement-5-8');
	assert.equal(tableauSectionGroup(rounds[7]!), 'placement-5-8');
	assert.equal(tableauSectionGroup(rounds[9]!), 'placement-9-16');

	assert.equal(roundsConnect(rounds[0], rounds[1]), true);
	assert.equal(roundsConnect(rounds[3], rounds[4]), false);
	assert.equal(roundsConnect(rounds[5], rounds[6]), true);
	assert.equal(roundsConnect(rounds[6], rounds[7]), false);
	assert.equal(roundsConnect(rounds[8], rounds[9]), true);
	assert.equal(roundsConnect(rounds[9], rounds[10]), true);
	assert.equal(roundsConnect(rounds[10], rounds[11]), false);

	const ann = annotateBracketRounds(rounds);

	// Main chain connects T16 -> QF -> SF -> Final
	assert.deepEqual(
		ann.slice(0, 4).map((a) => a.chain),
		[0, 0, 0, 0]
	);
	// Dividers sit before 3rd place, before 5th-8th, and before 9th-16th
	assert.deepEqual(
		ann.map((a, i) => (a.dividerBefore ? i : -1)).filter((i) => i >= 0),
		[4, 5, 8]
	);
	// Top 8 (1) and 9th-12th (9) are in different chains
	assert.notEqual(ann[1]!.chain, ann[9]!.chain);

	// 2-round range selection normalizes lower round to the left and rejects cross-branch ranges
	assert.deepEqual(parseRoundSelection('3..1', rounds.length, ann), {
		kind: 'range',
		from: 1,
		to: 3
	});
	assert.deepEqual(parseRoundSelection('1..3', rounds.length, ann), {
		kind: 'range',
		from: 1,
		to: 3
	});
	assert.deepEqual(parseRoundSelection('1..9', rounds.length, ann), {
		kind: 'single',
		from: 9,
		to: 9
	});
	assert.deepEqual(parseRoundSelection('5..6', rounds.length, ann), {
		kind: 'range',
		from: 5,
		to: 6
	});

	// Default final rounds pick QF, SF, Final + Third place (not 11th-12th!)
	assert.deepEqual(defaultFinalRoundIndices(rounds, ann), [1, 2, 3, 4]);

	// All rounds group into contiguous connected trees with exact section dividers
	const allTrees = bracketTrees(
		rounds.map((_, i) => i),
		ann
	);
	assert.deepEqual(allTrees, [
		{ indices: [0, 1, 2, 3], dividerBefore: false },
		{ indices: [4], dividerBefore: true },
		{ indices: [5, 6], dividerBefore: true },
		{ indices: [7], dividerBefore: false },
		{ indices: [8, 9, 10], dividerBefore: true },
		{ indices: [11], dividerBefore: false }
	]);
});
