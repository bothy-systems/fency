// Pure helper that builds a referee's ordered pool and DE bout lists from the competition log.
import { initialPair, pBlackSide, poolPBlackSide } from '../p-black.ts';
import type { useI18n } from '../i18n/index.ts';
import {
	cards,
	initialSeeds,
	keys,
	mirrored,
	score,
	stages,
	tableauBouts,
	tableScore,
	type Fencer,
	type Where
} from '@fency/rules/competition';
import {
	isTeamCompetition,
	type CompetitionFormat,
	type Gender,
	type Weapon
} from '@fency/rules/events';
import type { State } from '@fency/rules/kept';
import { sure } from '@fency/rules/sure';

export type RefereeEvent = {
	id: string;
	weapon: Weapon;
	gender: Gender;
	category: string;
	format?: CompetitionFormat;
	uploaded?: unknown;
};

export type Run = {
	event: RefereeEvent;
	id: string;
	matchId: string;
	boutId: string;
	at: string;
	title: string;
	sides: [Fencer, Fencer];
	/** Canonical team sides (`[0, 1]` matching team CRDT keys: right/left in pool, top/bottom in DE). */
	teamSides: [Fencer, Fencer];
	target: number;
	isDe: boolean;
	seeds: [number, number] | null;
	poolPCards?: boolean;
	poolRanks?: [number | null, number | null];
	/** Which side (0 or 1 in `sides`) holds the FIE t.124 P-black tie-break advantage (`P+`). */
	pBlackAdvantage: 0 | 1 | null;
	kept: { hits: [number, number]; winner: 0 | 1 } | null;
	given: ReturnType<typeof cards>;
	asked: boolean;
	send: (hits: [number, number], winner: 0 | 1) => [string, unknown];
	sendTeam: (hits: [number, number], winner: 0 | 1) => [string, unknown];
};

export type Job = { event: RefereeEvent; id: string; name: string; bouts: Run[] };

