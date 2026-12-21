// Shared Svelte 5 reactive CRDT log store for standalone phone views (CaptainView & RefereeView).
// Owns openCompetition(), polling interval, optional fency.local SSE wakeup stream, and write/sync
// lifecycle with stale-open cancellation guards so phone views never import laptop/lan/coordinator.
import { classifySyncError } from '@fency/rules/sync';
import type { State } from '@fency/rules/kept';
import { sure } from '@fency/rules/sure';
import type { AccountGate } from '../organizer.ts';
import { syncIntervalMs } from '../coordinator.ts';
import { subscribeLocalServerStream } from '../lan.ts';
import { openCompetition, type CompetitionSession } from '../laptop.ts';

export type PhoneSessionConfig = {
	accountGate?: AccountGate;
	competitionId: string;
	actor: string;
	postLog: (init: RequestInit) => Promise<Response>;
	devicePrefix?: string;
	streamBase?: string;
	streamToken?: string;
	pollMs?: number;
	onRevoked?: () => void;
};

type ResultReceipt = {
	key: string;
	id: string;
	label: string;
	state: 'saving' | 'saved' | 'received' | 'review' | 'failed';
};
export class PhoneSessionStore {
	receipt = $state.raw<ResultReceipt>();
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
			accountGate,
			devicePrefix = '',
			streamBase = '',
			streamToken = '',
			pollMs = 3000,
			onRevoked
		} = this.getConfig();
		const gen = ++this.generation;
		this.receipt = undefined;
		this.waiting = 0;
		this.refused = 0;
		this.connected = true;
		this.session = undefined;
		this.ready = false;

		void openCompetition(competitionId, actor, postLog, { devicePrefix, accountGate }).then(
			(opened) => {
				if (gen !== this.generation) return;
				this.session = opened;
				this.refresh(opened);
				this.ready = true;
				void this.sync(true);
			}
		);

		const stopResume = accountGate?.onResume(() => void this.sync(true));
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
			stopResume?.();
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
		} catch (error) {
			if (this.session !== current || classifySyncError(error) === 'account_changed') return;
			this.connected = false;
		}
		this.refresh(current);
	}

	private refresh(current: CompetitionSession) {
		this.waiting = current.waiting();
		this.refused = current.refused();
		this.log = current.log.read();
		const receipt = this.receipt;
		if (!receipt || receipt.state === 'saving') return;
		const entries = this.log.get(receipt.key) ?? [];
		if (!entries.some((e) => e.id === receipt.id)) {
			this.receipt = undefined;
			return;
		}
		const delivery = current.delivery(receipt.id);
		const state =
			entries.length > 1 || delivery === 'refused'
				? 'review'
				: delivery === 'received'
					? 'received'
					: receipt.state === 'failed'
						? 'failed'
						: 'saved';
		if (state !== receipt.state) this.receipt = { ...receipt, state };
	}

	/** Track this entry independently of other writes or acknowledgements in flight. */
	async result(set: [string, unknown], label: string) {
		const current = sure(this.session);
		const kept = current.write([set]);
		const key = set[0];
		this.log = current.log.read();
		const id = sure(this.log.get(key)?.[0]?.id);
		const receipt: ResultReceipt = { id, key, label, state: 'saving' };
		this.receipt = receipt;
		this.waiting = current.waiting();
		try {
			await kept;
		} catch {
			if (this.session === current && this.receipt === receipt) {
				this.receipt = { ...receipt, state: 'failed' };
				this.refresh(current);
			}
			return;
		}
		if (this.session !== current) return;
		if (this.receipt === receipt) this.receipt = { ...receipt, state: 'saved' };
		this.refresh(current);
		await this.sync(true);
	}

	async write(sets: [string, unknown][]): Promise<void> {
		const current = sure(this.session);
		const kept = current.write(sets);
		this.refresh(current);
		await kept;
		if (this.session !== current) return;
		await this.sync(true);
	}
}
