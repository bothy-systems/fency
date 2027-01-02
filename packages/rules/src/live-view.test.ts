import assert from 'node:assert/strict';
import test from 'node:test';
import { keys, pools, put, tableau, type Fencer } from './competition.ts';
import {
	detectFencerAlerts,
	evaluateLiveUsfa,
	filterTimetable,
	liveScoreForBout,
	matchLiveEntrant,
	publicRefereeRoster,
	relayAnchorId,
	stripAssignments,
	type LiveMachinePiste
} from './live-view.ts';
import { Log } from './log.ts';

const fencer = (id: string, name: string, rating = ''): Fencer => ({
	id,
	given: name.split(' ')[0] ?? name,
	family: name.split(' ').slice(1).join(' '),
	name,
	club: '',
	nation: 'USA',
	licence: '',
	rank: null,
	rating,
	present: true,
	hidden: false
});

const machinePiste = (overrides: Partial<LiveMachinePiste> = {}): LiveMachinePiste => ({
	piste: '3',
	stopwatch: '2:14',
	right: { name: 'GRANT', score: '11' },
	left: { name: 'ZIELINSKI', score: '9' },
	source: 'machine',
	...overrides
});

test('liveScoreForBout matches Cyrano machine scores in either orientation and ignores log fallbacks', () => {
	const live = machinePiste();
	assert.deepEqual(liveScoreForBout([live], '3', 'Oliver GRANT', 'Tomasz ZIELINSKI'), {
		top: '11',
		bottom: '9',
		clock: '2:14'
	});
	// Swapped left/right orientation on machine flips scores to match top/bottom on the bracket.
	assert.deepEqual(liveScoreForBout([live], '3', 'Tomasz ZIELINSKI', 'Oliver GRANT'), {
		top: '9',
		bottom: '11',
		clock: '2:14'
	});
	// Log-only entries are ignored so static bracket scores aren't duplicated as LIVE.
	assert.equal(
		liveScoreForBout([machinePiste({ source: 'log' })], '3', 'Oliver GRANT', 'Tomasz ZIELINSKI'),
		null
	);
	assert.equal(liveScoreForBout([live], '4', 'Oliver GRANT', 'Tomasz ZIELINSKI'), null);
});

test('evaluateLiveUsfa surfaces potential and actual event ratings and earned classifications', () => {
	const field = Array.from({ length: 6 }, (_, i) =>
		fencer(`f${i + 1}`, `Fencer ${i + 1}`, i === 0 ? 'E25' : 'U')
	);
	const pre = evaluateLiveUsfa(
		field,
		new Set(field.map((f) => f.id)),
		null,
		{ country: 'USA', starts: '2026-12-06' },
		{ category: 'Senior', participants: 'individual', format: 'standard' }
	);
	assert.deepEqual(pre.eventRating, { group: 'E1', potential: true });
	assert.equal(pre.earned.size, 0);

	const finalResults = {
		final: true,
		places: field.map((f, index) => ({ place: index + 1, fencer: f, note: '' })),
		unplaced: []
	};
	const done = evaluateLiveUsfa(
		field,
		new Set(field.map((f) => f.id)),
		finalResults,
		{ country: 'USA', starts: '2026-12-06' },
		{ category: 'Senior', participants: 'individual', format: 'standard' }
	);
	assert.deepEqual(done.eventRating, { group: 'E1', potential: false });
	assert.equal(done.earned.get('f1'), 'E26');
});

test('relayAnchorId normalises match IDs into valid HTML anchor IDs', () => {
	assert.equal(relayAnchorId('tab-1/8/1'), 'relay-tab-1-8-1');
	assert.equal(relayAnchorId('tp1:tm1:tm4'), 'relay-tp1-tm1-tm4');
});

