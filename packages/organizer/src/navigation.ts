import type { Readiness } from './event/readiness.ts';
import type { State } from '@fency/rules/kept';
import { createContext, flushSync } from 'svelte';

/** Opening a shell dialog can itself trigger a score correction on blur.
 * Let that confirmation take precedence and leave keyboard focus with it. */
export function canOpenShellDialog() {
	if (typeof document === 'undefined') return true;
	const dialog = 'dialog[open], [aria-modal="true"]';
	if (document.querySelector(dialog)) return false;
	const field = document.activeElement;
	if (field instanceof HTMLInputElement && field.matches('.score-input, table.sheet input')) {
		flushSync(() => field.blur());
		if (document.querySelector(dialog)) return false;
		field.focus({ preventScroll: true });
	}
	return true;
}

/** Local changes can precede the progress returned by the competition API. */
export const [useEventProgress, provideEventProgress] = createContext<{
	routeTitle?: (competition: string, event?: string) => string | undefined;
	overview?: { id: string; tasks: ReadonlyMap<string, Readiness> } | null;
	current: {
		competition: string;
		log: State;
		task: Readiness | null;
		id: string;
		open: (part: string) => void;
	} | null;
}>();
