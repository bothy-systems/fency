import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompetitionActionAnswer } from '../data/api.ts';
import { createDesktopGateway, type DesktopGateway } from '../data/desktop.ts';
import type { LocalServerStatus } from '../lan.ts';
import type { MachinesBridge, MachinesSnapshot } from '../machines.ts';
import type { Competition } from '../organizer.ts';
import {
	createSignal,
	createStubOrganizer,
	inRoot,
	mountEffect
} from '../testing/harness.svelte.ts';
import { createAppSettingsController } from './app-settings.svelte.ts';
import { createBackupsController, formatBackupBytes, formatBackupTime } from './backups.svelte.ts';
import { createCompetitionController } from './tournament.svelte.ts';
import { createCompetitionsController } from './tournaments.svelte.ts';
import { createLocalServerController, type LocalServerInput } from './local-server.svelte.ts';
import { createMachinesController } from './machines.svelte.ts';
import { createShellController } from './shell.svelte.ts';
import { createStatusBarController } from './status-bar.svelte.ts';

const attachCompetitionSpy = vi.fn((..._args: unknown[]) => vi.fn());

vi.mock('../coordinator.ts', () => ({
	attachCompetition: (...args: unknown[]) => attachCompetitionSpy(...args)
}));

function sampleCompetition(id = 'c1'): Competition {
	return {
		id,
		name: 'Spring Open',
		slug: 'spring-open',
		starts: '2026-05-01',
		ends: '2026-05-02',
		venue: 'Main Arena',
		country: 'GBR',
		published: true,
		test: false,
		pistes: ['1', '2']
	};
}

function makeDesktop(overrides: Partial<DesktopGateway> = {}): DesktopGateway {
	const base = createDesktopGateway(false);
	return {
		...base,
		available: true,
		...overrides
	};
}

