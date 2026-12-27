import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entryDefaults, entrySuggestions, type EntryProfile } from './entry-defaults.ts';
import { FORMAT_PRESETS, LOCAL_RULES, competitionRegulations, formatWrite } from './competition.ts';
import { TEAM_FORMAT_PRESETS } from './team.ts';
import { ageIssues } from './eligibility.ts';
import { Log } from './log.ts';

const local = { ...LOCAL_RULES, country: '', category: 'Cadet', start: '2027-04-10', team: false };

test('o.29.2: the same December applies either side of January and changes in August', () => {
	for (const [start, cutoff] of [
		['2026-07-31', '2025-12-31'],
		['2026-08-01', '2026-12-31'],
		['2026-12-31', '2026-12-31'],
		['2027-01-01', '2026-12-31'],
		['2027-07-31', '2026-12-31'],
		['2027-08-01', '2027-12-31']
	] as const)
		assert.equal(entryDefaults({ ...local, start }, [])[0]?.checks.cutoff, cutoff);
	const cadet = entryDefaults(local, [])[0]!;
	assert.equal(cadet.season, '2026/27');
	assert.deepEqual(cadet.checks, {
		minAge: 13,
		issuer: 'FIE',
		authorization: true,
		under: 17,
		cutoff: '2026-12-31'
	});
	assert.deepEqual(ageIssues('2009-12-31', local.start, cadet.checks), ['under']);
	assert.deepEqual(ageIssues('2010-01-01', local.start, cadet.checks), []);
	assert.deepEqual(ageIssues('2014-04-11', local.start, cadet.checks), ['minAge']);
});

test('cadet individual only, junior also team, no guesses for composite categories', () => {
	for (const category of ['U17', 'u 17', 'Under 17', 'Cadet']) {
		assert.equal(entryDefaults({ ...local, category }, [])[0]?.checks.under, 17);
		assert.deepEqual(entryDefaults({ ...local, category, team: true }, []), []);
	}
	for (const category of ['Junior', 'Under 20', 'U20 Team'])
		assert.equal(entryDefaults({ ...local, category, team: true }, [])[0]?.checks.under, 20);
	for (const category of ['Cadet Plate', 'Junior / Senior', 'Y14', 'U140', ''])
		assert.deepEqual(entryDefaults({ ...local, category }, []), []);
	for (const start of ['', '2027-02-29', '2027-4-5', '10/04/2027'])
		assert.deepEqual(entryDefaults({ ...local, start }, []), []);
});

test('local age conventions and domestic memberships are separate options', () => {
	const uk = entryDefaults({ ...local, country: ' gbr ', category: 'Under 14' }, []);
	assert.deepEqual(
		uk.map((d) => d.checks),
		[{ under: 14, cutoff: '2027-01-01' }, { issuer: 'GBR' }]
	);
	assert.deepEqual(
		entryDefaults({ ...local, country: 'USA', category: 'Y14' }, []).map((d) => d.checks),
		[{ issuer: 'USA' }]
	);
	assert.equal(LOCAL_RULES.entryChecks, undefined);
});

test('class and edition restore the configured checks even after clearing, without changing the event', () => {
	for (const [team, formats] of [
		[false, FORMAT_PRESETS],
		[true, TEAM_FORMAT_PRESETS]
	] as const) {
		for (const { regulations } of formats) {
			if (!regulations?.entryChecks) continue;
			// The categories that add to a class's checks are covered in veterans.test.ts.
			const context = {
				...local,
				...regulations,
				entryChecks: undefined,
				category: 'Open',
				team,
				country: 'USA'
			};
			const options = entryDefaults(context, formats);
			assert.deepEqual(
				options.map((o) => o.checks),
				[regulations.entryChecks]
			);
			if (team) assert.equal(options[0]?.checks.perNation, 1);
			assert.deepEqual(entryDefaults({ ...context, edition: 'unknown' }, formats), []);
			assert.equal(context.entryChecks, undefined);
		}
	}
});

