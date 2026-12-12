import assert from 'node:assert/strict';
import test from 'node:test';
import { put, stages } from './competition.ts';
import { Log } from './log.ts';
import { allRefereePermissions, refereeAllowedKeys, refereeMayWrite } from './permissions.ts';

const EV = '11111111-1111-4111-8111-111111111111';
const REF_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REF_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('refereeAllowedKeys scopes writes to assigned pools and cards in that event', () => {
	const log = new Log('test');
	for (const id of ['f1', 'f2', 'f3']) {
		const [k, v] = put('fencer', EV, id, {
			given: id,
			family: 'Test',
			club: '',
			nation: 'GBR',
			licence: '',
			dob: '',
			rank: null
		});
		log.write(k, v);
		const [pk, pv] = put('present', EV, id, true);
		log.write(pk, pv);
	}
	const [dk, dv] = put('pools', EV, 1, { sizes: [3], order: ['f1', 'f2', 'f3'] });
	log.write(dk, dv);
	const stage = stages(log.read(), EV)[0];
	const place = stage?.kind === 'pools' ? stage.drawn?.pools[0]?.place : undefined;
	assert.ok(place);
	const [wk, wv] = put('where', EV, place, {
		piste: '1',
		referee: 'Ref A',
		official: REF_A
	});
	log.write(wk, wv);

	const state = log.read();
	const allowA = refereeAllowedKeys(state, [EV], REF_A);
	const allowB = refereeAllowedKeys(state, [EV], REF_B);

	assert.equal(allowA.exact.length, 3);
	assert.deepEqual(allowA.prefixes, [`event/${EV}/card/`]);
	assert.equal(refereeMayWrite(allowA, allowA.exact[0]!), true);
	assert.equal(refereeMayWrite(allowA, `event/${EV}/card/c1`), true);
	assert.equal(refereeMayWrite(allowA, `event/${EV}/present/f1`), false);

	assert.equal(allowB.exact.length, 0);
	assert.equal(allowB.prefixes.length, 0);
	assert.equal(refereeMayWrite(allowB, allowA.exact[0]!), false);

	const all = allRefereePermissions(state, [EV], [REF_A, REF_B]);
	assert.equal(all[REF_A]?.exact.length, 3);
	assert.equal(all[REF_B]?.exact.length, 0);
});

test('refereeAllowedKeys grants assigned DE bouts and denies unassigned DE bouts', () => {
	const log = new Log('test');
	for (const id of ['f1', 'f2']) {
		const [k, v] = put('fencer', EV, id, {
			given: id,
			family: 'De',
			club: '',
			nation: 'GBR',
			licence: '',
			dob: '',
			rank: null
		});
		log.write(k, v);
		const [pk, pv] = put('present', EV, id, true);
		log.write(pk, pv);
	}
	const [rk, rv] = put('rounds', EV, [{ kind: 'de', to: 1, hits: 15, third: false }]);
	log.write(rk, rv);
	const [tk, tv] = put('tableau', EV, 1, { id: 'tab-1', pools: '', seeds: ['f1', 'f2'] });
	log.write(tk, tv);

	const stage = stages(log.read(), EV)[0];
	const bout = stage?.kind === 'de' ? stage.table?.tables[0]?.bouts[0] : undefined;
	assert.ok(bout);
	const [wk, wv] = put('where', EV, bout.place, {
		piste: 'Final',
		referee: 'Ref A',
		official: REF_A
	});
	log.write(wk, wv);

	const allowA = refereeAllowedKeys(log.read(), [EV], REF_A);
	const allowB = refereeAllowedKeys(log.read(), [EV], REF_B);
	assert.equal(allowA.exact.length, 1);
	assert.equal(refereeMayWrite(allowA, allowA.exact[0]!), true);
	assert.equal(refereeMayWrite(allowA, `event/${EV}/card/p1`), true);
	assert.equal(refereeMayWrite(allowB, allowA.exact[0]!), false);
});
