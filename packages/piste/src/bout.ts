// Protocol-agnostic piste bout schedule and FIE bout-ending validation, shared by
// @fency/cyrano (EFP1/EFP1.1 over UDP) and @fency/openpiste (OpenPiste Level 2/3 over MQTT).
import { resourceLabel } from '@fency/rules/pistes';
import { checkScore } from '@fency/rules';
import {
	cards as cardsGiven,
	put,
	score,
	stages,
	initialSeeds,
	tableauBouts,
	tableScore
} from '@fency/rules/competition';
import {
	isTeamCompetition,
	type CompetitionFormat,
	type CompetitionParticipants
} from '@fency/rules/events';
import {
	get,
	keyOf,
	type MatchMeta,
	type RelayLegRecord,
	type State,
	type TeamLineup
} from '@fency/rules/kept';
import {
	checkRelayLeg,
	relaySpecForHits,
	legFencers,
	relayMetaForMatch,
	legSlots,
	relayMatchFromState,
	relaySpecForMatch,
	teamDefaultLineup,
	teamMembers,
	type LegNumber,
	type RelayLegsCount,
	type StarterIndex
} from '@fency/rules/team';

export type Out = 'withdrew' | 'excluded';
export type CardColour = 'yellow' | 'red' | 'black' | 'p-yellow' | 'p-red' | 'p-black';
export type PCardColour = 'p-yellow' | 'p-red' | 'p-black';
export type MachineCard = { fencer: string; colour: CardColour };
export type Fencer = {
	id: string;
	given: string;
	family: string;
	name: string;
	nation: string;
	hidden?: boolean;
};

export type EndingExtra = {
	priority?: 'right' | 'left' | null;
	pCard?: 'p-red' | 'p-black' | null;
	reserveRight?: boolean;
	reserveLeft?: boolean;
	cards?: MachineCard[];
};

export type TeamBoutInfo = {
	leg: LegNumber;
	totalLegs: RelayLegsCount;
	step: number;
	/** Cumulative score entering this leg, so machines resume from prior hits rather than 0-0. */
	priorHits: [number, number];
	/** P-red sanctions in earlier legs, excluding the leg being corrected. */
	priorPCards?: number;
	pCard?: RelayLegRecord['pCard'];
	rightTeam: string;
	leftTeam: string;
	rightTeamHidden?: boolean;
	leftTeamHidden?: boolean;
	pBlackAdvantage: 'right' | 'left' | null;
	/** Unused nominated reserve fencer for each side (for mid-match reserve substitutions). */
	rightReserve?: Fencer;
	leftReserve?: Fencer;
	recordReserve: (side: 'right' | 'left') => [string, unknown][];
};

function logRevision(state: State, key: string) {
	const versions = state.get(key);
	return versions && versions.length > 1 ? null : versions?.[0]?.id;
}

/** A bout a piste's scoring machine can show: its fencers as the sheet names them, right then left. */
export type Bout = {
	/** Log revision displayed by the machine. A conflict requires a desk decision. */
	resultRevision?: string | null;
	/** A move away and back changes this revision even when the draw is unchanged. */
	assignmentRevision?: string | null;
	/** Event short id (Cyrano 8-char prefix), full eventId (OPP2/OPP3 §19), phase, pool/table code, and match number. */
	compe: string;
	eventId?: string;
	drawId?: string;
	/** Numeric pool 3 and the bronze bout share a Cyrano code. */
	isPool?: boolean;
	phase: string;
	poultab: string;
	match: string;
	/** 'I' individual (default) or 'E' team relay. */
	type?: 'I' | 'E';
	/** Relay leg number ('1'..'9') for team matches, empty for individual bouts. */
	round?: string;
	weapon: string;
	/** The hits this bout (or relay leg) is fenced to (5 in pools, 15 in DE, 5*k in relays). */
	target: number;
	referee: string;
	refId?: string;
	/** Full untruncated referee ID for OPP2/OPP3 §19 cross-layer matching (Cyrano uses truncated `refId`). */
	fullRefId?: string;
	refNat?: string;
	right: Fencer;
	left: Fencer;
	/** Right's hits, then left's, once it's been fenced (cumulative for team relays). */
	hits: [number, number] | null;
	winner: 'right' | 'left' | null;
	/** True once this leg/bout is complete (needed for tied intermediate relay legs like 5-5). */
	finished?: boolean;
	/** Frozen on the individual pool draw. Older draws and DE keep the default. */
	poolPCards?: boolean;
	/** Replayed machine penalties must not restore a card overturned by the jury. */
	overturned?: MachineCard[];
	/** The cards a machine recorded when it ended this bout: shown again when it's put back up. */
	cards?: MachineCard[];
	/** Present for FIE team relay legs (`type === 'E'`). */
	team?: TeamBoutInfo;
	record: (
		hits: [number, number],
		winner: 'right' | 'left' | null,
		out?: Out,
		extra?: EndingExtra
	) => [string, unknown][];
};

