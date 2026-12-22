// Shared Svelte 5 reactive store for one competition's CRDT log session, sync status, and undo
// stack. Decouples attachCompetition() and persistence lifecycle from Svelte page components.
import { classifySyncError } from '@fency/rules/sync';
import type { State } from '@fency/rules/kept';
import { reviewedChoice, type Entry } from '@fency/rules/log';
import { attachCompetition, type CompetitionSession } from '../coordinator.ts';
import type { Provided } from '../organizer.ts';

type Change = {
	before: [string, unknown][];
	expected: Map<string, string>;
	original: Map<string, string>;
};

class History {
	undo = $state.raw<Change[]>([]);
	redo = $state.raw<Change[]>([]);
}

// Page navigation remounts the store. Keep history only for this live session and event.
const histories = new WeakMap<CompetitionSession, Map<string, History>>();
function historyFor(session: CompetitionSession, event?: string) {
	if (!event) return new History();
	let events = histories.get(session);
	if (!events) histories.set(session, (events = new Map()));
	let history = events.get(event);
	if (!history) events.set(event, (history = new History()));
	return history;
}

function snapshot(prior: State, current: State, sets: [string, unknown][]): Change | undefined {
	const before: [string, unknown][] = [];
	const expected = new Map<string, string>();
	const original = new Map<string, string>();
	for (const [key] of sets) {
		const old = prior.get(key);
		const entry = current.get(key)?.[0];
		// Resolving a conflict cannot be undone by restoring just one side.
		if (!entry || (old?.length ?? 0) > 1) return;
		if (expected.has(key)) continue;
		before.push([key, old?.[0]?.value ?? null]);
		if (old?.[0]) original.set(key, old[0].id);
		expected.set(key, entry.id);
	}
	if (before.length) return { before, expected, original };
}

export class CompetitionSessionStore {
	log = $state.raw<State>(new Map());
	device = $state<string | undefined>(undefined);
	ready = $state(false);
	connected = $state(true);
	lastSyncedAt = $state<number | null>(null);
	authExpired = $state(false);
	waiting = $state(0);
	unsent = $state(0);
	saving = $state(0);
	unsaved = $state(false);
	serverEvents = $state.raw<readonly string[] | null>(null);
	private history = $state.raw(new History());

	private session: CompetitionSession | undefined;

	constructor(
		private readonly organizer: Provided,
		readonly competitionId: string,
		private readonly eventId?: string
	) {}

	get entries(): readonly Entry[] | undefined {
		return this.session?.log.entries;
	}

	get canUndo(): boolean {
		return !!this.lastChange;
	}

	get lastChange(): [string, unknown][] | undefined {
		return this.available(this.log, this.history.undo);
	}

	get nextChange() {
		return this.available(this.log, this.history.redo);
	}

	private available(log: State, stack: Change[]) {
		const top = stack.at(-1);
		if (!top) return;
		for (const [key, id] of top.expected) {
			const entries = log.get(key);
			if (entries?.length !== 1 || entries[0]?.id !== id) return;
		}
		return top.before;
	}

	isEventRemoved(eventId: string): boolean {
		return this.serverEvents?.includes(eventId) === false;
	}

	/** Attaches to the competition coordinator; pass directly to `$effect(() => store.connect())`. */
	connect(): () => void {
		const detach = attachCompetition(this.organizer, this.competitionId, {
			onOpen: (opened) => {
				this.session = opened;
				this.history = historyFor(opened, this.eventId);
				this.lastSyncedAt = null;
				this.device = opened.log.device;
				this.log = opened.log.read();
				this.ready = true;
				this.unsaved = opened.hasUnsaved?.() ?? false;
			},
			onSync: (immediate) => {
				void this.sync(immediate);
			},
			onLocalMerge: () => {
				if (!this.session) return;
				this.log = this.session.log.read();
				this.waiting = this.session.waiting();
			},
			onError: () => {
				this.unsaved = true;
			}
		});
		return () => {
			detach();
			this.session = undefined;
			this.ready = false;
		};
	}

	async sync(immediate = false): Promise<void> {
		const current = this.session;
		if (!current) return;
		try {
			await current.sync(immediate);
			if (this.session !== current) return;
			this.connected = true;
		} catch (error) {
			if (this.session !== current || classifySyncError(error) === 'account_changed') return;
			this.connected = false;
		}
		this.unsaved = current.hasUnsaved?.() ?? this.unsaved;
		this.waiting = current.waiting();
		this.unsent = current.refused();
		this.authExpired = current.authExpired();
		if (this.connected && !this.waiting && !this.unsent && !this.authExpired && !this.unsaved)
			this.lastSyncedAt = Date.now();
		this.log = current.log.read();
		this.serverEvents = current.events() ?? null;
	}

	/** The shared laptop may have merged another edit since this view rendered. */
	resolveConflict(key: string, shown: string[], selected: string) {
		const current = this.session?.log.read();
		if (!current) return;
		const choice = reviewedChoice(current.get(key) ?? [], shown, selected);
		if (!choice) {
			this.log = current;
			return;
		}
		return this.write([[key, choice.value]]);
	}

	async write(sets: [string, unknown][], undone = false): Promise<void> {
		if (!sets.length || !this.session) return;
		const current = this.session;
		const prior = current.log.read();
		const kept = current.write(sets);
		this.log = current.log.read();
		if (!undone) {
			const change = snapshot(prior, this.log, sets);
			this.history.redo = [];
			if (change) this.history.undo = [...this.history.undo, change];
		}
		this.saving++;
		try {
			await kept;
			if (this.session === current) await this.sync(true);
		} catch {
			if (this.session === current) this.unsaved = current.hasUnsaved?.() ?? true;
		} finally {
			this.saving--;
		}
	}

	undo(): void {
		this.travel('undo', 'redo');
	}

	redo(): void {
		this.travel('redo', 'undo');
	}

	private travel(from: 'undo' | 'redo', to: 'undo' | 'redo') {
		const stack = this.history[from];
		const top = stack.at(-1);
		const prior = this.session?.log.read();
		if (!top || !prior || !this.available(prior, stack)) return;
		this.history[from] = stack.slice(0, -1);
		// The session updates its in-memory log synchronously, before persistence.
		void this.write(top.before, true);
		const reverse = snapshot(prior, this.log, top.before);
		if (reverse) this.history[to] = [...this.history[to], reverse];
		// Relink only versions restored by this operation, never another desk's edit.
		for (const [key, id] of top.original) {
			const previous = this.history[from].findLast((item) => item.expected.has(key));
			const restored = this.log.get(key)?.[0];
			if (previous?.expected.get(key) === id && restored) previous.expected.set(key, restored.id);
		}
	}
}
