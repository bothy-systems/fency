// Shared naming for stage tabs and bout locations (`at` on recorded cards), matching the
// referee phone view so cards recorded on either screen appear against the same bout.
import { kindOf, readAs, type State } from '@fency/rules/kept';
import type { useI18n } from '../i18n/index.ts';
import {
	arrange,
	formatWrite,
	type DrawBasis,
	written,
	deriveFromStage,
	exemptCount,
	parseEntries,
	put,
	stageSeeds,
	tableauBouts,
	tableScore,
	type DeStage,
	type Details,
	type DrawnPools,
	type DrawnTableau,
	type CompetitionSource,
	type CompetitionStage,
	type Fencer,
	type PoolStage,
	type Round,
	type SeedingConfig,
	type SourceSlice,
	type Where
} from '@fency/rules/competition';
import { assignBranch, type WorkingReferee } from '@fency/rules/pods';
import type { SparringBout } from '@fency/rules/sparring';
import { at as elementAt, sure } from '@fency/rules/sure';
import type { Place } from './give.ts';

type I18n = Pick<ReturnType<typeof useI18n>, 't' | 'label'>;

/** The tab id for a round of pools: 'pools' for round 1, 'pools-2' for round 2, and so on. */
export const poolTab = (round: number) => (round === 1 ? 'pools' : `pools-${round}`);

/** The tab id for a direct elimination stage: 'elimination', 'elimination-2', and so on. */
export const deTab = (round: number) => (round === 1 ? 'elimination' : `elimination-${round}`);

/** The tab id for any playable stage. */
export const stageTab = (stage: Pick<CompetitionStage, 'kind' | 'ordinal'>) =>
	stage.kind === 'pools' ? poolTab(stage.ordinal) : deTab(stage.ordinal);

/** A pool's name as cards record it: "Pool 1", or "Round 2, pool 1" in multi-round events. */
export const poolName = ({ t }: Pick<I18n, 't'>, round: number, total: number, number: number) =>
	`${total > 1 ? t('round_value1_pool_155861', { value1: round }) : t('pool_f13024')} ${number}`;

/** A pool bout's location as cards record it ("Pool 1, bout 3"). */
export const poolBoutAt = (
	i18n: Pick<I18n, 't'>,
	round: number,
	total: number,
	poolNumber: number,
	boutNumber: number
) =>
	i18n.t('value1_bout_value2_860ae7', {
		value1: poolName(i18n, round, total, poolNumber),
		value2: boutNumber
	});

/** A direct elimination bout's location as cards record it ("Semi-finals, bout 1", "Final"). */
export const deBoutAt = (
	{ t, label: say }: I18n,
	bout: { name: string; key: string; number: number },
	ordinal = 1,
	totalDe = 1
) => {
	const single =
		bout.name === 'Final' ||
		bout.key === '3/1' ||
		(bout.key.startsWith('p/') && bout.key.split('/')[2] === '2');
	const base = `${say(bout.name)}${single ? '' : t('bout_value1_49b6c0', { value1: bout.number })}`;
	return totalDe > 1 ? `DE ${ordinal}, ${base}` : base;
};

export type BoutChoice = {
	boutId?: string;
	poolPCards?: boolean;
	at: string;
	label: string;
	fencers: [string, string];
};

