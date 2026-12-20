import assert from 'node:assert/strict';
import test from 'node:test';
import { onPiste, validateEnding, type EndingSide, type MachineCard } from '@fency/piste/bout';
import { Log } from '@fency/rules/log';
import {
	cards,
	keys,
	pools,
	put,
	drawBasis,
	formatWrite,
	LOCAL_RULES,
	fencers
} from '@fency/rules/competition';

function poolMachine() {
	const event = 'open';
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd'];
	ids.forEach((id, index) => {
		desk.write(keys.fencer(event, id), {
			given: 'Alex',
			family: 'Lee',
			club: id,
			nation: 'GBR',
			rank: index + 1
		});
		desk.write(keys.present(event, id), true);
	});
	const rounds = [{ kind: 'pools' as const, hits: 5 }];
	desk.write(...formatWrite(event, rounds, { ...LOCAL_RULES, poolPCards: false }));
	const state = desk.read();
	const basis = drawBasis(state, event, 'Open', fencers(state, event), [], []);
	desk.write(keys.pools(event), { id: 'pool', sizes: [4], order: ids, basis });
	desk.write(...formatWrite(event, rounds, LOCAL_RULES));
	const pool = pools(desk.read(), event)!.pools[0]!;
	desk.write(...put('where', event, pool.place, { piste: '7', referee: 'J Smith' }));
	const machine = () => onPiste(desk.read(), [{ id: event, weapon: 'foil' }], '7')[0]!;
	const submit = (input: MachineCard[]) => {
		for (const write of machine().record([5, 2], 'right', undefined, { cards: input }))
			desk.write(...write);
	};
	return { event, desk, machine, submit };
}

function side(id: string): EndingSide {
	return {
		id,
		score: 2,
		status: 'U',
		yellow: false,
		red: 0,
		black: false,
		reserve: false,
		pCard: null
	};
}

test('the frozen pool policy rejects apparatus P-cards even when the event policy changes', () => {
	const bout = poolMachine().machine();
	assert.equal(bout.poolPCards, false);
	const input = {
		right: { ...side(bout.right.id), pCard: 'p-black' as const },
		left: side(bout.left.id),
		priority: null
	};
	assert.equal(validateEnding(input, bout), null);
	assert.equal(validateEnding(input, { ...bout, poolPCards: undefined })?.winner, 'left');
	assert.equal(
		validateEnding({ ...input, right: { ...input.right, score: 5, pCard: 'p-red' } }, bout),
		null
	);
	assert.equal(
		validateEnding({ ...input, right: { ...input.right, score: 5, pCard: null } }, bout)?.winner,
		'right'
	);
});

test('machine replay leaves decisions intact and rejects a restored penalty even after card indices move', () => {
	const { event, desk, machine, submit } = poolMachine();
	const bout = machine();
	const red = { fencer: bout.left.id, colour: 'red' as const };
	submit([red, red]);
	const [first, second] = cards(desk.read(), event);
	assert.ok(first && second);
	for (const card of [first, second]) {
		desk.write(
			...put('card', event, card.id, {
				...red,
				at: card.at,
				by: card.by,
				boutId: card.boutId,
				offence: '2',
				appeal: card === first ? 'overturned' : 'upheld'
			})
		);
	}
	const before = cards(desk.read(), event);
	assert.deepEqual(machine().cards, [red]);
	const right = { ...side(bout.right.id), score: 5 };
	const left = { ...side(bout.left.id), red: 2 };
	assert.equal(validateEnding({ right, left, priority: null }, machine()), null);
	assert.equal(
		validateEnding({ right, left: { ...left, red: 1 }, priority: null }, machine())?.winner,
		'right'
	);
	submit([red, red]);
	assert.deepEqual(cards(desk.read(), event), before);
	submit([{ fencer: bout.right.id, colour: 'yellow' }, red]);
	assert.deepEqual(
		cards(desk.read(), event).filter((card) => card.colour === 'red'),
		before
	);
	assert.equal(machine().cards?.length, 2);
});
