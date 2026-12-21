import assert from 'node:assert/strict';
import { test } from 'node:test';
import { put, stages, tableScore } from './competition.ts';
import { Log } from './log.ts';
import {
	assignBranch,
	assignPods,
	autopilotStep,
	branchKeys,
	defaultPodOption,
	fillPodReferees,
	liveBusyReferees,
	podOptions,
	restUntilByFencer,
	unfinishedFeeders
} from './pods.ts';

function setupTableau(count: number, opts?: { event?: string; to?: number }) {
	const event = opts?.event ?? 'ev-1';
	const log = new Log('dt');
	const ids: string[] = [];
	for (let i = 1; i <= count; i++) {
		const id = `f${i}`;
		ids.push(id);
		log.write(
			...put('fencer', event, id, {
				given: `Fencer`,
				family: `${i}`,
				club: `Club ${((i - 1) % 4) + 1}`,
				nation: i % 2 === 0 ? 'FRA' : 'GBR',
				licence: `${1000 + i}`,
				rank: i
			})
		);
		log.write(...put('present', event, id, true));
	}
	log.write(
		...put('rounds', event, [
			{ kind: 'de', hits: 15, third: false, ...(opts?.to ? { to: opts.to } : {}) }
		])
	);
	log.write(
		...put('tableau', event, 1, {
			id: 'tab-1',
			pools: '',
			seeds: ids,
			...(opts?.to ? { to: opts.to } : {})
		})
	);
	const readTable = () => {
		const st = stages(log.read(), event).find((s) => s.kind === 'de');
		assert.ok(st && st.kind === 'de' && st.table);
		return st.table;
	};
	return { event, log, ids, readTable };
}

test('branchKeys returns all feeder bouts in natural play order for a subtree', () => {
	const { readTable } = setupTableau(16);
	const table = readTable();
	assert.deepEqual(branchKeys(table, '8/1'), ['16/1', '16/2', '8/1']);
	assert.deepEqual(branchKeys(table, '4/2'), ['16/5', '16/6', '16/7', '16/8', '8/3', '8/4', '4/2']);
	assert.equal(unfinishedFeeders(table, '4/2'), 6);
});

test('podOptions and defaultPodOption pick clean pod partitions for available pistes', () => {
	const { readTable } = setupTableau(64);
	const options = podOptions(readTable());
	assert.deepEqual(
		options.map((o) => ({ through: o.through, pods: o.podCount })),
		[
			{ through: 32, pods: 16 },
			{ through: 16, pods: 8 },
			{ through: 8, pods: 4 },
			{ through: 4, pods: 2 }
		]
	);
	// 8 pistes -> 8 pods through L16 (stops before L8)
	assert.equal(defaultPodOption(options, 8)?.through, 16);
	// 4 pistes -> 4 quarters through L8 (stops before Semis)
	assert.equal(defaultPodOption(options, 4)?.through, 8);
	// 12 pistes -> largest <= 12 is 8 pods
	assert.equal(defaultPodOption(options, 12)?.through, 16);
});

test('assignPods stamps every unfinished non-bye bout in each pod onto its piste and is idempotent', () => {
	const { event, log, readTable } = setupTableau(16);
	const table = readTable();
	// 4 pods through L8 (each pod = 2 bouts of L16 + 1 bout of L8 = 3 bouts)
	const writes = assignPods(table, 8, [
		{ piste: '1', referee: 'Ref A', official: 'ref-a' },
		{ piste: '2' },
		{ piste: '3' },
		{ piste: '4' }
	]);
	assert.equal(writes.length, 12);
	for (const w of writes) log.write(...put('where', event, w.place, w.where));

	const after = readTable();
	// Pod 1: 16/1, 16/2, 8/1 all on Piste 1 with Ref A
	const pod1 = after.tables
		.flatMap((r) => r.bouts)
		.filter((b) => ['16/1', '16/2', '8/1'].includes(b.key));
	for (const bout of pod1) {
		assert.equal(bout.where.piste, '1');
		assert.equal(bout.where.referee, 'Ref A');
	}
	// Semi-finals and Final are untouched
	const semis = after.tables.find((r) => r.size === 4)?.bouts ?? [];
	for (const bout of semis) assert.equal(bout.where.piste, '');

	// Re-running assignPods with same config produces zero redundant writes
	assert.deepEqual(
		assignPods(after, 8, [
			{ piste: '1', referee: 'Ref A', official: 'ref-a' },
			{ piste: '2' },
			{ piste: '3' },
			{ piste: '4' }
		]),
		[]
	);
});

