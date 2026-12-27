import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	FORMAT_PRESETS,
	LOCAL_RULES,
	competitionRegulations,
	formatWrite,
	matchingPreset,
	fencers
} from './competition.ts';
import { ageIssues, entryReviews, reviewWrite, type EntryChecks } from './eligibility.ts';
import { put } from './kept.ts';
import { Log } from './log.ts';
import { ARRIVALS_KEY, CAPTAIN_KEY, SCORES_KEY } from './permissions.ts';
import { matchingTeamPreset, TEAM_FORMAT_PRESETS } from './team.ts';

const event = '00000000-0000-0000-0000-000000000002';
const start = '2027-06-05';
const entrant = {
	family: 'Example',
	given: 'Ada',
	nation: 'GBR',
	club: '',
	licence: '123',
	dob: '2014-06-05',
	rank: null
};
function desk(checks?: EntryChecks) {
	const log = new Log('a');
	log.write(
		...formatWrite(event, [{ kind: 'pools', hits: 5 }], { ...LOCAL_RULES, entryChecks: checks })
	);
	return log;
}
const reviews = (log: Log, team = false) => entryReviews(log.read(), event, start, team);

test('o.29 first-day birthday, separate season boundary, majority and incomplete dates', () => {
	const policy = { minAge: 13, under: 17, cutoff: '2026-12-31', guardianUnder: 18 };
	assert.deepEqual(ageIssues('2014-06-05', start, policy), ['guardianUnder']);
	assert.deepEqual(ageIssues('6.6.2014', start, policy), ['minAge', 'guardianUnder']);
	assert.deepEqual(ageIssues('2009', start, policy), ['under', 'dob']);
	assert.deepEqual(ageIssues('2010', start, policy), ['guardianUnder']);
	assert.deepEqual(ageIssues('2014', start, policy), ['dob', 'guardianUnder']);
	assert.deepEqual(ageIssues('2009-06-05', start, policy), ['under']);
	for (const invalid of ['2014-02-29', '2033', '', undefined])
		assert.deepEqual(ageIssues(invalid, start, policy), ['dob']);
	assert.deepEqual(ageIssues('2012-02-29', '2025-02-28', { minAge: 13 }), ['minAge']);
	assert.deepEqual(ageIssues('2012-02-29', '2025-03-01', { minAge: 13 }), []);
	assert.deepEqual(ageIssues(undefined, start, {}), []);
});

test('saved properties control reviews, never a preset name, including on old files', () => {
	for (const preset of FORMAT_PRESETS.filter((p) => p.regulations?.entryChecks)) {
		const log = new Log('test');
		log.write(...formatWrite(event, preset.rounds, preset.regulations));
		const policy = competitionRegulations(log.read(), event);
		assert.equal(matchingPreset(preset.rounds, policy), preset.id);
		assert.deepEqual(policy.entryChecks, preset.regulations?.entryChecks);
		log.write(...formatWrite(event, preset.rounds, { ...policy, entryChecks: undefined }));
		log.write(...put('fencer', event, 'p', entrant));
		assert.equal(reviews(log).length, 0);
		assert.equal(matchingPreset(preset.rounds, competitionRegulations(log.read(), event)), null);
	}
	const log = desk({ minAge: 14 });
	log.write(...put('fencer', event, 'p', entrant));
	assert.deepEqual(reviews(log)[0]?.issues, ['minAge']);
});

test('o.61.6 a unique linked number still requires verification and a separate entry authorization', () => {
	const log = desk({ issuer: 'FIE', authorization: true });
	for (const [id, extras] of [
		['a', ['FIE432']],
		['b', ['FIE432', 'FIE654']],
		['c', []]
	] as const)
		log.write(...put('fencer', event, id, { ...entrant, federationKeys: ['GBR123', ...extras] }));
	assert.deepEqual(
		reviews(log).map((r) => r.issues),
		[
			['licence', 'authorization'],
			['issuer', 'authorization'],
			['issuer', 'authorization']
		]
	);
});

test('o.62 flag the whole delegation, count registered entries, support host exceptions', () => {
	const log = desk({ perNation: 1, host: 'GBR', hostLimit: 2 });
	for (const [id, nation] of [
		['a', 'GBR'],
		['b', 'gbr'],
		['c', 'USA'],
		['d', 'USA'],
		['e', '']
	] as const)
		log.write(...put('fencer', event, id, { ...entrant, nation }));
	log.write(...put('present', event, 'a', true));
	assert.deepEqual(
		reviews(log).map((r) => r.issues),
		[['perNation'], ['perNation'], ['nation']]
	);
	log.write(...put('fencer', event, 'c', null));
	assert.deepEqual(
		reviews(log).map((r) => r.issues),
		[['nation']]
	);
});

test('o.41 quota counts teams, age and licence checks follow each member, empty squads stay pending', () => {
	const log = desk(TEAM_FORMAT_PRESETS[0].regulations.entryChecks);
	const team = { name: 'North', nation: 'GBR', club: '', rank: null };
	log.write(...put('team', event, 'x', team));
	assert.equal(reviews(log, true)[0]?.empty, true);
	for (const id of ['a', 'b']) log.write(...put('member', event, 'x', id, entrant));
	assert.equal(reviews(log, true).length, 2);
	assert.ok(reviews(log, true).every((r) => r.total === 1 && !r.issues.includes('perNation')));
	log.write(...put('team', event, 'y', { ...team, name: 'South' }));
	assert.ok(reviews(log, true).every((r) => r.issues.includes('perNation')));
});