test('stripAssignments and publicRefereeRoster project active strips, up-next queues, and referee duties', () => {
	const log = new Log('test');
	const ev1 = 'ev-foil';
	const ev2 = 'ev-epee';
	const rosterFencers = [
		fencer('f1', 'Oliver GRANT'),
		fencer('f2', 'Tomasz ZIELINSKI'),
		fencer('f3', 'Clara MOREAU'),
		fencer('f4', 'Kenji SATO')
	];
	const ids = rosterFencers.map((person) => person.id);
	for (const person of rosterFencers) {
		log.write(keys.fencer(ev1, person.id), {
			given: person.given,
			family: person.family,
			club: 'Salle',
			nation: 'GBR',
			licence: '',
			rank: null
		});
		log.write(keys.present(ev1, person.id), true);
		log.write(keys.fencer(ev2, person.id), {
			given: person.given,
			family: person.family,
			club: 'Club',
			nation: 'FRA',
			licence: '',
			rank: null
		});
		log.write(keys.present(ev2, person.id), true);
	}

	// Event 1: drawn pools on Strip 1 at 09:00 with referee Alice Smith
	log.write(keys.pools(ev1, 1), { id: 'p1', sizes: [4], order: ids });
	const poolPlace = pools(log.read(), ev1, 1)?.pools[0]?.place;
	assert.ok(poolPlace);
	log.write(
		...put('where', ev1, poolPlace, {
			piste: '1',
			time: '09:00',
			referee: 'Alice Smith',
			official: 'ref-1'
		})
	);

	// Event 2: DE table on Strip 3 at 10:00 (live machine) and 10:30 (up next), with video ref Bob
	log.write(keys.rounds(ev2), [{ kind: 'de', hits: 15, third: false }]);
	log.write(keys.tableau(ev2, 1), { id: 't1', pools: '', seeds: ids, third: false });
	const drawnTable = tableau(log.read(), ev2, 1);
	const semi1 = drawnTable?.tables[0]?.bouts[0];
	const semi2 = drawnTable?.tables[0]?.bouts[1];
	assert.ok(semi1 && semi2);
	log.write(
		...put('where', ev2, semi1.place, {
			piste: '3',
			time: '10:00',
			referee: 'Alice Smith',
			official: 'ref-1',
			assistants: [{ role: 'V', referee: 'Bob Video', official: 'ref-2' }]
		})
	);
	log.write(
		...put('where', ev2, semi2.place, {
			piste: '3',
			time: '10:30',
			referee: 'Charlie Adhoc'
		})
	);

	const state = log.read();
	const events = [
		{ id: ev1, name: 'Senior Men’s Foil', address: 'senior-mens-foil' },
		{ id: ev2, name: 'Senior Men’s Épée', address: 'senior-mens-epee' }
	];
	const strips = stripAssignments(state, events, [machinePiste()], {
		defaultDate: '2026-12-06',
		venuePistes: ['1', '3', '5']
	});
	assert.deepEqual(
		strips.map((s) => s.piste),
		['1', '3', '5']
	);
	assert.equal(strips[0]?.current?.kind, 'pool');
	assert.equal(strips[0]?.current?.referee, 'Alice Smith');
	assert.equal(strips[0]?.current?.sides?.[0]?.nation, 'GBR');
	// Pool 1 first bout (1 vs 4): initial seed 1 holds P+ over initial seed 4.
	assert.equal(strips[0]?.current?.sides?.[0]?.pBlack, true);
	assert.equal(strips[0]?.current?.sides?.[1]?.pBlack, undefined);
	assert.equal(strips[1]?.current?.live, true);
	assert.equal(strips[1]?.current?.machine?.clock, '2:14');
	assert.equal(strips[1]?.current?.machine?.rightNation, 'FRA');
	assert.equal(strips[1]?.current?.sides?.[0]?.pBlack, true);
	assert.equal(strips[1]?.current?.machine?.rightPBlack, true);
	assert.equal(strips[1]?.current?.video, 'Bob Video');
	assert.equal(strips[1]?.upNext.length, 1);
	assert.equal(strips[1]?.upNext[0]?.time, '10:30');
	assert.equal(strips[1]?.upNext[0]?.sides?.[0]?.nation, 'FRA');
	assert.equal(strips[1]?.upNext[0]?.sides?.[1]?.pBlack, true);
	assert.equal(strips[2]?.current, null);

	const refs = publicRefereeRoster(
		state,
		events,
		[
			{ id: 'ref-1', name: 'Alice Smith', nation: 'GBR', category: 'A', weapons: 'F, E' },
			{ id: 'ref-2', name: 'Bob Video', nation: 'FRA', category: 'B', weapons: 'E' },
			{ id: 'desk-1', name: 'Desk Helper', desk: true }
		],
		{ defaultDate: '2026-12-06' }
	);
	assert.equal(
		refs.some((r) => r.name === 'Desk Helper'),
		false
	);
	const alice = refs.find((r) => r.name === 'Alice Smith');
	assert.equal(alice?.assignments.length, 2);
	assert.equal(alice?.current?.piste, '1');
	const bob = refs.find((r) => r.name === 'Bob Video');
	assert.equal(bob?.assignments[0]?.role, 'V');
	const charlie = refs.find((r) => r.name === 'Charlie Adhoc');
	assert.equal(charlie?.assignments[0]?.piste, '3');
});

