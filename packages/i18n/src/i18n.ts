import {
	dates as rawDates,
	mostly as rawMostly,
	WEAPONS,
	GENDERS,
	type Weapon,
	type Gender
} from '@fency/rules/events';
import { locationOf } from '@fency/rules/location';
import { nameOf as rawNation } from '@fency/rules/nations';
import { getContext, setContext } from 'svelte';
import {
	translator,
	interpolate,
	type Catalogue,
	type Message,
	type Parameters as Values
} from './core.ts';
import { localizedPath, locales } from './urls.ts';
import { createLazyEnUsCatalogue } from './en-us.ts';

export type { Catalogue };

export const languages = {
	en: 'English',
	es: 'Español',
	fr: 'Français',
	it: 'Italiano',
	ja: '日本語',
	de: 'Deutsch',
	nl: 'Nederlands',
	hu: 'Magyar',
	pt: 'Português',
	zh: '中文',
	pl: 'Polski',
	ru: 'Русский',
	sv: 'Svenska',
	da: 'Dansk',
	nb: 'Norsk',
	bg: 'Български',
	fi: 'Suomi',
	tr: 'Türkçe',
	ar: 'العربية',
	ko: '한국어',
	ro: 'Română',
	el: 'Ελληνικά',
	uk: 'Українська'
};
export type Locale = keyof typeof languages;
export const directionOf = (locale: Locale) => (locale === 'ar' ? 'rtl' : 'ltr');
export type ExtraLocale = Exclude<Locale, 'en'>;
const isLocale = (value: string): value is Locale => Object.hasOwn(languages, value);
export const localeOf = (value: string): Locale => {
	const normalized = value === 'no' || value === 'nn' ? 'nb' : value;
	return isLocale(normalized) ? normalized : 'en';
};
export const intlLocale = (locale: Locale) =>
	locale === 'en' ? 'en-GB' : locale === 'pt' ? 'pt-PT' : locale;

/**
 * Picks a regional BCP 47 tag matching `locale` from an `Accept-Language` header or browser
 * language string (e.g. `en-US`, `en-CA`, `en-AU`, `fr-CA`, `pt-BR`, `es-MX`), falling back
 * to `intlLocale(locale)` when no matching region is declared.
 */
export function regionalLocaleOf(locale: Locale, header: string | null | undefined): string {
	const fallback = intlLocale(locale);
	if (!header) return fallback;
	const choices = header
		.split(',')
		.map((part, index) => {
			const [tag = '', ...options] = part.trim().split(';');
			const weight = options.find((option) => option.trim().startsWith('q='));
			return { tag: tag.trim(), q: weight ? Number(weight.trim().slice(2)) : 1, index };
		})
		.filter(({ tag, q }) => Boolean(tag) && Number.isFinite(q) && q > 0 && q <= 1)
		.toSorted((a, b) => b.q - a.q || a.index - b.index);
	for (const { tag } of choices) {
		const parts = tag.split('-');
		if (parts[0]?.toLowerCase() !== locale) continue;
		const region = parts.find((part, idx) => idx > 0 && /^[a-z]{2}$/i.test(part));
		if (region) return `${locale}-${region.toUpperCase()}`;
		// Bare language tag (e.g. plain "en") takes precedence over lower-q regional tags.
		return fallback;
	}
	return fallback;
}

/** Enable a language here after its catalogue has been reviewed. */
export const available: Locale[] = [...locales];

type CoreKey =
	| 'under_age'
	| 'category_team'
	| 'pool_number'
	| 'round_pool'
	| 'table_of'
	| 'ordinal'
	| 'category_gender_weapon_e3f036'
	| 'from_to_to_ba318c';

export type BaseCatalogue = Catalogue & Record<CoreKey, Message>;

const I18N_CONTEXT = Symbol('i18n');