test('a different federation, season and cutoff use only configuration and save a snapshot', () => {
	const profile: EntryProfile = {
		name: 'Example',
		categories: ['Youth'],
		country: 'CAN',
		season: { starts: '09-01', cutoff: '03-31' },
		checks: { under: 16, issuer: 'CAN' }
	};
	const ctx = { ...local, country: 'CAN', category: 'Youth' };
	const checks = entryDefaults(ctx, [], [profile])[0]!.checks;
	assert.equal(checks.cutoff, '2027-03-31');
	assert.deepEqual(
		entryDefaults(ctx, [], [{ ...profile, season: { starts: '02-31', cutoff: '03-31' } }]),
		[]
	);
	assert.deepEqual(
		entryDefaults(ctx, [], [{ ...profile, season: { starts: '09-01', cutoff: '02-31' } }]),
		[]
	);
	const log = new Log('offline');
	log.write(
		...formatWrite('event', [{ kind: 'pools', hits: 5 }], { ...LOCAL_RULES, entryChecks: checks })
	);
	profile.checks.under = 18;
	assert.equal(
		entryDefaults({ ...ctx, start: '2027-10-01' }, [], [profile])[0]?.checks.cutoff,
		'2028-03-31'
	);
	assert.deepEqual(
		competitionRegulations(new Log('second', log.entries).read(), 'event').entryChecks,
		{
			under: 16,
			issuer: 'CAN',
			cutoff: '2027-03-31'
		}
	);
});

test('a season correction changes only the cutoff, even with a bespoke minimum and membership', () => {
	const saved = { issuer: 'GBR', minAge: 15, under: 17, cutoff: '2025-12-31' };
	const options = entryDefaults(local, []);
	const result = entrySuggestions(options, saved, saved);
	assert.equal(result.checkSeason, true);
	assert.deepEqual(
		result.suggestions.map((s) => s.checks),
		[{ cutoff: '2026-12-31' }]
	);
	const edited = { ...saved, cutoff: '2024-12-31' };
	assert.deepEqual(entrySuggestions(options, edited, saved), {
		suggestions: [],
		checkSeason: false
	});
});

test('age, membership and custom fields compose in either order without overwriting edits', () => {
	const options = entryDefaults({ ...local, country: 'GBR' }, []);
	const first = entrySuggestions(options, {}).suggestions;
	const age = first.find((o) => o.checks.under)!.checks;
	const member = first.find((o) => o.checks.issuer === 'GBR')!.checks;
	assert.deepEqual(age, { minAge: 13, under: 17, cutoff: '2026-12-31' });
	assert.deepEqual(member, { issuer: 'GBR' });
	assert.deepEqual(
		entrySuggestions(options, member).suggestions.map((o) => o.checks),
		[age]
	);
	assert.ok(entrySuggestions(options, age).suggestions.some((o) => o.checks.issuer === 'GBR'));
	assert.deepEqual(entrySuggestions(options, { ...age, ...member }).suggestions, []);
	assert.deepEqual(entrySuggestions(options, { ...member, minAge: 15 }).suggestions[0]?.checks, {
		under: 17,
		cutoff: '2026-12-31'
	});
});

test('a configured guardian and host limit remain independent of the delegation limit', () => {
	const defaults = [
		{ name: 'Example', checks: { perNation: 4, guardianUnder: 18, host: 'CAN', hostLimit: 8 } }
	];
	assert.deepEqual(
		entrySuggestions(defaults, { perNation: 10 }).suggestions.map((o) => o.checks),
		[{ guardianUnder: 18 }, { host: 'CAN', hostLimit: 8 }]
	);
});

test('an upper age without a season uses day one and preserves a custom cutoff', () => {
	const defaults = entryDefaults(local, [], [{ name: 'Local', checks: { under: 16 } }]);
	assert.deepEqual(
		entrySuggestions(defaults, {}).suggestions.map((s) => s.checks),
		[{ under: 16 }]
	);
	assert.deepEqual(entrySuggestions(defaults, { under: 16 }).suggestions, []);
	assert.deepEqual(entrySuggestions(defaults, { under: 16, cutoff: '2026-05-01' }).suggestions, []);
});
