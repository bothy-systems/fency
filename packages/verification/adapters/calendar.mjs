// Independent, minute-by-minute capacity oracle, including adjacent bookings and
// work crossing the leap-day boundary. All slots are dated.
import { availability } from '@fency/rules/resources';
import { parseReferees } from '@fency/rules/referee-draw';
import { rank } from '@fency/rules/ranking';
import { model } from './model.mjs';
const capacity = [],
	delegations = [],
	withdrawals = [];
function slot(start, minutes) {
	const iso = new Date(Date.UTC(2028, 1, 29, 0, start)).toISOString();
	return { date: iso.slice(0, 10), time: iso.slice(11, 16), minutes };
}
const starts = [-60, -30, -15, 0, 15, 30, 60];
for (const limit of [1, 2, 3])
	for (const venue of ['west', 'east'])
		for (const a of starts)
			for (const b of starts)
				for (const c of starts) {
					const resource = { kind: 'piste', label: 'Red 1', venue: 'west', capacity: limit };
					const reserved = [a, b, c];
					const bookings = reserved.map((n, i) => ({
						slot: slot(n, 30),
						resources: [{ kind: 'piste', label: ' RED  1 ', venue: i === 2 ? venue : 'west' }]
					}));
					let peak = 0;
					for (let t = -15; t < 30; t++) {
						const active = reserved.filter(
							(start, i) => (i !== 2 || venue === 'west') && start <= t && t < start + 30
						);
						peak = Math.max(peak, active.length);
					}
					const answer = availability(resource, slot(-15, 45), bookings);
					capacity.push({
						limit,
						venue,
						a,
						b,
						c,
						out: [answer.known, answer.allowed, peak < limit]
					});
				}
model(
	'occupancy',
	capacity,
	([known, allowed, expected]) => known && allowed === expected,
	'peakConcurrentReservations'
);

// FIE o.73–74. Every outcome of a four-person pool and every subset scratched.
// Compare with the reduced pool, including bouts decided on priority.
const ids = ['a', 'b', 'c', 'd'];
const pairs = ids.flatMap((left, i) => ids.slice(i + 1).map((right) => ({ left, right })));
for (let winners = 0; winners < 64; winners++)
	for (let excluded = 0; excluded < 16; excluded++)
		for (const priority of [false, true]) {
			const out = ids.filter((_, i) => excluded & (1 << i));
			const keep = ids.filter((id) => !out.includes(id));
			const bouts = pairs.map((p, i) => {
				const left = Boolean(winners & (1 << i));
				return {
					...p,
					winner: left ? 'left' : 'right',
					score: priority ? [4, 4] : left ? [5, 1] : [1, 5]
				};
			});
			const actual = rank(ids, bouts, out);
			const remaining = bouts.filter((b) => keep.includes(b.left) && keep.includes(b.right));
			const expected = rank(keep, remaining);
			withdrawals.push({
				winners,
				excluded,
				priority,
				out: [
					JSON.stringify(actual) === JSON.stringify(expected),
					actual.reduce((n, line) => n + line.victories, 0),
					remaining.length
				]
			});
		}
model(
	'scratches',
	withdrawals,
	([same, wins, total]) => same && wins === total,
	'annulEveryExcludedBout'
);

// XML 1.0 §2.3, AttValue. An official's identity survives a change of delimiter.
for (const family of ['"', "'"])
	for (const given of ['"', "'"])
		for (const licence of ['"', "'"]) {
			const xml = `<Arbitres><Arbitre Nom=${family}Test${family} Prenom=${given}Jo${given} Licence=${licence}123${licence}/></Arbitres>`;
			const rows = parseReferees(xml);
			delegations.push({ xml, out: rows });
		}
model(
	'refereeXml',
	delegations,
	(rows) =>
		rows.length === 1 &&
		rows[0].family === 'Test' &&
		rows[0].given === 'Jo' &&
		rows[0].licence === '123',
	'importPreservesIdentity'
);
