import type { ChangeLine } from '@fency/design/ui';
import { stages, tableauBouts, type CompetitionStage } from '@fency/rules/competition';
import { kindOf, type State } from '@fency/rules/kept';
import { sparringBouts, sparringStandings } from '@fency/rules/sparring';
import type { Provided } from '../organizer.ts';
import { scoreSubject, deBoutAt } from './bouts.ts';

type I18n = Provided['i18n'];

function rankingChanges(
	pending: string,
	before: { place: number; fencer: { id: string; name: string } }[],
	after: typeof before
) {
	const old = new Map(before.map((row) => [row.fencer.id, row]));
	const next = new Map(after.map((row) => [row.fencer.id, row]));
	const changes = [];
	for (const id of new Set([...next.keys(), ...old.keys()])) {
		const a = old.get(id);
		const b = next.get(id);
		if (a?.place !== b?.place)
			changes.push({
				label: b?.fencer.name ?? a?.fencer.name ?? '',
				before: String(a?.place ?? pending),
				after: String(b?.place ?? pending)
			});
	}
	return changes;
}
function compact(items: string[]) {
	return items.slice(0, 3).join(' · ') + (items.length > 3 ? ' · +' + (items.length - 3) : '');
}

function consequences(
	i18n: I18n,
	before: CompetitionStage[],
	after: CompetitionStage[],
	key: string
) {
	const { t } = i18n;
	const lines: ChangeLine[] = [];
	const totalDe = before.filter((s) => s.kind === 'de').length;
	for (const [index, stage] of before.entries()) {
		const next = after[index];
		const old = stage.kind === 'pools' ? stage.drawn : stage.table;
		const projected = next?.kind === 'pools' ? next.drawn : next?.table;
		const name =
			stage.kind === 'pools'
				? t('round_value1_e7071d', { value1: stage.ordinal })
				: t('de_round_name', { value1: stage.ordinal });
		if (old && !old.stale && projected?.stale) lines.push(t('review_redraw', { value1: name }));
		if (stage.kind === 'pools') {
			const a = stage.drawn;
			const b = next?.kind === 'pools' ? next.drawn : null;
			const changes = rankingChanges(
				t('review_pending'),
				a?.fenced ? a.ranking : [],
				b?.fenced ? b.ranking : []
			);
			if (changes.length)
				lines.push({ heading: t('ranking_after_value1_ff5216', { value1: name }), rows: changes });
		} else if (stage.table) {
			const table = stage.table;
			const updated = next?.kind === 'de' ? next.table : null;
			const changes = rankingChanges(t('review_pending'), table.places, updated?.places ?? []);
			if (changes.length) lines.push({ heading: t('rankings_title'), rows: changes });
			const remaining = new Map(updated ? tableauBouts(updated).map((b) => [b.key, b]) : []);
			const lost: string[] = [];
			for (const bout of tableauBouts(table)) {
				if (bout.bye || key.endsWith('/de/' + table.id + '/' + bout.key)) continue;
				const future = remaining.get(bout.key);
				const at = deBoutAt(i18n, bout, stage.ordinal, totalDe);
				if (bout.winner && !future?.winner) lost.push(at);
				else if (!bout.winner && future) {
					for (const side of ['top', 'bottom'] as const) {
						const a = bout[side]?.fencer;
						const b = future[side]?.fencer;
						if (a?.id !== b?.id)
							lines.push(at + ' · ' + (a?.name ?? '–') + ' → ' + (b?.name ?? '–'));
					}
				}
			}
			if (lost.length) lines.push(t('review_cleared', { value1: compact(lost) }));
		}
	}
	return lines;
}

/** Run the normal rules against a private projection only when a correction is requested. */
export function changePreview(
	i18n: I18n,
	log: State,
	event: string,
	sets: [string, unknown][],
	published: boolean,
	sparring: boolean
) {
	const key = sets[0]?.[0];
	if (!key) return [];
	const kind = kindOf(key)?.kind;
	if (kind === 'present' || kind === 'where' || kind === 'dispatch') return [];
	const proposed = new Map(log);
	for (const [name, value] of sets)
		proposed.set(name, [{ key: name, value, id: 'preview', at: '', replaces: [] }]);
	const before = sparring ? [] : stages(log, event);
	const after = sparring ? [] : stages(proposed, event);
	const { t } = i18n;
	const lines = consequences(i18n, before, after, key);
	if (sparring) {
		const changes = rankingChanges(
			t('review_pending'),
			sparringStandings(log, event).places,
			sparringStandings(proposed, event).places
		);
		if (changes.length) lines.push({ heading: t('rankings_title'), rows: changes });
	}
	const scoring = kind === 'bout' || kind === 'de' || kind === 'sparring';
	if (published && (scoring || lines.length)) lines.push(t('review_published'));
	if (lines.length && scoring) {
		const a = scoreSubject(i18n, key, before, sparring ? sparringBouts(log, event) : []);
		const b = scoreSubject(i18n, key, after, sparring ? sparringBouts(proposed, event) : []);
		const pending = t('review_pending');
		if (a || b) {
			const rows = [
				{
					label: t('the_result_366f22'),
					before: a?.hits?.join('–') ?? (a?.winner ? t('no_bout_a79777') : pending),
					after: b?.hits?.join('–') ?? (b?.winner ? t('no_bout_a79777') : pending)
				}
			];
			if (a?.winner !== b?.winner)
				rows.push({
					label: t('winner_105dc7'),
					before: a?.winner ?? pending,
					after: b?.winner ?? pending
				});
			lines.unshift({ heading: '', rows });
		}
	}
	return lines;
}