export function refereeViewData(
	log: State,
	events: RefereeEvent[],
	me: { id: string; label: string },
	say: (value: string) => string,
	text: ReturnType<typeof useI18n>['t']
) {
	// Match the permissions check. A name alone never grants scoring rights.
	const theirs = (where: Where) => !!me.id && where.official === me.id;

	const mine = events.map((event) => {
		const all = stages(log, event.id);
		const poolStages = all.filter((stage) => stage.kind === 'pools');
		const deStages = all.filter((stage) => stage.kind === 'de');
		const allPools = poolStages.flatMap((stage) => stage.drawn?.pools ?? []);
		const allBouts = deStages.flatMap((stage) => {
			const table = stage.table;
			if (!table) return [];
			return tableauBouts(table).map((bout) => ({
				table,
				bout,
				target: stage.spec.hits,
				ordinal: stage.ordinal,
				totalDe: deStages.length
			}));
		});
		const hasPool = allPools.some(
			(pool) => theirs(pool.where) || Boolean(pool.second && theirs(pool.second.where))
		);
		const hasDe = allBouts.some(({ bout }) => theirs(bout.where));
		return {
			event,
			given: cards(log, event.id).filter((card) => card.appeal !== 'overturned'),
			entrySeeds: hasPool || hasDe ? initialSeeds(log, event.id) : new Map<string, number>(),
			every: [
				...allPools.flatMap((pool) =>
					pool.second
						? [pool, { ...pool, place: pool.second.place, where: pool.second.where }]
						: [pool]
				),
				...allBouts.map((one) => one.bout)
			],
			pools: poolStages.flatMap((stage) => {
				const drawn = stage.drawn;
				if (!drawn) return [];
				return drawn.pools.flatMap((pool, number) => {
					const baseName = `${poolStages.length > 1 ? text('round_value1_pool_155861', { value1: stage.ordinal }) : text('pool_f13024')} ${number + 1}`;
					const slots = pool.second
						? [
								{ slot: 1 as const, place: pool.place, where: pool.where },
								{ slot: 2 as const, place: pool.second.place, where: pool.second.where }
							]
						: [{ slot: null, place: pool.place, where: pool.where }];
					return slots.flatMap((part) =>
						theirs(part.where)
							? [
									{
										drawn,
										pool,
										slot: part.slot,
										place: part.place,
										where: part.where,
										target: stage.spec.hits,
										name: baseName
									}
								]
							: []
					);
				});
			}),
			bouts: allBouts.filter(
				({ bout }) => theirs(bout.where) && bout.top && bout.bottom && !bout.bye
			)
		};
	});

	const jobs: Job[] = [
		...mine.flatMap(({ event, given, pools: theirPools, entrySeeds }) =>
			theirPools.map(({ drawn, pool, slot, place, where, name, target }) => {
				const pisteLabel = where.piste || (slot ? String(slot) : '');
				const entries = pool.bouts
					.map((bout, order) => ({ bout, order }))
					.filter(({ bout }) => !slot || bout.piste === slot);
				return {
					event,
					id: place,
					name: `${name}${pisteLabel ? text('piste_value1_1393f8', { value1: pisteLabel }) : ''}`,
					bouts: entries.flatMap(({ bout, order }, index) => {
						if (bout.annulled) return [];
						const poolSeeds: [number, number] = initialPair(
							entrySeeds,
							bout.left.id,
							bout.right.id
						) ?? [bout.left.seed, bout.right.seed];
						return [
							{
								event,
								id: `${place}|${bout.key}`,
								matchId: bout.key,
								boutId: bout.key,
								at: text('value1_bout_value2_860ae7', { value1: name, value2: order + 1 }),
								title:
									event.format === 'best_of_9'
										? text('team_match_of', { value1: index + 1, value2: entries.length })
										: text('bout_value1_of_8bc2fc', {
												value1: index + 1,
												value2: entries.length,
												value3: target
											}),
								sides: [bout.left, bout.right] as [typeof bout.left, typeof bout.right],
								teamSides: [bout.right, bout.left] as [typeof bout.right, typeof bout.left],
								target,
								isDe: false,
								seeds: poolSeeds,
								poolPCards: bout.poolPCards,
								poolRanks: [bout.left.rank, bout.right.rank] as [number | null, number | null],
								pBlackAdvantage: isTeamCompetition(event)
									? null
									: poolPBlackSide(bout.left, bout.right, bout.poolPCards, entrySeeds),
								kept:
									bout.result &&
									mirrored({
										hits: bout.result.hits,
										winner: bout.result.winner === 'right' ? 0 : 1
									}),
								given,
								asked: (log.get(bout.key)?.length ?? 0) > 1,
								send: (hits: [number, number], winner: 0 | 1) => {
									const named = mirrored({ hits, winner });
									return score(
										event.id,
										drawn.draw,
										bout.right.id,
										bout.left.id,
										named.hits,
										named.winner === 0 ? 'right' : 'left'
									);
								},
								sendTeam: (hits: [number, number], winner: 0 | 1) =>
									score(
										event.id,
										drawn.draw,
										bout.right.id,
										bout.left.id,
										hits,
										winner === 0 ? 'right' : 'left'
									)
							}
						];
					})
				};
			})
		),
		...mine.flatMap(({ event, given, bouts, entrySeeds }) =>
			bouts.map(({ table, bout, target, ordinal, totalDe }) => {
				const base = `${say(bout.name)}${bout.name === 'Final' || bout.key === '3/1' ? '' : text('bout_value1_49b6c0', { value1: bout.number })}`;
				const at = totalDe > 1 ? `DE ${ordinal}, ${base}` : base;
				const deSeeds = initialPair(
					entrySeeds,
					sure(bout.bottom).fencer.id,
					sure(bout.top).fencer.id
				);
				return {
					event,
					id: bout.place,
					name: `${at}${bout.where.piste ? text('piste_value1_1393f8', { value1: bout.where.piste }) : ''}`,
					bouts: [
						{
							event,
							id: `${bout.place}|${bout.key}`,
							matchId: `${table.id}/${bout.key}`,
							boutId: JSON.stringify([
								table.id,
								bout.key,
								sure(bout.top).fencer.id,
								sure(bout.bottom).fencer.id
							]),
							at,
							title:
								event.format === 'best_of_9'
									? at
									: text('value1_to_value2_65d3b6', { value1: at, value2: target }),
							sides: [sure(bout.bottom).fencer, sure(bout.top).fencer] as [Fencer, Fencer],
							teamSides: [sure(bout.top).fencer, sure(bout.bottom).fencer] as [Fencer, Fencer],
							target,
							isDe: true,
							seeds: deSeeds,
							pBlackAdvantage: isTeamCompetition(event) ? null : pBlackSide(deSeeds),
							kept:
								bout.hits &&
								bout.winner &&
								mirrored({ hits: bout.hits, winner: bout.winner === 'top' ? 0 : 1 }),
							given,
							asked: (log.get(keys.de(event.id, table.id, bout.key))?.length ?? 0) > 1,
							send: (hits: [number, number], winner: 0 | 1) => {
								const named = mirrored({ hits, winner });
								return tableScore(
									event.id,
									table.id,
									bout.key,
									[sure(bout.top).fencer.id, sure(bout.bottom).fencer.id],
									named.hits,
									named.winner === 0 ? 'top' : 'bottom'
								);
							},
							sendTeam: (hits: [number, number], winner: 0 | 1) =>
								tableScore(
									event.id,
									table.id,
									bout.key,
									[sure(bout.top).fencer.id, sure(bout.bottom).fencer.id],
									hits,
									winner === 0 ? 'top' : 'bottom'
								)
						}
					]
				};
			})
		)
	];

	return { mine, jobs, theirs };
}
