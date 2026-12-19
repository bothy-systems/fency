import type { CompetitionEventSummary } from './data/api.ts';
import { phase } from './competition/competition-list.ts';
import type { Readiness } from './competition/readiness.ts';
import type { LiveSchedule } from './live-schedule.ts';

type Signals = { task?: Readiness; delay?: number };

/** First matching exception ranks the event. Keep every action accessible on its row. */
export const attentionOrder: readonly ((signals: Signals) => boolean)[] = [
	({ task }) => task?.part === 'settle' || task?.part === 'cards',
	({ task }) => task?.target === 'redraw' || task?.target === 'late',
	({ delay }) => delay !== undefined && delay >= 2,
	({ task }) => task?.target === 'barrage',
	({ delay }) => delay !== undefined,
	({ task }) => !!task?.checkSeason,
	({ task }) => !!task?.pendingReviews,
	({ task }) => !!task?.attention
];

export function competitionReadiness(
	events: CompetitionEventSummary[],
	tasks: ReadonlyMap<string, Readiness>,
	schedule: Pick<LiveSchedule, 'events'>,
	priorities: typeof attentionOrder = []
) {
	const order = [...priorities, ...attentionOrder];
	const attention: CompetitionEventSummary[] = [],
		draw: CompetitionEventSummary[] = [],
		running: CompetitionEventSummary[] = [],
		finished: CompetitionEventSummary[] = [];
	const ranks = new Map<string, number>();
	for (const event of events) {
		const task = tasks.get(event.id);
		const rank = order.findIndex((matches) =>
			matches({ task, delay: schedule.events.get(event.id)?.priority })
		);
		if (rank >= 0) {
			ranks.set(event.id, rank);
			attention.push(event);
		} else if (task?.target === 'draw') draw.push(event);
		if (event.uploaded || phase(task) === 'finished') finished.push(event);
		else if (phase(task) === 'running') running.push(event);
	}
	attention.sort((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0));
	return { all: events, attention, draw, running, finished };
}
