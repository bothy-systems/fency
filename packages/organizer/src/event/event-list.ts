import type { State } from '@fency/rules/kept';
import { isSparringFormat, isTeamEvent } from '@fency/rules/events';
import type { CompetitionEventSummary } from '../data/api.ts';
import type { useI18n } from '../i18n/index.ts';
import { readiness, type Readiness } from './readiness.ts';

export function phase(task?: Readiness) {
	if (!task) return 'setup';
	if (task.part === 'results') return 'finished';
	if (
		task.target === 'redraw' ||
		task.target === 'late' ||
		task.target === 'score' ||
		task.target === 'barrage' ||
		task.part === 'sparring'
	)
		return 'running';
	return 'setup';
}

/** Only reproject changed siblings when the competition log is polled or a score arrives. */
export function eventTasks(t: ReturnType<typeof useI18n>['t']) {
	let previous = new Map<string, { revision: string; task: Readiness }>();
	return (
		log: State,
		events: CompetitionEventSummary[],
		active?: { id: string; task: Readiness | null }
	) => {
		const revisions = new Map<string, string>();
		for (const [key, entries] of log) {
			if (!key.startsWith('event/')) continue;
			const id = key.split('/')[1];
			if (id)
				revisions.set(
					id,
					(revisions.get(id) ?? '') + '|' + entries.map((entry) => entry.id).join('|')
				);
		}
		const cache = new Map<string, { revision: string; task: Readiness }>();
		const tasks = new Map<string, Readiness>();
		for (const event of events) {
			if (event.uploaded) continue;
			const sparring = isSparringFormat(event.format);
			const team = isTeamEvent(event);
			const revision = String(team) + String(sparring) + (revisions.get(event.id) ?? '');
			const saved = previous.get(event.id);
			const task =
				active?.id === event.id && active.task
					? active.task
					: saved?.revision === revision
						? saved.task
						: readiness(log, event.id, sparring, t, undefined, team);
			tasks.set(event.id, task);
			cache.set(event.id, { revision, task });
		}
		previous = cache;
		return tasks;
	};
}
