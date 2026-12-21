// OpenPiste Level 2 fencer and score topics joined with Level 3 running matches.
// Drive the public MQTT ingress in addition to the direct join model.
import { Level3LiveFeed, joinMatchWithLivePiste } from '@fency/openpiste/feed';
import { buildMatch, Level3Store, Level3Publisher } from '@fency/openpiste/level3';
import { model } from './model.mjs';
const match = {
	match_id: 'm',
	competition_id: 'c',
	phase_id: 'p',
	piste: '1',
	status: 'R',
	athlete_left_id: 'a',
	athlete_right_id: 'b',
	score_left: 1,
	score_right: 0,
	winner_id: null
};
const pairs = [],
	retries = [];
for (const phase_type of ['pool', 'DE']) {
	const data = {
		...match,
		phase_type,
		...(phase_type === 'pool' ? { pool_id: '1' } : { round: 1 })
	};
	for (const left of ['a', 'b', 'c', ''])
		for (const right of ['a', 'b', 'd', ''])
			for (const online of [true, false]) {
				const feed = new Level3LiveFeed({ url: 'ws://localhost:9001' });
				const frame = buildMatch('open', data, 1, 1000);
				feed.ingestMessage(frame.topic, frame.payload, 1000);
				function send(topic, seq, fields) {
					feed.ingestMessage(
						'openpiste/1/apparatus/' + topic,
						JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, ...fields }),
						1000 + seq
					);
				}
				send('connection', 1, { online: true });
				send('fencers', 2, {
					left: { fencer: { id: left, name: 'P' } },
					right: { fencer: { id: right, name: 'Q' } }
				});
				send('score', 3, {
					left: { score: 4, status: 'U' },
					right: { score: 3, status: 'U' },
					priority: 'N'
				});
				if (!online) send('connection', 4, { online: false });
				const t = feed.store.tournaments.get('open');
				const j = joinMatchWithLivePiste(t.matches.get('m'), t, feed.getPisteTelemetry('1'), 2000);
				const wrong = left === 'c' || right === 'd' || (left && left === right);
				if (!online || wrong || (left && right)) {
					const expected =
						!online || wrong ? [false, 1, 0] : left === 'a' ? [true, 4, 3] : [true, 3, 4];
					pairs.push({
						phase_type,
						left,
						right,
						online,
						out: [[j.live, j.scoreLeft, j.scoreRight], expected]
					});
				}
			}
	for (const seq of [6, 25, 4294967295])
		for (const reset of [true, false])
			for (const retry of [true, false]) {
				const store = new Level3Store();
				const old = buildMatch('open', data, seq, 2000);
				const fresh = buildMatch(
					'open',
					{ ...data, score_left: 3 },
					reset ? 1 : seq === 4294967295 ? 2 : seq + 1,
					3000
				);
				const accepted = [old, fresh].every((f) => store.ingest(f.topic, f.payload));
				if (retry) store.ingest(old.topic, old.payload);
				retries.push({
					phase_type,
					seq,
					reset,
					retry,
					out: [accepted, store.tournaments.get('open')?.matches.get('m')?.score_left]
				});
			}
}
model(
	'feedPair',
	pairs,
	([actual, expected]) => JSON.stringify(actual) === JSON.stringify(expected),
	'onlyAssignedFencers'
);
model(
	'feedRetry',
	retries,
	([accepted, score]) => accepted && score === 3,
	'latestScoreSurvivesRetry'
);

// Replay the retained set in either order and remove matches through tombstones.
const retained = [];
for (const start of [0, 4294967294])
	for (const reverse of [false, true])
		for (const n of [1, 2, 3]) {
			const publisher = new Level3Publisher(start);
			const store = new Level3Store();
			const matches = Array.from({ length: n }, (_, i) => ({
				...match,
				match_id: 'm' + i,
				phase_type: 'pool',
				pool_id: '1',
				piste: String(i + 1)
			}));
			const snapshot = {
				meta: {
					tournament_id: 'open',
					name: 'Open',
					venue: 'Club',
					city: 'Paris',
					nation: 'FRA',
					start_date: '2026-01-16',
					end_date: '2026-01-18',
					year: 2026,
					domain: 'I'
				},
				pistes: ['1', '2', '3'],
				officials: [],
				referees: [],
				competitions: [],
				matches
			};
			const first = publisher.publish(snapshot, 1000);
			for (const f of reverse ? first.toReversed() : first) store.ingest(f.topic, f.payload);
			const initial = store.tournaments.get('open')?.matches.size;
			const duplicate = publisher.publish(snapshot, 2000);
			const delta = publisher.publish({ ...snapshot, matches: matches.slice(1) }, 3000);
			for (const f of delta) store.ingest(f.topic, f.payload);
			const live = store.tournaments.get('open')?.matches;
			retained.push({
				start,
				reverse,
				n,
				out: [initial, n, duplicate.length, delta.length, live?.size, live?.has('m0')]
			});
		}
model(
	'retained',
	retained,
	([initial, n, duplicate, changes, left, deleted]) =>
		initial === n && duplicate === 0 && changes === 1 && left === n - 1 && !deleted,
	'retainedMatchesConverge'
);
