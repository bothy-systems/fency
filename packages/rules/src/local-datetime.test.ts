import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { formatLocalDeadline, isoToLocalInput, localInputToIso } from './local-datetime.ts';

test('localInputToIso and isoToLocalInput round-trip in America/New_York without UTC drift', () => {
	const out = execFileSync(
		process.execPath,
		[
			'--input-type=module',
			'-e',
			`import { isoToLocalInput, localInputToIso, localTimezoneLabel } from './src/local-datetime.ts';
			const winterIso = localInputToIso('2026-12-10T23:59');
			const summerIso = localInputToIso('2026-07-10T18:30');
			console.log(JSON.stringify({
				winterIso,
				winterBack: isoToLocalInput(winterIso),
				summerIso,
				summerBack: isoToLocalInput(summerIso),
				explicitZ: localInputToIso('2026-12-10T23:59:00Z'),
				tz: localTimezoneLabel('en-US', new Date('2026-12-10T12:00:00Z'))
			}));`
		],
		{
			cwd: new URL('..', import.meta.url),
			env: { ...process.env, TZ: 'America/New_York' },
			encoding: 'utf8'
		}
	);
	const parsed = JSON.parse(out) as {
		winterIso: string;
		winterBack: string;
		summerIso: string;
		summerBack: string;
		explicitZ: string;
		tz: string;
	};
	// 23:59 EST (UTC-5) is 04:59Z the next day; 18:30 EDT (UTC-4) is 22:30Z the same day.
	assert.equal(parsed.winterIso, '2026-12-11T04:59:00.000Z');
	assert.equal(parsed.winterBack, '2026-12-10T23:59');
	assert.equal(parsed.summerIso, '2026-07-10T22:30:00.000Z');
	assert.equal(parsed.summerBack, '2026-07-10T18:30');
	assert.equal(parsed.explicitZ, '2026-12-10T23:59:00.000Z');
	assert.equal(parsed.tz, 'EST');
});

test('localInputToIso handles empty and invalid inputs safely', () => {
	assert.equal(localInputToIso(''), null);
	assert.equal(localInputToIso(null), null);
	assert.equal(localInputToIso('not-a-date'), null);
	assert.equal(localInputToIso('2026-02-31T12:00'), null);
	assert.equal(isoToLocalInput(null), '');
	assert.equal(isoToLocalInput('invalid'), '');
});

test('formatLocalDeadline formats cleanly with and without time', () => {
	const dateOnly = formatLocalDeadline('2026-12-10T23:59:00.000Z', 'en-US', false);
	assert.match(dateOnly, /Dec/);
	const withTime = formatLocalDeadline('2026-12-10T23:59:00.000Z', 'en-US', true);
	assert.match(withTime, /Dec/);
	assert.match(withTime, /:\d{2}/);
});
