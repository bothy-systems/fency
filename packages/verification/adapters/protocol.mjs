import { model } from './model.mjs';
import { fixture } from './session.mjs';
import { setup } from './relay.mjs';
import { Opp2Session } from '@fency/openpiste/level2';
import { checkRelayLeg } from '@fency/rules/team';
import { toCloudTopic, fromCloudTopic } from '@fency/openpiste/level3';
import { encodePublish, decodePackets } from '@fency/openpiste/mqtt-ws';
const side = (score) => ({
	score,
	status: 'U',
	red_cards: 0,
	yellow_card: false,
	black_card: false
});
const restore = [],
	swap = [],
	repeat = [],
	unexpected = [];
for (const r of [0, 1, 14, 15])
	for (const l of [0, 1, 14, 15])
		for (const priority of ['R', 'L'])
			for (const exchange of [false, true]) {
				if (r === l && r === 15) continue;
				const f = fixture();
				f.connect(1);
				f.control(2, 'NEXT');
				const pair = f.pair(3, ...(exchange ? ['Bob', 'Alice'] : ['Alice', 'Bob']));
				f.score(4, r, l, priority);
				const end = f.control(5, 'END');
				if (end.controls[0] !== 'ACK') throw Error('fixture');
				const input = { r, l, priority, exchange };
				swap.push({
					input,
					before: pair.right ?? 'Alice',
					after: end.right,
					out: [+(pair.right === 'Bob'), +(end.right === 'Bob')]
				});
				const retry = f.control(6, 'END');
				repeat.push({
					input,
					out: [+(retry.controls[0] === 'ACK'), retry.writes, +(retry.champion === end.champion)]
				});
				const seed = f.control(7, 'PREV').seed;
				f.send('score', 8, seed);
				const again = f.control(9, 'END');
				restore.push({
					input,
					seed,
					reply: again.controls,
					out: [+(again.controls[0] === 'ACK'), +(again.champion === end.champion)]
				});
			}
for (const prior of ['original', 'swapped'])
	for (const next of ['same', 'opposite', 'other']) {
		const f = fixture();
		f.connect(1);
		f.control(2, 'NEXT');
		const ids = prior === 'original' ? ['Alice', 'Bob'] : ['Bob', 'Alice'];
		f.pair(3, ...ids);
		f.score(4, 15, 10);
		const first = f.control(5, 'END');
		f.pair(
			6,
			...(next === 'same' ? ids : next === 'other' ? ['Alice', 'Carol'] : ids.toReversed())
		);
		f.score(7, 10, 15);
		const second = f.control(8, 'END');
		unexpected.push({
			prior,
			next,
			first: first.champion,
			second: second.champion,
			out: [second.writes, +(first.champion === second.champion)]
		});
	}
model('restore', restore, (x) => x[0] === 1 && x[1] === 1, 'reloadedScoreCanBeConfirmed');
model('swap', swap, (x) => x[0] === x[1], 'confirmedOrientationSurvivesAck');
model('retry', repeat, (x) => x[0] === 1 && x[1] === 0, 'retryAnswersWithoutRewriting');
model('closed', unexpected, (x) => x[0] === 0 || x[1] === 1, 'cannotReverseWithoutReopening');
const ids = [],
	cards = [];
for (let leg = 1; leg <= 9; leg++) {
	const bouts = setup(leg),
		target = leg * 5;
	for (const sanctions of [0, 2, 3])
		for (const offset of [-1, 0])
			for (const delta of [0, 1])
				for (const priority of ['N', 'L']) {
					const session = new Opp2Session({ makeSlotId: () => 'slot' });
					let seq = 0;
					function send(type, body) {
						const ts = 1715540000000 + ++seq;
						return session.onMessage(
							'openpiste/1/apparatus/' + type,
							JSON.stringify({ protocol: 'OPP2', version: '1.0', ts, seq, ...body }),
							bouts,
							ts
						);
					}
					send('connection', { online: true });
					const load = send('control', { command: 'NEXT' });
					const record = JSON.parse(load.publish.find((m) => m.topic.endsWith('/record')).payload);
					const matches = record.bouts.filter((b) => b.id === record.active_bout);
					if (ids.length < leg)
						ids.push({
							leg,
							record,
							out: [
								matches.length,
								record.bouts.length,
								new Set(record.bouts.map((b) => b.id)).size
							]
						});
					const r = target + offset,
						l = r - delta;

					send('score', { right: side(r), left: side(l), priority });
					send('uw2f', { time_ms: 0, right: { p_card: sanctions }, left: { p_card: sanctions } });
					const end = send('control', { command: 'END' });
					const reply = JSON.parse(
						end.publish.find((m) => m.topic.endsWith('/control')).payload
					).command;
					const rec = end.record.find(([k]) => k.includes('/leg/'))?.[1];
					const errors = rec ? checkRelayLeg(leg, rec, bouts.at(-1).team.priorHits) : [];
					cards.push({
						leg,
						r,
						l,
						priority,
						sanctions,
						reply,
						rec,
						errors,
						out: [+(reply === 'ACK'), +!!rec, errors.length]
					});
				}
}
model('legId', ids, (x) => x[0] === 1 && x[1] === x[2], 'activeLegIsUnique');
model(
	'sanction',
	cards,
	(x) => x[0] === 0 || (x[1] === 1 && x[2] === 0),
	'acceptedSanctionIsLegal'
);
const topics = [],
	frames = [];
for (const tournamentId of ['1', 'blue', 'open'])
	for (const piste of ['1', 'blue', '2'])
		for (const path of ['software/record', 'apparatus/score', 'scoresheet/control']) {
			const topic = 'openpiste/' + piste + '/' + path;
			const cloud = toCloudTopic(topic, { tournamentId, country: 'GBR', startDate: '2028-02-29' });
			const decoded = fromCloudTopic(cloud);
			topics.push({ topic, cloud, decoded, out: [topic, decoded.localLevel2Topic] });
		}
model('bridge', topics, ([topic, local]) => topic === local, 'cloudRoundTrip');
for (const qos of [0, 1])
	for (const retain of [false, true])
		for (const length of [0, 1, 95, 96, 97, 127, 128, 16384]) {
			const topic = 'openpiste/é/apparatus/score',
				payload = 'x'.repeat(length);
			const bytes = encodePublish({ topic, qos, retain, payload, packetId: 65535 });
			for (const cut of new Set([1, 2, 3, bytes.length - 1])) {
				const a = decodePackets(bytes.slice(0, cut)),
					b = decodePackets(Buffer.concat([a.remainder, bytes.slice(cut)]));
				const msg = b.packets[0].message;
				frames.push({
					qos,
					retain,
					length,
					cut,
					out: [
						a.packets.length,
						b.packets.length,
						b.remainder.length,
						+(
							msg.topic === topic &&
							msg.qos === qos &&
							msg.retain === retain &&
							(!qos || msg.packetId === 65535) &&
							new TextDecoder().decode(msg.payload) === payload
						)
					]
				});
			}
		}
model(
	'frames',
	frames,
	(x) => x[0] === 0 && x[1] === 1 && x[2] === 0 && x[3] === 1,
	'fragmentedPublishRoundTrips'
);
