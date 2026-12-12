import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys, pools, seedTableau, tableau, tableauBouts } from '@fency/rules/competition';
import { answer, display, ending, onPiste } from './piste.ts';
import { hello, parse, text, type Message } from './protocol.ts';
import { Log } from '@fency/rules/log';

const event = 'e1234567-0000';
const events = [{ id: event, weapon: 'sabre' }];

/** Three fencers in one pool on piste 3, the first two of them in a tableau of two there too. */
function competition() {
	const desk = new Log('desk');
	const people = {
		a1: ['Ada', 'Okafor', 'GBR'],
		b2: ['Bo', 'Berg', 'SWE'],
		c3: ['Cy', 'Harris', '']
	};
	for (const [id, [given, family, nation]] of Object.entries(people)) {
		desk.write(keys.fencer(event, id), { given, family, nation, club: '', rank: null });
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.pools(event), { id: 'd1', sizes: [3], order: Object.keys(people) });
	desk.write(keys.where(event, 'pool/d1/1'), { piste: '3', referee: 'Rae Ng' });
	return desk;
}

// What a machine sends: an INFO for the bout it shows, the fencers right then left.
const info = (state: string, right: string[], left: string[], general: Partial<Message> = {}) =>
	text({
		protocol: 'EFP1.1',
		command: 'INFO',
		piste: '3',
		state,
		...general,
		right: { id: right[0], score: right[1], status: right[2] ?? 'U' },
		left: { id: left[0], score: left[1], status: left[2] ?? 'U' }
	});

test('a message reads as the spec writes it, and writes back the same', () => {
	const sent =
		'|EFP1.1|INFO|17|efj-eq|1|A32|12|2|10:30|3:00|I|S||W|132|J.Smith|GBR|%|28|P.Martin|FRA|8|V|0|1|1|0|0|N|%|32|B. Panini|ITA|6|D|0|1|0|0|0|N|%|';
	const read = parse(sent)!;
	assert.equal(read.command, 'INFO');
	assert.equal(read.poultab, 'A32');
	assert.equal(read.state, 'W');
	assert.equal(read.refName, 'J.Smith');
	assert.deepEqual([read.right.name, read.right.score, read.right.status], ['P.Martin', '8', 'V']);
	assert.deepEqual([read.left.name, read.left.score, read.left.red], ['B. Panini', '6', '1']);
	assert.deepEqual(parse(text(read)), read);
	// Short forms: a NEXT with only its first fields, and an INFO from a machine never sent a bout.
	assert.equal(parse('|EFP1|NEXT|17|fm-eq|%|')?.piste, '17');
	assert.equal(parse('|EFP1.1|INFO||||||||||||W||%|')?.state, 'W');
	assert.equal(parse('hello'), null);
	assert.equal(hello('3'), '|EFP1|HELLO|3||%|');
	assert.equal(
		text({ protocol: 'EFP1.1', command: 'HELLO', piste: '17', compe: 'fm-eq' }),
		'|EFP1.1|HELLO|17|fm-eq|%|'
	);
	// Nothing in a name breaks the message, and nothing is longer than its field.
	assert.equal(
		parse(
			text({ protocol: 'EFP1', command: 'DISP', piste: '1', right: { name: 'A|B%C'.repeat(9) } })
		)?.right.name,
		'A B C'.repeat(4)
	);
});

test('a piste has its pools’ bouts in order, then its tableau bouts with both fencers', () => {
	const desk = competition();
	const bouts = onPiste(desk.read(), events, '3');
	assert.equal(bouts.length, 3);
	assert.deepEqual(
		bouts.map((bout) => [bout.compe, bout.phase, bout.poultab, bout.match, bout.weapon]),
		[
			['e1234567', '1', '1', '1', 'S'],
			['e1234567', '1', '1', '2', 'S'],
			['e1234567', '1', '1', '3', 'S']
		]
	);
	assert.deepEqual(onPiste(desk.read(), events, '4'), []);
	// Piste names are matched as an organiser might type them.
	desk.write(keys.where(event, 'pool/d1/1'), { piste: ' Red ', referee: '' });
	assert.equal(onPiste(desk.read(), events, 'red').length, 3);
});

