import type { Readiness } from './competition/readiness.ts';
import type { State } from '@fency/rules/kept';
import { createContext, flushSync } from 'svelte';

/** Keep the selected tab in view after navigation or rotation without scrolling the page. */
export function revealTab(link: HTMLAnchorElement, active: boolean) {
	const tabs = link.parentElement;
	if (!tabs) return;
	const resize = new ResizeObserver(() => {
		const item = link.getBoundingClientRect();
		const view = tabs.getBoundingClientRect();
		if (item.left < view.left || item.right > view.right - 12) {
			tabs.scrollBy({ left: item.left - view.left - (view.width - item.width) / 2 });
		}
	});
	const update = (selected: boolean) => {
		resize.disconnect();
		if (selected) {
			resize.observe(tabs);
			resize.observe(link);
		}
	};
	update(active);
	return { update, destroy: () => resize.disconnect() };
}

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