describe('createCompetitionController', () => {
	beforeEach(() => {
		attachCompetitionSpy.mockClear();
	});

	it('derives visible tabs from auth, paidEntries, and LAN client mode, and falls back to events', () => {
		const { organizer, signals } = createStubOrganizer();
		const { value: ctrl, cleanup } = inRoot(() =>
			createCompetitionController(() => 'c1', organizer)
		);

		// Signed out & not LAN client: shows preview entries tab, roster without invitations.
		expect(ctrl.tabs.map((item) => item.id)).toEqual([
			'events',
			'timetable',
			'entries',
			'staff',
			'venue',
			'settings'
		]);

		// Signed in with paidEntries: shows entries, registrations, staff.
		signals.account.value = { id: 'u1', email: 'a@example.com', name: 'Alice' };
		signals.paidEntries.value = true;
		flushSync();
		expect(ctrl.tabs.map((item) => item.id)).toEqual([
			'events',
			'timetable',
			'entries',
			'registrations',
			'staff',
			'venue',
			'settings'
		]);

		ctrl.openTab('registrations');
		expect(ctrl.tab).toBe('registrations');

		// Switching to LAN client signed out hides entries/registrations -> falls back to events.
		signals.account.value = null;
		signals.lan.value = {
			mode: 'client',
			base: 'http://192.168.1.5:7777',
			token: 'tok',
			competitionId: 'c1',
			devicePrefix: 'desk-1'
		};
		flushSync();
		expect(ctrl.tabs.map((item) => item.id)).toEqual([
			'events',
			'timetable',
			'staff',
			'venue',
			'settings'
		]);
		expect(ctrl.tab).toBe('events');

		cleanup();
	});

	it('keeps one competition session attached across all overview tabs', () => {
		const { organizer } = createStubOrganizer({
			account: { id: 'u1', email: 'a@example.com', name: 'Alice' }
		});
		const { value: ctrl, cleanup } = inRoot(() =>
			createCompetitionController(() => 'c1', organizer)
		);

		const stop = mountEffect(() => ctrl.session.connect());
		const detach = attachCompetitionSpy.mock.results[0]?.value;
		for (const tab of ctrl.tabs) {
			ctrl.openTab(tab.id);
			flushSync();
		}
		expect(attachCompetitionSpy).toHaveBeenCalledTimes(1);
		expect(detach).not.toHaveBeenCalled();
		stop();
		expect(detach).toHaveBeenCalledTimes(1);
		cleanup();
	});

	it('resets forms only for RESET_ACTIONS and deletes vault + navigates on gone', async () => {
		const goto = vi.fn(async () => undefined);
		const deleteCompetition = vi.fn(async () => undefined);
		const actionAnswers: Record<string, { ok: boolean; answer: CompetitionActionAnswer }> = {
			rename: { ok: true, answer: { done: 'changed' } },
			add: { ok: true, answer: { done: 'added' } },
			delete: { ok: true, answer: { gone: true } }
		};
		const desktop = makeDesktop({
			vault: { ...createDesktopGateway(false).vault, deleteCompetition }
		});
		const { organizer } = createStubOrganizer({
			desktop,
			goto,
			transport: {
				read: async () => ({ venues: [] }) as never,
				post: async (_path, body) => {
					const action = String(body.get('action') ?? '');
					return actionAnswers[action] as never;
				}
			}
		});

		const { value: ctrl, cleanup } = inRoot(() =>
			createCompetitionController(() => 'c1', organizer)
		);

		// Provide a minimal HTMLFormElement shim in pure Node environment.
		class FakeForm {
			reset = vi.fn();
		}
		const prevForm = globalThis.HTMLFormElement;
		const prevFormData = globalThis.FormData;
		globalThis.HTMLFormElement = FakeForm as unknown as typeof HTMLFormElement;
		globalThis.FormData = class extends prevFormData {
			constructor(_form?: HTMLFormElement, _submitter?: HTMLElement | null) {
				super();
			}
		} as typeof FormData;

		try {
			const makeSubmitEvent = () => {
				const formEl = new FakeForm();
				return {
					formEl,
					event: {
						preventDefault: vi.fn(),
						currentTarget: formEl,
						submitter: null
					} as unknown as SubmitEvent
				};
			};

			const renameSub = makeSubmitEvent();
			await ctrl.act('rename')(renameSub.event);
			expect(ctrl.done).toBe('changed');
			expect(renameSub.formEl.reset).not.toHaveBeenCalled();

			const addSub = makeSubmitEvent();
			await ctrl.act('add')(addSub.event);
			expect(ctrl.done).toBe('added');
			expect(addSub.formEl.reset).toHaveBeenCalledTimes(1);

			const deleteSub = makeSubmitEvent();
			await ctrl.act('delete')(deleteSub.event);
			expect(deleteCompetition).toHaveBeenCalledWith('c1');
			expect(goto).toHaveBeenCalledWith('/tournaments');
		} finally {
			globalThis.HTMLFormElement = prevForm;
			globalThis.FormData = prevFormData;
		}

		cleanup();
	});
});

describe('createCompetitionsController', () => {
	it('loads competitions and reloads when the competitions tag is invalidated', async () => {
		let count = 0;
		const { organizer, cache } = createStubOrganizer({
			transport: {
				read: async () =>
					({
						competitions: [sampleCompetition(`c${++count}`)],
						refereeing: []
					}) as never
			}
		});

		const { value: ctrl, cleanup } = inRoot(() => createCompetitionsController(organizer));
		const stop = mountEffect(() => ctrl.connect());

		await vi.waitFor(() => {
			expect(ctrl.data?.competitions[0]?.id).toBe('c1');
		});

		cache.invalidate('competitions');
		await vi.waitFor(() => {
			expect(ctrl.data?.competitions[0]?.id).toBe('c2');
		});

		stop();
		cleanup();
	});
});

