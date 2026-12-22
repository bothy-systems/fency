// o.73 and o.76. Re-score each feeder after the next stage has been drawn.
import { Log } from '@fency/rules/log';
import { Opp2Session } from '@fency/openpiste/level2';
import { bracket } from '@fency/rules/tableau';
import { deskFor, bouts, events } from './desk.mjs';
import { keys, standings, pools, tableau } from '@fency/rules/competition';
import { onPiste } from '@fency/piste/bout';
import { model } from './model.mjs';
function write(desk, bout, side) {
	for (const [key, value] of bout.record(
		side === 'right' ? [bout.target, 0] : [0, bout.target],
		side
	))
		desk.write(key, value);
}
const de = [],
	pool = [];
for (const kind of ['pools', 'de'])
	for (let mask = 0; mask < 8; mask++)
		for (let index = 0; index < (kind === 'de' ? 2 : 3); index++) {
			const desk = deskFor(kind === 'de' ? ['a', 'b', 'c', 'd'] : ['a', 'b', 'c'], kind);
			const played = [];
			for (let i = 0; i < 3; i++) {
				const bout = bouts(desk).find((b) => !b.winner);
				played.push(bout);
				write(desk, bout, mask & (1 << i) ? 'right' : 'left');
			}
			const before = desk.read();
			const seeds = pools(before, 'open')?.ranking.map((row) => row.id);
			if (kind === 'pools')
				desk.write(keys.tableau('open', 1), { id: 't', pools: 'p', seeds, third: false });
			const ready =
				kind === 'de' ? standings(before, 'open').final : !tableau(desk.read(), 'open').stale;
			write(desk, played[index], mask & (1 << index) ? 'left' : 'right');
			const after = desk.read();
			if (kind === 'de') {
				const final = tableau(after, 'open').tables.at(-1).bouts[0];
				de.push({ mask, index, out: [ready, standings(after, 'open').final, final.winner] });
			} else {
				const ranking = pools(after, 'open').ranking;
				const positions = seeds.map((id) => ranking.find((row) => row.id === id).place);
				const changed = positions.some((place, i) => i > 0 && place < positions[i - 1]);
				pool.push({ mask, index, out: [ready, changed, tableau(after, 'open').stale] });
			}
		}
model(
	'deCorrection',
	de,
	([ready, final, winner]) => ready && !final && !winner,
	'oldFinalCannotStand'
);
model(
	'poolCorrection',
	pool,
	([ready, changed, stale]) => ready && changed === stale,
	'changedSeedsInvalidateDraw'
);
model(
	'seeding',
	[2, 4, 8, 16, 32, 64, 128, 256].map((n) => ({ n, out: bracket(n) })),
	(seeds) =>
		seeds[0] === 1 &&
		seeds.at(-1) === 2 &&
		seeds.every((seed, i) => seed + seeds[i ^ 1] === seeds.length + 1),
	'complementarySeeds'
);

// OPP2 §25.8. A review belongs to the revision the referee loaded.
const reviews = [];
for (const kind of ['pools', 'de'])
	for (const competing of ['none', 'before', 'after'])
		for (const reversed of [false, true]) {
			const desk = deskFor(kind === 'de' ? ['a', 'b'] : ['a', 'b', 'c'], kind);
			const session = new Opp2Session({ makeSlotId: () => 'review' });
			let seq = 0;
			function send(type, body) {
				const ts = 1715540000000 + ++seq;
				const output = session.onMessage(
					'openpiste/1/apparatus/' + type,
					JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, ts, ...body }),
					bouts(desk),
					ts
				);
				for (const [key, value] of output.record) desk.write(key, value);
				return [
					output.publish.map((m) => JSON.parse(m.payload).command).find(Boolean),
					output.record.length
				];
			}
			const target = kind === 'de' ? 15 : 5;
			function score(loser) {
				send('score', {
					right: { score: reversed ? loser : target, status: 'U' },
					left: { score: reversed ? target : loser, status: 'U' },
					priority: 'N'
				});
			}
			const control = (command) => send('control', { command });
			send('connection', { online: true });
			control('NEXT');
			score(1);
			const [first] = control('END');
			const change = () => write(desk, bouts(desk)[0], reversed ? 'right' : 'left');
			if (competing === 'before') change();
			control('PREV');
			if (competing === 'after') change();
			score(2);
			const [reply, writes] = control('END');
			const winner = bouts(desk)[0].winner;
			const stale = competing === 'after';
			reviews.push({
				kind,
				competing,
				reversed,
				out: [first, reply, writes, winner, stale, reversed]
			});
		}
model(
	'review',
	reviews,
	([first, reply, writes, winner, stale, reversed]) =>
		first === 'ACK' &&
		reply === (stale ? 'NAK' : 'ACK') &&
		writes === Number(!stale) &&
		winner === (stale !== reversed ? 'left' : 'right'),
	'revisionCheckedOnEnd'
);

