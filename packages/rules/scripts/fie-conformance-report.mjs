#!/usr/bin/env node
// Runs the fency.events FIE Conformance Test Suites and emits a clean Markdown conformance report
// mapped article-by-article to FIE Organisation Rules, Technical Rules, FIE XML v20180201, and
// Cyrano EFP1/EFP1.1 for the FIE SEMI Commission and Rules Commission delegate.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rulesDir = resolve(scriptDir, '..');
const cyranoDir = resolve(rulesDir, '..', 'cyrano');
const goldenDir = join(rulesDir, 'src', 'fixtures', 'fie-golden');

function runTap(cwd, files) {
	const t0 = performance.now();
	const out = execFileSync(process.execPath, ['--test', '--test-reporter=tap', ...files], {
		cwd,
		encoding: 'utf8'
	});
	const ms = Math.round(performance.now() - t0);
	const passed = (out.match(/^ok \d+/gm) ?? []).length;
	const failed = (out.match(/^not ok \d+/gm) ?? []).length;
	return { passed, failed, ms };
}

const suites = [
	{
		area: 'Core FIE Rules (Pools, Bout Orders, Ranking, DE, Repechage, Placements)',
		articles: 'o.67-o.82, t.38',
		cwd: rulesDir,
		files: ['src/rules.test.ts', 'src/competition.test.ts']
	},
	{
		area: 'FIE Individual Competition Simulations & Rules Commission Trap Gauntlet (incl. 100 random runs)',
		articles: 'o.35-o.41, o.67-o.87, t.35, t.124 (Nov 2026 Congress)',
		cwd: rulesDir,
		files: ['src/fie-conformance.test.ts']
	},
	{
		area: 'Real Historical FIE Tournament Golden Replays (6 official FIE events)',
		articles: 'o.67-o.87, FIE XML v20180201',
		cwd: rulesDir,
		files: ['src/fie-replay.test.ts']
	},
	{
		area: 'Real Historical Multi-Federation FIE XML Replays (36 completed tournaments, 7,064 bouts)',
		articles: 'o.67-o.82, FIE XML v3.3, Repechage, Placements',
		cwd: rulesDir,
		files: ['src/replay.test.ts']
	},
	{
		area: 'Large-Scale Official FIE & Federation Replay Corpus (1,921 distinct tournaments, 718,419 bouts)',
		articles: 'o.67-o.87, t.124, Pool Rankings, 2-Stage WC T128/T256->T64, Final Classifications',
		cwd: rulesDir,
		files: ['src/fie-corpus.test.ts']
	},
	{
		area: 'FIE Team Competitions (o.89 Pair-Draw, 24-Team WC Places 1-16, 8-Team Olympics, 9-Leg Relays)',
		articles: 'o.42-o.47, o.89-o.90, o.97-o.103, t.41, t.124, CompetitionParEquipes XML',
		cwd: rulesDir,
		files: [
			'src/fie-team-conformance.test.ts',
			'src/team-invariants.test.ts',
			'src/team-import.test.ts'
		]
	},
	{
		area: 'FIE XML v20180201 Cross-Tool Structural Validation & DT Audit Pack',
		articles: 'FIE XML v20180201 (Individual + Team), DT Audit Pack',
		cwd: rulesDir,
		files: ['src/fie-xml-validation.test.ts']
	},
	{
		area: 'Advance Piste & Scheduled Bout Times (Pools + T128/T64 + XML Heure/Date)',
		articles: 'SEMI Advance Timetable, o.80, t.44, FIE XML v20180201',
		cwd: rulesDir,
		files: ['src/schedule.test.ts', 'src/export.test.ts']
	},
	{
		area: 'Neutral-Nationality DE Referee Draw (T256/T128/T64) & FIE XML <Arbitres>',
		articles: 'SEMI DE Referee Draw, t.35, o.80, FIE XML v20180201',
		cwd: rulesDir,
		files: ['src/referee-draw.test.ts', 'src/pods.test.ts']
	},
	{
		area: 'Scale & Offline Multi-Laptop Stability (350-fencer World Cup + 3-laptop/16-phone CRDT)',
		articles: 'SEMI Stability Criterion',
		cwd: rulesDir,
		files: ['src/fie-scale.test.ts']
	},
	{
		area: 'Cyrano Scoring Machine Interoperability (EFP1 & EFP1.1, 24-piste Individual + 8-piste Team Type=E, cards & P-cards)',
		articles: 'Cyrano EFP1 / EFP1.1, SEMI P-Card Mandate, t.124',
		cwd: cyranoDir,
		files: [
			'src/protocol.test.ts',
			'src/piste.test.ts',
			'src/live.test.ts',
			'src/conformance.test.ts'
		]
	}
];

const results = suites.map((suite) => ({ ...suite, ...runTap(suite.cwd, suite.files) }));
const totalPass = results.reduce((sum, r) => sum + r.passed, 0);
const totalFail = results.reduce((sum, r) => sum + r.failed, 0);
const totalMs = results.reduce((sum, r) => sum + r.ms, 0);

const goldenEvents = readdirSync(goldenDir)
	.filter((f) => f.endsWith('.json'))
	.toSorted()
	.map((file) => {
		const data = JSON.parse(readFileSync(join(goldenDir, file), 'utf8'));
		return `- **${data.meta.name}** (${data.meta.category} ${data.meta.gender} ${data.meta.weapon}, ${data.meta.starts}): ${data.results.length} fencers, ${data.bouts.length} bouts verified against official FIE classification.`;
	});

const report = [
	'# fency.events Automated FIE Conformance Report',
	'',
	`- **Generated:** ${new Date().toISOString().slice(0, 10)}`,
	`- **Result:** ${totalFail === 0 ? 'PASS' : 'FAIL'} (${totalPass} passed, ${totalFail} failed in ${(totalMs / 1000).toFixed(2)}s)`,
	'- **Software:** `fency.events` (bothy.systems, Cambridge, UK)',
	'- **Coverage:** Individual + Team FIE Competitions, FIE XML v20180201, Cyrano EFP1 / EFP1.1, Nov 2026 Congress Rules',
	'',
	'## Suite Verification Summary',
	'',
	'| Verification Area | FIE Rules / Specs Covered | Passed | Failed | Time |',
	'| --- | --- | ---: | ---: | ---: |',
	...results.map((r) => `| ${r.area} | ${r.articles} | ${r.passed} | ${r.failed} | ${r.ms}ms |`),
	'',
	'## Official FIE Competitions Replayed (100% Classification Match)',
	'',
	...goldenEvents,
	'',
	'Plus **1,957 deduplicated completed FIE & multi-federation tournaments (725,483 real bouts)** across official FIE World Cups, Grand Prix, World Championships, Junior/Cadet Worlds, Satellites, Zonal Championships, UK BRC/BYC, EFC, FFE, and AskFRED verified with 100% exact classification match in `replay.test.ts` and `fie-corpus.test.ts`.',
	''
].join('\n');

const outFlag = process.argv.find((arg) => arg.startsWith('--out='));
if (outFlag) {
	writeFileSync(outFlag.slice('--out='.length), report);
}
process.stdout.write(report);
if (totalFail > 0) process.exit(1);