/** Every active pool, DE, or sparring bout in the event, for attaching a card on the Cards tab. */
export function boutChoices(
	i18n: I18n,
	eventStages: CompetitionStage[],
	sparring: SparringBout[] = []
): BoutChoice[] {
	if (sparring.length) {
		return sparring.map((bout, index) => {
			const at = `${bout.round} #${sparring.length - index}`;
			return {
				at,
				label: `${at} · ${bout.a.name} v ${bout.b.name}`,
				fencers: [bout.a.id, bout.b.id]
			};
		});
	}
	const totalPools = eventStages.filter((stage) => stage.kind === 'pools').length;
	const totalDe = eventStages.filter((stage) => stage.kind === 'de').length;
	return eventStages.flatMap((stage): BoutChoice[] => {
		if (stage.kind === 'pools') {
			const drawn = stage.drawn;
			if (!drawn) return [];
			return drawn.pools.flatMap((pool, poolIndex) =>
				pool.bouts.flatMap((bout, boutIndex) => {
					if (bout.annulled) return [];
					const at = poolBoutAt(i18n, stage.ordinal, totalPools, poolIndex + 1, boutIndex + 1);
					return [
						{
							at,
							boutId: bout.key,
							poolPCards: bout.poolPCards,
							label: `${at} · ${bout.right.name} v ${bout.left.name}`,
							fencers: [bout.right.id, bout.left.id] as [string, string]
						}
					];
				})
			);
		}
		const table = stage.table;
		if (!table) return [];
		return tableauBouts(table).flatMap((bout) => {
			if (bout.bye || !bout.top || !bout.bottom) return [];
			const at = deBoutAt(i18n, bout, stage.ordinal, totalDe);
			return [
				{
					at,
					boutId: JSON.stringify([table.id, bout.key, bout.top.fencer.id, bout.bottom.fencer.id]),
					poolPCards: true,
					label: `${at} · ${bout.top.fencer.name} v ${bout.bottom.fencer.name}`,
					fencers: [bout.top.fencer.id, bout.bottom.fencer.id] as [string, string]
				}
			];
		});
	});
}

/** Derived sets and places across all stages of an event. */
export function stageSummary(eventStages: CompetitionStage[]) {
	const drawnIn = new Set(
		eventStages.flatMap((stage) =>
			stage.kind === 'pools'
				? (stage.drawn?.pools ?? []).flatMap((pool) => pool.fencers.map((one) => one.id))
				: (stage.table?.seeds ?? []).map((seeded) => seeded.fencer.id)
		)
	);
	const excluded = new Set(
		eventStages.flatMap((stage) =>
			stage.kind === 'pools'
				? (stage.drawn?.pools ?? []).flatMap((pool) =>
						pool.fencers.filter((one) => one.out === 'excluded').map((one) => one.id)
					)
				: (stage.table?.unplaced ?? [])
						.filter((row) => row.note === 'Excluded')
						.map((row) => row.fencer.id)
		)
	);
	const places = eventStages.flatMap((stage): Place[] =>
		stage.kind === 'pools'
			? (stage.drawn?.pools ?? []).flatMap((pool) => (pool.second ? [pool, pool.second] : [pool]))
			: stage.table
				? tableauBouts(stage.table)
				: []
	);
	const later = eventStages
		.slice(1)
		.find((stage) => (stage.kind === 'pools' ? !!stage.drawn : !!stage.table));
	const anyDrawn = eventStages.some((stage) =>
		stage.kind === 'pools' ? !!stage.drawn : !!stage.table
	);
	return {
		drawnIn,
		excluded,
		places,
		laterDrawn: later ? later.kind : null,
		anyDrawn
	};
}

