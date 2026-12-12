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
	authExpired = $state(false);
	waiting = $state(0);
	unsent = $state(0);
	saving = $state(0);
	unsaved = $state(false);
	serverEvents = $state.raw<readonly string[] | null>(null);
	undoStack = $state.raw<[string, unknown][][]>([]);

	private session: CompetitionSession | undefined;

	constructor(
		private readonly organizer: Provided,
		readonly competitionId: string
	) {}

	get entries(): readonly Entry[] | undefined {
		return this.session?.log.entries;
	}

	get canUndo(): boolean {
		return this.undoStack.length > 0;
	}

	get lastChange(): [string, unknown][] | undefined {
		return this.undoStack.at(-1);
	}

	isEventRemoved(eventId: string): boolean {
		return this.serverEvents?.includes(eventId) === false;
	}

	/** Attaches to the competition coordinator; pass directly to `$effect(() => store.connect())`. */
	connect(): () => void {
		const detach = attachCompetition(this.organizer, this.competitionId, {
			onOpen: (opened) => {
				this.session = opened;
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
		this.log = current.log.read();
		this.serverEvents = current.events() ?? null;
	}

	async write(sets: [string, unknown][], undone = false): Promise<void> {
		if (!sets.length || !this.session) return;
		if (!undone) {
			const before: [string, unknown][] = sets.map(([key]) => [
				key,
				this.log.get(key)?.[0]?.value ?? null
			]);
			this.undoStack = [...this.undoStack, before];
		}
		const kept = this.session.write(sets);
		this.log = this.session.log.read();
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
		const before = this.undoStack.at(-1);
		this.undoStack = this.undoStack.slice(0, -1);
		if (before) void this.write(before, true);
	}
}
