// OPP2 §§15, 27 and 31.5. Old messages are byte-for-byte copies.
// The correction may lower the score. Never choose by score magnitude.
import { Level3LiveFeed } from '@fency/openpiste/feed';
import { buildTournamentIdentity, Level3Store } from '@fency/openpiste/level3';
import { model } from './model.mjs';
const display = [],
	catalogue = [];
for (const boundary of ['same', 'reboot', 'wrap'])
	for (const retry of ['none', 'live', 'retained']) {
		const before = boundary === 'wrap' ? 4294967295 : 6;
		const after = boundary === 'same' ? 7 : boundary === 'reboot' ? 2 : 1;
		for (const value of [1, 3]) {
			const feed = new Level3LiveFeed({ url: 'ws://localhost:9001' });
			const send = (type, body, now, retained = false) =>
				feed.ingestMessage('openpiste/1/apparatus/' + type, body, now, retained);
			const start = 1715540000000;
			const frame = (seq, time, data) =>
				JSON.stringify({ protocol: 'OPP2', version: '1.0', seq, ts: start + time, ...data });
			const score = (seq, time, n) =>
				frame(seq, time, {
					left: { score: n, status: 'U' },
					right: { score: 0, status: 'U' },
					priority: 'N'
				});
			send('connection', frame(1, 0, { online: true }), start);
			const old = score(before, 2000, 2);
			send('score', old, start + 2000);
			if (boundary === 'reboot') send('connection', frame(1, 4000, { online: true }), start + 4000);
			send('score', score(after, 6000, value), start + 6000);
			const read = () => feed.getPisteTelemetry('1')?.score?.left.score;
			const fresh = read();
			if (retry !== 'none') send('score', old, start + 8000, retry === 'retained');
			display.push({ boundary, retry, value, out: [fresh, read(), value] });
			feed.close();
		}
		if (retry === 'retained') continue; // Store ingestion has no retain flag.
		for (const cloud of [false, true]) {
			const store = new Level3Store();
			const announcement = (seq, name, ts) =>
				buildTournamentIdentity(
					{
						tournament: {
							id: 'open',
							name,
							city: 'Paris',
							country: 'FRA',
							start_date: '2026-04-12',
							end_date: '2026-04-14'
						},
						competitions: [],
						...(cloud
							? { cloud: { country: 'FRA', tournamentId: 'open', startDate: '2026-04-12' } }
							: {})
					},
					seq,
					ts
				);
			const old = announcement(before, 'Old', '2026-04-12T10:00:00Z');
			const fresh = announcement(after, 'New', '2026-04-12T10:05:00Z');
			for (const m of [old, fresh])
				if (!store.ingest(m.topic, m.payload)) throw Error('missing identity');
			if (retry !== 'none') store.ingest(old.topic, old.payload);
			catalogue.push({
				boundary,
				retry,
				cloud,
				out: [...store.tournaments.values()].map((t) => t.identity?.tournament.name)
			});
		}
	}
model(
	'displayRetry',
	display,
	([fresh, last, expected]) => fresh === expected && last === expected,
	'displayKeepsCorrection'
);
model(
	'catalogueRetry',
	catalogue,
	(values) => values.length === 1 && values[0] === 'New',
	'latestIdentitySurvivesRetry'
);
