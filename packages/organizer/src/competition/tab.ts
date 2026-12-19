// Changing the language reloads an event's page with no address for a tab: the tab open then is
// kept for that one reload, and otherwise the page opens where the event is up to.
import type { CompetitionStage } from '@fency/rules/competition';
import { deTab, stageTab } from './bouts.ts';

const key = (event: string) => `fency-tab:${event}`;

/** The tab the address names, or the one kept for this reload. */
export function namedTab(event: string): string {
	let kept = '';
	try {
		kept = sessionStorage.getItem(key(event)) ?? '';
		sessionStorage.removeItem(key(event));
	} catch {
		// No storage, as in a private window: the page opens where the event is up to.
	}
	const named = location.hash.slice(1).split('/')[0] || kept;
	const multiDe = /^de-(\d+)-\d+$/.exec(named);
	if (multiDe) return deTab(Number(multiDe[1]));
	if (named.startsWith('de-')) return 'elimination';
	if (named === 'ranking') return 'pools';
	if (named.startsWith('ranking-')) return `pools-${named.slice('ranking-'.length)}`;
	return named;
}

/** Keeps the open tab when a form changes the language. */
export function keepTab(submitted: SubmitEvent, event: string, showing: string) {
	if (!(submitted.target instanceof HTMLFormElement)) return;
	if (!submitted.target.action.endsWith('/language')) return;
	try {
		sessionStorage.setItem(key(event), showing);
	} catch {
		// As above.
	}
}

/** The tab where the event is up to when no tab is chosen. */
export function upToTab(
	over: boolean,
	eventStages: CompetitionStage[],
	sparring?: { bouts: number }
): string {
	if (sparring) return sparring.bouts > 0 ? 'sparring' : 'entries';
	if (over) return 'results';
	const last = eventStages.findLastIndex((stage) =>
		stage.kind === 'pools' ? !!stage.drawn : !!stage.table
	);
	if (last < 0) return 'entries';
	const current = eventStages[last];
	if (!current) return 'entries';
	const complete =
		current.kind === 'pools'
			? !!current.drawn && current.drawn.fenced === current.drawn.bouts
			: !!current.table && current.table.finished;
	const next = complete ? eventStages[last + 1] : undefined;
	return stageTab(next ?? current);
}

/** Timetable links carry a pool number or a private bout key after the stage. */
export function revealSlot(showing: string) {
	const [tab, slot] = location.hash.slice(1).split('/');
	if (!slot || tab !== showing) return;
	const section = [...document.querySelectorAll<HTMLElement>('main section[aria-labelledby]')].find(
		(el) => el.getAttribute('aria-labelledby') === tab
	);
	if (!section) return;
	if ((tab === 'entries' && slot === 'review') || (tab === 'format' && slot === 'checks')) {
		const panel = section.querySelector<HTMLDetailsElement>('details.' + slot);
		if (panel) {
			panel.open = true;
			panel.querySelector('summary')?.focus();
			panel.scrollIntoView({ block: 'center' });
		}
		return;
	}
	const pool = /^pools(?:-(\d+))?$/.exec(tab);
	const target = pool
		? document.getElementById('pool-card-' + (pool[1] ?? '1') + '-' + slot)
		: [...section.querySelectorAll<HTMLElement>('[data-bout]')].find(
				(el) => encodeURIComponent(el.dataset.bout ?? '') === slot
			);
	if (!target || !section.contains(target)) return;
	target.tabIndex = -1;
	target.focus({ preventScroll: true });
	target.scrollIntoView({ block: 'center', inline: 'center' });
}
