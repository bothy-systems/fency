import { localeOf } from '@fency/i18n/i18n';
import { loadOrganizerLocale } from '@fency/organizer/i18n';

/** The app's pages are drawn in its window, from files it carries: no server draws them. */
export const ssr = false;
/** Nor are they made ahead: each address is the one page (vite.config.ts). */
export const prerender = false;

export const load = async () => {
	await loadOrganizerLocale(localeOf(navigator.language.slice(0, 2)));
};
