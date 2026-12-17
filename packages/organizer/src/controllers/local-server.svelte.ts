// Reactive Svelte 5 controller for LocalServer.svelte ("fency.local" embedded venue LAN server).
// Owns local-server status polling, Vault + Local Server metadata sync, join code/QR URL
// derivations, and host lifecycle commands so LocalServer.svelte stays purely presentational.
import { roleMessage } from '../venue-activity.ts';
import { Log } from '@fency/rules/log';
import { allCaptainPermissions, allRefereePermissions } from '@fency/rules/permissions';
import type { VenueScreen } from '@fency/rules/pistes';
import {
	canJoinAsReferee,
	formatCode,
	primaryLocalServerOrigin,
	type LocalServerMetaPayload,
	type LocalServerStatus
} from '../lan.ts';
import { LOCAL } from '../local.ts';
import type { Competition, CompetitionPerson, Provided } from '../organizer.ts';
import { open } from '../store.ts';

export type LocalServerTab = 'dt' | 'desk' | 'referee' | 'tv';

export type LocalServerInput = {
	competition: Competition;
	events: { id: string; weapon: string; gender: string; category: string; uploaded?: boolean }[];
	organisers: CompetitionPerson[];
	referees: CompetitionPerson[];
	screens: VenueScreen[];
};