test('assignBranch moves target bout and unfinished feeders without touching finished bouts', () => {
	const { event, log, readTable } = setupTableau(16);
	const initial = readTable();
	const firstBout = initial.tables[0]!.bouts[0]!;
	log.write(...put('where', event, firstBout.place, { piste: '1', referee: '' }));
	// Finish 16/1 on Piste 1
	log.write(
		...tableScore(
			event,
			initial.id,
			firstBout.key,
			[firstBout.top!.fencer.id, firstBout.bottom!.fencer.id],
			[15, 10],
			'top'
		)
	);

	// Now move branch 8/1 onto Piste 9: should move 16/2 and 8/1, NOT finished 16/1
	const writes = assignBranch(readTable(), '8/1', { piste: '9', referee: '' });
	assert.deepEqual(
		writes.map((w) => w.place),
		['de/tab-1/16/2', 'de/tab-1/8/1']
	);
	for (const w of writes) assert.equal(w.where.piste, '9');
});

test('autopilotStep keeps pod locality, work-steals when a pod finishes early, and stops before stop-round', () => {
	const { event, log, readTable } = setupTableau(16);
	const t0 = Date.parse('2027-06-01T10:00:00Z');
	const tLater = t0 + 20 * 60_000;

	// Assign 4 pods (L16 -> L8) across Pistes 1..4
	for (const w of assignPods(readTable(), 8, [
		{ piste: '1' },
		{ piste: '2' },
		{ piste: '3' },
		{ piste: '4' }
	])) {
		log.write(...put('where', event, w.place, w.where), new Date(t0).toISOString());
	}

	// While all 4 pistes have ready bouts, autopilot makes zero moves
	const initial = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1', '2', '3', '4'],
		config: { active: true, pistes: ['1', '2', '3', '4'], through: 8, restMinutes: 10 },
		nowMs: tLater
	});
	assert.deepEqual(initial.writes, []);

	// Complete Pod 1 completely (16/1, 16/2, 8/1) so Piste 1 goes idle
	const finish = (key: string) => {
		const bout = readTable()
			.tables.flatMap((r) => r.bouts)
			.find((b) => b.key === key)!;
		log.write(
			...tableScore(
				event,
				'tab-1',
				key,
				[bout.top!.fencer.id, bout.bottom!.fencer.id],
				[15, 11],
				'top'
			),
			new Date(t0).toISOString()
		);
	};
	finish('16/1');
	finish('16/2');
	finish('8/1');

	// Now Piste 1 is idle while Piste 2 has 2 ready bouts queued (16/3 active, 16/4 waiting).
	// Autopilot steals queued 16/4 onto Piste 1, leaving active 16/3 untouched on Piste 2!
	const stolen = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1', '2', '3', '4'],
		config: { active: true, pistes: ['1', '2', '3', '4'], through: 8, restMinutes: 10 },
		nowMs: tLater
	});
	assert.equal(stolen.writes.length, 1);
	assert.equal(stolen.writes[0]?.place, 'de/tab-1/16/4');
	assert.equal(stolen.writes[0]?.where.piste, '1');
});