test('a machine is sent the next bout, ends it, and is sent the one after', () => {
	const desk = competition();
	const bouts = () => onPiste(desk.read(), events, '3');
	const first = bouts()[0]!;
	const [right, left] = [first.right.id, first.left.id];

	// Waiting with no bout: it's sent the first.
	let said = answer(bouts(), parse(info('W', ['', '0'], ['', '0']))!, null);
	assert.equal(said.shown, 'e1234567/1/1/1');
	const shown = parse(said.send[0]!)!;
	assert.equal(shown.command, 'DISP');
	assert.equal(shown.protocol, 'EFP1.1');
	assert.equal(shown.refName, 'Rae Ng');
	assert.deepEqual(
		[shown.right.id, shown.right.name, shown.right.nation],
		[right, `${first.right.given[0]}. ${first.right.family.toUpperCase()}`, first.right.nation]
	);
	// Waiting with that bout: nothing more to send.
	const where = { compe: 'e1234567', phase: '1', poultab: '1', match: '1' };
	said = answer(bouts(), parse(info('W', [right, '0'], [left, '0'], where))!, said.shown);
	assert.deepEqual(said.send, []);

	// The referee swapped them on the piste, and ends it 5-3 to the one on the right, who is the
	// sheet's left.
	said = answer(bouts(), parse(info('E', [left, '5', 'V'], [right, '3', 'D'], where))!, said.shown);
	assert.equal(parse(said.send[0]!)!.command, 'ACK');
	desk.write(...said.record[0]!);
	assert.deepEqual([bouts()[0]!.hits, bouts()[0]!.winner], [[3, 5], 'left']);
	assert.equal(pools(desk.read(), event)!.fenced, 1);

	// Waiting with the finished bout: the next goes up.
	said = answer(bouts(), parse(info('W', [left, '5', 'V'], [right, '3', 'D'], where))!, said.shown);
	assert.equal(said.shown, 'e1234567/1/1/2');
	// PREV puts the finished one back up to correct, and it stays up while the machine waits.
	said = answer(bouts(), parse('|EFP1.1|PREV|3|%|')!, said.shown);
	assert.equal(said.shown, 'e1234567/1/1/1');
	assert.deepEqual(
		[parse(said.send[0]!)!.right.score, parse(said.send[0]!)!.left.status],
		['3', 'V']
	);
	assert.deepEqual(
		answer(bouts(), parse(info('W', [left, '5'], [right, '3'], where))!, said.shown).send,
		[]
	);
	said = answer(bouts(), parse('|EFP1.1|NEXT|3|%|')!, said.shown);
	assert.equal(said.shown, 'e1234567/1/1/2');
});

test('an end that can’t be one is refused', () => {
	const desk = competition();
	const bout = onPiste(desk.read(), events, '3')[0]!;
	const [right, left] = [bout.right.id, bout.left.id];
	const where = { compe: 'e1234567', phase: '1', poultab: '1', match: '1' };
	const end = (r: string[], l: string[], general: Partial<Message> = {}) =>
		ending(parse(info('E', r, l, { ...where, ...general }))!, bout);
	assert.equal(end([right, '4'], [left, '4']), null);
	assert.equal(end([right, '5', 'V'], [left, '5', 'V']), null);
	assert.equal(end([right, '5', 'V'], [left, '5', 'D']), null);
	assert.equal(end([right, '5'], [left, '5'], { priority: 'R' }), null);
	assert.equal(end([right, '6', 'V'], [left, '3', 'D']), null);
	assert.deepEqual(end([right, '4'], [left, '4'], { priority: 'L' }), {
		hits: [4, 4],
		winner: 'left'
	});
	assert.deepEqual(end([right, '4', 'V'], [left, '4', 'D']), {
		hits: [4, 4],
		winner: 'right'
	});
	assert.equal(end(['zz', '5'], [left, '3']), null);
	// Abandonment: the other wins, and in a pool the one who withdrew is out of it.
	const quit = end([right, '1', 'A'], [left, '2']);
	assert.deepEqual(quit, { hits: [1, 2], winner: 'left', out: 'withdrew' });
	assert.deepEqual(bout.record(quit!.hits, quit!.winner, quit!.out), [
		[keys.out(event, 'd1', right), 'withdrew']
	]);
	// A bout the piste doesn't have is refused.
	const said = answer(
		[bout],
		parse(info('E', [right, '5'], [left, '3'], { ...where, match: '9' }))!,
		null
	);
	assert.equal(parse(said.send[0]!)!.command, 'NAK');
	assert.deepEqual(said.record, []);
});