describe('createLocalServerController', () => {
	const baseStatus: LocalServerStatus = {
		running: true,
		port: 7777,
		competitionId: 'c1',
		competitionName: 'Spring Open',
		mdnsHost: 'fency.local',
		hostToken: 'host-tok',
		hostDevicePrefix: 'host',
		addresses: [{ kind: 'wifi', network: 'en0', ip: '192.168.1.10' }],
		displayPublic: false,
		joinCodes: { organizer: '111111', desk: '222222', display: '333333' },
		refereeCodes: { r1: '444444' },
		sessions: [],
		logCount: 0,
		metaVersion: 1,
		pendingMetaOps: []
	};

	it('keeps pickedRef in sync, computes public vs gated TV URL, and guards stale refresh', async () => {
		let resolveSlowStatus!: (val: LocalServerStatus | null) => void;
		const slowStatus = new Promise<LocalServerStatus | null>((res) => {
			resolveSlowStatus = res;
		});
		const stopStatus: LocalServerStatus = { ...baseStatus, running: false, competitionId: null };
		const desktop = makeDesktop({
			localServer: {
				...createDesktopGateway(false).localServer,
				status: vi.fn(() => slowStatus),
				stop: vi.fn(async () => stopStatus),
				onChanged: () => () => undefined
			}
		});
		const { organizer } = createStubOrganizer({
			desktop,
			refreshLocalServer: vi.fn(async () => undefined)
		});
		const input = createSignal<LocalServerInput>({
			competition: sampleCompetition('c1'),
			events: [],
			organisers: [],
			referees: [
				{ id: 'r1', name: 'Ref One', email: 'r1@example.com', lost: false },
				{ id: 'r2', name: 'Ref Two', email: 'r2@example.com', lost: false }
			],
			screens: []
		});

		const { value: ctrl, cleanup } = inRoot(() =>
			createLocalServerController(() => input.value, organizer)
		);

		ctrl.syncPickedRef();
		expect(ctrl.pickedRef).toBe('r1');

		input.value = {
			...input.value,
			referees: [{ id: 'r2', name: 'Ref Two', email: 'r2@example.com', lost: false }]
		};
		flushSync();
		ctrl.syncPickedRef();
		expect(ctrl.pickedRef).toBe('r2');

		// Start slow status poll, then stop() before slow poll settles: stale poll must not overwrite stop().
		const stopConn = ctrl.connect();
		await ctrl.stop();
		expect(ctrl.status?.running).toBe(false);

		resolveSlowStatus(baseStatus);
		await Promise.resolve();
		expect(ctrl.status?.running).toBe(false);

		// Verify stop() error reporting.
		const errDesktop = makeDesktop({
			localServer: {
				...createDesktopGateway(false).localServer,
				stop: vi.fn(async () => {
					throw new Error('Stop failed');
				})
			}
		});
		const { organizer: errOrg } = createStubOrganizer({
			desktop: errDesktop,
			refreshLocalServer: async () => undefined
		});
		const { value: errCtrl, cleanup: cleanupErr } = inRoot(() =>
			createLocalServerController(() => input.value, errOrg)
		);
		await errCtrl.stop();
		expect(errCtrl.problem).toBe('Stop failed');

		stopConn?.();
		cleanupErr();
		cleanup();
	});
});

