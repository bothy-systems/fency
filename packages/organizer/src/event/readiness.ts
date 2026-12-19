import { focusScore, nextScore } from './score-navigation.ts';
import {
	conflicts,
	incidents,
	firstStaleStage,
	fencers,
	plan,
	stageSeeds,
	stages,
	standings,
	unassignedArrivals,
	type CompetitionStage,
	type Fencer
} from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import { sparringBouts } from '@fency/rules/sparring';
import type { useI18n } from '../i18n/index.ts';
import { exemptFrom, stageTab } from './bouts.ts';

type Translate = ReturnType<typeof useI18n>['t'];

export function minimumFor(stage: CompetitionStage) {
	return stage.kind === 'pools' ? 3 : 2;
}
export function canStart(stage: CompetitionStage, eligible: number) {
	return (stage.stage === 1 || !!stage.before?.complete) && eligible >= minimumFor(stage);
}

export function stageProgression(list: readonly CompetitionStage[], present: Fencer[]) {
	const unassigned = unassignedArrivals(list[0], present);
	const stale = firstStaleStage(list);
	return {
		unassigned,
		stale,
		blocked: (stage: CompetitionStage) =>
			(stage.stage > 1 && unassigned.length > 0) || (!!stale && stale.stage < stage.stage)
	};
}

export type Readiness = {
	part: string;
	say: string;
	short?: string;
	attention?: boolean;
	pendingReviews?: number;
	checkSeason?: boolean;
	progress?: { fenced: number; bouts: number };
	target?: 'score' | 'draw' | 'check' | 'add' | 'barrage' | 'late' | 'redraw';
	pool?: number;
};
export function redrawMessage(stage: CompetitionStage, t: Translate) {
	const name =
		stage.kind === 'pools'
			? t('round_value1_e7071d', { value1: stage.ordinal })
			: t('de_round_name', { value1: stage.ordinal });
	return t('review_redraw', { value1: name });
}