test('a tableau bout goes to its piste, top on the right, and its end is its score', () => {
	const desk = competition();
	for (const [a, b] of [
		['a1', 'b2'],
		['a1', 'c3'],
		['b2', 'c3']
	] as const)
		desk.write(keys.bout(event, 'd1', a, b), { hits: [5, 1], winner: 0 });
	const drawn = pools(desk.read(), event)!;
	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds: seedTableau(drawn.ranking, 2) });
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '3', referee: '' });
	const bout = onPiste(desk.read(), events, '3').at(-1)!;
	assert.deepEqual([bout.phase, bout.poultab, bout.match], ['2', 'A2', '1']);
	assert.equal(
		parse(display('3', 'EFP1', bout))!.right.id,
		tableau(desk.read(), event)!.tables[0]!.bouts[0]!.top!.fencer.id
	);
	desk.write(...bout.record([15, 12], 'right')[0]!);
	assert.equal(tableau(desk.read(), event)!.finished, true);
});

test('a machine finishes the pool it is on before another event’s, on a shared piste', () => {
	const desk = competition();
	// A second event, its pool put on piste 3 too.
	const other = 'f7654321-0000';
	for (const [id, given] of [
		['x1', 'Xa'],
		['y2', 'Yo'],
		['z3', 'Zed']
	] as const) {
		desk.write(keys.fencer(other, id), { given, family: 'Q', nation: '', club: '', rank: null });
		desk.write(keys.present(other, id), true);
	}
	desk.write(keys.pools(other), { id: 'd2', sizes: [3], order: ['x1', 'y2', 'z3'] });
	desk.write(keys.where(other, 'pool/d2/1'), { piste: '3', referee: '' });
	const both = [...events, { id: other, weapon: 'epee' }];
	const bouts = onPiste(desk.read(), both, '3');
	// Waiting on the second event's first bout, fenced: it's sent that pool's next, not the first's.
	const second = bouts.find((bout) => bout.compe === 'f7654321');
	assert.ok(second);
	const done = bouts.map((bout) =>
		bout === second ? { ...bout, winner: 'right' as const } : bout
	);
	const where = {
		compe: second.compe,
		phase: second.phase,
		poultab: second.poultab,
		match: second.match
	};
	const said = answer(done, parse(info('W', ['', '5', 'V'], ['', '3', 'D'], where))!, null);
	assert.equal(said.shown, `${second.compe}/1/1/2`);
});

