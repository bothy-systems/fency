// Organizer and desktop translations (@fency/organizer/i18n).
// Bundles only English statically and lazy-loads non-English locale chunks on demand.
// On fency.events, the root layout provides the merged catalogue on the same Svelte context symbol
// so useI18n() works in both apps.
import { defineI18n, useI18nContext, type Catalogue, type ExtraLocale } from '@fency/i18n/i18n';
import en from './messages/en.json' with { type: 'json' };

export type OrganizerMessages = typeof en;
export const organizerEnglish = en;

export const organizerLoaders: Record<ExtraLocale, () => Promise<Catalogue>> = {
	es: async () => (await import('./messages/es.json', { with: { type: 'json' } })).default,
	fr: async () => (await import('./messages/fr.json', { with: { type: 'json' } })).default,
	it: async () => (await import('./messages/it.json', { with: { type: 'json' } })).default,
	ja: async () => (await import('./messages/ja.json', { with: { type: 'json' } })).default,
	de: async () => (await import('./messages/de.json', { with: { type: 'json' } })).default,
	nl: async () => (await import('./messages/nl.json', { with: { type: 'json' } })).default,
	hu: async () => (await import('./messages/hu.json', { with: { type: 'json' } })).default,
	pt: async () => (await import('./messages/pt.json', { with: { type: 'json' } })).default,
	zh: async () => (await import('./messages/zh.json', { with: { type: 'json' } })).default,
	pl: async () => (await import('./messages/pl.json', { with: { type: 'json' } })).default,
	ru: async () => (await import('./messages/ru.json', { with: { type: 'json' } })).default,
	sv: async () => (await import('./messages/sv.json', { with: { type: 'json' } })).default,
	da: async () => (await import('./messages/da.json', { with: { type: 'json' } })).default,
	nb: async () => (await import('./messages/nb.json', { with: { type: 'json' } })).default,
	bg: async () => (await import('./messages/bg.json', { with: { type: 'json' } })).default
};

const { loadLocale, provideI18n } = defineI18n(en, organizerLoaders);

export const loadOrganizerLocale = loadLocale;
export const provideOrganizerI18n = provideI18n;
export const useI18n = () => useI18nContext<OrganizerMessages>();
