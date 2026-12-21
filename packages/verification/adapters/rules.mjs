import { resolveBoxes } from '@fency/rules/ranking';
import { play, playPlacements } from '@fency/rules/tableau';
import { compareClassification } from '@fency/rules/usfa';
import { ageIssues } from '@fency/rules/eligibility';
import { drawPoolReferees } from '@fency/rules/referee-draw';
import { model } from './model.mjs';
import {
	scheduleLeague,
	checkRelayLeg,
	relaySpecForHits,
	evaluateBestOfNine,
	KNOCKOUT_BEST_OF_9_SPEC,
	WINTON_BEST_OF_9_SPEC
} from '@fency/rules/team';
import { Log } from '@fency/rules/log';
import { keys, pools } from '@fency/rules/competition';
import { onPiste } from '@fency/piste/bout';
import { softwareRecord, softwareMatch } from '@fency/openpiste/level2';
import { readPistes, writePistes } from '@fency/rules/pistes';
import { schedulePools } from '@fency/rules/schedule';
const at = (w) => w.date + ' ' + w.time;
const list = (n) => Array.from({ length: n }, (_, i) => String(i + 1));
const leagues = [],
	balance = [],
	logs = [],
	pistes = [],
	ot = [],
	rounds = [],
	refs = [],
	schedules = [],
	age = [],
	rating = [],
	places = [],
	boxes = [],
	best = [];
for (let n = 2; n <= 32; n++)
	for (const meetings of [1, 2]) {
		const ids = list(n),
			s = scheduleLeague(ids, meetings);
		const home = ids.map((id) => s.filter((x) => x.home === id).length);
		const distinct = new Set(
			s.map((x) => (meetings === 1 ? [x.home, x.away].toSorted().join('-') : x.home + '-' + x.away))
		);
		const used = new Set(s.flatMap((x) => [x.round + '-' + x.home, x.round + '-' + x.away]));
		leagues.push({
			n,
			meetings,
			out: [s.length, (meetings * n * (n - 1)) / 2, distinct.size, used.size]
		});
		balance.push({ n, meetings, home, out: [Math.max(...home), Math.min(...home)] });
	}
model(
	'league',
	leagues,
	(x) => x[0] === x[1] && x[2] === x[0] && x[3] === 2 * x[0],
	'allPairingsOncePerHalf'
);
model('balance', balance, (x) => x[0] - x[1] <= 1, 'homeCountsDifferByAtMostOne');
for (const duplicate of [false, true])
	for (const batch of [false, true])
		for (const later of [false, true])
			for (const reverse of [false, true])
				for (const conflict of [false, true]) {
					const a = new Log('A'),
						b = new Log('B'),
						c = new Log('C');
					const e = a.write('score', 1),
						entries = [e];
					if (duplicate) entries.push(e);
					if (later) entries.push(a.write('score', 2));
					if (conflict) entries.push(b.write('score', 3));
					const ordered = reverse ? entries.toReversed() : entries;
					for (const group of batch ? [ordered] : ordered.map((x) => [x])) c.merge(group);
					const live = c.read().get('score');
					logs.push({
						duplicate,
						batch,
						later,
						reverse,
						conflict,
						entries: entries.map((x) => x.id),
						values: live.map((x) => x.value),
						out: [live.length, 1 + Number(conflict), new Set(live.map((x) => x.id)).size]
					});
				}
model(
	'merge',
	logs,
	(x) => x[0] === x[1] && x[0] === x[2],
	'duplicateDeliveryDoesNotCreateConflict'
);
for (const start of [0, 1, 8, 97, 998, 999, 1000])
	for (const size of [2, 3, 4])
		for (const pad of [0, 2, 3]) {
			const input = readPistes(
				list(size)
					.map((i) => String(start + Number(i) - 1).padStart(pad, '0'))
					.join(',')
			);
			const display = writePistes(input),
				again = readPistes(display);
			pistes.push({ input, display, again, out: [+(String(input) === String(again))] });
		}
