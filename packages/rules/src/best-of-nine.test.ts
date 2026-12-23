// Best-of-9 team matches: nine bouts to 5 hits, each on its own and fenced in any order. Checks
// both endings (all nine, or the first team to five wins), substitutions, and the pool ranking.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { competitionRegulations, formatWrite, put, score, stages } from './competition.ts';
import type { MatchMeta, State, TeamLineup } from './kept.ts';
import { Log } from './log.ts';
import { captainAllowedKeys, captainMayWrite } from './permissions.ts';
import {
	BEST_OF_9_FORMAT_PRESETS,
	DEFAULT_BEST_OF_9_ROUNDS,
	DEFAULT_TEAM_ROUNDS,
	KNOCKOUT_BEST_OF_9_SPEC,
	WINTON_BEST_OF_9_SPEC,
	bestOfNineSpecForHits,
	canReturnInBestOfNine,
	canSubInBestOfNine,
	defaultTeamRounds,
	evaluateBestOfNine,
	legSlots,
	matchingTeamPreset,
	slotToStarterIndex,
	teamMatchFromState,
	teamMatchStarted,
	type LegNumber,
	type Substitution,
	type TeamSide
} from './team.ts';

const EV = '11111111-1111-4111-8111-111111111111';
const BOUTS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const META: MatchMeta = { slots123: 0, pBlackAdvantage: null };
const A: TeamLineup = { starters: ['a1', 'a2', 'a3'], reserve: 'aR', locked: false };
const B: TeamLineup = { starters: ['b1', 'b2', 'b3'], reserve: null, locked: false };

type Rec = { hits: [number, number]; winner: TeamSide };
const won = (winner: TeamSide, lost = 3): Rec => ({
	hits: winner === 0 ? [5, lost] : [lost, 5],
	winner
});
/** Records the given bouts in the order listed, `0` or `1` for the side that won each. */
const fenced = (...bouts: [LegNumber, TeamSide][]) =>
	new Map<LegNumber, Rec>(bouts.map(([bout, winner]) => [bout, won(winner)]));
const evaluate = (
	bouts: Map<LegNumber, Rec>,
	spec = WINTON_BEST_OF_9_SPEC,
	meta = META,
	lineups: [TeamLineup | null, TeamLineup | null] = [A, B]
) => evaluateBestOfNine(meta, lineups, bouts, spec);

