// Lightweight en-US terminology & spelling overlay derived from en.json at load time.
// Keeps en.json as the single source of truth (zero duplication across 2,400+ keys) while
// giving US visitors native fencing terminology ("strip", "bout committee", "organizer",
// "license") without touching placeholders, URLs, or UK/Commonwealth locales.
import type { Catalogue, Message } from './core.ts';

const matchCase = (source: string, replacement: string): string => {
	if (source === source.toUpperCase() && source !== source.toLowerCase()) {
		return replacement.toUpperCase();
	}
	const first = source[0];
	if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
		return replacement.slice(0, 1).toUpperCase() + replacement.slice(1);
	}
	return replacement;
};

const RULES: [RegExp, (match: string, ...groups: string[]) => string][] = [
	[/\b(piste)(s?)\b/gi, (m, _stem, plural = '') => matchCase(m, `strip${plural.toLowerCase()}`)],
	[
		/\b(organis)(e|ed|es|er|ers|ing)\b/gi,
		(m, _stem, suffix = '') => matchCase(m, `organiz${suffix.toLowerCase()}`)
	],
	[
		/\b(licenc)(e|es|ed|ing)\b/gi,
		(m, _stem, suffix = '') => matchCase(m, `licens${suffix.toLowerCase()}`)
	],
	[
		/\b(recognis)(e|ed|es|ing)\b/gi,
		(m, _stem, suffix = '') => matchCase(m, `recogniz${suffix.toLowerCase()}`)
	],
	[
		/\b(finalis)(e|ed|es|ing)\b/gi,
		(m, _stem, suffix = '') => matchCase(m, `finaliz${suffix.toLowerCase()}`)
	],
	[
		/\b(honour)(s|ed|ing)?\b/gi,
		(m, _stem, suffix = '') => matchCase(m, `honor${suffix.toLowerCase()}`)
	],
	[
		/\b(colour)(s|ed|ing)?\b/gi,
		(m, _stem, suffix = '') => matchCase(m, `color${suffix.toLowerCase()}`)
	],
	[
		/\b(centre)(s|d)?\b/gi,
		(m, _stem, suffix = '') => matchCase(m, `center${suffix.toLowerCase()}`)
	],
	[/\bDT\b/g, () => 'bout committee']
];

const PROTECTED = /(\{[^}]+\}|https?:\/\/\S+|fency\.\S+|\/\S+)/g;

/** Converts a single English prose string to en-US fencing terminology and spelling. */
export function toAmericanEnglish(text: string): string {
	return text
		.split(PROTECTED)
		.map((part, index) => {
			if (index % 2 === 1) return part;
			let out = part;
			for (const [pattern, replace] of RULES) out = out.replace(pattern, replace);
			return out;
		})
		.join('');
}

function transformMessage(value: Message): Message {
	if (typeof value === 'string') return toAmericanEnglish(value);
	const mapped: Exclude<Message, string> = {
		...(value.ordinal !== undefined ? { ordinal: value.ordinal } : {}),
		other: toAmericanEnglish(value.other)
	};
	if (value.zero !== undefined) mapped.zero = toAmericanEnglish(value.zero);
	if (value.one !== undefined) mapped.one = toAmericanEnglish(value.one);
	if (value.two !== undefined) mapped.two = toAmericanEnglish(value.two);
	if (value.few !== undefined) mapped.few = toAmericanEnglish(value.few);
	if (value.many !== undefined) mapped.many = toAmericanEnglish(value.many);
	return mapped;
}

/** Builds a cached en-US catalogue overlay from the canonical English catalogue. */
export function buildEnUsCatalogue(english: Catalogue): Catalogue {
	const out: Catalogue = {};
	for (const [key, value] of Object.entries(english)) {
		out[key] = transformMessage(value);
	}
	return out;
}

/**
 * Lazily transforms en-US messages on first key access and caches them, avoiding an eager
 * full-catalogue regex pass over 2,400+ entries during browser hydration.
 */
export function createLazyEnUsCatalogue(english: Catalogue): Catalogue {
	const cache: Catalogue = Object.create(null);
	return new Proxy(cache, {
		get(target, prop) {
			if (typeof prop !== 'string') return undefined;
			if (prop in target) return target[prop];
			const source = Object.hasOwn(english, prop) ? english[prop] : undefined;
			if (source === undefined) return undefined;
			const transformed = transformMessage(source);
			target[prop] = transformed;
			return transformed;
		}
	});
}
