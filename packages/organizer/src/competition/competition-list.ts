import { competitionRegulations, stages } from '@fency/rules/competition';
import { formatDefaults, anyStageDrawn } from './entry-context.ts';
import { entrySuggestions } from '@fency/rules/entry-defaults';
import { entryReviews } from '@fency/rules/eligibility';
import type { Competition } from '../organizer.ts';
import type { State } from '@fency/rules/kept';
import { isSparringFormat, isTeamCompetition } from '@fency/rules/events';
import type { CompetitionEventSummary } from '../data/api.ts';
import type { useI18n } from '../i18n/index.ts';
import { readiness, type Readiness } from './readiness.ts';

export function phase(task?: Readiness) {
	if (!task) return 'setup';
	if (task.part === 'results') return task.attention ? 'running' : 'finished';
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
		active?: { id: string; task: Readiness | null },
		competition?: Pick<Competition, 'starts' | 'country'>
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
			const team = isTeamCompetition(event);
			const revision =
				JSON.stringify([
					team,
					sparring,
					event.category,
					competition?.starts,
					competition?.country
				]) + (revisions.get(event.id) ?? '');
			const saved = previous.get(event.id);
			function project() {
				if (!competition || sparring) return readiness(log, event.id, sparring, t, undefined, team);
				const rules = competitionRegulations(log, event.id);
				const policy = rules.entryChecks;
				if (!policy) return readiness(log, event.id, false, t, undefined, team);
				const list = stages(log, event.id);
				const task = readiness(log, event.id, false, t, list, team);
				const pendingReviews = entryReviews(log, event.id, competition.starts, team).filter(
					(row) => !row.review
				).length;
				const checkSeason =
					!anyStageDrawn(list) &&
					!!policy.cutoff &&
					entrySuggestions(
						formatDefaults({
							...rules,
							team,
							category: event.category,
							start: competition.starts,
							country: competition.country ?? ''
						}),
						policy,
						policy
					).checkSeason;
				return { ...task, pendingReviews, checkSeason };
			}
			const task =
				active?.id === event.id && active.task
					? active.task
					: saved?.revision === revision
						? saved.task
						: project();
			tasks.set(event.id, task);
			cache.set(event.id, { revision, task });
		}
		previous = cache;
		return tasks;
	};
}