describe('createBackupsController', () => {
	it('formats backup sizes and times, and routes dead-letter retries by hosting/auth state', async () => {
		expect(formatBackupBytes(512)).toBe('512 B');
		expect(formatBackupBytes(2048)).toBe('2 KB');
		expect(formatBackupBytes(2 * 1024 * 1024)).toBe('2.0 MB');
		expect(formatBackupTime(null)).toBe('');
		expect(formatBackupTime('not-a-date')).toBe('not-a-date');

		const listDeadLetterMetaOps = vi.fn(async () => [
			{
				op: { id: 'op1', kind: 'rename', payload: {} },
				reason: 'offline',
				failedAt: '2026-05-01T10:00:00Z'
			}
		]);
		const clearDeadLetterMetaOps = vi.fn(async () => 1);
		const retryDeadLetterMetaOps = vi.fn(async () => 1);
		const replayDeadLetterOpsDirect = vi.fn(async () => ({
			succeeded: 1,
			remaining: 0,
			problem: null
		}));

		const desktop = makeDesktop({
			vault: {
				...createDesktopGateway(false).vault,
				status: vi.fn(async () => ({
					competitionId: 'c1',
					entryCount: 10,
					snapshotCount: 1,
					lastSnapshotAt: null,
					quarantinedCount: 0,
					deadLetterMetaCount: 1,
					mirror: { configured: false, path: null, ok: true, error: null, lastMirroredAt: null },
					recoveredFromCrash: false
				})),
				listSnapshots: vi.fn(async () => []),
				listDeadLetterMetaOps,
				clearDeadLetterMetaOps,
				retryDeadLetterMetaOps
			},
			localServer: {
				...createDesktopGateway(false).localServer,
				replayDeadLetterOpsDirect
			}
		});

		const { organizer, signals } = createStubOrganizer({ desktop });
		const { value: ctrl, cleanup } = inRoot(() =>
			createBackupsController(
				() => ({
					competition: sampleCompetition('c1'),
					events: [],
					organisers: [],
					referees: [],
					screens: []
				}),
				organizer
			)
		);

		await ctrl.refresh('c1');
		expect(listDeadLetterMetaOps).toHaveBeenCalledWith('c1');
		expect(ctrl.deadLetterOps).toHaveLength(1);

		await ctrl.clearDeadLetterOps(async () => false);
		expect(clearDeadLetterMetaOps).not.toHaveBeenCalled();

		// The vault declines a stale confirmation if sync replaced the queue.
		clearDeadLetterMetaOps.mockResolvedValueOnce(0);
		await ctrl.clearDeadLetterOps(async () => true);
		expect(ctrl.problem).toBeTruthy();
		await ctrl.clearDeadLetterOps(async () => true);
		expect(clearDeadLetterMetaOps).toHaveBeenCalledWith('c1', ctrl.deadLetterOps);
		expect(ctrl.problem).toBe('');

		// Signed out & not hosting -> asks user to sign in.
		await ctrl.retryDeadLetterOps();
		expect(ctrl.problem).toBe(organizer.i18n.t('sign_in_needed'));

		// Signed in & not hosting -> replays directly against API.
		signals.account.value = { id: 'u1', email: 'a@example.com', name: 'Alice' };
		flushSync();
		await ctrl.retryDeadLetterOps();
		expect(replayDeadLetterOpsDirect).toHaveBeenCalledTimes(1);

		// Hosting this competition -> delegates to Rust Vault retry queue.
		signals.lan.value = {
			mode: 'host',
			base: 'http://127.0.0.1:7777',
			token: 'tok',
			competitionId: 'c1',
			devicePrefix: 'host'
		};
		flushSync();
		await ctrl.retryDeadLetterOps();
		expect(retryDeadLetterMetaOps).toHaveBeenCalledWith('c1');

		cleanup();
	});
});

describe('createMachinesController', () => {
	it('merges Cyrano + OpenPiste live rows numerically and pushes pistes when opening strip window', async () => {
		const pushStripPistes = vi.fn(async () => undefined);
		const openStripWindow = vi.fn(async () => undefined);
		const desktop = makeDesktop({
			display: { pushStripPistes, openStripWindow }
		});
		const { organizer } = createStubOrganizer({ desktop });

		const snapshot: MachinesSnapshot = {
			competitionId: 'c1',
			status: {
				listening: true,
				port: 50100,
				problem: null,
				addresses: [{ ip: '192.168.1.5', kind: 'wifi', network: 'en0' }]
			},
			opp2Status: undefined,
			data: { competition: sampleCompetition('c1'), events: [] },
			pistes: ['10', '2'],
			idle: {},
			live: {
				'10': {
					protocol: 'EFP1.1',
					command: 'INFO',
					piste: '10',
					compe: 'c1',
					phase: '',
					poultab: '',
					match: '',
					round: '',
					time: '02:10',
					stopwatch: '02:10',
					type: 'I',
					weapon: 'F',
					priority: 'N',
					state: 'F',
					refId: '',
					refName: '',
					refNat: '',
					right: {
						id: '',
						name: 'Alice',
						nation: 'GBR',
						score: '5',
						status: 'U',
						yellow: '0',
						red: '0',
						light: '0',
						white: '0',
						medical: '0',
						reserve: 'N',
						pcard: '0'
					},
					left: {
						id: '',
						name: 'Bob',
						nation: 'FRA',
						score: '4',
						status: 'U',
						yellow: '0',
						red: '0',
						light: '0',
						white: '0',
						medical: '0',
						reserve: 'N',
						pcard: '0'
					}
				}
			},
			heardAt: { '10': 1000 },
			opp2Live: {
				'2': {
					piste: '2',
					weapon: 'E',
					state: 'F',
					stopwatch: '01:00',
					priority: 'N',
					context: '',
					source: 'machine',
					left: {
						name: 'Cara',
						nation: 'SWE',
						score: '7',
						status: 'U',
						light: false,
						white: false,
						yellow: false,
						red: false,
						pcard: ''
					},
					right: {
						name: 'Dan',
						nation: 'NOR',
						score: '6',
						status: 'U',
						light: false,
						white: false,
						yellow: false,
						red: false,
						pcard: ''
					},
					updatedAt: 2000
				}
			},
			opp2HeardAt: { '2': 2000 },
			opp2Warnings: {},
			logBoard: []
		};

		const bridge: MachinesBridge = {
			snapshot: () => snapshot,
			attach: vi.fn(),
			refresh: vi.fn(),
			resendBout: vi.fn(),
			startCyrano: vi.fn(async () => undefined),
			stopCyrano: vi.fn(async () => undefined),
			brokerUsers: vi.fn(async () => ({
				anonymous: true,
				users: [],
				password: null,
				namespaces: [],
				presets: []
			})),
			hostOpp2: vi.fn(async () => undefined),
			connectOpp2: vi.fn(async () => undefined),
			disconnectOpp2: vi.fn(async () => undefined),
			startOpp2Bridge: vi.fn(async () => undefined),
			stopOpp2Bridge: vi.fn(async () => undefined),
			stop: vi.fn(),
			subscribe: (cb) => {
				cb(snapshot);
				return () => undefined;
			}
		};

		const { value: ctrl, cleanup } = inRoot(() =>
			createMachinesController(
				() => ({ id: 'c1', venuePistes: ['1'], venueHallUrl: '' }),
				organizer,
				() => bridge
			)
		);
		const stop = ctrl.connectBridge();

		expect(ctrl.machineRows.map((row) => row.piste)).toEqual(['2', '10']);
		expect(ctrl.machineRows[0]?.protocol).toBe('OpenPiste');
		expect(ctrl.machineRows[1]?.protocol).toBe('Cyrano');

		await ctrl.openDisplayWindow();
		expect(pushStripPistes).toHaveBeenCalledTimes(1);
		expect(openStripWindow).toHaveBeenCalledWith(
			'/pistes/c1?direct=1',
			`Spring Open · ${organizer.i18n.t('live_pistes_title')}`
		);

		stop?.();
		cleanup();
	});
});