test('autopilotStep enforces FIE 10-minute rest guard and assigns sticky non-conflicting referee', () => {
	const { event, log, readTable } = setupTableau(8);
	const t0 = Date.parse('2027-06-01T11:00:00Z');
	const table = readTable();

	// Finish 8/1 and 8/2 on Piste 1 with Ref A (no club conflict with f1/f3) at t0
	const b1 = table.tables[0]!.bouts[0]!;
	const b2 = table.tables[0]!.bouts[1]!;
	log.write(...put('where', event, b1.place, { piste: '1', referee: 'Ref A', official: 'ref-a' }));
	log.write(...put('where', event, b2.place, { piste: '2', referee: 'Ref B', official: 'ref-b' }));
	log.write(
		...tableScore(
			event,
			'tab-1',
			b1.key,
			[b1.top!.fencer.id, b1.bottom!.fencer.id],
			[15, 9],
			'top'
		),
		new Date(t0).toISOString()
	);
	log.write(
		...tableScore(
			event,
			'tab-1',
			b2.key,
			[b2.top!.fencer.id, b2.bottom!.fencer.id],
			[15, 8],
			'top'
		),
		new Date(t0).toISOString()
	);

	// 3 minutes later: Semi-final 4/1 (f1 vs f4) is unassigned, but both fencers are still resting!
	const rest = restUntilByFencer(log.read(), event, 10, t0 + 3 * 60_000);
	assert.ok(rest.has(b1.top!.fencer.id));
	const protectedRest = autopilotStep({
		state: log.read(),
		event,
		table: { ...readTable(), minimumRest: 10 },
		venuePistes: ['1'],
		config: { active: true, pistes: ['1'], restMinutes: 0 },
		ignoreRestKeys: new Set(['4/1']),
		nowMs: t0 + 3 * 60_000
	});
	assert.ok(protectedRest.resting.some((r) => r.boutKey === '4/1'));

	const held = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1', '2'],
		config: { active: true, pistes: ['1'], through: 2, restMinutes: 10, stickyRef: true },
		workingRefs: [
			{ id: 'ref-a', label: 'Ref A', club: 'Neutral Club' },
			{ id: 'ref-b', label: 'Ref B', club: 'Club 1' }
		],
		nowMs: t0 + 3 * 60_000
	});
	// 4/1 should be held back as resting, so autopilot skips it and dispatches resting-free 8/3 instead!
	assert.ok(held.resting.some((r) => r.boutKey === '4/1'));
	assert.equal(held.writes.length, 1);
	assert.equal(held.writes[0]?.place, 'de/tab-1/8/3');
	// Sticky referee Ref A stayed on Piste 1 (no club conflict)
	assert.equal(held.writes[0]?.where.official, 'ref-a');

	// After 11 minutes, 4/1 is no longer resting and gets dispatched cleanly onto Piste 1
	const ready = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1'],
		config: { active: true, pistes: ['1'], through: 4, restMinutes: 10, stickyRef: true },
		workingRefs: [
			{ id: 'ref-a', label: 'Ref A', club: 'Club 1' }, // conflicts with f1 (Club 1)!
			{ id: 'ref-c', label: 'Ref C', club: 'Other Club' }
		],
		nowMs: t0 + 11 * 60_000
	});
	assert.deepEqual(ready.resting, []);
	// Dispatch 8/3 or 4/1; if 4/1 is checked with conflict on Ref A, Ref C is picked
	const only4 = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1'],
		config: { active: true, pistes: ['1'], through: 2, restMinutes: 10, stickyRef: true },
		workingRefs: [
			{ id: 'ref-a', label: 'Ref A', club: 'Club 1' },
			{ id: 'ref-c', label: 'Ref C', club: 'Other Club' }
		],
		nowMs: t0 + 11 * 60_000
	});
	// Finish 8/3 and 8/4 so 4/1 is the only ready bout on Piste 1
	assert.equal(only4.writes.length, 1);
	const b3 = table.tables[0]!.bouts[2]!;
	const b4 = table.tables[0]!.bouts[3]!;
	log.write(
		...tableScore(
			event,
			'tab-1',
			b3.key,
			[b3.top!.fencer.id, b3.bottom!.fencer.id],
			[15, 5],
			'top'
		),
		new Date(t0).toISOString()
	);
	log.write(
		...tableScore(
			event,
			'tab-1',
			b4.key,
			[b4.top!.fencer.id, b4.bottom!.fencer.id],
			[15, 6],
			'top'
		),
		new Date(t0).toISOString()
	);
	const semiDispatch = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1'],
		config: { active: true, pistes: ['1'], through: 2, restMinutes: 10, stickyRef: true },
		workingRefs: [
			{ id: 'ref-a', label: 'Ref A', club: 'Club 1' },
			{ id: 'ref-c', label: 'Ref C', club: 'Other Club' }
		],
		nowMs: t0 + 11 * 60_000
	});
	assert.equal(semiDispatch.writes[0]?.place, 'de/tab-1/4/1');
	// Ref A had a Club 1 conflict with f1, so sticky ref fell back to non-conflicting Ref C!
	assert.equal(semiDispatch.writes[0]?.where.official, 'ref-c');
});