/** Typed per-side scoring state reported by any scoring apparatus at bout end. */
export type EndingSide = {
	id: string;
	score: number;
	/** 'U' undefined, 'V' victory, 'D' defeat, 'A' withdrawal/abandonment, 'E' exclusion. */
	status: string;
	yellow: boolean;
	red: number;
	black: boolean;
	pCard: PCardColour | null;
	reserve: boolean;
};

export function validHits(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Typed scoring state reported by any scoring apparatus at bout end (in apparatus coordinates). */
export type EndingInput = {
	right: EndingSide;
	left: EndingSide;
	priority: 'right' | 'left' | null;
};

export type ValidatedEnding = {
	hits: [number, number];
	winner: 'right' | 'left' | null;
	out?: Out;
} & EndingExtra;

const WEAPONS: Record<string, string> = { foil: 'F', epee: 'E', sabre: 'S' };
const SLOT_TO_STARTER: Record<1 | 2 | 3 | 4 | 5 | 6, StarterIndex> = {
	1: 0,
	2: 1,
	3: 2,
	4: 0,
	5: 1,
	6: 2
};

/** 8-char prefix used as the compact machine identifier for fencers and events. */
export const shortId = (id: string) => id.slice(0, 8);
const same = (a: string, b: string) => resourceLabel(a) === resourceLabel(b);

/** Canonical key identifying one bout (or team relay leg) on a piste. */
export const boutKey = (
	bout: Pick<Bout, 'compe' | 'phase' | 'poultab' | 'match' | 'type' | 'round'>
) =>
	bout.type === 'E' || bout.round
		? `${bout.compe}/${bout.phase}/${bout.poultab}/${bout.match}/${bout.round ?? ''}`
		: `${bout.compe}/${bout.phase}/${bout.poultab}/${bout.match}`;

/** Pool or tableau round group key for keeping a piste on its current round. */
export const boutGroup = (bout: Pick<Bout, 'compe' | 'phase' | 'poultab'>) =>
	`${bout.compe}/${bout.phase}/${bout.poultab}`;

/** True when a bout or team relay leg is complete. */
export const isBoutDone = (bout: Bout) => !!bout.winner || !!bout.finished;

const sameId = (a: string, b: string) => a.length > 0 && a.toLowerCase() === b.toLowerCase();

/** Match a reported fencer ID (full or 8-char prefix) against an expected fencer or nominated reserve. */
export const matchesFencerId = (sentId: string, expected: Fencer, reserve?: Fencer) => {
	const id = sentId.trim();
	if (!id) return false;
	return (
		sameId(id, expected.id) ||
		sameId(id, shortId(expected.id)) ||
		(reserve ? sameId(id, reserve.id) || sameId(id, shortId(reserve.id)) : false)
	);
};

/**
 * Check whether reported right/left fencer IDs match a bout normally or swapped.
 * Returns `null` when both orientations match (e.g. 8-char prefix collision) instead of guessing.
 */
export function sideOrientation(
	rightId: string,
	leftId: string,
	bout: Bout
): 'normal' | 'swapped' | null {
	const normal =
		matchesFencerId(rightId, bout.right, bout.team?.rightReserve) &&
		matchesFencerId(leftId, bout.left, bout.team?.leftReserve);
	const swapped =
		matchesFencerId(rightId, bout.left, bout.team?.leftReserve) &&
		matchesFencerId(leftId, bout.right, bout.team?.rightReserve);
	if (normal && swapped) return null;
	if (normal) return 'normal';
	return swapped ? 'swapped' : null;
}

const memberFencer = (
	members: Map<
		string,
		{ id: string; given: string; family: string; name: string; nation: string; hidden?: boolean }
	>,
	memberId: string | null,
	fallback: Fencer
): Fencer => {
	const found = memberId ? members.get(memberId) : undefined;
	const hidden = Boolean(fallback.hidden || found?.hidden);
	return found
		? {
				id: found.id,
				given: found.given,
				family: found.family,
				name: found.name,
				nation: found.nation || fallback.nation,
				...(hidden ? { hidden: true } : {})
			}
		: fallback;
};

/** Competition referee metadata used to populate Cyrano RefId and RefNat fields on DISP frames. */
export type PisteReferee = {
	id?: string | null;
	account?: string | null;
	name?: string | null;
	email?: string | null;
	nation?: string | null;
	licence?: string | null;
};

function resolveRefereeMeta(
	where: { referee: string; official?: string },
	referees?: PisteReferee[]
): { refId?: string; fullRefId?: string; refNat?: string } {
	if (!referees?.length) return {};
	const official = where.official?.trim();
	const label = where.referee.trim().toLowerCase();
	const match = referees.find(
		(ref) =>
			(official && (ref.id === official || ref.account === official)) ||
			(label &&
				(ref.name?.trim().toLowerCase() === label || ref.email?.trim().toLowerCase() === label))
	);
	if (!match) return {};
	const refId = (match.licence?.trim() || match.id?.trim() || '').slice(0, 20);
	const fullRefId = match.id?.trim() || match.account?.trim() || match.licence?.trim() || '';
	const refNat = (match.nation?.trim().toUpperCase() || '').slice(0, 3);
	return {
		...(refId ? { refId } : {}),
		...(fullRefId ? { fullRefId } : {}),
		...(refNat ? { refNat } : {})
	};
}

type TeamMatchContext = {
	assignmentRevision: Bout['assignmentRevision'];
	state: State;
	eventId: string;
	matchId: string;
	drawId: string;
	isPool: boolean;
	compe: string;
	phase: string;
	poultab: string;
	match: string;
	weapon: string;
	referee: string;
	refId?: string;
	fullRefId?: string;
	refNat?: string;
	stageHits: number;
	seeds?: ReadonlyMap<string, number>;
	rightTeam: Fencer;
	leftTeam: Fencer;
	matchWinner: 'right' | 'left' | null;
	syncScore: (hits: [number, number], winner: 'right' | 'left', out?: Out) => [string, unknown][];
};

// Build the same relay record for rules validation and for the competition log.
function machineLeg(
	hits: [number, number],
	legTarget: number,
	isFinal: boolean,
	extra?: EndingExtra
): RelayLegRecord {
	const maxHits = Math.max(hits[0], hits[1]);

	let endedBy: RelayLegRecord['endedBy'];
	if (extra?.pCard === 'p-black') {
		endedBy = 'p_black';
	} else if (isFinal) {
		if (hits[0] === hits[1]) endedBy = 'overtime_priority';
		else if (maxHits >= legTarget) endedBy = 'target';
		else if (extra?.priority && Math.abs(hits[0] - hits[1]) === 1) endedBy = 'overtime_hit';
		else endedBy = 'time';
	} else {
		endedBy = maxHits >= legTarget ? 'target' : 'time';
	}

	return {
		cumulative: hits,
		endedBy,
		...(extra?.priority ? { priority: extra.priority === 'right' ? 0 : 1 } : {}),
		...(extra?.pCard ? { pCard: extra.pCard } : {}),
		...(maxHits > legTarget ? { penaltyOverTarget: true } : {})
	};
}

function teamRelayBouts(ctx: TeamMatchContext): Bout[] {
	const spec = relaySpecForMatch(ctx.state, ctx.eventId, ctx.matchId, ctx.stageHits);
	const meta = relayMetaForMatch(
		ctx.state,
		ctx.eventId,
		ctx.matchId,
		[ctx.rightTeam, ctx.leftTeam],
		ctx.seeds
	);
	const lineup0: TeamLineup | null =
		get(ctx.state, 'lineup', ctx.eventId, ctx.matchId, 0) ??
		teamDefaultLineup(ctx.state, ctx.eventId, ctx.rightTeam.id);
	const lineup1: TeamLineup | null =
		get(ctx.state, 'lineup', ctx.eventId, ctx.matchId, 1) ??
		teamDefaultLineup(ctx.state, ctx.eventId, ctx.leftTeam.id);
	const lineups: [TeamLineup | null, TeamLineup | null] = [lineup0, lineup1];
	const rightRoster = new Map(
		teamMembers(ctx.state, ctx.eventId, ctx.rightTeam.id).map((m) => [m.id, m])
	);
	const leftRoster = new Map(
		teamMembers(ctx.state, ctx.eventId, ctx.leftTeam.id).map((m) => [m.id, m])
	);
	const evaluated = relayMatchFromState(ctx.state, ctx.eventId, ctx.matchId, spec, meta);
	const recorded = new Map(evaluated.legs.map((l) => [l.leg, l]));
	const doneMatch = ctx.matchWinner !== null || evaluated.status === 'complete';
	const upTo = doneMatch
		? Math.max(1, evaluated.legs.length)
		: Math.min(spec.legs, evaluated.legs.length + 1);

	const LEG_NUMBERS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
	const out: Bout[] = [];
	for (const leg of LEG_NUMBERS.slice(0, upTo)) {
		const resolved = legFencers(meta, lineups, leg, spec);
		const slots = legSlots(meta.slots123, leg, spec.legs);
		const right = memberFencer(rightRoster, resolved.members[0], ctx.rightTeam);
		const left = memberFencer(leftRoster, resolved.members[1], ctx.leftTeam);
		const prevLeg = leg > 1 ? LEG_NUMBERS[leg - 2] : undefined;
		const prevRec = prevLeg ? recorded.get(prevLeg) : undefined;
		const priorHits: [number, number] = prevRec ? [...prevRec.cumulative] : [0, 0];
		const rec = recorded.get(leg);
		const rightReserve =
			!meta.sub0 && lineup0?.reserve
				? memberFencer(rightRoster, lineup0.reserve, ctx.rightTeam)
				: undefined;
		const leftReserve =
			!meta.sub1 && lineup1?.reserve
				? memberFencer(leftRoster, lineup1.reserve, ctx.leftTeam)
				: undefined;

		// The apparatus reports a reserve, without confirming a tactical or medical reason.
		const buildReserveWrite = (side: 'right' | 'left'): [string, unknown][] => {
			if (side === 'right' && !meta.sub0 && lineup0?.reserve) {
				const nextMeta: MatchMeta = {
					...meta,
					sub0: {
						side: 0,
						replacedIndex: SLOT_TO_STARTER[slots[0]],
						fromLeg: leg,
						reason: 'unspecified'
					}
				};
				return [put('matchMeta', ctx.eventId, ctx.matchId, nextMeta)];
			}
			if (side === 'left' && !meta.sub1 && lineup1?.reserve) {
				const nextMeta: MatchMeta = {
					...meta,
					sub1: {
						side: 1,
						replacedIndex: SLOT_TO_STARTER[slots[1]],
						fromLeg: leg,
						reason: 'unspecified'
					}
				};
				return [put('matchMeta', ctx.eventId, ctx.matchId, nextMeta)];
			}
			return [];
		};

		const legTarget = spec.step * leg;
		const legWinner: 'right' | 'left' | null =
			rec && (leg === spec.legs || rec.endedBy === 'p_black')
				? evaluated.winner === 0
					? 'right'
					: evaluated.winner === 1
						? 'left'
						: ctx.matchWinner
				: doneMatch && leg === upTo
					? ctx.matchWinner
					: null;

		out.push({
			resultRevision: logRevision(ctx.state, keyOf('leg', ctx.eventId, ctx.matchId, leg)),
			compe: ctx.compe,
			eventId: ctx.eventId,
			drawId: ctx.drawId,
			assignmentRevision: ctx.assignmentRevision,
			isPool: ctx.isPool,
			phase: ctx.phase,
			poultab: ctx.poultab,
			match: ctx.match,
			type: 'E',
			round: String(leg),
			weapon: ctx.weapon,
			target: legTarget,
			referee: ctx.referee,
			...(ctx.refId ? { refId: ctx.refId } : {}),
			...(ctx.fullRefId ? { fullRefId: ctx.fullRefId } : {}),
			...(ctx.refNat ? { refNat: ctx.refNat } : {}),
			right,
			left,
			hits: rec ? [...rec.cumulative] : null,
			winner: legWinner,
			finished: !!rec || doneMatch,
			team: {
				leg,
				totalLegs: spec.legs,
				step: spec.step,
				priorHits,
				priorPCards: evaluated.legs.filter((l) => l.leg < leg && (l.pCard === 'p-red' || l.pRedAt))
					.length,
				pCard: rec?.pCard,
				rightTeam: ctx.rightTeam.name,
				leftTeam: ctx.leftTeam.name,
				...(ctx.rightTeam.hidden ? { rightTeamHidden: true } : {}),
				...(ctx.leftTeam.hidden ? { leftTeamHidden: true } : {}),
				pBlackAdvantage:
					meta.pBlackAdvantage === null ? null : meta.pBlackAdvantage === 0 ? 'right' : 'left',
				rightReserve,
				leftReserve,
				recordReserve: buildReserveWrite
			},
			record: (hits, winner, terminatedOut, extra) => {
				const writes: [string, unknown][] = [];
				let updatedMeta: MatchMeta = { ...meta };
				let metaDirty = false;
				if (extra?.reserveRight && !updatedMeta.sub0 && lineup0?.reserve) {
					updatedMeta = {
						...updatedMeta,
						sub0: {
							side: 0,
							replacedIndex: SLOT_TO_STARTER[slots[0]],
							fromLeg: leg,
							reason: 'unspecified'
						}
					};
					metaDirty = true;
				}
				if (extra?.reserveLeft && !updatedMeta.sub1 && lineup1?.reserve) {
					updatedMeta = {
						...updatedMeta,
						sub1: {
							side: 1,
							replacedIndex: SLOT_TO_STARTER[slots[1]],
							fromLeg: leg,
							reason: 'unspecified'
						}
					};
					metaDirty = true;
				}
				if (terminatedOut && winner) {
					updatedMeta = {
						...updatedMeta,
						terminated: {
							loser: winner === 'right' ? 1 : 0,
							reason: terminatedOut,
							atLeg: leg
						}
					};
					writes.push(
						put('matchMeta', ctx.eventId, ctx.matchId, updatedMeta),
						...ctx.syncScore(hits, winner, terminatedOut)
					);
					return writes;
				}
				if (metaDirty) writes.push(put('matchMeta', ctx.eventId, ctx.matchId, updatedMeta));

				const isFinal = leg === spec.legs;
				const legRec = machineLeg(hits, legTarget, isFinal, extra);
				writes.push(put('leg', ctx.eventId, ctx.matchId, leg, legRec));

				if ((isFinal || extra?.pCard === 'p-black') && winner) {
					writes.push(...ctx.syncScore(hits, winner));
				}
				return writes;
			}
		});
	}
	return out;
}

const cardSummary = ({ fencer, colour }: MachineCard) => ({ fencer, colour });
const sameCard = (a: MachineCard, b: MachineCard) => a.fencer === b.fencer && a.colour === b.colour;

// Apparatus report totals, not card IDs. Match occurrences even if a change on
// one side has shifted the other side's indices. Never rewrite a jury decision.
function machineCards(
	given: ReturnType<typeof cardsGiven>,
	eventId: string,
	key: string,
	at: string,
	by: string,
	boutId: string
) {
	const prefix = `machine-${key}-`;
	const history = given.filter((card) => card.id.startsWith(prefix));
	const active = history.filter(
		(card) => card.appeal !== 'overturned' && (!card.boutId || card.boutId === boutId)
	);
	const overturned = history.filter(
		(card) => card.appeal === 'overturned' && (!card.boutId || card.boutId === boutId)
	);
	return {
		cards: active.map(cardSummary),
		overturned: overturned.map(cardSummary),
		writes(cards: MachineCard[] = []): [string, unknown][] {
			const remaining = [...active];
			const used = new Set(history.map((card) => card.id));
			const writes: [string, unknown][] = [];
			for (const [index, card] of cards.entries()) {
				const match = remaining.findIndex((prior) => sameCard(prior, card));
				if (match >= 0) {
					remaining.splice(match, 1);
					continue;
				}
				if (overturned.some((prior) => sameCard(prior, card))) continue;
				let slot = index;
				while (used.has(`${prefix}${slot}-${card.colour}`)) slot++;
				const id = `${prefix}${slot}-${card.colour}`;
				used.add(id);
				writes.push(
					put('card', eventId, id, {
						fencer: card.fencer,
						colour: card.colour,
						at,
						boutId,
						by: by.includes('@') ? 'Scoring machine' : by || 'Scoring machine'
					})
				);
			}
			return writes;
		}
	};
}

/**
 * Every bout on this piste, in the order it's fenced: each stage in order (pools and tableaux).
 * For team relay events, emits team relay leg bouts (`round: '1'..'9'`) one leg at a time.
 * Best-of-9 team events have no machine support yet, so they emit none.
 */
export function onPiste(
	state: State,
	events: {
		id: string;
		weapon: string;
		participants?: CompetitionParticipants;
		format?: CompetitionFormat;
		category?: string;
	}[],
	piste: string,
	referees?: PisteReferee[]
) {
	return events.flatMap((event) => {
		// Machines are only sent relay legs so far. A best of 9 sent as one would come back as
		// cumulative legs, so keep it off them and score it on the sheet or the referee's phone.
		if (event.format === 'best_of_9') return [];
		const weapon = WEAPONS[event.weapon] ?? '';
		const team = isTeamCompetition({
			participants: event.participants,
			format: event.format,
			category: event.category
		});
		const bouts: Bout[] = [];
		const given = cardsGiven(state, event.id);
		const drawnStages = stages(state, event.id);
		const seeds = team ? initialSeeds(state, event.id, drawnStages) : undefined;
		for (const stage of drawnStages) {
			// Keep prior stages available for review. A corrected feeder can invalidate
			// a later draw even when the saved pair and piste assignment still match.
			if (stage.phase === 'stale' || stage.phase === 'contested') break;
			if (stage.kind === 'pools') {
				const drawn = stage.drawn;
				for (const [index, pool] of (drawn?.pools ?? []).entries()) {
					if (!drawn) continue;
					const slots = [
						{ number: 1 as const, place: pool.place, where: pool.where },
						...(pool.second
							? [{ number: 2 as const, place: pool.second.place, where: pool.second.where }]
							: [])
					];
					for (const slot of slots) {
						if (!same(slot.where.piste, piste)) continue;
						const refMeta = {
							...resolveRefereeMeta(slot.where, referees),
							assignmentRevision: logRevision(state, keyOf('where', event.id, slot.place))
						};
						for (const [order, bout] of pool.bouts.entries()) {
							if (bout.annulled) continue;
							if (pool.second && bout.piste !== slot.number) continue;
							const syncPool = (
								hits: [number, number],
								winner: 'right' | 'left',
								out?: Out
							): [string, unknown][] =>
								out
									? [
											put(
												'out',
												event.id,
												drawn.draw,
												(winner === 'right' ? bout.left : bout.right).id,
												out
											)
										]
									: [score(event.id, drawn.draw, bout.right.id, bout.left.id, hits, winner)];
							if (team) {
								bouts.push(
									...teamRelayBouts({
										state,
										eventId: event.id,
										matchId: bout.key,
										compe: shortId(event.id),
										phase: String(stage.stage),
										drawId: drawn.draw,
										isPool: true,
										poultab: String(index + 1),
										match: String(order + 1),
										weapon,
										referee: slot.where.referee,
										...refMeta,
										stageHits: stage.spec.hits,
										seeds,
										rightTeam: bout.right,
										leftTeam: bout.left,
										matchWinner: bout.result?.winner ?? null,
										syncScore: syncPool
									})
								);
								continue;
							}
							const atLabel = `Pool ${index + 1}, bout ${order + 1}`;
							const key = `p-${drawn.draw}-${index + 1}-${order + 1}`;
							const ledger = machineCards(
								given,
								event.id,
								key,
								atLabel,
								slot.where.referee,
								bout.key
							);
							bouts.push({
								compe: shortId(event.id),
								eventId: event.id,
								phase: String(stage.stage),
								drawId: drawn.draw,
								isPool: true,
								poultab: String(index + 1),
								match: String(order + 1),
								weapon,
								target: stage.spec.hits,
								referee: slot.where.referee,
								...refMeta,
								right: bout.right,
								left: bout.left,
								resultRevision: logRevision(
									state,
									keyOf('bout', event.id, drawn.draw, bout.right.id, bout.left.id)
								),
								hits: bout.result?.hits ?? null,
								winner: bout.result?.winner ?? null,
								poolPCards: bout.poolPCards,
								cards: ledger.cards,
								overturned: ledger.overturned,
								record: (hits, winner, out, extra) => [
									...(winner ? syncPool(hits, winner, out) : []),
									...ledger.writes(extra?.cards)
								]
							});
						}
					}
				}
				continue;
			}
			const table = stage.table;
			for (const bout of table ? tableauBouts(table) : []) {
				const { top, bottom } = bout;
				if (!table || !top || !bottom || bout.bye || !same(bout.where.piste, piste)) continue;
				const refMeta = {
					...resolveRefereeMeta(bout.where, referees),
					assignmentRevision: logRevision(state, keyOf('where', event.id, bout.place))
				};
				const parts = bout.key.split('/');
				const poultab =
					bout.key === '3/1'
						? '3'
						: parts[0] === 'r'
							? `R${parts[1]}`
							: parts[0] === 'f'
								? `F${parts[1]}`
								: parts[0] === 'p'
									? `P${parts[1]}`
									: `A${parts[0]}`;
				const syncDe = (
					hits: [number, number],
					winner: 'right' | 'left',
					out?: Out
				): [string, unknown][] => [
					tableScore(
						event.id,
						table.id,
						bout.key,
						[top.fencer.id, bottom.fencer.id],
						out ? null : hits,
						winner === 'right' ? 'top' : 'bottom',
						out
					)
				];
				if (team) {
					bouts.push(
						...teamRelayBouts({
							state,
							eventId: event.id,
							matchId: `${table.id}/${bout.key}`,
							compe: shortId(event.id),
							phase: String(stage.stage),
							drawId: table.id,
							isPool: false,
							poultab,
							match: String(bout.number),
							weapon,
							referee: bout.where.referee,
							...refMeta,
							stageHits: stage.spec.hits,
							seeds,
							rightTeam: top.fencer,
							leftTeam: bottom.fencer,
							matchWinner: bout.winner && (bout.winner === 'top' ? 'right' : 'left'),
							syncScore: syncDe
						})
					);
					continue;
				}
				const atLabel = `${bout.name}, bout ${bout.number}`;
				const key = `de-${table.id}-${bout.key.replaceAll('/', '-')}`;
				const ledger = machineCards(
					given,
					event.id,
					key,
					atLabel,
					bout.where.referee,
					JSON.stringify([table.id, bout.key, top.fencer.id, bottom.fencer.id])
				);
				bouts.push({
					compe: shortId(event.id),
					eventId: event.id,
					phase: String(stage.stage),
					drawId: table.id,
					isPool: false,
					poultab,
					match: String(bout.number),
					weapon,
					target: stage.spec.hits,
					referee: bout.where.referee,
					...refMeta,
					right: top.fencer,
					left: bottom.fencer,
					resultRevision: logRevision(state, keyOf('de', event.id, table.id, bout.key)),
					hits: bout.hits,
					winner: bout.winner && (bout.winner === 'top' ? 'right' : 'left'),
					cards: ledger.cards,
					overturned: ledger.overturned,
					record: (hits, winner, out, extra) => [
						...(winner ? syncDe(hits, winner, out) : []),
						...ledger.writes(extra?.cards)
					]
				});
			}
		}
		return bouts;
	});
}

const outOf = (side: EndingSide): Out | undefined => {
	if (side.black || side.status === 'E') return 'excluded';
	if (side.status === 'A' || side.status === 'DNS') return 'withdrew';
	return undefined;
};

const teamPCardOf = (right: EndingSide, left: EndingSide): 'p-red' | 'p-black' | null => {
	if (right.pCard === 'p-black' || left.pCard === 'p-black') return 'p-black';
	if (right.pCard === 'p-red' || left.pCard === 'p-red') return 'p-red';
	return null;
};

function collectSideCards(side: EndingSide, fencerId: string, out: MachineCard[]) {
	if (side.yellow) out.push({ fencer: fencerId, colour: 'yellow' });
	const redCount = Math.max(0, Math.min(9, Math.trunc(side.red)));
	for (let i = 0; i < redCount; i++) out.push({ fencer: fencerId, colour: 'red' });
	if (side.pCard) out.push({ fencer: fencerId, colour: side.pCard });
	if (side.black || side.status === 'E') out.push({ fencer: fencerId, colour: 'black' });
}

// FIE t.38, t.40 and t.41.5. On a tie the drawn priority decides.
// A contradictory status needs a correction at the apparatus.
function scoreWinner(
	right: EndingSide,
	left: EndingSide,
	hits: [number, number],
	priority: EndingInput['priority']
) {
	const winner = hits[0] === hits[1] ? priority : hits[0] > hits[1] ? 'right' : 'left';
	if (!winner) return null;
	const [won, lost] = winner === 'right' ? [right, left] : [left, right];
	return lost.status === 'V' || won.status === 'D' ? null : winner;
}

/**
 * Validate a typed bout ending from any scoring apparatus (Cyrano, OpenPiste OPP2, etc.):
 * maps swapped apparatus sides back to logical bout sides, validates FIE pool/DE/team relay
 * rules, and returns the recordable result or null if invalid.
 */
export function validateEnding(input: EndingInput, bout: Bout): ValidatedEnding | null {
	const orientation = sideOrientation(input.right.id, input.left.id, bout);
	if (!orientation) return null;
	const swapped = orientation === 'swapped';
	const [right, left] = swapped ? [input.left, input.right] : [input.right, input.left];
	if (!validHits(right.score) || !validHits(left.score)) return null;
	const hits: [number, number] = [right.score, left.score];

	const cards: MachineCard[] = [];
	collectSideCards(right, bout.right.id, cards);
	collectSideCards(left, bout.left.id, cards);
	// Reject the entire result for official review (NAK on both protocols).
	// Dropping just the card could still accept its penalty hit or P-black winner.
	if (bout.poolPCards === false && (right.pCard || left.pCard)) return null;
	for (const reversed of bout.overturned ?? []) {
		const matches = (card: MachineCard) => sameCard(card, reversed);
		if (cards.filter(matches).length > (bout.cards ?? []).filter(matches).length) return null;
	}
	const withCards = cards.length ? { cards } : {};

	const [rightOut, leftOut] = [outOf(right), outOf(left)];
	if (rightOut && leftOut) return null;

	const reserveRight = right.reserve;
	const reserveLeft = left.reserve;
	const pCard = teamPCardOf(right, left);
	const ahead: 'right' | 'left' | null =
		input.priority !== null ? ((input.priority === 'right') !== swapped ? 'right' : 'left') : null;

	if (rightOut)
		return bout.type === 'E'
			? { hits, winner: 'left', out: rightOut, reserveRight, reserveLeft }
			: { hits, winner: 'left', out: rightOut, ...withCards };
	if (leftOut)
		return bout.type === 'E'
			? { hits, winner: 'right', out: leftOut, reserveRight, reserveLeft }
			: { hits, winner: 'right', out: leftOut, ...withCards };

	// Team relay leg rules (FIE t.41, t.124, o.99):
	if (bout.type === 'E' && bout.team) {
		const { leg, totalLegs, priorHits, pBlackAdvantage } = bout.team;
		const record = machineLeg(hits, bout.target, leg === totalLegs, { priority: ahead, pCard });
		// The excess alone is not evidence of a penalty touch.
		if (record.penaltyOverTarget && !right.red && !left.red) return null;
		const spec = relaySpecForHits(bout.team.step * totalLegs);
		if (checkRelayLeg(leg, record, priorHits, spec, bout.team.priorPCards).length) return null;

		if (pCard === 'p-black') {
			const winner = hits[0] !== hits[1] ? (hits[0] > hits[1] ? 'right' : 'left') : pBlackAdvantage;
			if (!winner) return null;
			return { hits, winner, priority: ahead, pCard, reserveRight, reserveLeft };
		}

		// Intermediate legs (1..8 or 1..5): ties (e.g. 5-5, 15-15) and time expiry (< target) are valid.
		if (leg < totalLegs) {
			return { hits, winner: null, priority: ahead, pCard, reserveRight, reserveLeft };
		}

		// Final leg (leg 9 or 6): cannot end 45-45; tied < 45 requires priority.
		if (hits[0] === hits[1] && hits[0] >= bout.target) return null;
		const winner = scoreWinner(right, left, hits, ahead);
		if (!winner) return null;
		return { hits, winner, priority: ahead, pCard, reserveRight, reserveLeft };
	}

	if (right.status === 'V' && left.status === 'V') return null;
	// A P-black card ends the bout as a loss for the penalized fencer (without o.74 exclusion).
	const rightPBlack = right.pCard === 'p-black';
	const leftPBlack = left.pCard === 'p-black';
	if (rightPBlack && !leftPBlack) return { hits, winner: 'left', ...withCards };
	if (leftPBlack && !rightPBlack) return { hits, winner: 'right', ...withCards };

	const winner = scoreWinner(right, left, hits, ahead);
	if (!winner) return null;
	if (checkScore([hits[1], hits[0]], winner, bout.target)) return null;
	return { hits, winner, ...withCards };
}