describe('best of 9', () => {
	it('takes the ending from the stage hits: 5 stops at five wins, 9 fences every bout', () => {
		assert.equal(bestOfNineSpecForHits(5), KNOCKOUT_BEST_OF_9_SPEC);
		assert.equal(bestOfNineSpecForHits(9), WINTON_BEST_OF_9_SPEC);
		// An event made before its rounds were set still holds the relay default.
		assert.equal(bestOfNineSpecForHits(45), WINTON_BEST_OF_9_SPEC);
	});

	it('fences all nine bouts after a team has five wins, for every score from 5–4 to 9–0', () => {
		for (const wins of [5, 6, 7, 8, 9]) {
			const bouts = new Map(BOUTS.map((bout) => [bout, won(bout <= wins ? 0 : 1)]));
			const whole = evaluate(bouts);
			assert.equal(whole.status, 'complete');
			assert.deepEqual(whole.victories, [wins, 9 - wins]);
			assert.equal(whole.winner, 0);
			bouts.delete(9);
			assert.equal(evaluate(bouts).status, 'live', 'eight bouts never finish the match');
		}
	});

	it('gives the match to the team with more bouts, not more hits', () => {
		const bouts = new Map(BOUTS.map((bout) => [bout, bout <= 5 ? won(0, 4) : won(1, 0)] as const));
		const result = evaluate(bouts);
		assert.deepEqual(result.hits, [25, 40]);
		assert.equal(result.winner, 0);
	});

	it('accepts bouts in any order, and a fifth win in any of them ends a first-to-five match', () => {
		// Every way for one team to win five of the nine, whichever bouts they are.
		for (let mask = 0; mask < 512; mask++) {
			const wins = BOUTS.filter((bout) => mask & (1 << (bout - 1)));
			if (wins.length !== 5) continue;
			const bouts = new Map(
				BOUTS.toReversed().map((bout) => [bout, won(wins.includes(bout) ? 0 : 1)])
			);
			const result = evaluate(bouts, KNOCKOUT_BEST_OF_9_SPEC);
			assert.equal(result.status, 'complete', `wins in ${wins.join()}: ${result.errors.join()}`);
			assert.deepEqual(result.victories, [5, 4]);
		}
		const early = evaluate(fenced([9, 0], [8, 0], [7, 0], [2, 0], [4, 0]), KNOCKOUT_BEST_OF_9_SPEC);
		assert.equal(early.status, 'complete');
		assert.deepEqual(early.victories, [5, 0]);
		assert.equal(evaluate(fenced([9, 0], [3, 1])).status, 'live');
	});

	it('asks for the extra bout to be cleared when two pistes both record a deciding win', () => {
		const result = evaluate(
			fenced([1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0]),
			KNOCKOUT_BEST_OF_9_SPEC
		);
		assert.equal(result.status, 'invalid');
		assert.match(result.errors.join(), /6 wins/);
	});

	it('keeps a priority win level and rejects a score past five', () => {
		assert.equal(evaluate(new Map([[4, { hits: [4, 4], winner: 1 }]])).status, 'live');
		assert.equal(evaluate(new Map([[4, { hits: [5, 5], winner: 1 }]])).status, 'invalid');
		assert.equal(evaluate(new Map([[4, { hits: [10, 8], winner: 0 }]])).status, 'invalid');
	});

	it('checks lineups and marks the reserve, as a relay does', () => {
		const twice: TeamLineup = { starters: ['a1', 'a1', 'a3'], reserve: null, locked: false };
		assert.equal(evaluate(new Map(), undefined, META, [twice, B]).status, 'invalid');
		const roster = new Set(['a1', 'a2']);
		assert.equal(
			evaluateBestOfNine(META, [A, B], new Map(), undefined, [roster, undefined]).status,
			'invalid'
		);

		// Side 0 holds 1–2–3. Its third starter fences bouts 1, 5 and 9.
		const meta: MatchMeta = {
			...META,
			sub0: { side: 0, replacedIndex: 2, fromLeg: 5, reason: 'tactical' }
		};
		const result = evaluate(fenced([1, 0], [5, 0], [9, 1]), undefined, meta);
		assert.deepEqual(result.errors, []);
		assert.deepEqual(
			result.bouts.map((bout) => [bout.leg, bout.members[0], bout.isReserve[0]]),
			[
				[1, 'a3', false],
				[5, 'aR', true],
				[9, 'aR', true]
			]
		);
		assert.equal(evaluate(fenced([5, 0]), undefined, meta).status, 'invalid');
		assert.equal(
			evaluate(fenced([1, 1]), undefined, meta, [{ ...A, reserve: null }, B]).status,
			'invalid'
		);
	});

	it('never credits the reserve with a bout that the starter has already fenced', () => {
		for (const slots123 of [0, 1] as const)
			for (const side of [0, 1] as const)
				for (const index of [0, 1, 2] as const) {
					const turns = BOUTS.filter(
						(bout) => slotToStarterIndex(legSlots(slots123, bout)[side]) === index
					);
					assert.equal(turns.length, 3, 'each starter fences three bouts');
					const [first, second, third] = turns as [LegNumber, LegNumber, LegNumber];
					const may = (from: LegNumber, recorded: LegNumber[], medical = false) =>
						canSubInBestOfNine(slots123, side, index, from, new Set(recorded), medical);
					assert.equal(may(second, [first]), true);
					assert.equal(may(second, []), false, 'a tactical change needs an earlier bout');
					assert.equal(may(first, [], true), true, 'a medical one does not');
					assert.equal(may(second, [first, third]), false, 'the last bout is already fenced');
					assert.equal(may(second, [third], true), false);
					assert.equal(may(third, [first, second]), true);
				}
	});
});

describe('a starter returning in a best of 9', () => {
	const spec = { ...WINTON_BEST_OF_9_SPEC, tacticalReturn: true };
	// Side 0 holds 1–2–3. Its third starter fences bouts 1, 5 and 9.
	const sub = { side: 0, replacedIndex: 2, fromLeg: 5, reason: 'tactical' } as const;

	it('allows one return, to the same slot, once the reserve has fenced (o.99.5)', () => {
		const may = (leg: LegNumber, recorded: LegNumber[], given: Substitution = sub, rules = spec) =>
			canReturnInBestOfNine(given, 0, leg, new Set(recorded), rules);
		assert.equal(may(9, [1, 5]), true);
		assert.equal(may(9, [1]), false, 'the reserve has not fenced');
		assert.equal(may(9, [1, 5, 9]), false, 'already fenced');
		for (const other of [6, 7, 8] as const)
			assert.equal(may(other, [1, 5]), false, 'a bout in another slot');
		assert.equal(may(9, [1, 5], { ...sub, returnLeg: 9 }), false, 'only once');
		assert.equal(may(9, [1, 5], { ...sub, reason: 'medical' }), false, 'o.99.6');
		assert.equal(may(9, [1, 5], sub, { ...spec, tacticalReturn: false }), false, 'turned off');
	});

	it('credits each bout to whoever fenced it', () => {
		const back = { ...META, sub0: { ...sub, returnLeg: 9 as const } };
		const bouts = fenced([1, 0], [5, 0], [9, 1]);
		const result = evaluate(bouts, spec, back);
		assert.deepEqual(result.errors, []);
		assert.deepEqual(
			result.bouts.map((bout) => bout.members[0]),
			['a3', 'aR', 'a3']
		);
		assert.equal(evaluate(bouts, WINTON_BEST_OF_9_SPEC, back).status, 'invalid');
		const elsewhere = { ...META, sub0: { ...sub, returnLeg: 8 as const } };
		assert.equal(evaluate(bouts, spec, elsewhere).status, 'invalid');
	});
});

