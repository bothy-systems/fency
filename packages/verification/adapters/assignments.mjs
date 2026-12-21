import { model } from './model.mjs';
import { fixture } from './session.mjs';
import { setup } from './relay.mjs';
import { Log } from '@fency/rules/log';
import { keys, standings } from '@fency/rules/competition';
import { onPiste } from '@fency/piste/bout';
import { Opp2Session, softwareMatch } from '@fency/openpiste/level2';
import { playRepechage } from '@fency/rules/repechage';
import { canReturn, legFencers, FIE_RELAY_SPEC, RELAY_ORDER } from '@fency/rules/team';
import {
	createBackupArchive,
	parseAndVerifyBackupArchive,
	planRollbackEntries
} from '@fency/rules/backup';
const transfer = [],
	periods = [],
	rep = [],
	subs = [],
	backup = [],
	tie = [],
	orientation = [];
for (const echo of [false, true])
	for (const exchange of [false, true])
		for (const priority of ['R', 'L'])
			for (const [r, l] of [
				[14, 14],
				[15, 13],
				[12, 15]
			]) {
				const f = fixture();
				f.connect(1);
				f.control(2, 'NEXT');
				if (exchange) f.pair(3, 'Bob', 'Alice');
				f.score(4, r, l, r === l ? priority : 'N');
				f.send('state', 5, { state: 'H' });
				const end = f.control(6, 'END');
				f.send('state', 7, { state: 'W' });
				const prev = f.control(8, 'PREV');
				if (echo) f.pair(9, prev.right, prev.right === 'Alice' ? 'Bob' : 'Alice');
				const { right, left, priority: draw } = prev.seed;
				f.send('score', 10, { right, left, priority: draw });
				f.send('state', 11, { state: 'H' });
				const after = f.control(12, 'END');
				const key = [echo, exchange, priority, r, l].join('_');
				const row = {
					key,
					echo,
					exchange,
					r,
					l,
					priority,
					seed: prev.seed,
					first: end.champion,
					after: after.champion,
					reply: after.controls,
					out: [+(after.controls[0] === 'ACK'), +(end.champion === after.champion)]
				};
				if (r === l) tie.push(row);
				else orientation.push(row);
			}
model('prioritySeed', tie, (x) => x[0] === 1 && x[1] === 1, 'tiedResultSurvivesPrev');
model('sideSeed', orientation, (x) => x[0] === 1 && x[1] === 1, 'winnerSurvivesPrev');
for (const hits of [20, 30, 40, 45]) {
	const bout = setup(1, hits)[0];
	const m = JSON.parse(softwareMatch('1', bout, 1, 1).payload);
	periods.push({ hits, m, out: [m.periods ?? 9, bout.team.totalLegs] });
}
model('periods', periods, (x) => x[0] === x[1], 'machinePeriodCountAgreesWithDraw');
for (const move of [false, true])
	for (const late of [false, true])
		for (const swapped of [false, true]) {
			const desk = new Log('desk'),
				event = 'final',
				events = [{ id: event, weapon: 'epee' }];
			for (const [id, rank] of [
				['Alice', 1],
				['Bob', 2]
			]) {
				desk.write(keys.fencer(event, id), { given: id, family: 'Test', nation: 'GBR', rank });
				desk.write(keys.present(event, id), true);
			}
			desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: false }]);
			desk.write(keys.tableau(event, 1), {
				id: 't1',
				pools: '',
				seeds: ['Alice', 'Bob'],
				third: false
			});
			const assign = (piste) =>
				desk.write(keys.where(event, 'de/t1/2/1'), { piste, referee: 'Ref' });
			assign('1');
			const history = [];
			let seq = 0,
				nextSlot = 0;
			const session = new Opp2Session({ makeSlotId: () => String(++nextSlot) });
			function send(piste, type, body) {
				const ts = 1715540000000 + ++seq;
				const bouts = onPiste(desk.read(), events, piste);
				const out = session.onMessage(
					'openpiste/' + piste + '/apparatus/' + type,
					JSON.stringify({ protocol: 'OPP2', version: '1.0', ts, seq, ...body }),
					bouts,
					ts
				);
				for (const [k, v] of out.record) desk.write(k, v);
				const messages = out.publish.map((m) => JSON.parse(m.payload));
				const reply = messages.find((m) => m.command)?.command;
				const slot = messages.find((m) => m.slot_id)?.slot_id;
				history.push({ piste, type, body, bouts: bouts.length, writes: out.record, reply, slot });
				return { reply, slot, writes: out.record.length };
			}
			const load = (p) => {
				send(p, 'connection', { online: true });
				return send(p, 'control', { command: 'NEXT' });
			};
			const score = (p, r, l) =>
				send(p, 'score', {
					right: { score: r, status: 'U' },
					left: { score: l, status: 'U' },
					priority: 'N'
				});
			const end = (p) => send(p, 'control', { command: 'END' });
			const first = load('1');
			if (swapped)
				send('1', 'fencers', {
					right: { fencer: { id: 'Bob', name: 'Bob' } },
					left: { fencer: { id: 'Alice', name: 'Alice' } }
				});
			score('1', swapped ? 11 : 15, swapped ? 15 : 11);
			if (move) assign('2');
			let second;
			if (move) {
				second = load('2');
				if (late) {
					score('2', 11, 15);
					end('2');
				}
			}
			const old = end('1');
			transfer.push({
				move,
				late,
				swapped,
				history,
				winner: standings(desk.read(), event)?.places[0]?.fencer.id,
				out: [+move, old.writes, +(old.reply === 'ACK'), +(first.slot === second?.slot)]
			});
		}
