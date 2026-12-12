// Shared Svelte 5 reactive CRDT log store for standalone phone views (CaptainView & RefereeView).
// Owns openCompetition(), polling interval, optional fency.local SSE wakeup stream, and write/sync
// lifecycle with stale-open cancellation guards so phone views never import laptop/lan/coordinator.
import type { State } from '@fency/rules/kept';
import { sure } from '@fency/rules/sure';
import { syncIntervalMs } from '../coordinator.ts';
import { subscribeLocalServerStream } from '../lan.ts';
import { openCompetition, type CompetitionSession } from '../laptop.ts';

export type PhoneSessionConfig = {
	competitionId: string;
	actor: string;
	postLog: (init: RequestInit) => Promise<Response>;
	devicePrefix?: string;
	streamBase?: string;
	streamToken?: string;
	pollMs?: number;
	onRevoked?: () => void;
};

export class PhoneSessionStore {
	log = $state.raw<State>(new Map());
	ready = $state(false);
	connected = $state(true);
	waiting = $state(0);
	refused = $state(0);

	private session: CompetitionSession | undefined;
	private generation = 0;

	constructor(private readonly getConfig: () => PhoneSessionConfig) {}

	/** Attaches to the competition log + optional LAN stream; return directly from `$effect(() => store.connect())`. */
	connect(): () => void {
		const {
			competitionId,
			actor,
			postLog,
			devicePrefix = '',
			streamBase = '',
			streamToken = '',
			pollMs = 3000,
			onRevoked
		} = this.getConfig();
		const gen = ++this.generation;
		this.session = undefined;
		this.ready = false;

		void openCompetition(competitionId, actor, postLog, devicePrefix ? { devicePrefix } : {}).then(
			(opened) => {
				if (gen !== this.generation) return;
				this.session = opened;
				this.log = opened.log.read();
				this.ready = true;
				void this.sync(true);
			}
		);

		const timer = setInterval(() => void this.sync(), syncIntervalMs(pollMs));
		const stopStream = streamToken
			? subscribeLocalServerStream(streamBase, competitionId, streamToken, {
					onLog: () => void this.sync(true),
					onRevoked
				})
			: () => {};

		return () => {
			this.generation++;
			this.session = undefined;
			this.ready = false;
			clearInterval(timer);
			stopStream();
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
		this.refused = current.refused();
		this.log = current.log.read();
	}

	async write(sets: [string, unknown][]): Promise<void> {
		const current = sure(this.session);
		const kept = current.write(sets);
		this.log = current.log.read();
		await kept;
		await this.sync(true);
	}
}