const WHAT: [RegExp, Parameters<I18n['t']>[0]][] = [
	[/\/classification\//, 'review_classification'],
	[/\/fencer\//, 'undo_fencer'],
	[/\/present\//, 'undo_check_in'],
	[/\/pools/, 'undo_draw'],
	[/\/bout\//, 'undo_pool_score'],
	[/\/sparring\//, 'undo_sparring_bout'],
	[/\/out\//, 'undo_withdrawal'],
	[/\/move\//, 'undo_move'],
	[/\/tableau(\/\d+)?$/, 'undo_tableau'],
	[/\/where\//, 'undo_piste_or_referee_change'],
	[/\/dispatch\//, 'undo_autopilot'],
	[/\/de\//, 'undo_tableau_score'],
	[/\/(targets|format|rounds)$/, 'undo_setting']
];

/** Keep the score in the same order as the names on the sheet, even for mirrored log keys. */
export function scoreSubject(
	i18n: I18n,
	key: string,
	stages: CompetitionStage[],
	sparring: SparringBout[]
) {
	const friendly = sparring.find((b) => b.key === key);
	if (friendly)
		return {
			label: friendly.a.name + ' v ' + friendly.b.name,
			hits: friendly.hits,
			winner: friendly.winner === 0 ? friendly.a.name : friendly.b.name
		};
	for (const stage of stages) {
		if (stage.kind === 'pools' && stage.drawn) {
			for (const [index, pool] of stage.drawn.pools.entries()) {
				const bout = pool.bouts.find((b) => b.key === key);
				if (!bout) continue;
				const at = poolName(
					i18n,
					stage.ordinal,
					stages.filter((s) => s.kind === 'pools').length,
					index + 1
				);
				return {
					label: at + ' · ' + bout.right.name + ' v ' + bout.left.name,
					hits: bout.result?.hits,
					winner: bout.result && bout[bout.result.winner].name
				};
			}
		}
		if (stage.kind === 'de' && stage.table) {
			const table = stage.table;
			const bout = tableauBouts(table).find((b) => key.endsWith('/de/' + table.id + '/' + b.key));
			if (!bout?.top || !bout.bottom) continue;
			const at = deBoutAt(i18n, bout, stage.ordinal, stages.filter((s) => s.kind === 'de').length);
			return {
				label: at + ' · ' + bout.top.fencer.name + ' v ' + bout.bottom.fencer.name,
				hits: bout.hits,
				winner: bout.winner && bout[bout.winner]?.fencer.name
			};
		}
	}
}

/** A move or withdrawal can hide a saved score from the current pool sheets. */
export function savedPoolScores(log: State, event: string, draw: string) {
	const prefix = `event/${event}/bout/${draw}/`;
	let count = 0;
	for (const [key, entries] of log) {
		if (key.startsWith(prefix) && readAs(key, entries[0]?.value)) count++;
	}
	return count;
}

/** A short visible subject, plus the full operation for assistive text and review. */
export function undoLabel(
	i18n: I18n,
	last: [string, unknown][] | undefined,
	people: Fencer[],
	stages: CompetitionStage[],
	sparring: SparringBout[],
	cards: { id: string; name: string }[] = [],
	applied?: State
) {
	const first = last?.[0];
	if (!first || !last) return null;
	const { t } = i18n;
	const key = first[0];
	const parsed = kindOf(key);
	const kind = parsed?.kind;
	const saved = readAs(key, first[1]);
	const prior = saved && typeof saved === 'object' ? saved : null;
	const person = (id: string) => people.find((p) => p.id === id)?.name ?? '';
	// Undo describes the action being reversed. Redo describes the action to reapply.
	if (
		last.length === 1 &&
		(kind === 'pools' || kind === 'tableau') &&
		(applied ? applied.get(key)?.[0]?.value : first[1]) === null
	) {
		let label = t(kind === 'pools' ? 'throw_this_draw_a31050' : 'throw_this_tableau_e66e86');
		// Undoing a discard can recover a different draw from undoing a subsequent redraw.
		if (applied && parsed?.kind === 'pools' && prior && 'sizes' in prior) {
			const count = savedPoolScores(applied, parsed.event, prior.id ?? '');
			label += ' · ' + t('pool_recovery_scores', { count });
		}
		return { short: label, detail: label };
	}
	const action = t(WHAT.find(([pattern]) => pattern.test(key))?.[1] ?? 'undo_change', {
		count: last.length
	});
	let subject = '';
	if (last.length === 1) {
		if (kind === 'bout' || kind === 'de' || kind === 'sparring') {
			subject = scoreSubject(i18n, key, stages, sparring)?.label ?? '';
			if (
				!subject &&
				prior &&
				'a' in prior &&
				'b' in prior &&
				typeof prior.a === 'string' &&
				typeof prior.b === 'string'
			)
				subject = [person(prior.a), person(prior.b)].filter(Boolean).join(' v ');
		} else if (kind === 'format' || kind === 'rounds') subject = t('event_format_label');
		else if (kind === 'targets') subject = t('team_col_target');
		else if (kind === 'seeding') subject = t('sort_by_seeding');
		else if (kind === 'rankings') subject = t('rankings_title');
		else if (kind === 'incident') subject = t('incident_title');
		else if (kind === 'card') {
			const name =
				cards.find((card) => card.id === key.split('/').at(-1))?.name ??
				(prior && 'person' in prior && typeof prior.person === 'string'
					? prior.person
					: prior && 'fencer' in prior && typeof prior.fencer === 'string'
						? person(prior.fencer)
						: '');
			subject = [t('card_be3702'), name].filter(Boolean).join(' · ');
		} else if (kind === 'where') {
			for (const stage of stages) {
				if (stage.kind === 'pools') {
					const index =
						stage.drawn?.pools.findIndex((p) => key.endsWith('/where/' + p.place)) ?? -1;
					const pool = stage.drawn?.pools[index];
					if (!pool) continue;
					const name = poolName(
						i18n,
						stage.ordinal,
						stages.filter((s) => s.kind === 'pools').length,
						index + 1
					);
					const { time, piste, referee } = pool.where;
					const fields = [
						(time ?? '') !== (prior && 'time' in prior ? (prior.time ?? '') : '') &&
							t('time_33b934'),
						piste !== (prior && 'piste' in prior ? (prior.piste ?? '') : '') && t('piste_15e643'),
						referee !== (prior && 'referee' in prior ? (prior.referee ?? '') : '') &&
							t('referee_24d350')
					].filter(Boolean);
					if (fields.length) {
						const short = [name, ...fields].join(' · ');
						return { short, detail: action + ' · ' + short };
					}
					subject = name;
				}
			}
		} else {
			subject = person(key.split('/').at(-1) ?? '');
			if (!subject && kind === 'fencer' && prior && 'family' in prior && 'given' in prior)
				subject = written(prior);
		}
	}
	const detail = subject ? action + ' · ' + subject : action;
	const showAction =
		kind === 'present' ||
		kind === 'move' ||
		kind === 'out' ||
		kind === 'where' ||
		kind === 'fencer';
	return { detail, short: showAction ? detail : subject || action };
}

/** Log entries to populate a newly created derived event from a parent stage. */
export function derivedWrites(
	parentEvent: string,
	stage: CompetitionStage,
	childId: string,
	slice: SourceSlice,
	selected: string[]
): [string, unknown][] {
	const built = deriveFromStage(stage, slice, selected);
	if (!built || built.fencers.length < 2) return [];
	return [
		...built.fencers.flatMap(({ id, details }): [string, unknown][] => [
			put('fencer', childId, id, details),
			put('present', childId, id, true)
		]),
		formatWrite(childId, [{ kind: 'de', hits: 15, third: false }]),
		put('source', childId, {
			event: parentEvent,
			stage: stage.stage,
			draw: built.draw,
			slice,
			order: built.order
		})
	];
}

/** Log entries to refresh a derived event's entries and seeding from its parent stage. */
export function refreshWrites(
	event: string,
	entered: Fencer[],
	source: CompetitionSource,
	currentDraw: string,
	currentOrder: string[],
	currentFencers: { id: string; details: Details }[]
): [string, unknown][] {
	const keep = new Set(currentOrder);
	const oldSource = new Set(source.order);
	const removals: [string, unknown][] = entered
		.filter((fencer) => oldSource.has(fencer.id) && !keep.has(fencer.id))
		.flatMap((fencer): [string, unknown][] => [
			put('fencer', event, fencer.id, null),
			put('present', event, fencer.id, null)
		]);
	const additions: [string, unknown][] = currentFencers.flatMap(
		({ id, details }): [string, unknown][] => [
			put('fencer', event, id, details),
			put('present', event, id, true)
		]
	);
	return [
		...removals,
		...additions,
		put('source', event, { ...source, draw: currentDraw, order: currentOrder })
	];
}

/** Log writes to exclude a fencer from their active ready DE bout or latest drawn pool. */
export function excludeWrites(
	event: string,
	eventStages: CompetitionStage[],
	fencer: string
): [string, unknown][] {
	for (const stage of eventStages.toReversed()) {
		if (stage.kind !== 'de' || !stage.table) continue;
		const bout = stage.table.ready.find((one) =>
			[one.top, one.bottom].some((side) => side?.fencer.id === fencer)
		);
		if (bout && bout.top && bout.bottom)
			return [
				tableScore(
					event,
					stage.table.id,
					bout.key,
					[bout.top.fencer.id, bout.bottom.fencer.id],
					null,
					bout.top.fencer.id === fencer ? 'bottom' : 'top',
					'excluded'
				)
			];
	}
	// Never invalidate a completed pool because a later opponent is not yet known.
	if (
		eventStages.some(
			(stage) => stage.kind === 'de' && stage.table?.seeds.some((row) => row.fencer.id === fencer)
		)
	)
		return [];
	const latestPool = eventStages.findLast((stage) => stage.kind === 'pools' && !!stage.drawn);
	return latestPool?.kind === 'pools' && latestPool.drawn
		? [put('out', event, latestPool.drawn.draw, fencer, 'excluded')]
		: [];
}

/** Visible navigation tabs for an event, in order. */
export function eventParts(
	t: I18n['t'],
	eventStages: CompetitionStage[],
	hasPresent: boolean,
	hasResults: boolean,
	isTeam = false,
	isSparring = false
): [string, string][] {
	if (isSparring) {
		return (
			[
				['entries', t('fencers_7be305'), true],
				['sparring', t('sparring_bouts_tab'), true],
				['cards', t('cards_a52fcb'), hasPresent],
				['results', t('results_219c4a'), hasResults]
			] as [string, string, boolean][]
		)
			.filter(([, , there]) => there)
			.map(([name, label]) => [name, label]);
	}
	const totalPools = eventStages.filter((stage) => stage.kind === 'pools').length;
	const totalDe = eventStages.filter((stage) => stage.kind === 'de').length;
	return (
		[
			['entries', isTeam ? t('team_entries_heading') : t('fencers_7be305'), true],
			['format', t('format_2f3436'), true],
			...eventStages.map((stage): [string, string, boolean] =>
				stage.kind === 'pools'
					? [
							poolTab(stage.ordinal),
							totalPools > 1
								? t('round_value1_e7071d', { value1: stage.ordinal })
								: t('pools_d46fbd'),
							true
						]
					: [
							deTab(stage.ordinal),
							totalDe > 1
								? t('de_round_name', { value1: stage.ordinal })
								: t('direct_elimination_0df0c0'),
							stage.stage === 1 || !!stage.before || !!stage.table
						]
			),
			['cards', t('cards_a52fcb'), hasPresent],
			['results', t('results_219c4a'), hasResults]
		] as [string, string, boolean][]
	)
		.filter(([, , there]) => there)
		.map(([name, label]) => [name, label]);
}

/** Validates a manual pool move or swap and returns either an error message or log writes. */
export function moveWrites(
	t: I18n['t'],
	event: string,
	inRound: DrawnPools,
	fencer: string,
	other: string,
	targetPool: number,
	reason: string
): { refused: string; writes: [string, unknown][] } {
	const within = (who: string) =>
		inRound.pools.findIndex((found) => found.fencers.some((one) => one.id === who));
	const from = within(fencer);
	const pool = other ? within(other) : targetPool;
	const refused =
		from === pool
			? t('theyre_in_that_e0c180')
			: other
				? ''
				: elementAt(inRound.pools, from).fencers.length <= 3
					? t('pool_value1_would_43a35b', { value1: from + 1 })
					: elementAt(inRound.pools, pool).fencers.length >= 12
						? t('pool_value1_is_a4f38c', { value1: pool + 1 })
						: '';
	if (refused) return { refused, writes: [] };
	return {
		refused: '',
		writes: [
			put('move', event, inRound.draw, fencer, { pool, reason }),
			...(other ? [put('move', event, inRound.draw, other, { pool: from, reason })] : [])
		]
	};
}

/** Top-ranked entered fencers exempt from stage 1, kept regardless of Wave 1 check-in. */
export function exemptFrom(
	list: Round[],
	eventStages: CompetitionStage[],
	entered: Fencer[]
): string[] {
	const count = exemptCount(list);
	if (!count || eventStages.length < 2) return [];
	return entered
		.filter((fencer) => fencer.rank !== null)
		.toSorted((a, b) => sure(a.rank) - sure(b.rank) || a.id.localeCompare(b.id))
		.slice(0, count)
		.map((fencer) => fencer.id);
}

/** Log writes that copy a DE bout's piste and referee onto every unfinished bout in its branch. */
export const branchWrites = (
	event: string,
	table: DrawnTableau,
	bout: { key: string; where: Where },
	resolve: (where: Where) => Where,
	roster: WorkingReferee[] = []
): [string, unknown][] =>
	assignBranch(table, bout.key, resolve(bout.where), roster).map((w) =>
		put('where', event, w.place, w.where)
	);

/** Auto-assign stop-round options available for a drawn tableau. */
export function deStopChoices(t: I18n['t'], table: DrawnTableau) {
	const sizes = new Set(table.tables.map((r) => r.size));
	return [
		...(sizes.has(32) ? [{ value: 32, label: t('de_autopilot_through_32') }] : []),
		...(sizes.has(16) ? [{ value: 16, label: t('de_autopilot_through_16') }] : []),
		...(sizes.has(8) ? [{ value: 8, label: t('de_autopilot_through_8') }] : []),
		...(sizes.has(4) ? [{ value: 4, label: t('de_autopilot_through_4') }] : []),
		{ value: 2, label: t('de_autopilot_through_all') }
	];
}

/** Human count for a tableau partition: "2 halves", "4 quarters", or "N sections". */
export const deSectionCount = (t: I18n['t'], count: number) =>
	count === 2
		? t('de_pods_count_halves')
		: count === 4
			? t('de_pods_count_quarters')
			: t('de_pods_count', { value1: count });

/** Human name for one section of a tableau partition: "Half 1", "Quarter 1", or "Section 1". */
export const deSectionLabel = (t: I18n['t'], total: number, index: number) =>
	total === 2
		? t('de_pod_label_half', { value1: index })
		: total === 4
			? t('de_pod_label_quarter', { value1: index })
			: t('de_pod_label', { value1: index });

/** Builds the `pools` log write for drawing a pool round. */
export function poolDrawWrites(opts: {
	pistes: string[];
	event: string;
	stage: PoolStage;
	drawId: string;
	entered: Fencer[];
	present: Fencer[];
	exemptNow: string[];
	sourceOrder: string[];
	seeding?: SeedingConfig;
	split: (count: number, round: number) => { sizes: number[] | undefined };
	basis: DrawBasis;
	wheelchair: boolean;
	shuffle?: boolean;
}): [string, unknown][] | null {
	const { order, exempt } = stageSeeds(
		opts.stage,
		opts.present,
		opts.exemptNow,
		Math.random,
		opts.sourceOrder,
		opts.seeding
	);
	const { sizes } = opts.split(order.length, opts.stage.ordinal);
	if (!sizes) return null;
	const byId = new Map(opts.entered.map((fencer) => [fencer.id, fencer]));
	const arranged = arrange(
		order.flatMap((one, index) =>
			byId.has(one) ? [{ ...sure(byId.get(one)), seed: index + 1 }] : []
		),
		sizes,
		!!opts.stage.before,
		opts.basis.byNation,
		!!opts.stage.spec.banded,
		opts.stage.before?.priorPools
	);
	// Draw o.68.3 sheet positions within each assigned pool, separately from o.68.1
	// seeding. Persist the lot so every desk applies the same o.70 adjustments.
	const made = opts.shuffle
		? {
				...arranged,
				pools: arranged.pools.map((pool) => {
					const copy = pool.slice();
					for (let i = copy.length - 1; i > 0; i--) {
						const j = Math.floor(Math.random() * (i + 1));
						const tmp = elementAt(copy, i);
						copy[i] = elementAt(copy, j);
						copy[j] = tmp;
					}
					return copy;
				})
			}
		: arranged;
	const draw = put('pools', opts.event, opts.stage.ordinal, {
		id: opts.drawId,
		basis: opts.basis,
		sizes,
		order,
		after: opts.stage.before?.draw,
		made,
		exempt,
		...(opts.wheelchair && { wheelchair: true })
	});
	const places = sizes.map((_, i) => `pool/${opts.drawId}/${i + 1}`);
	if (opts.wheelchair)
		places.push(
			...sizes.flatMap((size, i) => (size >= 4 ? [`pool/${opts.drawId}/${i + 1}/2`] : []))
		);
	return [
		draw,
		...places.flatMap((place, i) => {
			const piste = opts.pistes[i];
			return piste ? [put('where', opts.event, place, { piste })] : [];
		})
	];
}

/** Builds the `tableau` log write for drawing a DE stage. */
export function tableauMakeWrite(opts: {
	event: string;
	stage: DeStage;
	basis: DrawBasis;
	tableId: string;
	present: Fencer[];
	exemptNow: string[];
	sourceOrder: string[];
	seeding?: SeedingConfig;
}): [string, unknown] {
	const {
		order: seeds,
		joining,
		exempt,
		bypassed
	} = stageSeeds(
		opts.stage,
		opts.present,
		opts.exemptNow,
		Math.random,
		opts.sourceOrder,
		opts.seeding
	);
	const savedExempt = opts.stage.spec.exempt ? joining : exempt;
	return put('tableau', opts.event, opts.stage.ordinal, {
		id: opts.tableId,
		basis: opts.basis,
		pools: opts.stage.before?.draw ?? '',
		seeds,
		third: opts.stage.spec.third,
		...(opts.stage.spec.placement && { placement: opts.stage.spec.placement }),
		...(opts.stage.spec.repechage && { repechage: opts.stage.spec.repechage }),
		...(opts.stage.spec.to && { to: opts.stage.spec.to }),
		...(bypassed.length && { bypass: bypassed }),
		...(opts.stage.spec.fieBands && { fieBands: true }),
		exempt: savedExempt
	});
}

/** Parses one fencer's Details from the Entries.svelte form. */
export function readEntryForm(
	form: HTMLFormElement,
	fields: readonly (readonly [string, ...unknown[]])[],
	changing?: Fencer
): Details | null {
	const fieldNames = fields.map(([name]) => name);
	const values = fieldNames.map((field) => {
		const el = form.elements.namedItem(field);
		return el instanceof HTMLInputElement || el instanceof HTMLSelectElement ? el.value : '';
	});
	const [fencer] = parseEntries([fieldNames.join('\t'), values.join('\t')].join('\n'));
	if (!fencer) return null;
	const genderEl = form.elements.namedItem('gender');
	const selectedGender = genderEl instanceof HTMLSelectElement ? genderEl.value : '';
	if (selectedGender === 'men' || selectedGender === 'women') fencer.gender = selectedGender;
	else if (changing?.gender && !(genderEl instanceof HTMLSelectElement))
		fencer.gender = changing.gender;
	const withheld = form.elements.namedItem('withheld');
	if (withheld instanceof HTMLInputElement && withheld.checked) fencer.hidden = true;
	return fencer;
}
