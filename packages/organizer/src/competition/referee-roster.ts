import type { Saved } from '../referee-directory.ts';
import { createContext } from 'svelte';
import { printed } from '@fency/rules/competition';
import { parseWeapons } from '@fency/rules/referee-draw';
import type { EventData } from '../data/api.ts';
export type People = EventData['referees'];
export type PickReferee = (person: { referee: string; official: string }) => void;
export type OpenRoster = (name: string, pick?: PickReferee) => void;
export const [getRoster, setRoster] = createContext<{
	people: People;
	open: OpenRoster;
	saved: Saved[];
	addSaved: (person: Saved) => Promise<People[number] | undefined>;
}>();

const NAMED_PISTE = /^(piste|bahn|strip|planche|pedana|final)/i;

/** Avoids redundant prefixes such as "Bahn Finalbahn" or "Piste Piste 1". */
export function formatPiste(
	piste: string | undefined,
	formatNumber: (value: string) => string
): string {
	const clean = (piste ?? '').trim();
	if (!clean) return '';
	return NAMED_PISTE.test(clean) ? clean : formatNumber(clean);
}

/** Formats a referee name for printed sheets, with their nation (FIE t.50.7), regional division and club when known. */
export function printedReferee(
	name: string | undefined,
	officialId: string | undefined,
	people: People
): string {
	const raw = printed(name ?? '');
	if (!raw) return '';
	const base = raw.replace(/\b([A-ZÄÖÜ]\.) /g, '$1\u00A0');
	const match =
		(officialId ? people.find((p) => p.id === officialId) : undefined) ??
		people.find((p) => p.label.trim().toLowerCase() === (name ?? '').trim().toLowerCase());
	const aff = [match?.nation?.trim(), match?.division?.trim(), match?.club?.trim()]
		.filter(Boolean)
		.join('\u00A0· ');
	return aff ? `${base} (${aff})` : base;
}

/** Localizes FIE/national referee licence categories (A/B/P/N/CN) for roster display. */
export function formatRefereeCategory(
	code: string | undefined,
	t: (
		key:
			| 'referee_category_fie_a'
			| 'referee_category_fie_b'
			| 'referee_category_fie_p'
			| 'referee_category_national'
	) => string
): string {
	const c = (code ?? '').trim().toUpperCase();
	if (!c) return '';
	if (c === 'A' || c === 'FIE A') return t('referee_category_fie_a');
	if (c === 'B' || c === 'FIE B') return t('referee_category_fie_b');
	if (c === 'P' || c === 'FIE P') return t('referee_category_fie_p');
	if (c === 'N') return t('referee_category_national');
	return c;
}

/** Localizes weapon codes/names (F/E/S) for roster and dropdown display. */
export function formatRefereeWeapons(
	raw: string | undefined,
	t: (key: 'foil_9fe463' | 'epee_5766e0' | 'sabre_a12a31') => string
): string {
	return parseWeapons(raw)
		.map((code) =>
			code === 'F' ? t('foil_9fe463') : code === 'E' ? t('epee_5766e0') : t('sabre_a12a31')
		)
		.join(' · ');
}