test('autopilotStep assigns free referees onto already-pisted bouts and swaps mid-quarter conflicts', () => {
	const { log, event, readTable } = setupTableau(16);
	// Assign 4 quarters to Pistes 1-4; Quarter 1 gets Ref A (Club 1, which conflicts with f1!).
	for (const w of assignPods(readTable(), 8, [
		{ piste: '1', referee: 'Ref A', official: 'ref-a' },
		{ piste: '2' },
		{ piste: '3' },
		{ piste: '4' }
	])) {
		log.write(...put('where', event, w.place, w.where));
	}

	const workingRefs = [
		{ id: 'ref-a', label: 'Ref A', club: 'Club 1' },
		{ id: 'ref-b', label: 'Ref B', club: 'Other B' },
		{ id: 'ref-c', label: 'Ref C', club: 'Other C' }
	];

	// Even with zero idle pistes, Pass 2 swaps Ref A off bout 16/1 (Club 1 conflict) and assigns
	// free refs to Piste 2 and Piste 3 without double-booking onto Piste 4.
	const step = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1', '2', '3', '4'],
		config: {
			active: true,
			pistes: ['1', '2', '3', '4'],
			through: 8,
			restMinutes: 0,
			autoRef: true
		},
		workingRefs
	});

	const w161 = step.writes.find((w) => w.place === 'de/tab-1/16/1');
	assert.ok(w161, 'Expected Ref A to be swapped off conflicting bout 16/1');
	assert.notEqual(w161.where.official, 'ref-a');
	// Only 3 refs total, so at most 3 pistes get assigned (no double-booking onto a 4th).
	const assignedOfficials = step.writes.map((w) => w.where.official);
	assert.equal(new Set(assignedOfficials).size, assignedOfficials.length);
	assert.equal(step.conflicts.length, 0);

	// If ONLY conflicting Ref A is in the event's referee subset, emit a ConflictNotice instead.
	const blocked = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1', '2', '3', '4'],
		config: {
			active: true,
			pistes: ['1', '2', '3', '4'],
			through: 8,
			restMinutes: 0,
			autoRef: true,
			referees: ['ref-a']
		},
		workingRefs
	});
	assert.equal(blocked.conflicts.length, 1);
	assert.equal(blocked.conflicts[0]?.boutKey, '16/1');
	assert.equal(blocked.conflicts[0]?.refereeName, 'Ref A');
});