test('a two-piste wheelchair pool sends each piste only its own bouts, keeping sides consistent', () => {
	const desk = new Log('desk');
	const ids = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
	for (const id of ids) {
		desk.write(keys.fencer(event, id), {
			given: id,
			family: 'Para',
			nation: 'GBR',
			club: '',
			rank: null
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.pools(event), { id: 'd1', sizes: [6], order: ids, wheelchair: true });
	desk.write(keys.where(event, 'pool/d1/1'), { piste: '5', referee: 'Ref A' });
	desk.write(keys.where(event, 'pool/d1/1/2'), { piste: '6', referee: 'Ref B' });

	const p1 = onPiste(desk.read(), events, '5');
	const p2 = onPiste(desk.read(), events, '6');
	assert.equal(p1.length, 8);
	assert.equal(p2.length, 7);
	assert.equal(p1[0]!.referee, 'Ref A');
	assert.equal(p2[0]!.referee, 'Ref B');
	assert.deepEqual(
		p1.slice(0, 3).map((b) => `${b.right.id}-${b.left.id}`),
		['f1-f2', 'f5-f2', 'f5-f1']
	);
	assert.deepEqual(
		p2.slice(0, 3).map((b) => `${b.right.id}-${b.left.id}`),
		['f3-f4', 'f3-f6', 'f4-f6']
	);
	// Match numbers stay unique across both pistes of the same pool.
	const matchIds = new Set([...p1, ...p2].map((b) => b.match));
	assert.equal(matchIds.size, 15);
});

test('repêchage and placement bouts route to Cyrano machines with compact poultab codes', () => {
	const desk = new Log('desk');
	const ids = Array.from({ length: 16 }, (_, i) => `f${i + 1}`);
	for (const [i, id] of ids.entries()) {
		desk.write(keys.fencer(event, id), {
			given: `F${i + 1}`,
			family: 'Rep',
			nation: 'GBR',
			club: '',
			rank: i + 1
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(keys.rounds(event), [
		{ kind: 'de', hits: 15, third: true, placement: 8, repechage: 16 }
	]);
	desk.write(keys.tableau(event), {
		id: 't1',
		pools: '',
		seeds: ids,
		third: true,
		placement: 8,
		repechage: 16
	});
	// Fence T16 so R1 is populated and assign R1 bout 1 to piste 9.
	for (let i = 1; i <= 8; i++) {
		const tab = onPiste(desk.read(), events, '9');
		assert.equal(tab.length, 0);
	}
	// Seed T16 results directly via log.
	const t16Pairs: [string, string][] = [
		['f1', 'f16'],
		['f9', 'f8'],
		['f5', 'f12'],
		['f13', 'f4'],
		['f3', 'f14'],
		['f11', 'f6'],
		['f7', 'f10'],
		['f15', 'f2']
	];
	t16Pairs.forEach(([a, b], idx) => {
		desk.write(keys.de(event, 't1', `16/${idx + 1}`), {
			fencers: [a, b],
			hits: [15, 10],
			winner: 0
		});
	});
	desk.write(keys.where(event, 'de/t1/r/1/1'), { piste: '9', referee: 'Ref R' });
	const repBouts = onPiste(desk.read(), events, '9');
	assert.equal(repBouts.length, 1);
	assert.equal(repBouts[0]!.poultab, 'R1');
	assert.equal(repBouts[0]!.match, '1');
	assert.ok(repBouts[0]!.poultab.length <= 8);
});

test('team relay Cyrano E mode: 9 legs with pre-filled cumulative score, tied leg, R11 reserve swap, and priority overtime', () => {
	const desk = new Log('desk');
	const ev = 't9999999-0000';
	const teamEvents = [
		{ id: ev, weapon: 'epee', participants: 'team' as const, format: 'relay' as const }
	];

	desk.write(`event/${ev}/rounds`, [{ kind: 'de', hits: 45, third: true, placement: 4 }]);
	desk.write(`event/${ev}/team/tA`, { name: 'Cambridge 1', club: 'CUFC', nation: 'GBR', rank: 1 });
	desk.write(`event/${ev}/team/tB`, { name: 'Oxford 1', club: 'OUFC', nation: 'GBR', rank: 2 });
	desk.write(keys.present(ev, 'tA'), true);
	desk.write(keys.present(ev, 'tB'), true);

	for (const [id, given, family] of [
		['a1', 'Alice', 'Smith'],
		['a2', 'Beth', 'Jones'],
		['a3', 'Cara', 'Wells'],
		['a4', 'Dana', 'Reserve']
	] as const) {
		desk.write(`event/${ev}/member/tA/${id}`, {
			given,
			family,
			nation: 'GBR',
			club: 'CUFC',
			rank: null
		});
	}
	for (const [id, given, family] of [
		['b1', 'Eva', 'Brown'],
		['b2', 'Fay', 'Clark'],
		['b3', 'Gina', 'North'],
		['b4', 'Hana', 'Sub']
	] as const) {
		desk.write(`event/${ev}/member/tB/${id}`, {
			given,
			family,
			nation: 'GBR',
			club: 'OUFC',
			rank: null
		});
	}

	desk.write(keys.tableau(ev, 1), { id: 't1', pools: '', seeds: ['tA', 'tB'], third: false });
	desk.write(keys.where(ev, 'de/t1/2/1'), { piste: '1', referee: 'Ref Team' });
	desk.write(`event/${ev}/lineup/t1/2/1/0`, {
		starters: ['a1', 'a2', 'a3'],
		reserve: 'a4',
		locked: true
	});
	desk.write(`event/${ev}/lineup/t1/2/1/1`, {
		starters: ['b1', 'b2', 'b3'],
		reserve: 'b4',
		locked: true
	});

	const bouts = () => onPiste(desk.read(), teamEvents, '1');
	let shown: string | null = null;

	// Machine waiting: gets leg 1 (3 vs 6 -> a3 vs b3), type E, round 1, starting 0-0.
	let said = answer(
		bouts(),
		parse(text({ protocol: 'EFP1.1', command: 'INFO', piste: '1', state: 'W' }))!,
		shown
	);
	shown = said.shown;
	assert.equal(shown, 't9999999/1/A2/1/1');
	const leg1Disp = parse(said.send[0]!)!;
	assert.equal(leg1Disp.type, 'E');
	assert.equal(leg1Disp.round, '1');
	assert.equal(leg1Disp.right.id, 'a3');
	assert.equal(leg1Disp.left.id, 'b3');
	assert.equal(leg1Disp.right.score, '0');
	assert.equal(leg1Disp.left.score, '0');

	// Complete legs 1..8 (including tied 15-15 on leg 3 and mid-leg R11='R' reserve swap on leg 5).
	const legScores: [number, number][] = [
		[5, 3], // leg 1 (a3 vs b3)
		[10, 8], // leg 2 (a1 vs b2)
		[15, 15], // leg 3 (a2 vs b1) - tied epee leg!
		[19, 20], // leg 4 (a1 vs b3)
		[25, 23], // leg 5 (a3 -> swapped to a4 via R11='R' vs b1)
		[30, 29], // leg 6 (a2 vs b2)
		[35, 34], // leg 7 (a1 vs b1)
		[40, 40] // leg 8 (a2 vs b3)
	];

	for (let i = 0; i < legScores.length; i++) {
		const leg = i + 1;
		const current = bouts().at(-1)!;
		assert.equal(current.round, String(leg));
		const where = {
			compe: current.compe,
			phase: current.phase,
			poultab: current.poultab,
			match: current.match,
			round: current.round,
			type: 'E'
		};

		// On leg 5, simulate referee pressing Reserve on the scoring box mid-leg (R11 === 'R')!
		if (leg === 5) {
			assert.equal(current.right.id, 'a3');
			const swapReply = answer(
				bouts(),
				parse(
					text({
						protocol: 'EFP1.1',
						command: 'INFO',
						piste: '1',
						state: 'H',
						...where,
						right: { id: 'a3', score: '19', reserve: 'R' },
						left: { id: 'b1', score: '20', reserve: 'N' }
					})
				)!,
				shown
			);
			assert.ok(swapReply.record.length > 0);
			for (const write of swapReply.record) desk.write(...write);
			const swappedDisp = parse(swapReply.send[0]!)!;
			assert.equal(swappedDisp.command, 'DISP');
			assert.equal(swappedDisp.right.id, 'a4');
			assert.equal(swappedDisp.right.name, 'D. RESERVE');
			// Verify subsequent reads also resolve a4 for slot 3!
			assert.equal(bouts().at(-1)!.right.id, 'a4');
		}

		// Reject a score that decreases below prior cumulative total (Invariant I1).
		if (leg === 2) {
			const bad = answer(
				bouts(),
				parse(
					text({
						protocol: 'EFP1.1',
						command: 'INFO',
						piste: '1',
						state: 'E',
						...where,
						right: { id: current.right.id, score: '4', status: 'U' },
						left: { id: current.left.id, score: '8', status: 'U' }
					})
				)!,
				shown
			);
			assert.equal(parse(bad.send[0]!)!.command, 'NAK');
		}

		const active = bouts().at(-1)!;
		const [rScore, lScore] = legScores[i]!;
		const endReply = answer(
			bouts(),
			parse(
				text({
					protocol: 'EFP1.1',
					command: 'INFO',
					piste: '1',
					state: 'E',
					...where,
					right: { id: active.right.id, score: String(rScore), status: 'U' },
					left: { id: active.left.id, score: String(lScore), status: 'U' }
				})
			)!,
			shown
		);
		assert.equal(parse(endReply.send[0]!)!.command, 'ACK');
		for (const write of endReply.record) desk.write(...write);
		shown = endReply.shown;

		// Machine returns to W -> immediately receives next leg with pre-filled cumulative score!
		const waitReply = answer(
			bouts(),
			parse(
				text({
					protocol: 'EFP1.1',
					command: 'INFO',
					piste: '1',
					state: 'W',
					...where,
					right: { id: active.right.id, score: String(rScore), status: 'U' },
					left: { id: active.left.id, score: String(lScore), status: 'U' }
				})
			)!,
			shown
		);
		shown = waitReply.shown;
		const nextDisp = parse(waitReply.send[0]!)!;
		assert.equal(nextDisp.command, 'DISP');
		assert.equal(nextDisp.round, String(leg + 1));
		assert.equal(nextDisp.right.score, String(rScore));
		assert.equal(nextDisp.left.score, String(lScore));
		// On leg 9 (slot 3 vs 5), reserve a4 must still fence instead of replaced starter a3!
		if (leg + 1 === 9) {
			assert.equal(nextDisp.right.id, 'a4');
			assert.equal(nextDisp.left.id, 'b2');
		}
	}

	// Leg 9: reject 45-45 draw (Invariant I4), then accept 44-44 with priority to left (b2 / Oxford 1).
	const leg9 = bouts().at(-1)!;
	const leg9Where = {
		compe: leg9.compe,
		phase: leg9.phase,
		poultab: leg9.poultab,
		match: leg9.match,
		round: '9',
		type: 'E'
	};
	const draw45 = answer(
		bouts(),
		parse(
			text({
				protocol: 'EFP1.1',
				command: 'INFO',
				piste: '1',
				state: 'E',
				...leg9Where,
				priority: 'L',
				right: { id: 'a4', score: '45', status: 'U' },
				left: { id: 'b2', score: '45', status: 'U' }
			})
		)!,
		shown
	);
	assert.equal(parse(draw45.send[0]!)!.command, 'NAK');

	const priorityWin = answer(
		bouts(),
		parse(
			text({
				protocol: 'EFP1.1',
				command: 'INFO',
				piste: '1',
				state: 'E',
				...leg9Where,
				priority: 'L',
				right: { id: 'a4', score: '44', status: 'D' },
				left: { id: 'b2', score: '44', status: 'V' }
			})
		)!,
		shown
	);
	assert.equal(parse(priorityWin.send[0]!)!.command, 'ACK');
	for (const write of priorityWin.record) desk.write(...write);

	// Final leg automatically synced the DE bracket winner to Oxford 1 (left/bottom)!
	const finalTable = tableau(desk.read(), ev, 1)!;
	const finalBout = tableauBouts(finalTable)[0]!;
	assert.deepEqual(finalBout.hits, [44, 44]);
	assert.equal(finalBout.winner, 'bottom');
});

test('onPiste populates Cyrano RefId and RefNat from competition referee metadata', () => {
	const desk = new Log('dt');
	const ev = 'fie-ref-ev';
	desk.write(keys.rounds(ev), [{ kind: 'pools', hits: 5 }]);
	desk.write(keys.fencer(ev, 'f1'), { given: 'Ada', family: 'Alpha', nation: 'FRA' });
	desk.write(keys.fencer(ev, 'f2'), { given: 'Bo', family: 'Beta', nation: 'ITA' });
	desk.write(keys.fencer(ev, 'f3'), { given: 'Cy', family: 'Gamma', nation: 'GBR' });
	desk.write(keys.present(ev, 'f1'), true);
	desk.write(keys.present(ev, 'f2'), true);
	desk.write(keys.present(ev, 'f3'), true);
	desk.write(keys.pools(ev, 1), {
		id: 'draw-1',
		sizes: [3],
		order: ['f1', 'f2', 'f3'],
		made: { pools: [['f1', 'f2', 'f3']], moves: [], clashes: [] }
	});
	const drawnPool = pools(desk.read(), ev, 1)!.pools[0]!;
	desk.write(keys.where(ev, drawnPool.place), {
		piste: '7',
		referee: 'Claire Moreau',
		official: 'ref-claire'
	});

	const bouts = onPiste(desk.read(), [{ id: ev, weapon: 'foil' }], '7', [
		{
			id: 'ref-claire',
			name: 'Claire Moreau',
			nation: 'sui',
			licence: 'FIE90412'
		}
	]);
	assert.equal(bouts.length, 3);
	assert.equal(bouts[0]?.refId, 'FIE90412');
	assert.equal(bouts[0]?.refNat, 'SUI');

	const said = answer(
		bouts,
		parse(text({ protocol: 'EFP1.1', command: 'INFO', piste: '7', state: 'W' }))!,
		null
	);
	const disp = parse(said.send[0]!)!;
	assert.equal(disp.command, 'DISP');
	assert.equal(disp.refId, 'FIE90412');
	assert.equal(disp.refName, 'Claire Moreau');
	assert.equal(disp.refNat, 'SUI');
});

test('a machine that names the competition as HELLO did still has its bout known', () => {
	const desk = competition();
	const bouts = () => onPiste(desk.read(), events, '3');
	const first = bouts()[0]!;
	const [right, left] = [first.right.id, first.left.id];
	// What it shows, with no competition (HELLO gave none) and a round the pool bout hasn't.
	const where = { compe: '', phase: '1', poultab: '1', match: '1', round: '1' };

	let said = answer(bouts(), parse(info('W', ['', '0'], ['', '0']))!, null);
	assert.equal(said.shown, 'e1234567/1/1/1');
	// Waiting with that bout: nothing more to send, where it was once sent it again without end.
	said = answer(bouts(), parse(info('W', [right, '0'], [left, '0'], where))!, said.shown);
	assert.deepEqual(said.send, []);
	// It ends with no victory marked: the score tells it.
	said = answer(bouts(), parse(info('E', [right, '5'], [left, '2'], where))!, said.shown);
	assert.equal(parse(said.send[0]!)!.command, 'ACK');
	desk.write(...said.record[0]!);
	assert.deepEqual([bouts()[0]!.hits, bouts()[0]!.winner], [[5, 2], 'right']);
	// And on to the next.
	said = answer(bouts(), parse(info('W', [right, '5', 'V'], [left, '2', 'D'], where))!, said.shown);
	assert.equal(said.shown, 'e1234567/1/1/2');
	// The laptop restarted mid-bout and knows of none sent: the piste's one such bout is still it.
	const second = bouts()[1]!;
	said = answer(
		bouts(),
		parse(info('E', [second.right.id, '5'], [second.left.id, '4'], { ...where, match: '2' }))!,
		null
	);
	assert.equal(parse(said.send[0]!)!.command, 'ACK');
	// A new bout is sent nil-nil with no cards, for a machine that would keep the last bout's.
	const sent = parse(answer(bouts(), parse('|EFP1.1|NEXT|3|%|')!, null).send[0]!)!;
	assert.deepEqual(
		[sent.right.score, sent.right.yellow, sent.right.red, sent.left.score],
		['0', '0', '0', '0']
	);
});

test('a bout put back up is sent the cards it ended with, and the next bout none', () => {
	const desk = competition();
	const first = onPiste(desk.read(), events, '3')[0]!;
	const cards = [
		{ fencer: first.right.id, colour: 'yellow' as const },
		{ fencer: first.left.id, colour: 'red' as const }
	];
	for (const write of first.record([5, 3], 'right', undefined, { cards })) desk.write(...write);

	const [again, next] = onPiste(desk.read(), events, '3');
	const shown = parse(display('3', 'EFP1', again!))!;
	assert.deepEqual(
		[shown.right.yellow, shown.right.red, shown.left.yellow, shown.left.red],
		['1', '0', '0', '1']
	);
	const after = parse(display('3', 'EFP1', next!))!;
	// Nothing a new bout needs is left empty, which a machine reads as "keep what you have".
	assert.deepEqual([after.round, after.right.pcard, after.left.pcard], ['1', '0', '0']);
	assert.deepEqual(
		[after.right.yellow, after.right.red, after.left.yellow, after.left.red],
		['0', '0', '0', '0']
	);
});
