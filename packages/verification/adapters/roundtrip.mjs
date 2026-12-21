import { Log } from '@fency/rules/log';
import { keys, standings, stages, tableau, pools } from '@fency/rules/competition';
import { onPiste } from '@fency/piste/bout';
import { fieXml } from '@fency/rules/export';
import { replayFieXml } from '@fency/rules/replay';
import { model } from './model.mjs';
const cases = [];
for (const kind of ['pools', 'de'])
	for (const weapon of ['epee', 'sabre', 'foil'])
		for (const n of kind === 'de' ? [2, 3, 4, 5, 8] : [3, 4, 5, 6, 7])
			for (const result of ['right', 'left', 'priority']) {
				const desk = new Log('desk'),
					id = 'open',
					event = { id, weapon, gender: 'women', category: 'Senior' },
					competition = { name: 'Épée & Foil', venue: 'Paris', starts: '2026-10-10' };
				const ids = Array.from({ length: n }, (_, i) => 'id' + i);
				for (const [i, k] of ids.entries()) {
					desk.write(keys.fencer(id, k), {
						given: 'Test',
						family: 'École ' + i,
						nation: 'GBR',
						rank: i + 1
					});
					desk.write(keys.present(id, k), true);
				}
				const target = kind === 'de' ? 15 : 5;
				desk.write(keys.rounds(id), [
					{ kind, hits: target, ...(kind === 'de' ? { third: false } : {}) }
				]);
				if (kind === 'pools') {
					desk.write(keys.pools(id, 1), { id: 'p1', sizes: [n], order: ids });
					desk.write(keys.where(id, pools(desk.read(), id).pools[0].place), {
						piste: '1',
						referee: 'Ref'
					});
				} else {
					desk.write(keys.tableau(id, 1), { id: 't1', pools: '', seeds: ids, third: false });
					for (let size = 2; size <= 16; size *= 2)
						for (let i = 1; i <= size / 2; i++)
							desk.write(keys.where(id, 'de/t1/' + size + '/' + i), { piste: '1', referee: 'Ref' });
				}
				const expected = kind === 'de' ? n - 1 : (n * (n - 1)) / 2;
				for (let i = 0; i < expected; i++) {
					const b = onPiste(desk.read(), [event], '1').find((x) => !x.winner);
					if (!b) throw Error(kind + ' ' + n + ' ' + i);
					const winner = result === 'left' ? 'left' : 'right';
					const hits =
						result === 'priority'
							? [target - 1, target - 1]
							: winner === 'left'
								? [1, target]
								: [target, 1];
					for (const [k, v] of b.record(hits, winner)) desk.write(k, v);
				}
				const state = desk.read(),
					s = standings(state, id);
				if (!s?.final) throw Error('incomplete ' + kind + n);
				const xml = fieXml(
					{ competition, event },
					kind === 'de' ? [] : [pools(state, id)],
					tableau(state, id),
					s,
					stages(state, id)
				);
				let ok = false,
					why;
				try {
					const report = replayFieXml(xml);
					ok = report.ok;
					why = report.mismatches.slice(0, 2);
				} catch (e) {
					why = e.message;
				}
				cases.push({ kind, n, result, weapon, why, out: [+ok, s.places.length, n] });
			}
model('xml', cases, (x) => x[0] === 1 && x[1] === x[2], 'exportedResultsReplay');