model('pistes', pistes, (x) => x[0] === 1, 'editablePisteListRoundTrips');
for (const total of [20, 30, 40, 45])
	for (const end of ['overtime_hit', 'overtime_priority'])
		for (const a of [-2, -1, 0, 1])
			for (const b of [-2, -1, 0, 1]) {
				const spec = relaySpecForHits(total),
					base = total - 5;
				const prev = [base, base - 2],
					cumulative = [base + a, base + b];
				const errors = checkRelayLeg(
					spec.legs,
					{ endedBy: end, cumulative, priority: 0 },
					prev,
					spec
				);
				ot.push({
					total,
					end,
					prev,
					cumulative,
					errors,
					out: [errors.length, Math.min(...cumulative), Math.max(...prev)]
				});
			}
model('overtime', ot, (x) => x[0] > 0 || x[1] >= x[2], 'overtimeRequiresReachableTie');
const desk = new Log('desk'),
	event = 'pools',
	ids = list(18);
for (const id of ids) {
	desk.write(keys.fencer(event, id), {
		given: id,
		family: 'Test',
		nation: 'GBR',
		rank: Number(id)
	});
	desk.write(keys.present(event, id), true);
}
desk.write(keys.rounds(event), [{ kind: 'pools', hits: 5 }]);
desk.write(keys.pools(event, 1), { id: 'p1', sizes: [3, 3, 3, 3, 3, 3], order: ids });
const drawn = pools(desk.read(), event, 1);
for (const [i, p] of drawn.pools.entries()) {
	const piste = String(i + 1);
	desk.write(keys.where(event, p.place), { piste, referee: 'Ref' });
	const bouts = onPiste(desk.read(), [{ id: event, weapon: 'foil' }], piste);
	const match = JSON.parse(softwareMatch(piste, bouts[0], 1, 1).payload);
	const record = JSON.parse(softwareRecord(piste, 'slot', bouts, 1, 2, 2).payload);
	rounds.push({
		piste,
		match,
		label: record.label,
		out: [
			+(match.phase_type === 'pool'),
			+(record.phase_type === 'pool'),
			+(record.label === 'Pool ' + piste)
		]
	});
}
model('phase', rounds, (x) => x[0] === 1 && x[1] === 1 && x[2] === 1, 'poolRemainsAPool');
for (const n of [1, 2, 3, 4, 5, 6])
	for (const count of [1, 2, 3, 4])
		for (const dual of [false, true])
			for (const startTime of ['09:00', '23:30']) {
				const group = {
					pools: drawn.pools.slice(0, n).map((p) => ({
						...p,
						where: { referee: '' },
						second: dual ? { place: p.place + 'b', where: { referee: '' } } : undefined
					}))
				};
				const schedule = schedulePools(group, list(count), {
					startTime,
					date: '2028-02-28',
					waveMinutes: 60
				});

				schedules.push({
					n,
					count,
					dual,
					startTime,
					out: [
						schedule.length,
						dual ? (count === 1 ? 0 : n * 2) : n,
						new Set(schedule.map((s) => at(s.where) + s.where.piste)).size,
						+(!dual || schedule.every((s, i) => at(s.where) === at(schedule[i ^ 1].where)))
					]
				});
				if (!schedule.length) continue;
				for (const p of group.pools)
					for (const s of [p, p.second].filter(Boolean))
						s.where = schedule.find((t) => t.place === s.place).where;
				const roster = list(count).map((id) => ({
					id,
					label: 'Ref ' + id,
					nation: 'ITA',
					club: '',
					weapons: ['F']
				}));
				const { writes } = drawPoolReferees(group, roster, {
					random: () => 0.5,
					trials: 1,
					weapon: 'foil'
				});
				refs.push({
					n,
					count,
					dual,
					startTime,
					out: [
						writes.length,
						schedule.length,
						new Set(writes.map((s) => at(s.where) + s.where.official)).size
					]
				});
			}