test('liveBusyReferees and autopilotStep respect referees working in another concurrent event', () => {
	const { log, event, readTable } = setupTableau(8);
	// Add a second concurrent event where ref-a is actively refereeing a DE bout.
	const otherEv = 'ev-other';
	log.write(
		...put('fencer', otherEv, 'o1', {
			given: 'Other',
			family: 'One',
			club: 'Alpha',
			nation: '',
			licence: '',
			rank: 1
		})
	);
	log.write(
		...put('fencer', otherEv, 'o2', {
			given: 'Other',
			family: 'Two',
			club: 'Beta',
			nation: '',
			licence: '',
			rank: 2
		})
	);
	log.write(...put('present', otherEv, 'o1', true));
	log.write(...put('present', otherEv, 'o2', true));
	log.write(...put('rounds', otherEv, [{ kind: 'de', hits: 15, third: false }]));
	log.write(...put('tableau', otherEv, 1, { id: 'tab-2', pools: '', seeds: ['o1', 'o2'] }));
	log.write(
		...put('where', otherEv, 'de/tab-2/2/1', { piste: '9', referee: 'Ref A', official: 'ref-a' })
	);

	assert.equal(liveBusyReferees(log.read()).has('ref-a'), true);

	// Assign Piste 1 to bout 8/1 in ev-1 without a referee.
	log.write(...put('where', event, 'de/tab-1/8/1', { piste: '1', referee: '' }));

	const step = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1'],
		config: { active: true, pistes: ['1'], through: 8, restMinutes: 0, autoRef: true },
		workingRefs: [
			{ id: 'ref-a', label: 'Ref A', club: 'Neutral' },
			{ id: 'ref-b', label: 'Ref B', club: 'Neutral' }
		]
	});

	// Ref A is busy in ev-other, so Ref B must be picked instead.
	const w = step.writes.find((one) => one.place === 'de/tab-1/8/1');
	assert.equal(w?.where.official, 'ref-b');

	// autoRef: false skips referee assignment completely.
	const noAutoRef = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1'],
		config: { active: true, pistes: ['1'], through: 8, restMinutes: 0, autoRef: false },
		workingRefs: [{ id: 'ref-b', label: 'Ref B', club: 'Neutral' }]
	});
	assert.equal(noAutoRef.writes.length, 0);
});

test('fillPodReferees assigns distinct non-conflicting free referees across sections', () => {
	const { log, readTable } = setupTableau(16);
	const opt = podOptions(readTable()).find((o) => o.through === 8)!;
	const picked = fillPodReferees(log.read(), opt.pods, [
		{ id: 'ref-1', label: 'Ref 1', club: 'Club 1' },
		{ id: 'ref-2', label: 'Ref 2', club: 'Club 2' },
		{ id: 'ref-3', label: 'Ref 3', club: 'Club 3' },
		{ id: 'ref-4', label: 'Ref 4', club: 'Club 4' }
	]);
	assert.equal(picked.length, 4);
	// All 4 distinct referees assigned, and Pod 1 (has Club 1 fencer) does not receive Ref 1.
	assert.equal(new Set(picked).size, 4);
	assert.notEqual(picked[0], 'ref-1');

	// With only 3 referees across 4 sections, leave the 4th empty rather than double-booking.
	const partial = fillPodReferees(log.read(), opt.pods, [
		{ id: 'ref-1', label: 'Ref 1', club: 'Club 1' },
		{ id: 'ref-2', label: 'Ref 2', club: 'Club 2' },
		{ id: 'ref-3', label: 'Ref 3', club: 'Club 3' }
	]);
	assert.equal(partial.filter(Boolean).length, 3);
	assert.equal(partial[3], '');
});

test('moving a piste keeps video, judges and call room check-in on the original bout', () => {
	const { event, log, readTable } = setupTableau(16);
	const place = readTable().tables[0]!.bouts[0]!.place;
	const crew = {
		assistants: [
			{ role: 'V' as const, referee: 'Video' },
			{ role: 'A' as const, referee: 'Judge' }
		],
		reported: [true, false] as [boolean, boolean],
		time: '11:30'
	};
	log.write(
		...put('where', event, place, { ...crew, piste: '1', official: 'old', referee: 'Old' })
	);
	const table = readTable();
	for (const changes of [
		assignBranch(table, '8/1', { piste: '3', referee: 'New' }),
		assignPods(table, 8, [{ piste: '3', referee: 'New' }])
	]) {
		assert.deepEqual(changes.find((w) => w.place === place)?.where, {
			...crew,
			piste: '3',
			referee: 'New'
		});
	}
});

