// What the referee's phone writes for the cards of the bout that is open on it.
import { get, keys, put, type Card } from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import { localDay } from '../competition/competition-helpers.ts';
import type { Run } from './jobs.ts';

type Open = Pick<Run, 'at' | 'boutId'> & { event: { id: string } };

/** A card given in `open`, with its offence group (FIE t.163). A P-card has none. */
export const cardWrite = (
	open: Open,
	by: string,
	id: string,
	fencer: string,
	colour: Card['colour'],
	offence?: Card['offence']
): [string, unknown] =>
	put('card', open.event.id, id, {
		fencer,
		colour,
		at: open.at,
		boutId: open.boutId,
		by,
		...(offence && !colour.startsWith('p-') ? { offence } : {}),
		...(colour === 'black' ? { issued: localDay() } : {})
	});

/** Takes a card of `open` back, unless the organiser has since acted on it. */
export function cardBack(log: State, open: Open, id: string): [string, unknown] | undefined {
	const event = open.event.id;
	const card = get(log, 'card', event, id);
	if (!card || card.appeal || card.reported || log.get(keys.card(event, id))?.length !== 1) return;
	if (card.boutId ? card.boutId !== open.boutId : card.at !== open.at) return;
	return put('card', event, id, null);
}
