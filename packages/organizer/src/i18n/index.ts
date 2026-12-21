// Organizer and desktop translations (@fency/organizer/i18n).
// Bundles only English statically and lazy-loads non-English locale chunks on demand.
// On fency.events, the root layout provides the merged catalogue on the same Svelte context symbol
// so useI18n() works in both apps.
import { defineI18n, useI18nContext, type Catalogue, type ExtraLocale } from '@fency/i18n/i18n';
import en from './messages/en.json' with { type: 'json' };

export type OrganizerMessages = typeof en;
export const organizerEnglish = en;

export const organizerLoaders: Record<ExtraLocale, () => Promise<Catalogue>> = {
	es: async () => (await import('./messages/es.json')).default,
	fr: async () => (await import('./messages/fr.json')).default,
	it: async () => (await import('./messages/it.json')).default,
	ja: async () => (await import('./messages/ja.json')).default,
	de: async () => (await import('./messages/de.json')).default,
	nl: async () => (await import('./messages/nl.json')).default,
	hu: async () => (await import('./messages/hu.json')).default,
	pt: async () => (await import('./messages/pt.json')).default,
	zh: async () => (await import('./messages/zh.json')).default,
	pl: async () => (await import('./messages/pl.json')).default,
	ru: async () => (await import('./messages/ru.json')).default,
	sv: async () => (await import('./messages/sv.json')).default,
	da: async () => (await import('./messages/da.json')).default,
	nb: async () => (await import('./messages/nb.json')).default,
	bg: async () => (await import('./messages/bg.json')).default,
	fi: async () => (await import('./messages/fi.json')).default,
	tr: async () => (await import('./messages/tr.json')).default,
	ar: async () => (await import('./messages/ar.json')).default,
	ko: async () => (await import('./messages/ko.json')).default,
	ro: async () => (await import('./messages/ro.json')).default,
	el: async () => (await import('./messages/el.json')).default,
	uk: async () => (await import('./messages/uk.json')).default
};

const { loadLocale, provideI18n } = defineI18n(en, organizerLoaders);

export const loadOrganizerLocale = loadLocale;
export const provideOrganizerI18n = provideI18n;
export const useI18n = () => useI18nContext<OrganizerMessages>();

export function bracketLabels(t: ReturnType<typeof useI18n>['t']) {
	return {
		title: t('direct_elimination_0df0c0'),
		round: t('round_cd9558'),
		finals: t('event_final_rounds'),
		all: t('event_all_rounds'),
		hint: t('bracket_range_hint'),
		placement: t('tableau_section_placement')
	};
}
