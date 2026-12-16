import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	formatWrite,
	explain,
	conflicts,
	incidents,
	LOCAL_RULES,
	medicalStatus,
	recordIncident,
	resolveIncident
} from './competition.ts';
import { Log } from './log.ts';
import { SCORES_KEY, ARRIVALS_KEY, CAPTAIN_KEY } from './permissions.ts';
const event = '00000000-0000-0000-0000-000000000001';
const details = {
	kind: 'medical' as const,
	fencer: 'ada',
	day: '2026-12-10',
	at: 'Pool 1',
	boutId: 'pool/draw/a:b',
	by: 'Ref'
};
test('t.45 intervention and the original limit survive reload, a new format and expiry without awarding a score', () => {
	const desk = new Log('desk');
	desk.write(
		...formatWrite(event, [{ kind: 'de', hits: 15, third: false }], {
			...LOCAL_RULES,
			medicalMinutes: 3
		})
	);
	desk.write(...recordIncident(desk.read(), event, 'a', details, 1000)!);
	desk.write(...formatWrite(event, [{ kind: 'de', hits: 15, third: false }]));
	const copy = new Log('copy', desk.entries);
	const r = incidents(copy.read(), event)[0]!;
	assert.equal(r.item.started, 1000);
	assert.equal(r.item.limit, 180);
	assert.equal(r.item.end, undefined);
	assert.equal(incidents(copy.read(), 'other').length, 0);
	assert.equal(recordIncident(copy.read(), event, 'b', details, 500000, true), undefined);
	copy.write(...resolveIncident(copy.read(), event, 'a', r.version, 'unable', 500000)!);
	assert.equal(incidents(copy.read(), event)[0]?.item.end?.outcome, 'unable');
	assert.equal(resolveIncident(copy.read(), event, 'a', r.version, 'resumed', 500010), undefined);
	assert.ok(copy.entries.every((e) => !SCORES_KEY.test(e.key)));
});
test('t.45 repeated breaks are scoped to participant and day, with a separate confirmation', () => {
	const log = new Log('desk');
	const first = log.write(...recordIncident(log.read(), event, 'a', details, 1000)!);
	log.write(...resolveIncident(log.read(), event, 'a', first.id, 'resumed', 2500)!);
	assert.equal(recordIncident(log.read(), event, 'b', details, 3000), undefined);
	assert.ok(recordIncident(log.read(), event, 'c', { ...details, day: '2026-12-11' }, 3000));
	assert.ok(recordIncident(log.read(), event, 'd', { ...details, fencer: 'bo' }, 3000));
	const repeat = log.write(...recordIncident(log.read(), event, 'b', details, 3000, true)!);
	const current = incidents(log.read(), event)[0]!;
	assert.equal(current.item.differentReason, true);
	assert.equal(current.item.limit, 300);
	log.write(...resolveIncident(log.read(), event, 'b', repeat.id, 'void', 4000)!);
	const records = incidents(log.read(), event);
	assert.equal(records.length, 2);
	assert.deepEqual(medicalStatus(records, 'ada', details.day), { active: false, repeat: true });
});
test('contradictory offline decisions stay visible until resolved explicitly', () => {
	const desk = new Log('desk');
	const start = desk.write(...recordIncident(desk.read(), event, 'a', details, 1000)!);
	const other = new Log('other', desk.entries);
	desk.write(...resolveIncident(desk.read(), event, 'a', start.id, 'resumed', 2000)!);
	other.write(...resolveIncident(other.read(), event, 'a', start.id, 'unable', 2100)!);
	desk.merge(other.entries);
	const current = incidents(desk.read(), event)[0]!;
	assert.ok(current.conflict);
	assert.equal(resolveIncident(desk.read(), event, 'a', current.version, 'void', 2200), undefined);
});
test('official decisions require an official and bout except for an absence, without staff write grants', () => {
	const log = new Log('desk');
	assert.equal(recordIncident(log.read(), event, 'a', { ...details, by: ' ' }, 1), undefined);
	assert.equal(recordIncident(log.read(), event, 'a', { ...details, boutId: '' }, 1), undefined);
	for (const kind of ['confirmed', 'changed', 'absent'] as const) {
		const entry = log.write(
			...recordIncident(
				log.read(),
				event,
				kind,
				{ ...details, kind, boutId: kind === 'absent' ? '' : details.boutId },
				1
			)!
		);
		assert.equal(resolveIncident(log.read(), event, kind, entry.id, 'resumed', 2), undefined);
		for (const pattern of [SCORES_KEY, ARRIVALS_KEY, CAPTAIN_KEY])
			assert.equal(pattern.test(entry.key), false);
	}
	assert.equal(incidents(log.read(), event).length, 3);
});

test('independent offline starts require correction, even after one clock stops', () => {
	const left = new Log('left');
	const right = new Log('right');
	const first = left.write(...recordIncident(left.read(), event, 'a', details, 1000)!);
	const second = right.write(...recordIncident(right.read(), event, 'b', details, 1200)!);
	left.merge(right.entries);
	assert.deepEqual(
		incidents(left.read(), event).map((r) => r.overlap),
		[true, true]
	);
	assert.equal(resolveIncident(left.read(), event, 'a', first.id, 'resumed', 1400), undefined);
	right.write(...resolveIncident(right.read(), event, 'b', second.id, 'resumed', 1500)!);
	left.merge(right.entries);
	assert.ok(incidents(left.read(), event).every((r) => r.overlap));
	left.write(...resolveIncident(left.read(), event, 'a', first.id, 'void', 1600)!);
	assert.ok(incidents(left.read(), event).every((r) => !r.overlap));
	assert.ok(recordIncident(left.read(), event, 'c', details, 1600, true));
	assert.equal(recordIncident(left.read(), event, 'c', details, 1400, true), undefined);
});

test('unresolved void blocks another break regardless of device ordering', () => {
	for (const voidFirst of [true, false]) {
		const a = new Log('a');
		const start = a.write(...recordIncident(a.read(), event, 'a', details, 1000)!);
		const b = new Log('b', a.entries);
		a.write(
			...resolveIncident(a.read(), event, 'a', start.id, voidFirst ? 'void' : 'unable', 2000)!
		);
		b.write(
			...resolveIncident(b.read(), event, 'a', start.id, voidFirst ? 'unable' : 'void', 2100)!
		);
		a.merge(b.entries);
		for (const confirmation of [true, false])
			assert.equal(recordIncident(a.read(), event, 'b', details, 3000, confirmation), undefined);
		assert.ok(recordIncident(a.read(), event, 'b', { ...details, fencer: 'bo' }, 3000));
	}
});

test('clock rollback cannot end or void a break and equal outcomes show distinct durations', () => {
	const a = new Log('a');
	const start = a.write(...recordIncident(a.read(), event, 'a', details, 1000)!);
	for (const outcome of ['resumed', 'unable', 'void'] as const)
		assert.equal(resolveIncident(a.read(), event, 'a', start.id, outcome, 999), undefined);
	const b = new Log('b', a.entries);
	const end = a.write(...resolveIncident(a.read(), event, 'a', start.id, 'resumed', 2000)!);
	assert.equal(resolveIncident(a.read(), event, 'a', end.id, 'void', 1999), undefined);
	b.write(...resolveIncident(b.read(), event, 'a', start.id, 'resumed', 3500)!);
	a.merge(b.entries);
	const [key, values] = conflicts(a.read(), event)[0]!;
	const labels = values.map((v) => explain(a.read(), event, key).says(v.value));
	assert.equal(new Set(labels).size, 2);
	assert.ok(labels.some((label) => label.includes('2.5 s')));
});
