// Shared Svelte 5 reactive store for one competition's CRDT log session, sync status, and undo
// stack. Decouples attachCompetition() and persistence lifecycle from Svelte page components.
import type { State } from '@fency/rules/kept';
import type { Entry } from '@fency/rules/log';
import { attachCompetition, type CompetitionSession } from '../coordinator.ts';
import type { Provided } from '../organizer.ts';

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
	private undoStack = $state.raw<
		{ before: [string, unknown][]; expected: Map<string, string>; original: Map<string, string> }[]
	>([]);

	private session: CompetitionSession | undefined;

	constructor(
		private readonly organizer: Provided,
		readonly competitionId: string
	) {}

	get entries(): readonly Entry[] | undefined {
		return this.session?.log.entries;
	}

	get canUndo(): boolean {
		return !!this.lastChange;
	}

	get lastChange(): [string, unknown][] | undefined {
		return this.available(this.log);
	}

	private available(log: State) {
		const top = this.undoStack.at(-1);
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
				this.lastSyncedAt = null;
				this.device = opened.log.device;
				this.log = opened.log.read();
				this.ready = true;
				this.unsaved = false;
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
		} catch {
			if (this.session !== current) return;
			this.connected = false;
		}
		this.waiting = current.waiting();
		this.unsent = current.refused();
		this.authExpired = current.authExpired();
		if (this.connected && !this.waiting && !this.unsent && !this.authExpired && !this.unsaved)
			this.lastSyncedAt = Date.now();
		this.log = current.log.read();
		this.serverEvents = current.events() ?? null;
	}

	async write(sets: [string, unknown][], undone = false): Promise<void> {
		if (!sets.length || !this.session) return;
		const prior = this.session.log.read();
		const kept = this.session.write(sets);
		this.log = this.session.log.read();
		if (!undone) {
			const before: [string, unknown][] = [];
			const expected = new Map<string, string>();
			const original = new Map<string, string>();
			for (const [key] of sets) {
				const old = prior.get(key);
				const entry = this.log.get(key)?.[0];
				if (!entry || expected.has(key)) continue;
				before.push([key, old?.[0]?.value ?? null]);
				if (old?.length === 1 && old[0]) original.set(key, old[0].id);
				expected.set(key, entry.id);
			}
			// Resolving a conflict cannot be undone by writing just one side of it.
			if (before.length && !before.some(([key]) => (prior.get(key)?.length ?? 0) > 1))
				this.undoStack = [...this.undoStack, { before, expected, original }];
		}
		this.saving++;
		try {
			await kept;
			await this.sync(true);
		} catch {
			this.unsaved = true;
		} finally {
			this.saving--;
		}
	}

	undo(): void {
		const top = this.undoStack.at(-1);
		if (!top || !this.session || !this.available(this.session.log.read())) return;
		this.undoStack = this.undoStack.slice(0, -1);
		void this.write(top.before, true);
		// Undo writes fresh entries. Relink only the exact versions it restored, so a
		// second Undo can never reach across an intervening edit from another desk.
		for (const [key, id] of top.original) {
			const previous = this.undoStack.findLast((item) => item.expected.has(key));
			const restored = this.log.get(key)?.[0];
			if (previous?.expected.get(key) === id && restored) previous.expected.set(key, restored.id);
		}
	}
}