test('detectFencerAlerts ignores initial baseline and emits only changed fencer lines', () => {
	const snap1 = [
		{
			key: 'senior-foil:oliver grant',
			name: 'Oliver GRANT',
			eventName: 'Senior Foil',
			eventAddress: 'senior-foil',
			lines: ['Checked in']
		}
	];
	assert.deepEqual(detectFencerAlerts([], snap1), []);
	assert.deepEqual(detectFencerAlerts(snap1, snap1), []);

	const snap2 = [
		{
			key: 'senior-foil:oliver grant',
			name: 'Oliver GRANT',
			eventName: 'Senior Foil',
			eventAddress: 'senior-foil',
			lines: ['Pool 2 on Piste 4', 'Next bout vs Tomasz ZIELINSKI']
		}
	];
	const alerts = detectFencerAlerts(snap1, snap2);
	assert.equal(alerts.length, 1);
	assert.equal(alerts[0]?.title, 'Oliver GRANT · Senior Foil');
	assert.equal(alerts[0]?.body, 'Pool 2 on Piste 4');
});

test('filterTimetable filters by date, event, strip, active state, and search text', () => {
	const rows = [
		{
			date: '2026-12-06',
			time: '09:00',
			piste: '1',
			eventId: 'e1',
			eventName: 'Men’s Foil',
			kind: 'pool' as const,
			label: 'Pool 1',
			detail: '6 fencers',
			referee: 'Alice Smith',
			done: true
		},
		{
			date: '2026-12-07',
			time: '10:30',
			piste: '4',
			eventId: 'e2',
			eventName: 'Women’s Épée',
			kind: 'de' as const,
			label: 'Table of 16',
			detail: 'Zoë OKAFOR vs Clara MOREAU',
			referee: 'Bob Jones',
			done: false
		}
	];
	assert.equal(filterTimetable(rows, { activeOnly: true }).length, 1);
	assert.equal(filterTimetable(rows, { date: '2026-12-07' }).length, 1);
	assert.equal(filterTimetable(rows, { query: 'zoe' })[0]?.piste, '4');
	assert.equal(filterTimetable(rows, { piste: '1', activeOnly: true }).length, 0);
});

test('matchLiveEntrant finds fencers on teams, matches clubs optionally, folds accents, and hides hidden entrants', () => {
	const team = { name: 'North Club A', club: 'North Club' };
	const members = [{ name: 'Zoë Smith' }, { name: 'Beth Jones' }];

	assert.deepEqual(matchLiveEntrant(team, 'zoe', { members }), {
		matched: true,
		matchedMembers: ['Zoë Smith']
	});
	assert.deepEqual(matchLiveEntrant(team, 'north club a', { members }), {
		matched: true,
		matchedMembers: []
	});
	assert.deepEqual(matchLiveEntrant(team, 'north', { matchClub: false }), {
		matched: true,
		matchedMembers: []
	});
	assert.deepEqual(
		matchLiveEntrant({ name: 'Alpha', club: 'North Club' }, 'north', { matchClub: true }),
		{ matched: true, matchedMembers: [] }
	);
	assert.deepEqual(
		matchLiveEntrant({ name: 'Alpha', club: 'North Club' }, 'north', { matchClub: false }),
		{ matched: false, matchedMembers: [] }
	);
	assert.deepEqual(
		matchLiveEntrant({ name: 'Hidden Team', club: 'Secret', hidden: true }, 'zoe', { members }),
		{ matched: false, matchedMembers: [] }
	);
	assert.deepEqual(
		matchLiveEntrant(team, 'secret', {
			members: [{ name: 'Secret Kid', hidden: true }, { name: 'Visible Kid' }]
		}),
		{ matched: false, matchedMembers: [] }
	);
	assert.deepEqual(matchLiveEntrant({ name: 'Søren Lind', club: '' }, 'søren'), {
		matched: true,
		matchedMembers: []
	});
	assert.deepEqual(matchLiveEntrant({ name: '山田 太郎', club: '' }, '山田'), {
		matched: true,
		matchedMembers: []
	});
});
