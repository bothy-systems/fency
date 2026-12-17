import { createContext } from 'svelte';
import type { EventData } from '../data/api.ts';
export type People = EventData['referees'];
export type PickReferee = (person: { referee: string; official: string }) => void;
export type OpenRoster = (name: string, pick?: PickReferee) => void;
export const [getRoster, setRoster] = createContext<{ people: People; open: OpenRoster }>();
