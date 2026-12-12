import { fencers } from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import type { CompetitionEventSummary } from './data/api.ts';
import type { Competition } from './organizer.ts';

/** Discovery is separate from publication. Every published page works by direct link. */
export function discovery(competition: Pick<Competition, 'scope' | 'club'>, test: boolean) {
	if (test) return 'test';
	if (competition.scope !== 'club') return 'tournament';
	return competition.club ? 'club' : 'link';
}

/** Count each event entry once, without putting private names in the publishing panel. */
export function namePreview(events: CompetitionEventSummary[], log: State) {
	let shown = 0,
		hidden = 0;
	const rows = events.map((event) => {
		if (event.uploaded) return { event, counts: null };
		const list = fencers(log, event.id);
		const withheld = list.filter((person) => person.hidden).length;
		const visible = list.length - withheld;
		hidden += withheld;
		shown += visible;
		return { event, counts: { shown: visible, hidden: withheld } };
	});
	return { rows, shown, hidden };
}
