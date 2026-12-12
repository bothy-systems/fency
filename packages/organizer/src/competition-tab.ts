// Hash-backed tab helpers for Competition.svelte, preserving legacy section anchors
// (#registrations, #organisers, #referees, #pistes, #competition-details, #local-server) and
// keeping the active tab across /language reloads.
import type { useI18n } from './i18n/index.ts';
import type { CompetitionProgress } from './organizer.ts';

/** Top-level tab sections on a competition's organiser page. */
export type CompetitionTab =
	| 'events'
	| 'timetable'
	| 'entries'
	| 'registrations'
	| 'staff'
	| 'venue'
	| 'settings';

export function tabFromHash(raw: string): CompetitionTab | null {
	const name = raw.replace(/^#/, '');
	switch (name) {
		case 'add-event':
		case 'events':
		case 'visibility':
		case 'account':
			return 'events';
		case 'timetable':
			return 'timetable';
		case 'entries':
			return 'entries';
		case 'registrations':
			return 'registrations';
		case 'staff':
		case 'organisers':
		case 'referees':
		case 'referee-usage':
			return 'staff';
		case 'venue':
		case 'local-server':
		case 'pistes':
		case 'machines':
			return 'venue';
		case 'settings':
		case 'competition-backups':
		case 'competition-details':
		case 'delete':
			return 'settings';
		default:
			return null;
	}
}

const storageKey = (compId: string) => `fency-comp-tab:${compId}`;

export function initialCompetitionTab(compId: string): CompetitionTab | null {
	if (typeof window === 'undefined') return null;
	let kept = '';
	try {
		kept = sessionStorage.getItem(storageKey(compId)) ?? '';
		sessionStorage.removeItem(storageKey(compId));
	} catch {
		// Private windows without storage just open Events or the hash target.
	}
	return tabFromHash(window.location.hash) ?? tabFromHash(kept);
}

export function keepCompetitionTab(
	submitted: SubmitEvent,
	compId: string,
	showing: CompetitionTab
) {
	if (!(submitted.target instanceof HTMLFormElement)) return;
	if (!submitted.target.action.endsWith('/language')) return;
	try {
		sessionStorage.setItem(storageKey(compId), showing);
	} catch {
		// Ignore unavailable storage.
	}
}

/** How far an event has got, as the laptops last sent it: a line for the bout committee. */
export function progressLine(
	t: ReturnType<typeof useI18n>['t'],
	{ entered, here, pools, ready, over, sparringBouts }: CompetitionProgress
): string {
	return sparringBouts && sparringBouts > 0
		? t('progress_sparring', { value1: sparringBouts, value2: entered })
		: over
			? t('progress_over')
			: ready !== null
				? t('progress_elimination_plural', { value1: ready, count: ready })
				: pools
					? t('progress_pools', {
							value1: pools.round > 1 ? ` ${pools.round}` : '',
							value2: pools.fenced,
							value3: pools.bouts
						})
					: t('value1_here_of_915109', { value1: here, value2: entered });
}

/** Follow the sidebar shortcut once the event list and its disclosure are mounted. */
export function revealAddEvent() {
	if (window.location.hash !== '#add-event') return;
	const target = document.getElementById('add-event');
	if (!target) return;
	if (target instanceof HTMLDetailsElement) target.open = true;
	target.scrollIntoView({ block: 'start' });
	target
		.querySelector<HTMLElement>('select,input:not([type=hidden])')
		?.focus({ preventScroll: true });
	history.replaceState(history.state, '', '#events');
}
