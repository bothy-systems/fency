import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys, pools, standings } from './competition.ts';
import { fieXml, usfaResultsXml } from './export.ts';
import { Log } from './log.ts';
import { liveBusyReferees } from './pods.ts';
import { refereeUsage } from './referee-draw.ts';
import { refereeIndex, uniqueReferee } from './referee-identity.ts';

const sam = { id: 'sam', label: 'Sam Lee', club: 'Club A', licence: '100999888' };
const other = { id: 'other', label: ' SAM  Lee ', club: 'Club B', licence: '100999777' };
const event = { id: 'open', weapon: 'foil', gender: 'men', category: 'Senior' } as const;
const competition = { name: 'Open', venue: 'Kingston', starts: '2027-05-08' };

function splitPool() {
	const desk = new Log('desk');
	const ids = ['a', 'b', 'c', 'd'];
	for (const id of ids) {
		desk.write(keys.fencer(event.id, id), {
			given: 'Ada',
			family: id,
			nation: 'GBR',
			club: '',
			rank: null
		});
		desk.write(keys.present(event.id, id), true);
	}
	desk.write(keys.rounds(event.id), [{ kind: 'pools', hits: 5, wheelchair: true }]);
	desk.write(keys.pools(event.id), { id: 'p1', sizes: [4], order: ids, wheelchair: true });
	return desk;
}

test('same-name and deliberate one-off assignments do not acquire a roster identity', () => {
	const desk = splitPool();
	desk.write(keys.where(event.id, 'pool/p1/1'), { piste: '1', referee: sam.label });
	for (const refs of [
		[sam, other],
		[other, sam]
	]) {
		assert.equal(uniqueReferee(refs, sam.label), undefined);
		assert.deepEqual([...liveBusyReferees(desk.read(), refs)], []);
		const usage = refereeUsage(desk.read(), [event], refs);
		assert.equal(usage[0]?.refereeId, '');
		assert.equal(usage[0]?.club, '');
	}
	const index = refereeIndex([sam]);
	assert.equal(index.resolve({ referee: other.label }), sam);
	assert.equal(index.resolve({ referee: sam.label, official: '' }), undefined);
	assert.equal(index.resolve({ referee: sam.label, official: 'removed' }), undefined);
	assert.equal(index.idOf({ referee: sam.label, official: 'removed' }), 'removed');
	assert.equal(index.resolve({ referee: 'Old name', official: sam.id }), sam);
});

test('explicit IDs distinguish namesakes in activity, workload, FIE XML and USFA results', () => {
	const desk = splitPool();
	desk.write(keys.where(event.id, 'pool/p1/1'), {
		piste: '1',
		referee: sam.label,
		official: sam.id
	});
	desk.write(keys.where(event.id, 'pool/p1/1/2'), {
		piste: '2',
		referee: sam.label,
		official: other.id
	});
	const state = desk.read();
	desk.write(keys.bout(event.id, 'p1', 'a', 'b'), { hits: [5, 2], winner: 0 });
	desk.write(keys.bout(event.id, 'p1', 'c', 'd'), { hits: [5, 3], winner: 0 });
	const rounds = [pools(desk.read(), event.id)!];
	const results = standings(desk.read(), event.id)!;
	for (const refs of [
		[sam, other],
		[other, sam]
	]) {
		assert.deepEqual(liveBusyReferees(state, refs), new Set([sam.id, other.id]));
		const usage = refereeUsage(state, [event], refs);
		assert.equal(usage.length, 2);
		assert.equal(usage.find((row) => row.refereeId === sam.id)?.club, sam.club);
		assert.equal(usage.find((row) => row.refereeId === other.id)?.club, other.club);
		const xml = fieXml({ competition, event }, rounds, null, results, undefined, refs);
		assert.match(xml, /<Arbitre ID="1"[^>]+Licence="100999888"/);
		assert.match(xml, /<Arbitre ID="2"[^>]+Licence="100999777"/);
		const usa = usfaResultsXml([{ competition, event, rounds, table: null, results }], {
			referees: refs
		});
		assert.match(usa.xml, /<Referee1 MemberNum="100999888"/);
		assert.match(usa.xml, /<Referee2 MemberNum="100999777"/);
	}
});