function teamEvent(ids: string[]) {
	const log = new Log('best-of-9');
	for (const id of ids) {
		log.write(...put('team', EV, id, { name: id, club: id, nation: 'GBR', rank: null }));
		log.write(...put('present', EV, id, true));
	}
	return log;
}

describe('best of 9 in an event', () => {
	it('reads each stage by its own ending, so nine-bout pools can lead to a first-to-five DE', () => {
		const log = teamEvent(['a', 'b']);
		log.write(
			...formatWrite(EV, [
				{ kind: 'pools', hits: 9 },
				{ kind: 'de', hits: 5, third: true }
			])
		);
		log.write(...put('pools', EV, 1, { id: 'draw', sizes: [2], order: ['a', 'b'] }));
		log.write(...put('tableau', EV, 1, { id: 'table', pools: '', seeds: ['a', 'b'] }));
		const pool = `event/${EV}/bout/draw/a:b`;
		for (const match of [pool, 'table/2/1'])
			for (const bout of [9, 7, 5, 3, 1] as const)
				log.write(...put('boutLeg', EV, match, bout, won(1)));
		const state = log.read();
		const inPool = teamMatchFromState(state, EV, pool, 'best_of_9');
		assert.equal(inPool.kind, 'best_of_9');
		assert.deepEqual([inPool.status, inPool.score], ['live', [0, 5]]);
		const inDe = teamMatchFromState(state, EV, 'table/2/1', 'best_of_9');
		assert.deepEqual([inDe.status, inDe.score, inDe.winner], ['complete', [0, 5], 1]);
		assert.equal(teamMatchFromState(state, EV, 'loose', 'best_of_9', 5).spec.kind, 'best_of_9');
		// The same log read as a relay has no legs: neither format sees the other's scores.
		for (const format of ['relay', undefined] as const) {
			const relay = teamMatchFromState(state, EV, pool, format);
			assert.deepEqual([relay.kind, relay.started], ['relay', false]);
		}
	});

	it('ranks a pool by team wins, then the bout-win indicator, then bouts won', () => {
		const log = teamEvent(['a', 'b', 'c']);
		log.write(...formatWrite(EV, [{ kind: 'pools', hits: 9 }]));
		log.write(...put('pools', EV, 1, { id: 'draw', sizes: [3], order: ['a', 'b', 'c'] }));
		// One win each, so the bout-win indicator decides.
		log.write(...score(EV, 'draw', 'a', 'b', [8, 1], 'right'));
		log.write(...score(EV, 'draw', 'b', 'c', [5, 4], 'right'));
		log.write(...score(EV, 'draw', 'a', 'c', [3, 6], 'left'));
		const stage = stages(log.read(), EV)[0];
		assert.ok(stage?.kind === 'pools' && stage.drawn);
		assert.deepEqual(
			stage.drawn.ranking.map((line) => [line.id, line.victories, line.indicator, line.scored]),
			[
				['a', 1, 4, 11],
				['c', 1, 2, 10],
				['b', 1, -6, 6]
			]
		);
	});

	it('closes the lineups once any bout is recorded, not only bout 1', () => {
		for (const bout of BOUTS) {
			const log = teamEvent(['a', 'b']);
			log.write(...formatWrite(EV, DEFAULT_BEST_OF_9_ROUNDS));
			log.write(...put('tableau', EV, 1, { id: 'table', pools: '', seeds: ['a', 'b'] }));
			const may = (state: State) =>
				captainMayWrite(captainAllowedKeys(state, [EV], 'a'), `event/${EV}/lineup/table/2/1/0`);
			assert.equal(may(log.read()), true);
			log.write(...put('boutLeg', EV, 'table/2/1', bout, won(0)));
			assert.equal(teamMatchStarted(log.read(), EV, 'table/2/1'), true);
			assert.equal(may(log.read()), false, `bout ${bout}`);
			log.write(...put('boutLeg', EV, 'table/2/1', bout, null));
			assert.equal(may(log.read()), true, 'taking the only score back reopens them');
		}
	});

	it('starts new events on nine bouts and recognises its own presets', () => {
		assert.equal(defaultTeamRounds('best_of_9'), DEFAULT_BEST_OF_9_ROUNDS);
		assert.equal(defaultTeamRounds('relay'), DEFAULT_TEAM_ROUNDS);
		for (const preset of BEST_OF_9_FORMAT_PRESETS) {
			const log = new Log('preset');
			log.write(...formatWrite(EV, [...preset.rounds], preset.regulations));
			log.write(...put('tableau', EV, 1, { id: 'table', pools: '', seeds: ['a', 'b'] }));
			assert.equal(
				teamMatchFromState(log.read(), EV, 'table/2/1', 'best_of_9').spec.tacticalReturn,
				true
			);
			const rounds = stages(log.read(), EV).map((stage) => stage.spec);
			assert.deepEqual(rounds, preset.rounds);
			assert.equal(
				matchingTeamPreset(rounds, competitionRegulations(log.read(), EV), 'best_of_9'),
				preset.id
			);
			assert.equal(matchingTeamPreset(rounds, preset.regulations), null);
		}
	});
});