describe('createShellController', () => {
	it('derives open competition/venue/payout ids, shares cache resources, and updates window title', async () => {
		const setWindowTitle = vi.fn(async () => undefined);
		const desktop = makeDesktop({
			app: { ...createDesktopGateway(false).app, setWindowTitle }
		});
		const compId = '11111111-1111-1111-1111-111111111111';
		const venueId = '22222222-2222-2222-2222-222222222222';
		const { organizer, signals } = createStubOrganizer({
			desktop,
			path: `/tournaments/${compId}`,
			transport: {
				read: async (path) => {
					if (path === '/tournaments') {
						return {
							competitions: [{ ...sampleCompetition(compId), place: venueId }],
							refereeing: []
						} as never;
					}
					if (path === '/venues') {
						return {
							venues: [
								{ id: venueId, name: 'Arena', country: 'GBR', slug: null, pistes: [], screens: [] }
							]
						} as never;
					}
					if (path === `/tournaments/${compId}`) {
						return {
							competition: sampleCompetition(compId),
							events: [],
							organisers: [],
							referees: [],
							categories: []
						} as never;
					}
					return { payouts: [] } as never;
				}
			}
		});

		const { value: ctrl, cleanup } = inRoot(() => createShellController(organizer));
		const stopComps = mountEffect(() => ctrl.connectCompetitions());
		const stopVenues = mountEffect(() => ctrl.connectVenues());
		const stopEvents = mountEffect(() => ctrl.connectEvents());

		expect(ctrl.open).toBe(compId);
		await vi.waitFor(() => {
			expect(ctrl.openName).toBe('Spring Open');
		});
		expect(ctrl.statusVenueId).toBe(venueId);
		expect(ctrl.activeCompetition?.id).toBe(compId);
		expect(ctrl.activeVenue?.id).toBe(venueId);

		ctrl.syncWindowTitle();
		expect(setWindowTitle).toHaveBeenCalledWith('Spring Open · fency.events');

		signals.path.value = '/tournaments';
		flushSync();
		expect(ctrl.open).toBeUndefined();
		expect(ctrl.activeCompetition?.id).toBe(compId);
		expect(ctrl.activeVenue?.id).toBe(venueId);
		expect(ctrl.here('/tournaments')).toBe('page');

		stopComps();
		stopVenues();
		stopEvents();
		cleanup();
	});
});