export function createLocalServerController(getInput: () => LocalServerInput, organizer: Provided) {
	const desktop = organizer.desktop;
	const app = desktop.available && Boolean(organizer.refreshLocalServer);
	const { t } = organizer.i18n;

	let status = $state<LocalServerStatus | null>(null);
	let busy = $state(false);
	let problem = $state('');
	let tab = $state<LocalServerTab>('dt');
	let pickedRef = $state('');
	let refreshSeq = 0;

	const input = $derived(getInput());
	const phoneReferees = $derived(input.referees.filter(canJoinAsReferee));
	const roleTabs = $derived([
		{ value: 'dt' as const, label: t('local_server_tab_dt') },
		{ value: 'desk' as const, label: t('local_server_tab_desk') },
		{ value: 'referee' as const, label: t('local_server_tab_referee') },
		{ value: 'tv' as const, label: t('local_server_tab_tv') }
	]);
	const hostingHere = $derived(
		Boolean(status?.running && status.competitionId === input.competition.id)
	);
	const hostingOther = $derived(
		Boolean(
			status?.running && status.competitionId && status.competitionId !== input.competition.id
		)
	);
	const joinedClient = $derived(organizer.lan?.()?.mode === 'client');
	const origin = $derived(status ? primaryLocalServerOrigin(status) : null);
	const uplink = $derived(organizer.uplink?.() ?? null);

	const dtCode = $derived(status?.joinCodes?.organizer ?? '');
	const deskCode = $derived(status?.joinCodes?.desk ?? '');
	const refCode = $derived(pickedRef ? (status?.refereeCodes[pickedRef] ?? '') : '');
	const tvCode = $derived(status?.joinCodes?.display ?? '');

	const activeCode = $derived(
		tab === 'dt' ? dtCode : tab === 'desk' ? deskCode : tab === 'referee' ? refCode : tvCode
	);
	const activeUrl = $derived.by(() => {
		if (!origin) return '';
		if (tab === 'tv') {
			return status?.displayPublic
				? `${origin}/pistes/${input.competition.id}?kiosk=1`
				: `${origin}/join?code=${encodeURIComponent(tvCode)}`;
		}
		return activeCode ? `${origin}/join?code=${encodeURIComponent(activeCode)}` : '';
	});

	const roleLabel = (role: LocalServerStatus['sessions'][number]['role']): string =>
		t(roleMessage[role]);

	let mutationSeq = 0;

	const refresh = async (): Promise<void> => {
		if (!app) return;
		const seq = ++refreshSeq;
		const next = await desktop.localServer.status().catch(() => null);
		if (seq !== refreshSeq) return;
		status = next;
	};

	const connect = (): (() => void) | undefined => {
		if (!app) return undefined;
		void refresh();
		const stop = desktop.localServer.onChanged(() => void refresh());
		const timer = setInterval(() => void refresh(), 5000);
		return () => {
			refreshSeq++;
			mutationSeq++;
			stop();
			clearInterval(timer);
		};
	};

	const syncPickedRef = (): void => {
		if (!phoneReferees.some((ref) => ref.id === pickedRef)) {
			pickedRef = phoneReferees[0]?.id ?? '';
		}
	};

	const buildMeta = async (): Promise<{
		meta: LocalServerMetaPayload;
		entries: Awaited<ReturnType<Awaited<ReturnType<typeof open>>['all']>>;
	}> => {
		const { competition, events, organisers, referees, screens } = getInput();
		const store = await open(`competition-${competition.id}`);
		const entries = await store.all();
		const state = new Log('host', entries).read();
		const hostAccount = organizer.account()?.id ?? LOCAL;
		const eventIds = events.map((ev) => ev.id);
		const refereePermissions = allRefereePermissions(
			state,
			eventIds,
			referees.filter(canJoinAsReferee).map((ref) => ref.id)
		);
		const captainPermissions = allCaptainPermissions(state, eventIds);
		return {
			entries,
			meta: {
				competitionId: competition.id,
				hostAccount,
				competition,
				events,
				organisers,
				referees,
				screens,
				refereePermissions,
				captainPermissions
			}
		};
	};

	// Always keep the desktop Rust Vault's metadata fresh (for snapshots & offline recovery),
	// and push updates to the embedded Local Server when hosting.
	const syncMeta = (): void => {
		if (!app) return;
		const { competition, events, organisers, referees, screens } = input;
		void desktop.vault.syncMeta(competition.id, {
			competition,
			events,
			organisers,
			referees,
			screens
		});
		if (!hostingHere) return;
		void buildMeta()
			.then(({ meta }) => desktop.localServer.syncMeta(competition.id, meta))
			.catch(() => {});
	};

	const applyMutationStatus = (seq: number, next: LocalServerStatus | null): void => {
		if (seq !== mutationSeq) return;
		refreshSeq++;
		status = next;
	};

	const startHere = async (): Promise<void> => {
		const seq = ++mutationSeq;
		busy = true;
		problem = '';
		try {
			const previous = status;
			const client = joinedClient;
			const { meta, entries } = await buildMeta();
			if (
				meta.competitionId !== input.competition.id ||
				client !== joinedClient ||
				previous?.competitionId !== status?.competitionId ||
				previous?.running !== status?.running
			)
				return;
			if (client) organizer.leaveLan?.();
			applyMutationStatus(
				seq,
				await desktop.localServer.start({
					competitionId: meta.competitionId,
					hostAccount: meta.hostAccount,
					meta,
					initialEntries: entries
				})
			);
			await organizer.refreshLocalServer?.();
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const stop = async (): Promise<void> => {
		const seq = ++mutationSeq;
		busy = true;
		problem = '';
		try {
			applyMutationStatus(seq, await desktop.localServer.stop());
			await organizer.refreshLocalServer?.();
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const rotate = async (): Promise<void> => {
		const seq = ++mutationSeq;
		busy = true;
		problem = '';
		try {
			applyMutationStatus(seq, await desktop.localServer.rotateCodes('all'));
			await organizer.refreshLocalServer?.();
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const revoke = async (peerId: string): Promise<void> => {
		const seq = ++mutationSeq;
		const next = await desktop.localServer.revokeSession(peerId).catch(() => null);
		if (next) applyMutationStatus(seq, next);
	};

	const toggleDisplay = async (checked: boolean): Promise<void> => {
		const seq = ++mutationSeq;
		const next = await desktop.localServer.toggleDisplayPublic(checked).catch(() => null);
		if (next) applyMutationStatus(seq, next);
	};

	return {
		app,
		formatCode,
		roleLabel,
		get status() {
			return status;
		},
		get busy() {
			return busy;
		},
		get problem() {
			return problem;
		},
		get tab() {
			return tab;
		},
		set tab(value: LocalServerTab) {
			tab = value;
		},
		get phoneReferees() {
			return phoneReferees;
		},
		get pickedRef() {
			return pickedRef;
		},
		set pickedRef(value: string) {
			pickedRef = value;
		},
		get roleTabs() {
			return roleTabs;
		},
		get hostingHere() {
			return hostingHere;
		},
		get hostingOther() {
			return hostingOther;
		},
		get joinedClient() {
			return joinedClient;
		},
		get origin() {
			return origin;
		},
		get uplink() {
			return uplink;
		},
		get activeCode() {
			return activeCode;
		},
		get activeUrl() {
			return activeUrl;
		},
		connect,
		syncPickedRef,
		syncMeta,
		startHere,
		stop,
		rotate,
		revoke,
		toggleDisplay
	};
}

export type LocalServerController = ReturnType<typeof createLocalServerController>;