model('transfer', transfer, (x) => x[0] === 0 || (x[1] === 0 && x[2] === 0), 'oldPisteCannotWrite');
model('slot', transfer, (x) => x[0] === 0 || x[3] === 1, 'slotIdSurvivesMove');
for (const from of [16, 32, 64])
	for (const n of [9, 10, 12, 15, 16, 17, 24, 31, 32, 33, 48, 63, 64])
		for (const stop of [1, 32])
			for (const pick of [0, 1]) {
				if (stop > 1 && (from <= stop || n <= stop)) continue;
				const seeds = Array.from({ length: n }, (_, i) => String(i + 1)),
					results = {};
				let t;
				for (let k = 0; k < 24; k++) {
					t = playRepechage(seeds, results, from, stop);
					let changed = false;
					for (const b of [
						...t.mainTables.flat(),
						...t.repechageTables.flatMap((z) => z.bouts),
						...t.finalTables.flat()
					]) {
						if (!b.winner && b.fencers.every(Boolean)) {
							results[b.key] = b.fencers[pick];
							changed = true;
						}
					}
					if (!changed) break;
				}
				const complete = new Set([...t.placed.keys(), ...t.advancing]);
				rep.push({
					from,
					n,
					stop,
					pick,
					out: [
						+t.finished,
						complete.size,
						n,
						stop === 1 ? t.placed.size : t.advancing.length,
						stop === 1 ? n : stop
					]
				});
			}
model(
	'repechage',
	rep,
	(x) => x[0] === 1 && x[1] === x[2] && x[3] === x[4],
	'allEntrantsAccountedFor'
);
for (const side of [0, 1])
	for (const slots123 of [0, 1])
		for (const replacedIndex of [0, 1, 2])
			for (let fromLeg = 1; fromLeg <= 9; fromLeg++)
				for (const reason of ['medical', 'tactical']) {
					const spec = { ...FIE_RELAY_SPEC, tacticalReturn: true };
					const sub = { side, replacedIndex, fromLeg, reason };
					const turns = RELAY_ORDER.flatMap((row, i) =>
						row[+(side !== slots123)] % 3 === (replacedIndex + 1) % 3 ? [i + 1] : []
					);
					const possible = turns[0] < fromLeg && fromLeg <= turns[1] && reason === 'tactical';
					const returns = turns.filter((n) => canReturn(sub, slots123, n, spec));
					const meta = { slots123, ['sub' + side]: { ...sub, returnLeg: returns[0] } };
					const lineup = { starters: ['1', '2', '3'], reserve: 'R' };
					const actual = turns.map(
						(n) => legFencers(meta, [lineup, lineup], n, spec).members[side]
					);
					const expected = turns.map((n) =>
						n >= fromLeg && !(possible && n === turns[2]) ? 'R' : String(replacedIndex + 1)
					);
					subs.push({
						sub,
						turns,
						returns,
						actual,
						expected,
						out: [returns.length, +possible, +(String(actual) === String(expected))]
					});
				}
model(
	'reserves',
	subs,
	(x) => x[0] === x[1] && x[2] === 1,
	'onlyTacticalStarterCanReturnForFinalTurn'
);
for (const value of [null, false, 0, 'é', { score: [4, 5] }, ['A', 'B']])
	for (const change of [null, 1, 'x'])
		for (const reverse of [false, true]) {
			const l = new Log('a');
			l.write('score', value);
			const snap = createBackupArchive({
				competitionId: 'c',
				entries: l.entries,
				meta: { competition: {}, events: [] }
			});
			const target = parseAndVerifyBackupArchive(JSON.stringify(snap));
			l.write('score', change);
			const plan = planRollbackEntries(l.entries, target.entries, 'b');
			const all = [...l.entries, ...plan];
			const recovered = new Log('dest', reverse ? all.toReversed() : all).read().get('score');
			backup.push({
				value,
				change,
				reverse,
				out: [recovered.length, +(JSON.stringify(recovered[0].value) === JSON.stringify(value))]
			});
		}
model('backup', backup, (x) => x[0] === 1 && x[1] === 1, 'restoreConverges');

model(
	'handoff',
	transfer,
	([moved, writes, ack]) => (moved ? !writes && !ack : writes === 1 && ack === 1),
	'confirmedWinnerProtected'
);