/** Project the same task on the overview and event screen using actual stage eligibility. */
export function readiness(
	log: State,
	id: string,
	sparring: boolean,
	t: Translate,
	projected?: CompetitionStage[],
	team = false
): Readiness {
	const clashes = conflicts(log, id).length;
	if (clashes)
		return {
			part: 'settle',
			attention: true,
			say: t('value1_to_settle_99b84c', { value1: clashes })
		};
	if (incidents(log, id).some((row) => row.overlap))
		return {
			part: 'cards',
			attention: true,
			say: t('desk_overlap', { value1: t('incident_medical') })
		};
	const entered = fencers(log, id);
	const present = entered.filter((f) => f.present);
	const count = t('value1_here_of_915109', { value1: present.length, value2: entered.length });
	if (sparring) {
		if (entered.length < 2)
			return { part: 'entries', say: t('next_sparring_enter'), short: t('add_this_fencer_858b00') };
		const total = sparringBouts(log, id).length;
		return {
			part: 'sparring',
			say: total
				? t('next_sparring_running', { value1: total })
				: t('next_sparring_record', {
						value1: present.length >= 2 ? present.length : entered.length
					})
		};
	}
	if (!entered.length)
		return {
			part: 'entries',
			say: team ? t('team_add_button') : t('next_enter'),
			short: team ? t('team_add_button') : t('add_this_fencer_858b00')
		};
	const list = projected ?? stages(log, id);
	const { stale, unassigned } = stageProgression(list, present);
	if (stale)
		return {
			part: stageTab(stale),
			target: 'redraw',
			say: redrawMessage(stale, t),
			attention: true
		};
	const first = list[0];
	const arrival = unassigned[0];
	if (first && arrival)
		return {
			part: stageTab(first),
			target: 'late',
			say: t('late_review', { value1: arrival.name }),
			attention: true
		};
	const last = list.findLastIndex((s) => (s.kind === 'pools' ? !!s.drawn : !!s.table));
	const current = list[last];
	if (current?.kind === 'pools' && current.drawn) {
		const d = current.drawn;
		const remaining = d.bouts - d.fenced;
		if (remaining > 0) {
			const pool = d.pools.findIndex((p) => p.bouts.some((b) => !b.annulled && !b.result)) + 1;
			return {
				part: stageTab(current),
				say: t('next_pools', { value1: remaining }),
				progress: d,
				target: 'score',
				pool,
				attention: remaining === 1
			};
		}
		if (current.barrage?.stillTied)
			return {
				part: stageTab(current),
				target: 'barrage',
				attention: true,
				say: t('committee_ruling')
			};
		if (current.barrage && !current.barrage.complete)
			return {
				part: stageTab(current),
				target: 'barrage',
				attention: true,
				say:
					current.barrage.remaining === 1
						? t('next_barrage_one')
						: t('next_barrage', { value1: current.barrage.remaining })
			};
	}
	if (current?.kind === 'de' && current.table && !current.table.finished) {
		const table = current.table;
		const ready = table.ready.find((b) => !b.bye);
		const bronze = table.remaining === 1 && ready && ready === table.third;
		const final =
			table.remaining === 1 &&
			ready &&
			[...table.tables, ...table.final].some(
				(round) => round.size === 2 && round.bouts.includes(ready)
			);
		return {
			part: stageTab(current),
			short: bronze
				? t('bronze_pending')
				: final
					? t('final_f4ed8f') + ' · ' + t('shell_score')
					: undefined,
			say: bronze
				? t('bronze_pending')
				: final
					? t('final_f4ed8f')
					: t('shell_remaining') + ' · ' + table.remaining,
			target: ready ? 'score' : undefined,
			attention: table.remaining === 1
		};
	}
	if (current?.kind === 'de' && current.table?.review?.pending)
		return { part: 'results', say: t('review_classification'), attention: true };
	if (standings(log, id)?.final) return { part: 'results', say: t('next_over') };
	const next = list[last + 1];
	if (!next)
		return current
			? { part: stageTab(current), say: count }
			: { part: 'format', say: t('format_2f3436') };
	const exempt = exemptFrom(plan(log, id), list, entered);
	const eligible = stageSeeds(next, present, exempt, () => 0).order.length;
	const missing = entered.filter((f) => !f.present && !exempt.includes(f.id)).length;
	if (!canStart(next, eligible)) {
		if (current) return { part: stageTab(current), say: t('ux_review'), attention: true };
		if (!present.length && missing >= minimumFor(next))
			return {
				part: 'entries',
				target: 'check',
				short: t('shell_checkin') + ' · ' + count,
				say: t('next_check_in', { value1: entered.length })
			};
		const needed = minimumFor(next) - eligible;
		// Only recommend checking people in when the eligible roster can actually fill the draw.
		const add = needed > missing;
		const stage = next.kind === 'pools' ? t('pools_d46fbd') : t('direct_elimination_0df0c0');
		const action = add
			? t(team ? 'draw_add_teams' : 'draw_add_fencers', { count: needed - missing })
			: t(team ? 'draw_check_teams' : 'draw_check_fencers', { count: needed });
		return {
			part: 'entries',
			target: add ? 'add' : 'check',
			attention: true,
			say: stage + ' · ' + action
		};
	}
	if (!current && missing)
		return {
			part: 'entries',
			target: 'check',
			say: t('shell_checkin') + ' · ' + count,
			attention: true
		};
	return {
		part: stageTab(next),
		target: 'draw',
		short:
			next.kind === 'de'
				? t('make_the_tableau_2fea26')
				: current
					? t('draw_value1_831f85', { value1: t('pools_d46fbd') })
					: undefined,
		say:
			next.kind === 'de'
				? t('next_tableau')
				: current
					? t('next_round')
					: t('next_draw', { value1: eligible })
	};
}

/** Distinguish a request to resume work from a plain tab or a specific timetable slot. */
export function resumesWork(task: Readiness) {
	return (
		task.target === 'score' ||
		task.target === 'barrage' ||
		task.target === 'redraw' ||
		task.target === 'late'
	);
}
export function taskHash(task: Readiness) {
	return '#' + task.part + (resumesWork(task) ? '/next' : '');
}

export function focusTask(task: Readiness, pool?: number) {
	const section = document.querySelector(
		'main section:not(.away)[aria-labelledby="' + task.part + '"]'
	);
	// A named pool button must stay in that pool. Resuming an event searches all pools.
	const scope = pool
		? (section?.querySelector('[id^="pool-card-"][id$="-' + pool + '"]') ?? section)
		: section;
	const selector =
		task.target === 'redraw'
			? '[data-redraw]'
			: task.target === 'late'
				? '[data-late]'
				: task.target === 'draw'
					? '[data-draw]'
					: task.target === 'add'
						? '[data-add]'
						: '[data-check]';
	const field =
		(task.target === 'score' || task.target === 'barrage') && scope
			? nextScore(scope)
			: Array.from(section?.querySelectorAll<HTMLElement>(selector) ?? []).find(
					(el) => el.getClientRects().length
				);
	const destination =
		field ??
		(task.target === 'score'
			? (section?.querySelector<HTMLElement>('[data-queue-search]:not(:placeholder-shown)') ??
				section?.querySelector<HTMLElement>('[data-resting]') ??
				section?.querySelector<HTMLElement>('[data-queue-search]'))
			: null);
	if (task.target === 'score') focusScore(destination);
	else destination?.focus({ preventScroll: true });
	(destination ?? section)?.scrollIntoView({ block: 'center', inline: 'center' });
}
