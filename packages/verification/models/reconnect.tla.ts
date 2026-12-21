// OpenPiste Level 3: a retry of a result that was already seen before a
// sequence reset must not replace the newer result on the same match.
import { buildMatch, Level3Store } from '../../openpiste/src/level3.ts';
let step = 0;
let previous = 0;
let ok = true;
export function publish(seq: 6 | 25) {
	if (step !== 0) return;
	previous = seq;
	step = 1;
}
export function resume(reset: boolean) {
	if (step !== 1) return;
	const store = new Level3Store();
	const data = {
		match_id: 'm',
		competition_id: 'c',
		phase_id: 'p',
		phase_type: 'pool' as const,
		pool_id: '1',
		piste: '1',
		status: 'R' as const,
		athlete_left_id: 'a',
		athlete_right_id: 'b',
		score_right: 0,
		winner_id: null
	};
	const old = buildMatch('open', { ...data, score_left: 2 }, previous, 2000);
	const fresh = buildMatch('open', { ...data, score_left: 3 }, reset ? 1 : previous + 1, 3000);
	const first = store.ingest(old.topic, old.payload);
	const second = store.ingest(fresh.topic, fresh.payload);
	store.ingest(old.topic, old.payload);
	ok = first && second && store.tournaments.get('open')?.matches.get('m')?.score_left === 3;
	step = 2;
}
export const latestScoreSurvivesRetry = () => ok;
