import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	FORMAT_PRESETS,
	LOCAL_RULES,
	eventRegulations,
	formatWrite,
	matchingPreset,
	fencers
} from './competition.ts';
import { ageIssues, entryReviews, reviewWrite, type EntryChecks } from './eligibility.ts';
import { put } from './kept.ts';
import { Log } from './log.ts';
import { ARRIVALS_KEY, CAPTAIN_KEY, SCORES_KEY } from './permissions.ts';
import { TEAM_FORMAT_PRESETS } from './team.ts';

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
		const policy = eventRegulations(log.read(), event);
		assert.equal(matchingPreset(preset.rounds, policy), preset.id);
		assert.equal(policy.entryChecks?.perNation, 12);
		log.write(...formatWrite(event, preset.rounds, { ...policy, entryChecks: undefined }));
		log.write(...put('fencer', event, 'p', entrant));
		assert.equal(reviews(log).length, 0);
		assert.equal(matchingPreset(preset.rounds, eventRegulations(log.read(), event)), null);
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
	const log = desk(TEAM_FORMAT_PRESETS[0].entryChecks);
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
