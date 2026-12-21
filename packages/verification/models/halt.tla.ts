import { deliver } from './telemetry.ts';
let done = false;
let ok = true;
export function stop(ms: 0 | 5500 | 60000, mode: 'ordered' | 'duplicate' | 'late' | 'retained') {
	if (done) return;
	const clock = deliver(
		'clock',
		{ time_ms: ms + 500, running: true },
		{ time_ms: ms, running: false },
		mode
	)?.clock;
	ok = clock?.time_ms === ms && !clock.running;
	done = true;
}
export const haltSurvivesRetry = () => ok;
