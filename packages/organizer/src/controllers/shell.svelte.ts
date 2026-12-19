import { rememberVisit } from '../competition-start.ts';
// Reactive Svelte 5 controller for Shell.svelte (app & site sidebar + desktop chrome bridge).
// Shares organizer.cache Resources with inner pages (deduplicating concurrent GETs via QueryCache)
// and isolates local-account claiming, window title sync, and Tauri chrome actions from Shell.svelte.
import { untrack } from 'svelte';
import { canOpenShellDialog } from '../navigation.ts';
import { organizerScope } from '../data/api.ts';
import { Resource } from '../data/resource.svelte.ts';
import { claimLocal, hasLocal } from '../local.ts';
import {
	createMachinesBridge,
	readRememberedCompetition,
	writeRememberedCompetition,
	type MachinesBridge
} from '../machines.ts';
import { call, notifyChanged, type Provided } from '../organizer.ts';

function initialsOf(label: string): string {
	const parts = label
		.trim()
		.split(/[\s@._-]+/)
		.filter(Boolean);
	if (parts.length >= 2) {
		return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
	}
	return label.trim().slice(0, 2).toUpperCase() || '?';
}

export function createShellController(organizer: Provided) {
	const desktop = organizer.desktop;
	const app = desktop.available;

	let settingsOpen = $state(false);
	let settingsCheckNonce = $state(0);
	let machinesBridge = $state<MachinesBridge | null>(null);

	let rememberedCompetition = $state<string>(readRememberedCompetition());

	const path = $derived(organizer.path());
	const open = $derived(path.match(/\/(?:tournaments|competitions)\/([0-9a-f-]{36})/)?.[1]);
	const openVenue = $derived(path.match(/\/venues\/([0-9a-f-]{36})/)?.[1]);
	const openPayout = $derived(path.match(/\/payouts\/([0-9a-f-]{36})/)?.[1]);
	const showPayouts = $derived(Boolean(organizer.paidEntries?.()));
	const account = $derived(organizer.account()?.id);
	const accountLabel = $derived(organizer.account()?.name || organizer.account()?.email || '');
	const accountInitials = $derived(initialsOf(accountLabel));
	const lanMode = $derived(organizer.lan?.()?.mode ?? null);

	const competitionsResource = new Resource(
		() => organizer.api.competitions.list(),
		organizer.cache,
		['competitions'],
		() => organizerScope(organizer)
	);
	const venuesResource = new Resource(
		() => organizer.api.venues.list(),
		organizer.cache,
		['venues'],
		() => organizerScope(organizer)
	);
	const payoutsResource = new Resource(
		async () => (showPayouts ? (await organizer.api.payouts.list()).payouts : []),
		organizer.cache,
		() => (showPayouts ? ['payouts'] : []),
		() => `${showPayouts}|${organizerScope(organizer)}`
	);

	const competitions = $derived(competitionsResource.data?.competitions ?? []);
	const venues = $derived(venuesResource.data?.venues ?? []);
	const payouts = $derived(showPayouts ? (payoutsResource.data ?? []) : []);

	const activeCompetition = $derived.by(() => {
		if (open) return competitions.find((one) => one.id === open);
		const lanComp = organizer.lan?.()?.competitionId;
		return (
			(rememberedCompetition
				? competitions.find((one) => one.id === rememberedCompetition)
				: undefined) ??
			(lanComp ? competitions.find((one) => one.id === lanComp) : undefined) ??
			competitions[0]
		);
	});
	const activeCompetitionId = $derived(activeCompetition?.id);

	const eventsResource = new Resource(
		async () => {
			const id = activeCompetitionId;
			if (!id) return [];
			return (await organizer.api.competitions.get(id)).events;
		},
		organizer.cache,
		() => (activeCompetitionId ? [`competition:${activeCompetitionId}`] : []),
		() => `${activeCompetitionId ?? ''}|${organizerScope(organizer)}`
	);

	const events = $derived(activeCompetitionId ? (eventsResource.data ?? []) : []);

	const activeVenue = $derived(
		(openVenue ? venues.find((one) => one.id === openVenue) : undefined) ??
			(activeCompetition?.place
				? venues.find((one) => one.id === activeCompetition.place)
				: undefined) ??
			venues[0]
	);

	const openName = $derived(
		competitions.find((one) => one.id === open)?.name ??
			venues.find((one) => one.id === openVenue)?.name ??
			payouts.find((one) => one.id === openPayout)?.name
	);
	const statusVenueId = $derived(
		openVenue ??
			competitions.find((one) => one.id === open)?.place ??
			(open ? '' : (venues[0]?.id ?? ''))
	);

	const openSettings = (autoCheck = false): void => {
		// Native app menu commands can arrive while a desk decision is still pending.
		if (!settingsOpen && !canOpenShellDialog()) return;
		if (autoCheck) settingsCheckNonce += 1;
		settingsOpen = true;
	};

	const closeSettings = (): void => {
		settingsOpen = false;
	};

	const syncRememberedCompetition = (): void => {
		const currentOpen = open;
		if (app && currentOpen) rememberVisit(currentOpen);
		if (currentOpen && currentOpen !== untrack(() => rememberedCompetition)) {
			rememberedCompetition = currentOpen;
			writeRememberedCompetition(currentOpen);
		}
	};

	const connectMachines = (): (() => void) | undefined => {
		if (!app) return undefined;
		const bridge = createMachinesBridge(organizer);
		machinesBridge = bridge;
		return () => {
			bridge?.stop();
			machinesBridge = null;
		};
	};

	const machinesSyncKey = $derived.by(() => {
		const lan = organizer.lan?.();
		return `${organizer.account()?.id ?? ''}|${lan?.mode ?? ''}|${lan?.competitionId ?? ''}|${lan?.token ?? ''}|${open ?? ''}|${rememberedCompetition}`;
	});

	const syncMachinesTarget = (): void => {
		const bridge = machinesBridge;
		if (!bridge || !machinesSyncKey) return;
		const lan = organizer.lan?.();
		const target = open || lan?.competitionId || rememberedCompetition;
		bridge.attach(target);
		if (!target) bridge.refresh();
	};

	const connectCompetitions = (): (() => void) => competitionsResource.connect();
	const connectVenues = (): (() => void) => venuesResource.connect();
	const connectPayouts = (): (() => void) => payoutsResource.connect();
	const connectEvents = (): (() => void) => eventsResource.connect();

	const connectChrome = (): (() => void) => {
		const onOpenSettings = () => openSettings(false);
		if (typeof window !== 'undefined') {
			window.addEventListener('fency-open-app-settings', onOpenSettings);
		}
		const stopRemembered = organizer.cache.subscribe('competitions', () => {
			if (!readRememberedCompetition()) rememberedCompetition = '';
		});
		const stopChrome = app
			? desktop.app.wireChromeActions({
					openSettings,
					getTargetCompetition: () => {
						const cid = open || organizer.lan?.()?.competitionId || rememberedCompetition;
						return cid ? { id: cid, name: competitions.find((one) => one.id === cid)?.name } : null;
					},
					onBackupDone: () => notifyChanged(organizer)
				})
			: () => {};
		return () => {
			if (typeof window !== 'undefined') {
				window.removeEventListener('fency-open-app-settings', onOpenSettings);
			}
			stopRemembered();
			stopChrome();
		};
	};

	let claimFailed = $state(false);
	let claiming: string | undefined;
	const claimLocalIfNeeded = (): void => {
		const owner = account;
		claimFailed = false;
		if (!owner || organizer.lan?.()?.mode === 'client' || !hasLocal() || claiming === owner) return;
		claiming = owner;
		void claimLocal(owner, (to, body) => call(organizer, to, { method: 'POST', body }))
			.catch(() => {})
			.finally(() => {
				if (claiming === owner) claiming = undefined;
				if (account === owner) {
					claimFailed = hasLocal();
					notifyChanged(organizer);
				}
			});
	};

	const syncWindowTitle = (): void => {
		if (!app) return;
		void desktop.app.setWindowTitle(openName ? `${openName} · fency.events` : 'fency.events');
	};

	const triggerScopedPrint = (): boolean => desktop.app.triggerScopedPrint();

	const here = (href: string): 'page' | undefined => (path.endsWith(href) ? 'page' : undefined);

	const canSignIn = Boolean(organizer.signIn);
	const canLeaveLan = Boolean(organizer.leaveLan);
	const signIn = () => organizer.signIn?.();
	const leaveLan = () => organizer.leaveLan?.();

	return {
		app,
		canSignIn,
		canLeaveLan,
		get path() {
			return path;
		},
		get open() {
			return open;
		},
		get openVenue() {
			return openVenue;
		},
		get openPayout() {
			return openPayout;
		},
		get showPayouts() {
			return showPayouts;
		},
		get account() {
			return account;
		},
		get accountLabel() {
			return accountLabel;
		},
		get accountInitials() {
			return accountInitials;
		},
		get lanMode() {
			return lanMode;
		},
		get competitions() {
			return competitions;
		},
		get activeCompetition() {
			return activeCompetition;
		},
		get venues() {
			return venues;
		},
		get activeVenue() {
			return activeVenue;
		},
		get payouts() {
			return payouts;
		},
		get events() {
			return events;
		},
		get openName() {
			return openName;
		},
		get statusVenueId() {
			return statusVenueId;
		},
		get machinesBridge() {
			return machinesBridge;
		},
		get settingsOpen() {
			return settingsOpen;
		},
		get settingsCheckNonce() {
			return settingsCheckNonce;
		},
		openSettings,
		closeSettings,
		signIn,
		leaveLan,
		syncRememberedCompetition,
		connectMachines,
		syncMachinesTarget,
		connectCompetitions,
		connectVenues,
		connectPayouts,
		connectEvents,
		connectChrome,
		claimLocalIfNeeded,
		get claimFailed() {
			return claimFailed;
		},
		syncWindowTitle,
		triggerScopedPrint,
		here
	};
}

export type ShellController = ReturnType<typeof createShellController>;