const crewRefs = [
	{ id: 'us', label: 'Ref US', nation: 'USA', club: '' },
	{ id: 'us2', label: 'Second US', nation: 'USA', club: '' },
	{ id: 'de', label: 'Ref DE', nation: 'GER', club: '' }
];

test('bulk assignments protect retained crew by ID, name and nationality even outside the selection', () => {
	const { event, log, readTable } = setupTableau(8);
	const place = readTable().ready[0]!.place;
	for (const video of [{ official: 'us', referee: 'Prior name' }, { referee: ' ref  US ' }]) {
		log.write(
			...put('where', event, place, {
				piste: '1',
				referee: '',
				assistants: [{ role: 'V', ...video }]
			})
		);
		const table = { ...readTable(), quarterNeutral: true };
		const opt = podOptions(table)[0]!;
		assert.equal(fillPodReferees(log.read(), opt.pods, crewRefs, table)[0], 'de');
		assert.equal(fillPodReferees(log.read(), opt.pods, [crewRefs[1]!], table, crewRefs)[0], '');
		for (const ref of crewRefs.slice(0, 2)) {
			const target = { piste: '2', referee: ref.label, official: ref.id };
			for (const writes of [
				assignPods(table, opt.through, [target], crewRefs),
				assignBranch(table, '4/1', target, crewRefs)
			]) {
				const moved = writes.find((w) => w.place === place)!.where;
				assert.equal(moved.piste, '2');
				assert.equal(moved.referee, '');
				assert.equal(moved.assistants?.[0]?.referee, video.referee);
			}
		}
	}
});

test('live dispatch reserves video and name-only judges on a different piste', () => {
	const { event, log, readTable } = setupTableau(8);
	const place = readTable().ready[0]!.place;
	log.write(
		...put('where', event, place, {
			piste: '1',
			referee: '',
			assistants: [
				{ role: 'V', official: 'us', referee: 'Ref US' },
				{ role: 'A', referee: ' second   US ' }
			]
		})
	);
	assert.deepEqual(liveBusyReferees(log.read(), crewRefs), new Set(['us', 'us2']));
	const step = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1', '2'],
		config: { active: true, pistes: ['1', '2'] },
		workingRefs: crewRefs
	});
	assert.equal(step.writes.find((w) => w.where.piste === '2')?.where.official, 'de');
});

test('moving a queued bout reserves its assistant before dispatching the next bout', () => {
	const { event, log, readTable } = setupTableau(8);
	for (const [i, b] of readTable().ready.entries()) {
		log.write(
			...put('where', event, b.place, {
				piste: '1',
				referee: '',
				...(i === 1 && { assistants: [{ role: 'A', referee: 'Ref US' }] })
			})
		);
	}
	const step = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['1', '2', '3'],
		config: { active: true, pistes: ['1', '2', '3'] },
		workingRefs: [crewRefs[0]!]
	});
	assert.equal(
		step.writes.find((w) => w.where.piste === '2')?.where.assistants?.[0]?.referee,
		'Ref US'
	);
	assert.ok(!step.writes.some((w) => w.where.official === 'us'));
});

test('autopilot treats spelling variants as one physical piste', () => {
	const { event, log, readTable } = setupTableau(8);
	log.write(...put('where', event, readTable().ready[0]!.place, { piste: 'Red  1', referee: '' }));
	const step = autopilotStep({
		state: log.read(),
		event,
		table: readTable(),
		venuePistes: ['red 1', 'Blue 1', 'BLUE  1'],
		config: { active: true, pistes: [], autoRef: false },
		workingRefs: []
	});
	assert.deepEqual(
		step.writes.map((w) => w.where.piste),
		['Blue 1']
	);
});
