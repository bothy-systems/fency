import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
	appendFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { adapters, direct } from './catalog.mjs';
import { completion } from './checker.mjs';
const tier = process.argv[2];
const root = import.meta.dirname;
const report = join(root, 'verification-report');
if (tier === 'report') {
	process.stdout.write(readFileSync(join(report, 'summary.md')));
	process.exit(0);
}
const [messages, draw] = { fast: [3, 9], release: [4, 12], nightly: [6, 15] }[tier];
const version = JSON.parse(readFileSync(new URL(import.meta.resolve('tla/package.json')))).version;
const cli = join(dirname(fileURLToPath(import.meta.resolve('tla'))), 'cli.js');
const sha =
	process.env.GITHUB_SHA ||
	spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() ||
	'local';
const seed = 42;
const records = [];
const evidence = { sha, tier, version, seed, messages, draw, records };
mkdirSync(report, { recursive: true });
function save() {
	evidence.passed = !process.exitCode;
	evidence.command =
		(integration
			? 'FENCY_INTEGRATION=$PWD/' +
				relative(process.env.GITHUB_WORKSPACE || dirname(integration) + '/..', integration) +
				' '
			: '') +
		'pnpm --filter @fency/verification run verify:' +
		tier;
	const summary = [
		'# Fency verification',
		'',
		`${tier} · ${sha} · tla ${version} · seed ${seed} · message bound ${messages} · DE up to ${draw}`,
		'',
		'| Check | Method | Status | Cases or generated states | Distinct | Depth |',
		'|---|---|---|---:|---:|---:|',
		...records.map(
			(r) =>
				`| ${r.id} | ${r.method} | ${r.error ? 'FAIL' : 'Pass'} | ${r.count ?? r.generated ?? ''} | ${r.distinct ?? ''} | ${r.depth ?? ''} |`
		),
		'',
		'Rejected controls: ' +
			records
				.map((r) => r.rejected)
				.filter(Boolean)
				.join(', '),
		'',
		'Reproduce with `' + evidence.command + '`',
		''
	].join('\n');
	writeFileSync(join(report, 'results.json'), JSON.stringify(evidence, null, 2));
	writeFileSync(join(report, 'summary.md'), summary);
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
const commands = [];
function schedule(id, method, run) {
	commands.push(async () => {
		const started = Date.now();
		const cwd = mkdtempSync(join(tmpdir(), 'fency-'));
		let output = '';
		async function execute(...args) {
			const result = await promisify(execFile)(process.execPath, args, {
				cwd,
				timeout: tier === 'nightly' ? 600000 : 150000,
				killSignal: 'SIGKILL',
				maxBuffer: 2 ** 22
			});
			output = result.stdout;
			return output;
		}
		try {
			const results = await run(execute, cwd);
			for (const r of results) records.push({ method, group: id, ...r });
			process.stdout.write('PASS ' + id + '\n');
		} catch (error) {
			const detail = [error.message, error.stdout || output, error.stderr]
				.filter(Boolean)
				.join('\n')
				.slice(-16000);
			records.push({ id, method, error: detail });
			process.stderr.write('FAIL ' + id + '\n' + detail + '\n');
			process.exitCode = 1;
		} finally {
			evidence.durations[id] = Date.now() - started;
			rmSync(cwd, { recursive: true, force: true });
		}
	});
}
evidence.durations = {};
for (const [id, minimum] of Object.entries({
	...direct,
	Delivery: [1 + messages * 2 ** messages, 2 ** messages, messages + 1],
	Handoff: [15 * messages - 12, 5 * messages - 1, messages + 1],
	Review: [32, 18, messages + 1]
})) {
	if (tier === 'fast' && ['lastLeg', 'reach', 'directCloud'].includes(id)) continue;
	const native = Object.hasOwn(direct, id);
	schedule(id, native ? 'TLA-ts' : 'TLA+', async (execute, cwd) => {
		const path = resolve(root, 'models', id + '.tla');
		const args = [
			cli,
			path + (native ? '.ts' : ''),
			'-seed',
			String(seed),
			'-workers',
			'1',
			'-noTE'
		];
		if (!native) {
			const cfg = join(cwd, id + '.cfg');
			writeFileSync(
				cfg,
				readFileSync(path.replace(/\.tla$/, '.cfg'), 'utf8').replace('= 3', '= ' + messages)
			);
			args.push('-config', cfg);
		}
		const result = completion(await execute(...args), minimum);
		return [{ id, minimum, ...result, transitions: result.generated - 1 }];
	});
}
const integration = process.env.FENCY_INTEGRATION;
const groups = integration ? { ...adapters, integration: { weights: 139 } } : adapters;
for (const [group, expected] of Object.entries(groups)) {
	schedule(group, 'Replay', async (execute) => {
		const output = await execute(
			group === 'integration' ? integration : join(root, 'adapters', group + '.mjs'),
			String(group === 'enumeration' ? draw : messages)
		);
		const rows = output
			.trim()
			.split('\n')
			.map((line) => JSON.parse(line));
		assert.deepEqual(
			rows.map((row) => row.id),
			Object.keys(expected)
		);
		for (const row of rows) {
			const size = group === 'delivery' ? messages : group === 'handoff' ? 3 : 0;
			const count = size
				? Array.from({ length: messages }, (_, i) => size ** (i + 1)).reduce((a, b) => a + b)
				: row.id === 'drawResults'
					? 2 ** draw - 2
					: expected[row.id];
			assert.equal(row.count, count, row.id);
			assert.equal(row.bad, undefined, row.invariant);
		}
		return rows;
	});
}
schedule('negativeControl', 'Checker test', async (execute, cwd) => {
	const spec = join(cwd, 'Rejected.tla');
	writeFileSync(
		spec,
		`---- MODULE Rejected ----
EXTENDS Naturals
VARIABLE writes
Init == writes = 0
Next == writes' = writes + 1
Once == writes <= 1
====
`
	);
	writeFileSync(join(cwd, 'Rejected.cfg'), 'INIT Init\nNEXT Next\nINVARIANT Once\n');
	await assert.rejects(
		execute(cli, spec, '-noTE', '-seed', String(seed), '-workers', '1'),
		(error) => {
			assert.equal(error.code, 12);
			assert.match(error.stdout, /Invariant Once is violated/);
			assert.match(error.stdout, /writes = 2/);
			return true;
		}
	);
	return [{ id: 'negativeControl', count: 1 }];
});
async function worker() {
	const next = commands.shift();
	if (next) {
		await next();
		await worker();
	}
}
await Promise.all([worker(), worker()]);
if (records.filter((r) => r.rejected).length !== 7) {
	records.push({
		id: 'mutations',
		method: 'Negative controls',
		error: 'Expected seven rejected faults'
	});
	process.exitCode = 1;
}
save();
