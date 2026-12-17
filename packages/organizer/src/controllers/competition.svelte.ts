// Reactive Svelte 5 controller for Competition.svelte (/competitions/[id]).
// Owns competition & venue Resources, lazy CompetitionSessionStore (for Staff/Timetable tabs),
// hash-backed tab navigation, and typed form actions backed by OrganizerApi and DesktopGateway.
import { rememberSetup } from '../event-setup.ts';
import { tick } from 'svelte';
import { initialCompetitionTab, tabFromHash, type CompetitionTab } from '../competition-tab.ts';
import { formPayload, organizerScope, type CompetitionFormAnswer } from '../data/api.ts';
import { Resource } from '../data/resource.svelte.ts';
import type { Provided } from '../organizer.ts';
import { CompetitionSessionStore } from '../stores/competition-session.svelte.ts';

const RESET_ACTIONS = new Set(['add', 'remove', 'invite', 'referee', 'import_referees', 'delete']);

export function createCompetitionController(getId: () => string, organizer: Provided) {
	const { path: pagePath, t } = organizer.i18n;
	const id = $derived(getId());

	let form = $state<CompetitionFormAnswer>();
	let done = $state<string>();
	let added = $state<string[]>([]);
	let creation = $state(0);
	let chosenTab = $state<CompetitionTab | null>(null);

	const competitionResource = new Resource(
		async () => {
			const currentId = id;
			const loaded = await organizer.api.competitions.get(currentId);
			// Prefetch each event so one never opened here still opens with no connection.
			organizer.api.competitions.prefetchEvents(
				currentId,
				loaded.events.map((one) => one.id)
			);
			return loaded;
		},
		organizer.cache,
		() => [`competition:${id}`],
		() => `${id}|${organizerScope(organizer)}`
	);
	const createdEvents = $derived(
		(competitionResource.data?.events ?? []).filter((e) => added.includes(e.id))
	);
	const venuesResource = new Resource(
		() => organizer.api.venues.list(),
		organizer.cache,
		['venues'],
		() => organizerScope(organizer)
	);
	const session = $derived(new CompetitionSessionStore(organizer, id));

	const signedIn = $derived(Boolean(organizer.account()));
	const showEntries = $derived(Boolean(signedIn && organizer.paidEntries?.()));
	const showEntriesPreview = $derived(!signedIn && organizer.lan?.()?.mode !== 'client');
	const hasLocalServer = $derived(
		Boolean(organizer.desktop.available && organizer.refreshLocalServer)
	);
	const tabs = $derived<{ id: CompetitionTab; label: string }[]>([
		{ id: 'events', label: t('events_8d14f6') },
		{ id: 'timetable', label: t('timetable_title') },
		...(showEntries
			? [
					{ id: 'entries' as const, label: t('entries_settings_heading') },
					{ id: 'registrations' as const, label: t('comp_tab_registrations') }
				]
			: showEntriesPreview
				? [{ id: 'entries' as const, label: t('entries_settings_heading') }]
				: []),
		{
			id: 'staff',
			label:
				signedIn && organizer.lan?.()?.mode !== 'client'
					? t('comp_tab_staff')
					: t('referees_dde5e7')
		},
		{ id: 'venue', label: t('comp_tab_venue') },
		{ id: 'settings', label: t('comp_tab_settings') }
	]);
	const tab = $derived<CompetitionTab>(
		chosenTab && tabs.some((item) => item.id === chosenTab) ? chosenTab : 'events'
	);

	const doneLabels: Record<string, string> = {
		added: t('added_aa4a51'),
		removed: t('removed_add_the_ffa183'),
		changed: t('changed_de36f4'),
		invited: t('they_can_now_bcc783'),
		refereed: t('theyre_now_a_6d7993'),
		desk: t('desk_added'),
		off: t('taken_off_d0dfd6'),
		pistes: t('pistes_saved'),
		venue: t('venue_linked_done')
	};

	const openTab = (next: CompetitionTab): void => {
		if (next !== tab) {
			done = undefined;
			form = undefined;
		}
		chosenTab = next;
		if (typeof window !== 'undefined' && window.location.hash !== `#${next}`) {
			window.history.replaceState(null, '', `#${next}`);
		}
	};

	const onHash = (): void => {
		const next = tabFromHash(window.location.hash);
		if (next) {
			if (next !== tab) {
				done = undefined;
				form = undefined;
			}
			chosenTab = next;
		}
	};

	const syncInitialTab = (): void => {
		chosenTab = initialCompetitionTab(id);
	};

	const connectCompetition = (): (() => void) => competitionResource.connect();
	const connectVenues = (): (() => void) => venuesResource.connect();
	// Switching between live views must not tear down the log or briefly empty the timetable.
	const needsLog = $derived(
		tab === 'events' ||
			tab === 'staff' ||
			tab === 'timetable' ||
			(tab === 'venue' && organizer.desktop.available)
	);
	const connectLogIfNeeded = () => (needsLog ? session.connect() : undefined);

	const retry = (): void => {
		void competitionResource.refresh();
		void venuesResource.refresh();
	};

	/** Sends a form as the action it names, then refreshes the competition and venues. */
	const act = (requested: string) => async (event: SubmitEvent) => {
		let action = requested;
		const currentId = id;
		const { form: sent, body } = formPayload(event);
		if (action === 'createVenue') {
			const result = await organizer.api.venues.create(body).catch(() => undefined);
			if (currentId !== id) return;
			if (!result) {
				form = { problem: t('this_laptop_couldnt_3f25c8') };
				return;
			}
			if (!result.ok) {
				form = { problem: result.answer.problem };
				return;
			}
			body.set('venueId', result.answer.id);
			action = 'venue';
		}
		added = [];
		const batch = action === 'add' ? body.getAll('batch') : [];
		body.delete('multiple');
		body.delete('batch');
		let ok = false;
		let answer: import('../data/api.ts').CompetitionActionAnswer = {};
		const savedIds: string[] = [];
		try {
			for (const code of [null, ...batch]) {
				if (typeof code === 'string') {
					const [weapon, gender] = code.split('/');
					if (!weapon || !gender) continue;
					body.set('weapon', weapon);
					body.set('gender', gender);
				}
				// oxlint-disable-next-line no-await-in-loop -- local event adds read and update the same competition.
				({ ok, answer } = await organizer.api.competitions.action(currentId, action, body));
				if (!ok || currentId !== id) break;
				if (action === 'add' && answer.id) savedIds.push(answer.id);
			}
		} catch {
			ok = false;
			answer = { problem: t('this_laptop_couldnt_3f25c8') };
			void competitionResource.refresh();
		}
		if (currentId !== id) return;
		const saved = ok || savedIds.length > 0;
		const file = body.get('results');
		if (
			action === 'add' &&
			saved &&
			organizer.desktop.available &&
			!(file instanceof File && file.size)
		)
			rememberSetup(currentId, body);
		if (answer?.gone) {
			if (action === 'delete' && organizer.desktop.available) {
				await organizer.desktop.vault.deleteCompetition(currentId).catch(() => {});
			}
			return organizer.goto(pagePath('/competitions'));
		}
		if (saved) await Promise.all([competitionResource.settled(), venuesResource.settled()]);
		if (currentId !== id) return;
		added = savedIds;
		form = ok ? undefined : answer;
		done = answer?.done;
		// Only reset creation/confirmation forms; controlled update forms track loaded data directly.
		await tick();
		if (RESET_ACTIONS.has(action) && ok) {
			sent.reset();
			if (action === 'add') creation++;
		}
	};

	return {
		doneLabels,
		cancelRemoval() {
			if (form?.removing) form = undefined;
		},
		get creation() {
			return creation;
		},
		get createdEvents() {
			return createdEvents;
		},
		get data() {
			return competitionResource.data;
		},
		rosterReady: (reload: boolean) =>
			reload ? competitionResource.refresh() : competitionResource.settled(),
		get failed() {
			return competitionResource.failed;
		},
		get venues() {
			return venuesResource.data?.venues ?? [];
		},
		get ready() {
			return session.ready;
		},
		get session() {
			return session;
		},
		get log() {
			return session.log;
		},
		get form() {
			return form;
		},
		get done() {
			return done;
		},
		get signedIn() {
			return signedIn;
		},
		get showEntries() {
			return showEntries;
		},
		get showEntriesPreview() {
			return showEntriesPreview;
		},
		get hasLocalServer() {
			return hasLocalServer;
		},
		get tabs() {
			return tabs;
		},
		get tab() {
			return tab;
		},
		openTab,
		onHash,
		syncInitialTab,
		connectCompetition,
		connectVenues,
		connectLogIfNeeded,
		retry,
		act
	};
}

export type CompetitionController = ReturnType<typeof createCompetitionController>;
