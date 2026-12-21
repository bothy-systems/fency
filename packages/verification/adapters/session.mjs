// OpenPiste Level 2 §§15, 17, 25.4, 25.8 and 27.3-4. Real tournament fixture
// based on @fency/openpiste's swap test. No broker, clock or network required.
import { Opp2Session } from '@fency/openpiste/level2';
import { onPiste } from '@fency/piste/bout';
import { Log } from '@fency/rules/log';
import { keys, standings } from '@fency/rules/competition';
export function fixture() {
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
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '1', referee: 'Ref' });
	const session = new Opp2Session({ makeSlotId: () => 'final-slot' });
	let bouts = onPiste(desk.read(), events, '1');
	const history = [];
	function send(type, seq, body, retained = false) {
		const msg = {
			protocol: 'OPP2',
			version: '1.0',
			seq,
			ts: 1715540000000 + (history.at(-1)?.seq === seq ? history.length - 1 : history.length) * 100,
			...body
		};
		const out = session.onMessage(
			'openpiste/1/apparatus/' + type,
			JSON.stringify(msg),
			bouts,
			msg.ts,
			{ retained }
		);
		for (const [k, v] of out.record) desk.write(k, v);
		if (out.record.length) bouts = onPiste(desk.read(), events, '1');
		const publications = out.publish.map((m) => [m.topic.split('/').at(-1), JSON.parse(m.payload)]);
		const seed = publications.find(([t]) => t === 'score')?.[1];
		const controls = publications.filter(([t]) => t === 'control').map(([, v]) => v.command);
		const record = publications.find(([t]) => t === 'record')?.[1];
		const view = {
			seed,
			type,
			seq,
			body,
			retained,
			controls,
			writes: out.record.length,
			warning: !!out.mismatchWarning,
			champion: out.record.length ? standings(desk.read(), event)?.places[0]?.fencer.id : null,
			...(record
				? {
						right: record.bouts[0].right.id,
						active: record.active_bout ?? null,
						result: record.bouts[0].result
					}
				: {})
		};
		history.push(view);
		return view;
	}
	return {
		history,
		desk,
		events,
		send,
		control: (seq, command) => send('control', seq, { command }),
		connect: (seq, retained = false) =>
			send('connection', seq, { online: true, device: 'test', fw_version: '1.0' }, retained),
		pair: (seq, r, l) =>
			send('fencers', seq, {
				right: { fencer: { id: r, name: r, nation: 'GBR' } },
				left: { fencer: { id: l, name: l, nation: 'GBR' } }
			}),
		score: (seq, r, l, priority = 'N', status = 'UU') =>
			send('score', seq, {
				right: { score: r, status: status[0], yellow_card: false, red_cards: 0, black_card: false },
				left: { score: l, status: status[1], yellow_card: false, red_cards: 0, black_card: false },
				priority
			})
	};
}
