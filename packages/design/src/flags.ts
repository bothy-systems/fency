/// <reference types="vite/client" />
import { flagCode } from '@fency/rules/nations';

const raw = import.meta.glob<string>('../node_modules/flag-icons/flags/4x3/*.svg', {
	eager: true,
	import: 'default',
	query: '?url&no-inline'
});

const urls: Record<string, string> = {};
for (const [path, url] of Object.entries(raw)) {
	const match = /\/([^/]+)\.svg$/.exec(path);
	if (match?.[1]) urls[match[1].toLowerCase()] = url;
}

/** Vite-bundled immutable 4:3 SVG flag URL for an IOC, sub-nation, or ISO code, or ''. */
export function flagUrl(code: string | null | undefined): string {
	if (!code) return '';
	const slug = flagCode(code);
	return slug ? (urls[slug] ?? '') : '';
}
