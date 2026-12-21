// L2 §17 and L3 match join. Blank IDs do not contradict a draw, but a
// non-empty ID outside the drawn pair must rule out a live score.
import { joinMatchWithLivePiste } from '../../openpiste/src/feed.ts';
import { Level3Store, buildMatch } from '../../openpiste/src/level3.ts';
let stage = 0;
let leftId = '';
let ok = true;
export function identify(left: 'a' | 'b' | 'c' | '') {
	if (stage !== 0) return;
	leftId = left;
	stage = 1;
}
export function report(right: 'a' | 'b' | 'd' | '') {
	if (stage !== 1) return;
	const store = new Level3Store();
	const match = buildMatch(
		'open',
		{
			match_id: 'm',
			competition_id: 'c',
			phase_id: 'p',
			phase_type: 'pool',
			pool_id: '1',
			piste: '1',
			status: 'R',
			athlete_left_id: 'a',
			athlete_right_id: 'b',
			score_left: 1,
			score_right: 0,
			winner_id: null
		},
		1,
		1000
	);
	store.ingest(match.topic, match.payload);
	const tournament = store.tournaments.get('open');
	const current = tournament?.matches.get('m');
	if (!tournament || !current) {
		ok = false;
		return;
	}
	const side = { status: 'U', yellow_card: false, red_cards: 0, black_card: false };
	const joined = joinMatchWithLivePiste(
		current,
		tournament,
		{
			piste: '1',
			online: true,
			updatedAt: 1002,
			state: 'H',
			apparatusFencers: {
				left: { id: leftId, name: 'P', nation: 'GBR' },
				right: { id: right, name: 'Q', nation: 'GBR' }
			},
			score: { left: { ...side, score: 4 }, right: { ...side, score: 3 }, priority: 'N' }
		},
		2000
	);
	if (leftId === 'c' || right === 'd')
		ok = !joined.live && joined.scoreLeft === 1 && joined.scoreRight === 0;
	if (leftId === 'a' && right === 'b')
		ok = joined.live && joined.scoreLeft === 4 && joined.scoreRight === 3;
	if (leftId === 'b' && right === 'a')
		ok = joined.live && joined.scoreLeft === 3 && joined.scoreRight === 4;
	stage = 2;
}
export const onlyAssignedFencers = () => ok;
