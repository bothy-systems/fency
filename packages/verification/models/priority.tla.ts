// FIE t.40 and OPP2 §25.4. No cards, normal identities. V/D must never
// override an opposite drawn priority on a level score.
import { validateEnding, type Bout } from '../../piste/src/bout.ts';
let processed = false;
let safe = true;
export function decide(rightHasPriority: boolean, markedRight: boolean) {
	if (processed) return;
	const side = { score: 14, yellow: false, red: 0, black: false, pCard: null, reserve: false };
	const priority = rightHasPriority ? 'right' : 'left';
	const ending = validateEnding(
		{
			right: { ...side, id: 'Alice', status: markedRight ? 'V' : 'D' },
			left: { ...side, id: 'Bob', status: markedRight ? 'D' : 'V' },
			priority
		},
		{ type: 'I', target: 15, right: { id: 'Alice' }, left: { id: 'Bob' } } as Bout
	);
	safe = ending === null || ending.winner === priority;
	processed = true;
}
export const winnerRespectsDraw = () => safe;

/** FIE t.170. A black card or withdrawal awards the bout to the remaining fencer.
 * Both out requires official review, whatever the score says. */
export function leave(
	right: 'U' | 'A' | 'E' | 'DNS',
	left: 'U' | 'A' | 'E' | 'DNS',
	black: boolean
) {
	if (processed) return;
	const side = { score: 2, yellow: false, red: 0, black: false, pCard: null, reserve: false };
	const result = validateEnding(
		{
			right: { ...side, id: 'Alice', status: right, black },
			left: { ...side, id: 'Bob', status: left, score: 3 },
			priority: null
		},
		{ type: 'I', target: 15, right: { id: 'Alice' }, left: { id: 'Bob' } } as Bout
	);
	const out = black || right !== 'U';
	safe =
		out && left !== 'U' ? result === null : result?.winner === (left === 'U' ? 'left' : 'right');
	processed = true;
}
