// A competition is a log of what was set: a pool's layout, a bout's score, a fencer checked in.
// Each laptop keeps the whole log and reads the competition's state from it (apps/fency/docs/events.md).
//
// Laptops merge by putting their entries together, in any order, any number of times. An entry
// names the entries for its key that its laptop had seen, and so replaces: only for its own key,
// so no entry can take away another key's (#226). What nothing replaces is the key's value. Two laptops that set the same key apart both stay, and whoever reads it
// sees both and picks: no clock decides, and nothing is dropped.

export type Entry = {
	/** The laptop and its count of entries, which sorts: `a/000012`. */
	id: string;
	key: string;
	value: unknown;
	/** The entries for this key that this one was written over. */
	replaces: string[];
	/** The laptop's clock, to show people. Never used to decide anything. */
	at: string;
};

// Pasted text can contain NUL or lone surrogates, which cannot be stored online (#977).
// Canonicalise values on both sides of sync, never ids, keys or replacement links.
const cleanText = (value: unknown): unknown => {
	if (typeof value === 'string') return value.replaceAll('\0', '').toWellFormed();
	if (!value || typeof value !== 'object') return value;
	const entries = Object.entries(value);
	const cleaned = entries.map(([key, item]) => [key, cleanText(item)] as const);
	if (cleaned.every(([, item], index) => item === entries[index]?.[1])) return value;
	return Array.isArray(value) ? cleaned.map(([, item]) => item) : Object.fromEntries(cleaned);
};

export const cleanEntry = <T extends { value?: unknown }>(entry: T): T => {
	const value = cleanText(entry.value);
	return value === entry.value ? entry : { ...entry, value };
};

/** A key is empty, settled or awaiting an explicit choice between concurrent writes. */
export type KeyState =
	| { kind: 'empty'; heads: readonly [] }
	| { kind: 'settled'; heads: readonly [Entry] }
	| { kind: 'conflict'; heads: readonly Entry[] };
const emptyKey: KeyState = { kind: 'empty', heads: [] };

/** Apply an unseen log entry. Replacement links are indexed per key by Log.
 * A late ancestor still retires its parents, even when it has already been
 * superseded itself. All laptops order concurrent entries by the same IDs. */
export function advanceKey(state: KeyState, entry: Entry, superseded: boolean): KeyState {
	const heads = state.heads.filter((head) => !entry.replaces.includes(head.id));
	if (!superseded) heads.push(entry);
	if (!heads.length) return emptyKey;
	if (heads.length === 1 && heads[0]) return { kind: 'settled', heads: [heads[0]] };
	return {
		kind: 'conflict',
		heads: heads.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
	};
}

/** A choice is valid only for the exact alternatives the user reviewed. */
export function reviewedChoice(
	heads: readonly Entry[],
	shown: readonly string[],
	selected: string
) {
	if (
		heads.length < 2 ||
		heads.length !== shown.length ||
		heads.some((head, i) => head.id !== shown[i])
	)
		return;
	return heads.find((head) => head.id === selected);
}

export class Log {
	readonly device: string;
	#entries = new Map<string, Entry>();
	#replaced = new Map<string, Set<string>>();
	#live = new Map<string, KeyState>();
	#written = 0;

	constructor(device: string, entries: Entry[] = []) {
		this.device = device;
		this.merge(entries);
	}

	get entries(): Entry[] {
		return [...this.#entries.values()];
	}

	#index(entry: Entry) {
		this.#entries.set(entry.id, entry);
		// Keep the replacement index incremental even for long-lived keys.
		let retired = this.#replaced.get(entry.key);
		if (entry.replaces.length) {
			if (!retired) {
				retired = new Set();
				this.#replaced.set(entry.key, retired);
			}
			for (const id of entry.replaces) retired.add(id);
		}
		const next = advanceKey(
			this.#live.get(entry.key) ?? emptyKey,
			entry,
			retired?.has(entry.id) ?? false
		);
		if (next.kind === 'empty') this.#live.delete(entry.key);
		else this.#live.set(entry.key, next);
	}

	/** Adds another laptop's entries, or this one's from its store. Returns those that were new. */
	merge(entries: Entry[]): Entry[] {
		const added: Entry[] = [];
		for (const entry of entries) {
			if (this.#entries.has(entry.id)) continue;
			added.push(entry);
			this.#index(entry);
			const [device, count] = entry.id.split('/');
			if (device === this.device) this.#written = Math.max(this.#written, Number(count));
		}
		return added;
	}

	/** Sets a key, over whatever this laptop has seen for it. */
	write(key: string, value: unknown, at = new Date().toISOString()): Entry {
		const id = `${this.device}/${String(++this.#written).padStart(6, '0')}`;
		const replaces = (this.#live.get(key)?.heads ?? []).map((entry) => entry.id);
		const entry = { id, key, value, replaces, at };
		this.#index(entry);
		return entry;
	}

	/** Every key's value: one entry, or several where laptops set it apart and nobody has picked. */
	read(): Map<string, Entry[]> {
		const state = new Map<string, Entry[]>();
		for (const [key, values] of this.#live) {
			state.set(key, [...values.heads]);
		}
		return state;
	}
}