model(
	'waves',
	schedules,
	(x) => x[0] === x[1] && x[2] === x[0] && x[3] === 1,
	'pistesAndWavesConsistent'
);
model('referees', refs, (x) => x[0] === x[1] && x[0] === x[2], 'staffAllWavesWithoutDoubleBooking');
for (const start of ['2026-01-01', '2026-06-30', '2026-12-31'])
	for (const dob of ['2007-01-01', '2008-01-01', '2008-06-30', '2008-12-31', '2009-01-01'])
		for (const field of ['under', 'minAge', 'guardianUnder']) {
			const below = start < String(Number(dob.slice(0, 4)) + 18) + dob.slice(4);
			age.push({
				dob,
				start,
				field,
				out: [
					+ageIssues(dob, start, { [field]: 18 }).includes(field),
					+(field === 'under' ? !below : below)
				]
			});
		}
model('age', age, (x) => x[0] === x[1], 'ageThresholdRespectsBirthday');
const ranks = ['A26', 'A25', 'A', 'B26', 'C26', 'D26', 'E26', 'E25', 'U'];
for (const a of ranks)
	for (const b of ranks)
		rating.push({
			a,
			b,
			out: [Math.sign(compareClassification(a, b)), Math.sign(ranks.indexOf(a) - ranks.indexOf(b))]
		});
model('rating', rating, (x) => x[0] === x[1], 'classificationOrder');
for (let n = 3; n <= 32; n++)
	for (const which of [0, 1]) {
		const seeds = list(n),
			results = {};
		let main, p;
		for (let k = 0; k < 12; k++) {
			main = play(seeds, results);
			p = playPlacements(main, results, 32);
			for (const b of [...main.flat(), ...p.tables.flatMap((t) => t.bouts)])
				if (!b.winner && b.fencers.every(Boolean)) results[b.key] = b.fencers[which];
		}
		const placesInOrder = [...p.placed.values()].toSorted((a, b) => a - b);
		places.push({
			n,
			which,
			placesInOrder,
			out: [
				p.placed.size,
				n - 2,
				+placesInOrder.every((r, i) => r === i + 3),
				+main.at(-1)[0].fencers.every((f) => !p.placed.has(f))
			]
		});
	}
model(
	'placement',
	places,
	(x) => x[0] === x[1] && x[2] === 1 && x[3] === 1,
	'allPlacesFilledExactlyOnce'
);
for (let r = 0; r <= 5; r++)
	for (let l = 0; l <= 5; l++)
		for (const rm of [undefined, true, false])
			for (const lm of [undefined, true, false]) {
				const x = resolveBoxes({ hits: r, won: rm }, { hits: l, won: lm });
				const valid =
					!(r === 5 && l === 5) &&
					[true, false].some(
						(w) =>
							(w ? r >= l : r <= l) &&
							(rm === undefined || rm === w) &&
							(lm === undefined || lm !== w)
					);
				boxes.push({
					r,
					l,
					rm,
					lm,
					out: [+valid, +!x.problem, +(!x.winner || (x.winner === 'right' ? r >= l : l >= r))]
				});
			}
model('boxes', boxes, (x) => x[0] === x[1] && x[2] === 1, 'sheetBoxesAgreeWithScores');
for (const spec of [KNOCKOUT_BEST_OF_9_SPEC, WINTON_BEST_OF_9_SPEC])
	for (let mask = 0; mask < 512; mask++) {
		const map = new Map(),
			wins = [0, 0];
		for (let i = 0; i < 9; i++) {
			const winner = (mask >> i) & 1;
			wins[winner]++;
			map.set(i + 1, { winner, hits: winner ? [0, 5] : [5, 0] });
			if (spec.stopAtFiveWins && wins[winner] === 5) break;
		}
		const x = evaluateBestOfNine({ slots123: 0 }, [null, null], map, spec);
		best.push({
			mask,
			stop: spec.stopAtFiveWins,
			out: [
				+(x.status === 'complete'),
				x.winner,
				+(wins[1] > wins[0]),
				+(String(wins) === String(x.victories))
			]
		});
	}
for (const stop of [true, false])
	model(
		stop ? 'knockout' : 'winton',
		best.filter((x) => x.stop === stop),
		(x) => x[0] === 1 && x[1] === x[2] && x[3] === 1,
		'majorityWins'
	);
