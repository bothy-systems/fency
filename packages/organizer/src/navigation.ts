import type { Readiness } from './event/readiness.ts';
import type { State } from '@fency/rules/kept';
import { createContext } from 'svelte';

/** Local changes can precede the progress returned by the competition API. */
export const [useEventProgress, provideEventProgress] = createContext<{
	overview?: { id: string; tasks: ReadonlyMap<string, Readiness> } | null;
	current: {
		competition: string;
		log: State;
		task: Readiness | null;
		id: string;
		open: (part: string) => void;
	} | null;
}>();
