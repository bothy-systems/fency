import type { Saved } from '../referee-directory.ts';
import { createContext } from 'svelte';
import { printed } from '@fency/rules/competition';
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

/** Formats a referee name for printed sheets, appending club/affiliation when known so WKM can audit conflicts. */
export function printedReferee(
	name: string | undefined,
	officialId: string | undefined,
	people: People
): string {
	const base = printed(name ?? '');
	if (!base) return '';
	const match =
		(officialId ? people.find((p) => p.id === officialId) : undefined) ??
		people.find((p) => p.label.trim().toLowerCase() === (name ?? '').trim().toLowerCase());
	const aff = match?.club?.trim();
	return aff ? `${base} (${aff})` : base;
}
