import { createContext } from 'svelte';
import type { CompetitionProgress } from './organizer.ts';

/** Local changes can precede the progress returned by the competition API. */
export const [useEventProgress, provideEventProgress] = createContext<{
	current: { id: string; progress: CompetitionProgress } | null;
}>();
