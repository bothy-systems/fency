/** Public translations have stable addresses; private tools keep their existing routes. */
export const locales = [
	'en',
	'es',
	'fr',
	'it',
	'hu',
	'de',
	'ja',
	'pt',
	'nl',
	'zh',
	'pl',
	'ru',
	'sv',
	'da',
	'nb',
	'bg',
	'fi',
	'tr',
	'ar',
	'ko',
	'ro',
	'el',
	'uk'
] as const;
export type Locale = (typeof locales)[number];
const localePrefix = new RegExp(`^/(?:${locales.join('|')})(?=/|[?#]|$)`);
const publicRoots = new Set([
	'',
	'live',
	'archive',
	'fencers',
	'rankings',
	'clubs',
	'coaches',
	'referees',
	'nations',
	'ratings',
	'hands',
	'2026',
	'run',
	'tools',
	'administrate',
	'search',
	'vs',
	'watch',
	'about',
	'contact',
	'privacy',
	'terms'
]);
export function unlocalize(path: string) {
	const stripped = path.replace(localePrefix, '');
	return stripped.startsWith('/') ? stripped : `/${stripped}`;
}
export const publicPath = (path: string) =>
	path.startsWith('/') &&
	!unlocalize(path).startsWith('//') &&
	publicRoots.has(unlocalize(path).split('/')[1] ?? '');
export function localizedPath(path: string, locale: string) {
	if (!path.startsWith('/') || path.startsWith('//') || !publicPath(path.split(/[?#]/)[0] ?? '/'))
		return path;
	const bare = unlocalize(path);
	return locale === 'en' ? bare : `/${locale}${bare.replace(/^\/(?=[?#]|$)/, '')}`;
}
export const pathLocale = (path: string): Locale | undefined =>
	locales.find((locale) => path === `/${locale}` || path.startsWith(`/${locale}/`));