describe('createAppSettingsController', () => {
	it('loads config, handles pending update and diagnostics export notice', async () => {
		const desktop = makeDesktop({
			vault: {
				...createDesktopGateway(false).vault,
				configGet: vi.fn(async () => ({
					mirrorDir: '/Volumes/USB',
					mirror: {
						configured: true,
						path: '/Volumes/USB',
						ok: true,
						error: null,
						lastMirroredAt: null
					},
					tournamentLock: false,
					recoveredFromCrash: false,
					appVersion: '1.2.3',
					vaultDir: '/tmp/vault'
				})),
				exportDiagnostics: vi.fn(async () => ({ saved: true, path: '/tmp/diag.zip' }))
			},
			app: {
				...createDesktopGateway(false).app,
				pendingUpdate: vi.fn(async () => '1.3.0')
			}
		});
		const { organizer } = createStubOrganizer({ desktop });

		const { value: ctrl, cleanup } = inRoot(() => createAppSettingsController(organizer));
		const stop = ctrl.connect();

		await vi.waitFor(() => {
			expect(ctrl.config?.appVersion).toBe('1.2.3');
			expect(ctrl.updateResult?.version).toBe('1.3.0');
		});

		await ctrl.exportDiagnostics();
		expect(ctrl.notice).toBe(organizer.i18n.t('backups_diagnostics_saved'));

		stop();
		cleanup();
	});
});

describe('createStatusBarController', () => {
	it('counts active non-host non-revoked peers and reflects vault dead-letter count', async () => {
		const desktop = makeDesktop({
			localServer: {
				...createDesktopGateway(false).localServer,
				status: vi.fn(async () => ({
					running: true,
					port: 50180,
					competitionId: 'c1',
					competitionName: 'Spring Open',
					mdnsHost: 'fency.local',
					hostToken: 'host-tok',
					hostDevicePrefix: 'host',
					addresses: [],
					displayPublic: false,
					joinCodes: null,
					refereeCodes: {},
					logCount: 0,
					metaVersion: 1,
					pendingMetaOps: [],
					sessions: [
						{
							peerId: 'h',
							role: 'organizer' as const,
							label: 'Host',
							officialId: null,
							devicePrefix: 'host',
							entriesWritten: 0,
							isHost: true,
							revoked: false,
							createdAt: '',
							lastSeenAt: ''
						},
						{
							peerId: 'p1',
							role: 'referee' as const,
							label: 'Ref 1',
							officialId: 'r1',
							devicePrefix: 'r-1',
							entriesWritten: 0,
							isHost: false,
							revoked: false,
							createdAt: '',
							lastSeenAt: ''
						},
						{
							peerId: 'p2',
							role: 'desk' as const,
							label: 'Desk',
							officialId: null,
							devicePrefix: 'd-1',
							entriesWritten: 0,
							isHost: false,
							revoked: true,
							createdAt: '',
							lastSeenAt: ''
						}
					]
				}))
			},
			vault: {
				...createDesktopGateway(false).vault,
				status: vi.fn(async () => ({
					competitionId: 'c1',
					entryCount: 4,
					snapshotCount: 1,
					lastSnapshotAt: null,
					quarantinedCount: 0,
					deadLetterMetaCount: 2,
					mirror: { configured: false, path: null, ok: true, error: null, lastMirroredAt: null },
					recoveredFromCrash: false
				}))
			}
		});
		const { organizer } = createStubOrganizer({ desktop });
		const { value: ctrl, cleanup } = inRoot(() =>
			createStatusBarController(
				() => ({ openCompetitionId: 'c1', openVenueId: '' }),
				organizer,
				() => null
			)
		);

		const stopGlobal = ctrl.connectGlobal();
		const stopVault = ctrl.connectVault();

		await vi.waitFor(() => {
			expect(ctrl.peerCount).toBe(1);
			expect(ctrl.vStatus?.deadLetterMetaCount).toBe(2);
		});

		stopGlobal();
		stopVault();
		cleanup();
	});
});
