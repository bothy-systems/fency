/** A catalogue uses whole messages, with named {parameters} and optional CLDR plural forms. */
export type Message =
	| string
	| {
			ordinal?: boolean;
			other: string;
			zero?: string;
			one?: string;
			two?: string;
			few?: string;
			many?: string;
	  };
export type Catalogue = Record<string, Message>;
export type Parameters = Record<string, string | number | null | undefined>;

/** Choose a supported language, respecting q weights and regional variants. */
export function language(
	header: string | null,
	supported: readonly string[],
	fallback: string
): string {
	const choices = (header ?? '')
		.split(',')
		.map((part, index) => {
			const [tag = '', ...options] = part.trim().split(';');
			const weight = options.find((option) => option.trim().startsWith('q='));
			return { tag: tag.toLowerCase(), q: weight ? Number(weight.trim().slice(2)) : 1, index };
		})
		.filter(({ q }) => Number.isFinite(q) && q > 0 && q <= 1)
		.toSorted((a, b) => b.q - a.q || a.index - b.index);
	for (const { tag } of choices) {
		if (tag === '*') return fallback;
		const match =
			supported.find((item) => item.toLowerCase() === tag) ??
			supported.find((item) => item.toLowerCase().split('-')[0] === tag.split('-')[0]);
		if (match) return match;
	}
	return fallback;
}

/** No mutable global language: each request or component owns its translator. */
export function translator<T extends Catalogue>(
	locale: string,
	english: T,
	translated: Partial<Record<keyof T, Message>> | Catalogue = {}
) {
	const plurals = new Intl.PluralRules(locale);
	const ordinals = new Intl.PluralRules(locale, { type: 'ordinal' });
	const englishPlurals = new Intl.PluralRules('en');
	const englishOrdinals = new Intl.PluralRules('en', { type: 'ordinal' });
	return (key: keyof T & string, parameters: Parameters = {}): string => {
		const message = translated[key] ?? english[key];
		if (message === undefined) throw new Error(`Unknown message: ${key}`);
		let text: string;
		if (typeof message === 'string') text = message;
		else {
			const [cardinal, ordinal] =
				translated[key] === undefined ? [englishPlurals, englishOrdinals] : [plurals, ordinals];
			const rules = message.ordinal ? ordinal : cardinal;
			const form = rules.select(typeof parameters.count === 'number' ? parameters.count : 0);
			text = message[form] ?? message.other;
		}
		return interpolate(text, parameters);
	};
}

/** Values stay plain text: the rendering layer escapes them in their final context. */
export function interpolate(text: string, parameters: Parameters = {}): string {
	return text.replace(/\{(\w+)\}/g, (_, name: string) => {
		const value = parameters[name];
		if (!Object.hasOwn(parameters, name)) throw new Error(`Missing parameter ${name} in ${text}`);
		return value == null ? '' : String(value);
	});
}
