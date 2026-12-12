import {
	conflicts,
	fencers,
	plan,
	stageSeeds,
	stages,
	standings,
	type EventStage
} from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import { sparringBouts } from '@fency/rules/sparring';
import type { useI18n } from '../i18n/index.ts';
import { exemptFrom, stageTab } from './bouts.ts';

type Translate = ReturnType<typeof useI18n>['t'];

export function minimumFor(stage: EventStage) {
	return stage.kind === 'pools' ? 3 : 2;
}
export function canStart(stage: EventStage, eligible: number) {
	return (stage.stage === 1 || !!stage.before?.complete) && eligible >= minimumFor(stage);
}

export type Readiness = {
	part: string;
	say: string;
	attention?: boolean;
	progress?: { fenced: number; bouts: number };
	target?: 'score' | 'draw' | 'check' | 'barrage';
	pool?: number;
};
/** Project the same task on the overview and event screen using actual stage eligibility. */
export function readiness(
	log: State,
	id: string,
	sparring: boolean,
	t: Translate,
	projected?: EventStage[]
): Readiness {
	const clashes = conflicts(log, id).length;
	if (clashes)
		return {
			part: 'settle',
			attention: true,
			say: t('value1_to_settle_99b84c', { value1: clashes })
		};
	const entered = fencers(log, id);
	const present = entered.filter((f) => f.present);
	const count = t('value1_here_of_915109', { value1: present.length, value2: entered.length });
	if (sparring) {
		if (entered.length < 2) return { part: 'entries', say: t('next_sparring_enter') };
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
	if (!entered.length) return { part: 'entries', say: t('next_enter') };
	const list = projected ?? stages(log, id);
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
		const final =
			table.remaining === 1 &&
			ready &&
			[...table.tables, ...table.final].some(
				(round) => round.size === 2 && round.bouts.includes(ready)
			);
		return {
			part: stageTab(current),
			say: final ? t('final_f4ed8f') : t('shell_remaining') + ' · ' + table.remaining,
			target: ready ? 'score' : undefined,
			attention: table.remaining === 1
		};
	}
	if (standings(log, id)?.final) return { part: 'results', say: t('next_over') };
	const next = list[last + 1];
	if (!next)
		return current
			? { part: stageTab(current), say: count }
			: { part: 'format', say: t('format_2f3436') };
	const exempt = exemptFrom(plan(log, id), list, entered);
	const eligible = stageSeeds(next, present, exempt, () => 0).order.length;
	if (!canStart(next, eligible)) {
		if (current) return { part: stageTab(current), say: t('ux_review'), attention: true };
		return {
			part: 'entries',
			target: 'check',
			attention: present.length > 0,
			say: present.length
				? t('ux_need', { value1: minimumFor(next) - eligible })
				: t('next_check_in', { value1: entered.length })
		};
	}
	const missing = entered.filter((f) => !f.present && !exempt.includes(f.id)).length;
	if (!current && missing)
		return {
			part: 'entries',
			target: 'check',
			say: t('ux_missing', { value1: missing }),
			attention: true
		};
	return {
		part: stageTab(next),
		target: 'draw',
		say:
			next.kind === 'de'
				? t('next_tableau')
				: current
					? t('next_round')
					: t('next_draw', { value1: eligible })
	};
}

export function focusTask(task: Readiness) {
	const section = document.querySelector(
		'main section:not(.away)[aria-labelledby="' + task.part + '"]'
	);
	const selector =
		task.target === 'score'
			? '[data-missing] input:not(:disabled), .bout.ready:not(.review) form input:not(:disabled)'
			: task.target === 'draw'
				? '[data-draw]'
				: task.target === 'barrage'
					? '.barrage input, .barrage button'
					: '[data-check]';
	const field = Array.from(section?.querySelectorAll<HTMLElement>(selector) ?? []).find(
		(el) => el.getClientRects().length
	);
	const destination =
		field ??
		(task.target === 'score'
			? (section?.querySelector<HTMLElement>('[data-queue-search]:not(:placeholder-shown)') ??
				section?.querySelector<HTMLElement>('[data-resting]') ??
				section?.querySelector<HTMLElement>('[data-queue-search]'))
			: null);
	destination?.focus({ preventScroll: true });
	(destination ?? section)?.scrollIntoView({ block: 'center', inline: 'center' });
}