function buildI18n<T extends BaseCatalogue>(
	reverseKeys: () => Map<string, keyof T & string>,
	read: () => Locale,
	readIntl: (() => string) | undefined,
	translateFor: (locale: Locale, regional?: string) => ReturnType<typeof translator<T>>
) {
	function path(href: string): string;
	function path(href: string | undefined): string | undefined;
	function path(href: string | undefined) {
		return href === undefined ? undefined : localizedPath(href, read());
	}
	const locale = () => {
		const base = read();
		const explicit = readIntl?.();
		return explicit && explicit.toLowerCase().startsWith(`${base}-`) ? explicit : intlLocale(base);
	};
	const t: ReturnType<typeof translator<T>> = (key, parameters) =>
		translateFor(read(), locale())(key, parameters);
	const label = (value: string, parameters: Values = {}): string => {
		const key = reverseKeys().get(value);
		if (key) return t(key, parameters);
		const age = /^Under (\d+)$/.exec(value);
		if (age) return t('under_age', { age: age[1] });
		const veteran = /^Veteran ([A-D]|\d+)$/.exec(value);
		if (veteran) return `${label('Veteran')} ${veteran[1]}`;
		const team = /^(.*) Team$/.exec(value);
		if (team) return t('category_team', { category: label(team[1] ?? '') });
		const pool = /^Pool (\w+)$/.exec(value);
		if (pool) return t('pool_number', { number: pool[1] });
		const round = /^Round (\d+), pool (\w+)$/.exec(value);
		if (round) return t('round_pool', { round: round[1], pool: round[2] });
		const table = /^Table of (\d+)$/.exec(value);
		return table
			? t('table_of', { count: Number(table[1]) })
			: Object.keys(parameters).length
				? interpolate(value, parameters)
				: value;
	};
	return {
		path,
		get locale() {
			return locale();
		},
		t,
		label,
		get weapons(): Record<string, string> {
			return Object.fromEntries(Object.entries(WEAPONS).map(([key, value]) => [key, label(value)]));
		},
		get genders(): Record<string, string> {
			return Object.fromEntries(Object.entries(GENDERS).map(([key, value]) => [key, label(value)]));
		},
		ordinal: (count: number) => t('ordinal', { count }),
		title: (event: { weapon: Weapon; gender: Gender; category: string }) =>
			t('category_gender_weapon_e3f036', {
				category: label(event.category),
				gender: label(GENDERS[event.gender]),
				weapon: label(WEAPONS[event.weapon])
			}),
		dates: (event: { starts: string; ends: string }) =>
			rawDates(event, locale(), (from, to) => t('from_to_to_ba318c', { from, to })),
		mostly: (rows: Parameters<typeof rawMostly>[0]) => rawMostly(rows, label),
		nameOf: (nation: string) => rawNation(nation, locale()),
		location: (row: Parameters<typeof locationOf>[0]) => locationOf(row, locale())
	};
}

export type I18n<T extends BaseCatalogue> = ReturnType<typeof buildI18n<T>>;

/**
 * Binds an English base catalogue and lazy per-locale loaders into a translator instance.
 * Server entrypoints can pre-register all locales synchronously via registerCatalogue().
 */
export function defineI18n<T extends BaseCatalogue>(
	en: T,
	loaders: Record<ExtraLocale, () => Promise<Catalogue>>
) {
	const catalogues: Partial<Record<Locale, Catalogue>> = { en };
	const pendingLoads = new Map<ExtraLocale, Promise<void>>();
	let enUsCatalogue: Catalogue | null = null;
	const translators = new Map<string, ReturnType<typeof translator<T>>>();
	let keys: Map<string, keyof T & string> | null = null;
	const isKey = (key: string): key is keyof T & string => Object.hasOwn(en, key);

	const reverseKeys = () => {
		if (!keys) {
			keys = new Map<string, keyof T & string>();
			for (const [key, value] of Object.entries(en)) {
				if (typeof value === 'string' && isKey(key) && !keys.has(value)) keys.set(value, key);
			}
		}
		return keys;
	};

	/** Registers a pre-loaded catalogue synchronously (used by server entrypoints). */
	const registerCatalogue = (locale: Locale, catalogue: Catalogue) => {
		catalogues[locale] = catalogue;
		for (const tag of translators.keys()) {
			if (tag === locale || tag.startsWith(`${locale}-`)) translators.delete(tag);
		}
	};

	/** Loads a non-English catalogue chunk on demand so browsers only download the active locale. */
	const loadLocale = async (locale: Locale): Promise<void> => {
		if (locale === 'en' || catalogues[locale]) return;
		let loading = pendingLoads.get(locale);
		if (!loading) {
			loading = loaders[locale]()
				.then((catalogue) => {
					registerCatalogue(locale, catalogue);
				})
				.finally(() => {
					pendingLoads.delete(locale);
				});
			pendingLoads.set(locale, loading);
		}
		await loading;
	};

	const translate = (locale: Locale, regional?: string) => {
		const tag =
			regional && regional.toLowerCase().startsWith(`${locale}-`) ? regional : intlLocale(locale);
		let found = translators.get(tag);
		if (!found) {
			const isUsEnglish = locale === 'en' && tag.toLowerCase() === 'en-us';
			if (isUsEnglish && !enUsCatalogue) enUsCatalogue = createLazyEnUsCatalogue(en);
			const loaded = catalogues[locale];
			const active = isUsEnglish && enUsCatalogue ? enUsCatalogue : (loaded ?? en);
			found = translator(tag, en, active);
			if (loaded || isUsEnglish) translators.set(tag, found);
		}
		return found;
	};

	const createI18n = (read: () => Locale, readIntl?: () => string) =>
		buildI18n(reverseKeys, read, readIntl, translate);
	const provideI18n = (read: () => Locale, readIntl?: () => string) =>
		setContext(I18N_CONTEXT, createI18n(read, readIntl));
	const useI18n = () => getContext<I18n<T>>(I18N_CONTEXT);

	return { registerCatalogue, loadLocale, translate, createI18n, provideI18n, useI18n };
}

export const useI18nContext = <T extends BaseCatalogue>() => getContext<I18n<T>>(I18N_CONTEXT);
