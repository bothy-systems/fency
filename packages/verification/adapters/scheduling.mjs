import { model } from './model.mjs';
import { compose, bandedSlots } from '@fency/rules/pools';
import { wheelchairTwoPisteOrders, sheet } from '@fency/rules/orders';
import { overlaps } from '@fency/rules/resources';
import { remainingClockMs } from '@fency/openpiste/feed';
import { earliestAfterFeeder } from '@fency/rules/schedule';
const pools = [],
	seated = [],
	calendar = [],
	clock = [],
	rest = [];
for (const sizes of [
	[3, 3],
	[4, 3],
	[5, 5, 4],
	[6, 6, 6],
	[7, 7, 6, 6],
	[8, 8, 8]
])
	for (const banded of [true, false])
		for (let k = 1; k <= 8; k++) {
			const group = Array.from({ length: sizes.reduce((a, b) => a + b) }, (_, i) => ({
				id: String(i),
				rank: i + 1,
				groups: { club: ['C' + (i % k)], nation: ['N' + (i % 3)] }
			}));
			const actual = compose(group, sizes, ['nation', 'club'], { banded }).pools;
			pools.push({
				sizes,
				banded,
				k,
				out: [
					+(String(actual.map((p) => p.length)) === String(sizes)),
					new Set(actual.flat()).size,
					group.length,
					+(
						!banded || actual.every((p, i) => p.every((id) => bandedSlots(sizes)[Number(id)] === i))
					)
				]
			});
		}
model(
	'composition',
	pools,
	(x) => x[0] === 1 && x[1] === x[2] && x[3] === 1,
	'exactCapacityAndBands'
);
for (const key of Object.keys(wheelchairTwoPisteOrders))
	for (const k of [1, 2, 3, 4]) {
		const n = Number(key);
		const ids = Array.from({ length: n }, (_, i) => ({
			id: String(i),
			team: 'C' + Math.floor(i / k)
		}));
		const x = sheet(ids, { pistes: 2 });
		seated.push({
			n,
			k,
			out: [
				x.bouts.length,
				new Set(x.bouts.map((b) => b.toSorted().join('-'))).size,
				(n * (n - 1)) / 2,
				new Set(x.order).size,
				n,
				x.pistes.length
			]
		});
	}
model(
	'seated',
	seated,
	(x) => x[0] === x[1] && x[1] === x[2] && x[3] === x[4] && x[5] === x[0],
	'twoPistePairCoverage'
);
for (const a of ['2028-02-28', '2028-02-29'])
	for (const b of ['2028-02-28', '2028-02-29', '2028-03-01'])
		for (const t of ['00:00', '00:30', '23:30'])
			for (const u of ['00:00', '00:30', '23:30'])
				for (const minutes of [30, 60, 90]) {
					const x = { date: a, time: t, minutes },
						y = { date: b, time: u, minutes: 30 },
						gap = (Date.parse(b + 'T' + u + 'Z') - Date.parse(a + 'T' + t + 'Z')) / 60000;
					calendar.push({
						x,
						y,
						out: [+overlaps(x, y), +overlaps(y, x), +(gap < minutes && gap > -30)]
					});
				}
model('calendar', calendar, (x) => x[0] === x[1] && x[1] === x[2], 'civilTimeOverlap');
for (const time_ms of [0, 5, 1000, 9999, 60000, 180000])
	for (const elapsed of [-1, 0, 1, 99, 10000, 180001])
		for (const running of [false, true]) {
			const t = remainingClockMs({ time_ms, running }, 1000, 1000 + elapsed);
			clock.push({
				time_ms,
				elapsed,
				running,
				out: [t, running ? Math.max(0, time_ms - Math.max(0, elapsed)) : time_ms]
			});
		}
model('live', clock, (x) => x[0] === x[1], 'countdownStopsAtZero');
for (const restMinutes of [3, 5, 10, 15])
	for (const time of ['09:00:00', '09:00:01', '23:59:59'])
		for (const bye of [false, true])
			for (const walkover of [false, true]) {
				const scoredAt = '2028-02-28T' + time + 'Z';
				const t = earliestAfterFeeder(
					{ bye, winner: 'top', hits: walkover ? null : [15, 10], scoredAt },
					{},
					20,
					restMinutes,
					'2028-02-28'
				);
				rest.push({
					time,
					restMinutes,
					bye,
					walkover,
					out: [
						t ?? -1,
						bye || walkover
							? -1
							: Math.ceil((Date.parse(scoredAt) - Date.parse('2028-02-28')) / 60000) + restMinutes
					]
				});
			}
model('rest', rest, (x) => x[0] === x[1], 'restAfterScoredBout');
