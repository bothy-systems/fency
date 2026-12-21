import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { adapters, direct } from './catalog.mjs';
import { completion } from './checker.mjs';
const startedAt = performance.now();
const root = import.meta.dirname;
const report = join(root, 'verification-report');
const single = process.argv[2] === 'Bout';
const limit = Number(process.argv[3] ?? 10);
assert(Number.isSafeInteger(limit) && limit >= 3, 'Expected an action bound of at least three');
const messages = 6;
const draw = 15;
const version = JSON.parse(readFileSync(new URL(import.meta.resolve('tla/package.json')))).version;
const cli = join(dirname(fileURLToPath(import.meta.resolve('tla'))), 'cli.js');
const sha =
	process.env.GITHUB_SHA ||
	spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() ||
	'local';
const seed = 42;
const records = [];
const evidence = { sha, version, seed, limit, records, durations: {} };
mkdirSync(report, { recursive: true });
function save() {
	evidence.passed = !process.exitCode;
	evidence.elapsedMs = Math.round(performance.now() - startedAt);
	evidence.command =
		'pnpm --filter @fency/verification run ' + (single ? 'model ' + limit : 'verify');
	const replay = records.filter((r) => r.method === 'Replay');
	const cases = replay.reduce((n, r) => n + (r.count ?? 0), 0);
	const mismatches = replay.reduce((n, r) => n + (r.failures ?? 0), 0);
	const summary = [
		'# Fency verification',
		'',
		`${sha} · tla ${version} · seed ${seed} · Bout bound ${limit} · ${evidence.elapsedMs} ms`,
		'',
		`${cases} replay cases, ${mismatches} mismatches. See results.json for counterexamples and runner errors.`,
		'',
		'| Check | Method | Status | Cases or generated states | Distinct | Depth |',
		'|---|---|---|---:|---:|---:|',
		...records.map(
			(r) =>
				`| ${r.id} | ${r.method} | ${r.error ? (r.failures ? r.failures + ' failed' : 'FAIL') : 'Pass'} | ${r.count ?? r.generated ?? ''} | ${r.distinct ?? ''} | ${r.depth ?? ''} |`
		),
		'',
		...Object.entries(evidence.durations).map(([name, ms]) => `- ${name} took ${ms} ms`),
		'',
		'Reproduce with `' + evidence.command + '`',
		''
	].join('\n');
	writeFileSync(join(report, 'results.json'), JSON.stringify(evidence, null, 2));
	writeFileSync(join(report, 'summary.md'), summary);
	process.stdout.write(`Total ${evidence.elapsedMs} ms. See ${report}/summary.md\n`);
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
				timeout: 600000,
				killSignal: 'SIGKILL',
				maxBuffer: 2 ** 22
			});
			output = result.stdout;
			return output;
		}
		try {
			const results = await run(execute, cwd);
			for (const r of results) {
				records.push({ method, group: id, ...r });
				if (r.error) {
					process.exitCode = 1;
					process.stderr.write(
						`FAIL ${r.id} · ${r.failures}/${r.count} · ${r.invariant} · ${r.error}\n`
					);
				}
			}
			if (results.some((r) => r.error)) return;
			const stats = results[0]?.distinct
				? ' · ' + results[0].distinct + ' distinct states · ' + results[0].generated + ' generated'
				: '';
			process.stdout.write(`PASS ${id} · ${Date.now() - started} ms${stats}\n`);
		} catch (error) {
			const detail = [error.message, error.stdout || output, error.stderr]
				.filter(Boolean)
				.join('\n')
				.slice(-16000);
			records.push({ id, method, exitCode: error.code, error: detail });
			process.stderr.write('FAIL ' + id + ' · ' + (Date.now() - started) + ' ms\n' + detail + '\n');
			process.exitCode = 1;
		} finally {
			evidence.durations[id] = Date.now() - started;
			rmSync(cwd, { recursive: true, force: true });
		}
	});
}

for (const [id, minimum] of Object.entries({
	...direct,
	Bout: [91, 48, limit + 1],
	Delivery: [1 + messages * 2 ** messages, 2 ** messages, messages + 1],
	Handoff: [15 * messages - 12, 5 * messages - 1, messages + 1],
	Review: [32, 18, messages + 1],
	Resolution: [1186, 250, messages + 1]
})) {
	if (single && id !== 'Bout') continue;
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
				readFileSync(path.replace(/\.tla$/, '.cfg'), 'utf8').replace(
					'= 3',
					'= ' + (id === 'Bout' ? limit : messages)
				)
			);
			args.push('-config', cfg);
		}
		const result = completion(await execute(...args), minimum);
		return [{ id, minimum, ...result, transitions: result.generated - 1 }];
	});
}
if (!single) {
	for (const [group, expected] of Object.entries(adapters)) {
		schedule(group, 'Replay', async (execute) => {
			const output = await execute(
				join(root, 'adapters', group + '.mjs'),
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
				if (row.bad !== undefined) row.error = JSON.stringify(row.bad);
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
}
async function worker() {
	const next = commands.shift();
	if (next) {
		await next();
		await worker();
	}
}
await Promise.all([worker(), worker()]);
if (!single && records.filter((r) => r.rejected).length !== 7) {
	records.push({
		id: 'mutations',
		method: 'Negative controls',
		error: 'Expected seven rejected faults'
	});
	process.exitCode = 1;
}
save();