// Bout.tla increments the assignment epoch even when the bout returns to its
// original piste. Hold its first END until after the second piste has loaded.
const returns = [];
for (const kind of ['de', 'pools'])
	for (const move of ['stay', 'away', 'back'])
		for (const reverse of [false, true]) {
			const desk = deskFor(kind === 'de' ? ['a', 'b'] : ['a', 'b', 'c'], kind);
			const place = kind === 'de' ? 'de/t/2/1' : pools(desk.read(), 'open').pools[0].place;
			const session = new Opp2Session({ makeSlotId: () => 'transfer' });
			let seq = 0;
			function send(piste, type, body) {
				const ts = 1715540000000 + ++seq;
				const output = session.onMessage(
					'openpiste/' + piste + '/apparatus/' + type,
					JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, ts, ...body }),
					onPiste(desk.read(), events, piste),
					ts
				);
				return {
					loaded: output.publish.some((m) => m.topic.endsWith('/software/match')),
					writes: output.record.length,
					commands: output.publish.map((m) => JSON.parse(m.payload).command).filter(Boolean)
				};
			}
			const target = kind === 'de' ? 15 : 5;
			function load(piste, right) {
				send(piste, 'connection', { online: true });
				if (!send(piste, 'control', { command: 'NEXT' }).loaded)
					throw new Error('Missing assignment on ' + piste);
				send(piste, 'score', {
					right: { score: right ? target : 1, status: 'U' },
					left: { score: right ? 1 : target, status: 'U' },
					priority: 'N'
				});
			}
			load('1', reverse);
			if (move !== 'stay') {
				desk.write(keys.where('open', place), { piste: '2', referee: 'Ref' });
				load('2', !reverse);
			}
			if (move === 'back') desk.write(keys.where('open', place), { piste: '1', referee: 'Ref' });
			const result = send('1', 'control', { command: 'END' });
			returns.push({
				kind,
				move,
				reverse,
				result,
				out: [move === 'stay', result.writes, result.commands[0]]
			});
		}
model(
	'returnTrip',
	returns,
	([current, writes, reply]) =>
		current ? writes === 1 && reply === 'ACK' : writes === 0 && reply !== 'ACK',
	'returnRequiresNewAssignment'
);

// OPP2 §§15, 25, 27. Send the identical old packet twice across a sequence
// boundary, then project the END writes back through the actual tournament log.
const results = [];
for (const kind of ['pools', 'de'])
	for (const boundary of ['none', 'wrap', 'reboot'])
		for (const resend of ['none', 'live', 'retained'])
			for (const reversed of [false, true]) {
				const desk = deskFor(kind === 'de' ? ['a', 'b'] : ['a', 'b', 'c'], kind);
				const session = new Opp2Session({ makeSlotId: () => 'retry' });
				let now = 1715540000000;
				const packet = (seq, fields) =>
					JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, ts: now, ...fields });
				function send(type, body, retained = false) {
					const output = session.onMessage(
						'openpiste/1/apparatus/' + type,
						body,
						bouts(desk),
						now,
						{ retained }
					);
					now += 2000;
					for (const [key, value] of output.record) desk.write(key, value);
					return output;
				}
				send('connection', packet(1, { online: true }));
				send('control', packet(2, { command: 'NEXT' }));
				const target = kind === 'de' ? 15 : 5;
				const score = (seq, right) =>
					packet(seq, {
						right: { score: right ? target : 2, status: 'U' },
						left: { score: right ? 2 : target, status: 'U' },
						priority: 'N'
					});
				const old = score(boundary === 'wrap' ? 4294967295 : 6, reversed);
				send('score', old);
				if (boundary === 'reboot') send('connection', packet(1, { online: true }));
				const next = boundary === 'none' ? 7 : boundary === 'wrap' ? 1 : 2;
				send('score', score(next, !reversed));
				if (resend !== 'none') send('score', old, resend === 'retained');
				const end = send('control', packet(next + 1, { command: 'END' }));
				const current = bouts(desk)[0];
				results.push({
					kind,
					boundary,
					resend,
					reversed,
					hits: current.hits,
					out: [end.record.length, current.winner, reversed ? 'left' : 'right']
				});
			}
model(
	'scoreCommit',
	results,
	([writes, actual, expected]) => writes === 1 && actual === expected,
	'endUsesCorrectedScore'
);

// An assigned DE bout must stop accepting results when a pool correction
// invalidates its draw, even when that bout's original pairing is still stored.
const dispatch = [];
for (const change of ['margin', 'winner', 'clear', 'conflict']) {
	const desk = deskFor(['a', 'b', 'c'], 'pools');
	const feeder = bouts(desk)[0];
	for (const bout of bouts(desk)) write(desk, bout, 'right');
	const seeds = pools(desk.read(), 'open').ranking.map((row) => row.id);
	desk.write(keys.tableau('open', 1), { id: 't', pools: 'p', seeds, third: false });
	desk.write(keys.where('open', 'de/t/4/2'), { piste: '1', referee: 'Ref' });
	const session = new Opp2Session({ makeSlotId: () => 'pool-to-de' });
	let seq = 0;
	const send = (type, body) =>
		session.onMessage(
			'openpiste/1/apparatus/' + type,
			JSON.stringify({ protocol: 'OPP2', version: '1.0', seq: ++seq, ...body }),
			bouts(desk),
			seq
		);
	send('control', { command: 'NEXT' });
	const loaded = session.getPiste('1')?.activeBout?.drawId;
	send('score', { right: { score: 15 }, left: { score: 10 } });
	const [key, value] = feeder.record([5, 1], 'right')[0];
	if (change === 'clear') desk.write(key, null);
	else if (change === 'winner') write(desk, feeder, 'left');
	else if (change === 'margin') desk.write(key, value);
	else {
		const peer = new Log('peer', desk.entries);
		desk.write(key, value);
		write(peer, feeder, 'left');
		desk.merge(peer.entries);
	}
	const allowed = change === 'margin';
	const available = bouts(desk);
	const end = send('control', { command: 'END' });
	dispatch.push({
		change,
		out: [
			loaded === 't',
			available.some((b) => b.drawId === 'p'),
			available.some((b) => b.drawId === 't') === allowed,
			end.record.length > 0 === allowed,
			end.publish.some((m) => JSON.parse(m.payload).command === (allowed ? 'ACK' : 'NAK'))
		]
	});
}
model('correctedDispatch', dispatch, (row) => row.every(Boolean), 'onlyCurrentDrawMayRecord');
