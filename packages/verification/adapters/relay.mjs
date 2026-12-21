// FIE Technical Rules August 2026 t.41. Use the real OPP2 and team rules
// for the same leg. Check the exact transaction emitted on ACK.
import { Log } from '@fency/rules/log';
import { keys } from '@fency/rules/competition';
import { onPiste } from '@fency/piste/bout';
import assert from 'node:assert/strict';
const event = 'relay',
	events = [{ id: event, weapon: 'epee', participants: 'team', format: 'relay' }];
export function setup(leg, hits = 45, full = false) {
	const desk = new Log('desk');
	for (const [team, rank] of [
		['A', 1],
		['B', 2]
	]) {
		desk.write(`event/relay/team/${team}`, { name: team, nation: 'GBR', rank });
		desk.write(keys.present(event, team), true);
		for (let i = 1; i <= 3; i++)
			desk.write(`event/relay/member/${team}/${team + i}`, {
				id: team + i,
				given: team,
				family: String(i),
				nation: 'GBR',
				order: i
			});
	}
	desk.write(keys.rounds(event), [{ kind: 'de', hits, third: false }]);
	desk.write(keys.tableau(event, 1), { id: 't1', pools: '', seeds: ['A', 'B'], third: false });
	desk.write(keys.where(event, 'de/t1/2/1'), { piste: '1', referee: 'Ref' });
	for (let k = 1; k < leg; k++)
		desk.write(`event/relay/leg/t1/2/1/${k}`, {
			cumulative: [5 * k, 5 * k - 2],
			endedBy: 'target'
		});
	const bouts = onPiste(desk.read(), events, '1');
	assert.equal(bouts.at(-1).team.leg, leg);
	return full ? { desk, events, bouts } : bouts;
}