test('reviews survive offline reload and check-in, but not new evidence or conflicting decisions', () => {
	const log = desk({ issuer: 'FIE' });
	log.write(...put('fencer', event, 'a', entrant));
	const row = reviews(log)[0]!;
	assert.equal(reviewWrite(event, row, ' ', 100), undefined);
	const write = reviewWrite(event, row, 'Desk', 100)!;
	for (const re of [ARRIVALS_KEY, CAPTAIN_KEY, SCORES_KEY]) assert.equal(re.test(write[0]), false);
	assert.ok(!JSON.stringify(write).includes(entrant.dob));
	log.write(...write);
	const copy = new Log('b', log.entries);
	assert.equal(reviews(copy)[0]?.review?.by, 'Desk');
	assert.equal(fencers(copy.read(), event)[0]?.present, false);
	copy.write(...put('present', event, 'a', true));
	assert.equal(reviews(copy)[0]?.review?.by, 'Desk');
	assert.equal(entryReviews(copy.read(), event, '2027-06-06', false)[0]?.review, undefined);
	log.write(...reviewWrite(event, row, 'Desk A', 200)!);
	copy.write(...reviewWrite(event, row, 'Desk B', 220)!);
	copy.merge(log.entries);
	assert.equal(reviews(copy)[0]?.conflict, true);
	assert.equal(reviews(copy)[0]?.review, undefined);
	log.write(...put('fencer', event, 'a', { ...entrant, licence: 'FIE999' }));
	assert.equal(reviews(log)[0]?.review, undefined);
});

test('unresolved evidence stays pending even when the first head passes', () => {
	const a = desk({ minAge: 13 });
	const b = new Log('b', a.entries);
	a.write(...put('fencer', event, 'p', { ...entrant, dob: '2001' }));
	b.write(...put('fencer', event, 'p', { ...entrant, dob: '2020' }));
	a.merge(b.entries);
	const row = reviews(a)[0]!;
	assert.equal(row.conflict, true);
	assert.equal(reviewWrite(event, row, 'Official', 1), undefined);
});

test('host-only quotas require a nation and quota-only teams need no roster', () => {
	const log = desk({ host: 'GBR', hostLimit: 1 });
	for (const name of ['North', 'South', 'Unknown'])
		log.write(
			...put('team', event, name, {
				name,
				nation: name === 'Unknown' ? '' : 'GBR',
				club: '',
				rank: null
			})
		);
	const rows = reviews(log, true);
	assert.deepEqual(
		rows.map((r) => r.issues),
		[['perNation'], ['perNation'], ['nation']]
	);
	for (const row of rows) log.write(...reviewWrite(event, row, 'Official', 1)!);
	assert.ok(reviews(log, true).every((row) => row.review));
});

test('delegation references stay small and a change of membership reopens review', () => {
	const log = desk({ perNation: 1 });
	for (let i = 0; i < 100; i++) log.write(...put('fencer', event, 'entry-' + i, entrant));
	const row = reviews(log)[0]!;
	assert.ok(row.basis.length < 500);
	log.write(...reviewWrite(event, row, 'Official', 1)!);
	assert.ok(reviews(log)[0]?.review);
	log.write(...put('fencer', event, 'entry-99', null));
	log.write(...put('fencer', event, 'new', entrant));
	assert.equal(reviews(log)[0]?.review, undefined);
});

test('international team presets: video from T16, rest and neutral referees (o.99.10, o.105, t.51)', () => {
	for (const id of ['team_world_cup', 'team_worlds']) {
		const de = TEAM_FORMAT_PRESETS.find((p) => p.id === id)?.rounds[0];
		assert.ok(de?.kind === 'de' && 'videoFrom' in de);
		assert.deepEqual([de.videoFrom, de.minimumRest, de.quarterNeutral], [16, 10, true]);
	}
});

test('team presets round trip all regulations and recognise custom checks', () => {
	for (const p of TEAM_FORMAT_PRESETS) {
		const log = desk();
		const rounds = p.rounds.map((r) => ({ ...r }));
		log.write(...formatWrite(event, rounds, p.regulations));
		const saved = competitionRegulations(log.read(), event);
		assert.equal(matchingTeamPreset(rounds, saved), p.id);
		assert.equal(matchingTeamPreset(rounds, { ...saved, entryChecks: { minAge: 9 } }), null);
	}
});

test('v0.1.510 quota reviews still match exactly the same delegation', () => {
	const log = desk({ perNation: 1 });
	for (const id of ['z', 'a']) log.write(...put('fencer', event, id, entrant));
	const row = reviews(log)[0]!;
	const legacy = row.basis.replace(/"[a-f0-9]{64}"/, '["a","z"]');
	assert.notEqual(legacy, row.basis);
	log.write(
		...put('entryReview', event, row.entry, row.id, { by: 'Legacy', at: 1, basis: legacy })
	);
	assert.equal(reviews(log)[0]?.review?.by, 'Legacy');
	log.write(...put('fencer', event, 'q', entrant));
	assert.equal(reviews(log)[0]?.review, undefined);
});
