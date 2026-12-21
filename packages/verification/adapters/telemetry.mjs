// OPP2 §§15,16,25,27. Delivery time advances even on an exact replay.
// Confirm a real assignment before varying one topic at a time.
import { Opp2Session } from '@fency/openpiste/level2';
import { Level3LiveFeed } from '@fency/openpiste/feed';
import { deskFor, bouts } from './desk.mjs';
import { model } from './model.mjs';
const modes = ['ordered', 'duplicate', 'late', 'retained'];
const epoch = 1715540000000;
const packet = (seq, data) =>
	JSON.stringify({ ...data, protocol: 'OPP2', version: '1.0', seq, ts: epoch + seq * 100 });
const topic = (name) => 'openpiste/1/apparatus/' + name;
const side = (f) => ({ fencer: { id: f.id, name: f.name, nation: 'GBR' } });
function setup(kind) {
	const log = deskFor(['a', 'b', 'c', 'd'], kind);
	const session = new Opp2Session({ makeSlotId: () => 'test' });
	let now = epoch;
	function send(name, payload, retained = false) {
		const response = session.onMessage(topic(name), payload, bouts(log), (now += 100), {
			retained
		});
		for (const [key, value] of response.record) log.write(key, value);
		return response;
	}
	send('connection', packet(1, { online: true }));
	const loaded = send('control', packet(2, { command: 'NEXT' })).publish.find((p) =>
		p.topic.endsWith('/match')
	);
	if (!loaded) throw Error('no initial assignment');
	send('match', packet(3, JSON.parse(loaded.payload)));
	if (session.pendingBout('1', bouts(log))) throw Error('unconfirmed assignment');
	return { log, send, session, bout: bouts(log)[0] };
}
function update(send, name, mode, old, fresh) {
	const original = packet(4, old);
	if (mode !== 'late') send(name, original);
	send(name, packet(5, fresh));
	return () => {
		if (mode !== 'ordered') send(name, original, mode === 'retained');
	};
}
const sides = [],
	states = [],
	clocks = [],
	invalid = [];
for (const kind of ['pools', 'de']) {
	for (const mode of modes) {
		for (const swapped of [false, true])
			for (const right of [false, true]) {
				const { log, send, bout } = setup(kind);
				const pair = (flip) => ({
					right: side(flip ? bout.left : bout.right),
					left: side(flip ? bout.right : bout.left)
				});
				const retry = update(send, 'fencers', mode, pair(!swapped), pair(swapped));
				send(
					'score',
					packet(6, {
						right: { score: right ? bout.target : 1, status: 'U' },
						left: { score: right ? 1 : bout.target, status: 'U' },
						priority: 'N'
					})
				);
				retry();
				const end = send('control', packet(7, { command: 'END' }));
				const current = bouts(log)[0];
				const expected = right !== swapped ? 'right' : 'left';
				sides.push({
					kind,
					mode,
					swapped,
					right,
					hits: current.hits,
					out: [end.record.length, current.winner, expected]
				});
			}
		for (const state of ['F', 'H', 'P', 'W']) {
			const { send } = setup(kind);
			update(send, 'state', mode, { state: 'W' }, { state })();
			const next = send('control', packet(6, { command: 'NEXT' }));
			states.push({
				kind,
				mode,
				state,
				out: [next.publish.some((p) => p.topic.endsWith('/software/match')), state === 'W']
			});
		}
	}
	// A malformed physical score must not silently become a valid whole score.
	for (const value of [0, 1, -1, 1.5, null, '2', undefined])
		for (const right of [false, true]) {
			const { send, bout } = setup(kind);
			const winner = { score: bout.target, status: 'U' },
				other = { score: value, status: 'U' };
			send(
				'score',
				packet(4, { right: right ? winner : other, left: right ? other : winner, priority: 'N' })
			);
			const end = send('control', packet(5, { command: 'END' }));
			invalid.push({
				kind,
				value: String(value),
				right,
				out: [end.record.length, Number.isInteger(value) && value >= 0 ? 1 : 0]
			});
		}
}
for (const mode of modes)
	for (const ms of [0, 5500, 60000])
		for (const receiver of ['desk', 'feed']) {
			const desk = new Opp2Session({ makeSlotId: () => 'test' });
			const feed = new Level3LiveFeed({ url: 'ws://localhost:9001' });
			let now = epoch + 500;
			const send = (name, body, retained = false) =>
				receiver === 'desk'
					? desk.onMessage(topic(name), body, [], (now += 100), { retained })
					: feed.ingestMessage(topic(name), body, (now += 100), retained);
			send('connection', packet(1, { online: true }));
			update(
				send,
				'clock',
				mode,
				{ running: true, time_ms: ms + 500 },
				{ running: false, time_ms: ms }
			)();
			const clock = (receiver === 'desk' ? desk.getPiste('1') : feed.getPisteTelemetry('1'))?.clock;
			clocks.push({ mode, ms, receiver, out: [clock?.running, clock?.time_ms, ms] });
			feed.close();
		}
model(
	'swapCommit',
	sides,
	([writes, winner, expected]) => writes === 1 && winner === expected,
	'latestLineupDeterminesWinner'
);
model('waiting', states, ([published, allowed]) => published === allowed, 'onlyWaitingAcceptsNext');
model(
	'clockRetry',
	clocks,
	([running, actual, expected]) => running === false && actual === expected,
	'haltSurvivesRetry'
);
model('scoreDomain', invalid, ([writes, expected]) => writes === expected, 'onlyWholeScoreCommits');
