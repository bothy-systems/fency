// Pure public live-event view helpers: live Cyrano DE score matching, USA Fencing event rating
// evaluation, barrage projection, relay scorecard anchor IDs, competition-wide strip queues,
// public referee rosters, timetable filters, and followed-fencer change alerts.
import {
	initialSeeds,
	printed,
	stages,
	tableauBouts,
	type BarrageState,
	type Fencer,
	type standings
} from './competition.ts';
import {
	isTeamCompetition,
	type CompetitionFormat,
	type CompetitionParticipants
} from './events.ts';
import { get, type State } from './kept.ts';
import { pistesGiven } from './pistes.ts';
import { parseClock, type TimetableEntry } from './schedule.ts';
import { initialPair, pBlackSide, poolPBlackSide } from './tableau.ts';
import { evaluateUsfaStandings, evaluateUsfaEvent, normalizeClassification } from './usfa.ts';

/** A live classification supersedes stored results, including when first place is vacant. */
export function liveWinner(
	results: ReturnType<typeof standings>,
	stored: { name: string; nation: string } | undefined,
	nameOfFencer: (fencer: Fencer) => string
) {
	if (!results) return stored;
	const first = results.final && results.places.find((row) => row.place === 1)?.fencer;
	return first
		? { name: nameOfFencer(first), nation: first.hidden ? '' : first.nation }
		: undefined;
}

export type LiveMachinePiste = {
	piste: string;
	source: string;
	state?: string;
	stopwatch: string;
	context?: string;
	right: { name: string; score: string; nation?: string };
	left: { name: string; score: string; nation?: string };
};

export type LiveBoutScore = {
	top: string;
	bottom: string;
	clock: string;
};

export type LiveCompetitionRating = {
	group: string;
	potential: boolean;
};

export type LiveBarrage = {
	exemption: boolean;
	place: number;
	spots: number;
	complete: boolean;
	stillTied: boolean;
	bouts: {
		right: string;
		rightNation?: string;
		left: string;
		leftNation?: string;
		hits: [number, number] | null;
		winner: 'right' | 'left' | null;
	}[];
	ranking: {
		place: number;
		name: string;
		nation?: string;
		victories: number;
		bouts: number;
		indicator: number;
		scored: number;
	}[];
};

const normName = (value: string) =>
	value
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

/** Normalized key used to match and persist followed fencers across events. */
export const normalizeFencerKey = (name: string) => normName(name);

const matchesFencer = (machineName: string, boutName: string): boolean => {
	const a = normName(machineName);
	const b = normName(boutName);
	if (!a || !b) return false;
	if (a === b) return true;
	const tokensA = a.split(' ');
	const tokensB = b.split(' ');
	const lastA = tokensA.at(-1) ?? '';
	const lastB = tokensB.at(-1) ?? '';
	return (
		(lastA.length >= 2 && tokensB.includes(lastA)) || (lastB.length >= 2 && tokensA.includes(lastB))
	);
};

/**
 * Matches a live Cyrano scoring machine on `piste` to an in-progress DE bout, returning scores
 * oriented to `[top, bottom]` alongside the live clock when both sides match.
 */
export function liveScoreForBout(
	pistes: readonly LiveMachinePiste[],
	piste: string,
	topName: string,
	bottomName: string
): LiveBoutScore | null {
	const key = piste.trim().toLowerCase();
	if (!key || !topName || !bottomName) return null;
	const found = pistes.find(
		(entry) => entry.source === 'machine' && entry.piste.trim().toLowerCase() === key
	);
	if (!found || (!found.right.score && !found.left.score)) return null;
	const sameOrder =
		matchesFencer(found.right.name, topName) && matchesFencer(found.left.name, bottomName);
	const swappedOrder =
		matchesFencer(found.right.name, bottomName) && matchesFencer(found.left.name, topName);
	if (!sameOrder && !swappedOrder) return null;
	return {
		top: sameOrder ? found.right.score : found.left.score,
		bottom: sameOrder ? found.left.score : found.right.score,
		clock: found.stopwatch
	};
}

/**
 * Evaluates unofficial USA Fencing event rating and earned classifications for a Fency-run
 * individual event when the competition is in USA or entrants carry USA Fencing ratings.
 */
export function evaluateLiveUsfa(
	allFencers: readonly Fencer[],
	drawnIn: ReadonlySet<string>,
	results: ReturnType<typeof standings>,
	competition: { country: string | null; starts: string | null },
	event: {
		category: string;
		participants?: CompetitionParticipants | null;
		format?: CompetitionFormat | null;
	}
): { eventRating: LiveCompetitionRating | null; earned: Map<string, string> } {
	if (isTeamCompetition(event)) return { eventRating: null, earned: new Map() };
	const hasRatings = allFencers.some((f) => Boolean(normalizeClassification(f.rating)));
	if ((competition.country ?? '').toUpperCase() !== 'USA' && !hasRatings) {
		return { eventRating: null, earned: new Map() };
	}
	const parsedYear = Number((competition.starts ?? '').slice(0, 4));
	const year = Number.isFinite(parsedYear) && parsedYear >= 2000 ? parsedYear : undefined;

	if (results && results.places.length > 0) {
		const evaluated = evaluateUsfaStandings(results, { year, category: event.category });
		const group = results.final ? evaluated.actual : evaluated.potential;
		return {
			eventRating: group !== 'NR' ? { group, potential: !results.final } : null,
			earned: results.final ? evaluated.earned : new Map()
		};
	}

	const competing = allFencers.filter((f) => f.present || drawnIn.has(f.id));
	const field = competing.length ? competing : allFencers;
	const evaluated = evaluateUsfaEvent(
		field.map((f, index) => ({ id: f.id, place: index + 1, rating: f.rating ?? null })),
		{ year, category: event.category, totalCompetitors: field.length }
	);
	return {
		eventRating:
			evaluated.potential !== 'NR' ? { group: evaluated.potential, potential: true } : null,
		earned: new Map()
	};
}

/** Projects a pool barrage fence-off into a read-only public live view. */
export function liveBarrageView(
	barrage: BarrageState | null,
	nameOfFencer: (fencer: Fencer) => string
): LiveBarrage | null {
	if (!barrage) return null;
	return {
		exemption: Boolean(barrage.exemption),
		place: barrage.place,
		spots: barrage.spots,
		complete: barrage.complete,
		stillTied: barrage.stillTied,
		bouts: barrage.bouts.map((bout) => ({
			right: nameOfFencer(bout.right),
			rightNation: bout.right.hidden ? '' : bout.right.nation,
			left: nameOfFencer(bout.left),
			leftNation: bout.left.hidden ? '' : bout.left.nation,
			hits: bout.result ? bout.result.hits : null,
			winner: bout.result ? bout.result.winner : null
		})),
		ranking: barrage.ranking.map((line) => ({
			place: line.place,
			name: nameOfFencer(line.fencer),
			nation: line.fencer.hidden ? '' : line.fencer.nation,
			victories: line.victories,
			bouts: line.bouts,
			indicator: line.indicator,
			scored: line.scored
		}))
	};
}

/** Stable DOM anchor ID for linking a DE or pool team match to its live relay scorecard. */
export const relayAnchorId = (matchId: string) =>
	`relay-${matchId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

export type LiveTournamentCompetition = {
	id: string;
	name: string;
	address: string;
	weapon?: string;
	participants?: CompetitionParticipants | null;
	format?: CompetitionFormat | null;
	date?: string;
};

export type StripQueueSide = {
	name: string;
	nation: string;
	pBlack?: boolean;
};

export type StripQueueItem = {
	eventId: string;
	eventName: string;
	eventAddress: string;
	kind: 'pool' | 'de';
	label: string;
	pairing: string;
	sides?: StripQueueSide[];
	progress: string;
	date: string;
	time: string;
	referee: string;
	video: string;
	live: boolean;
	machine: {
		rightName: string;
		rightNation: string;
		rightScore: string;
		rightPBlack?: boolean;
		leftName: string;
		leftNation: string;
		leftScore: string;
		leftPBlack?: boolean;
		clock: string;
		state: string;
	} | null;
};

export type StripAssignment = {
	piste: string;
	current: StripQueueItem | null;
	upNext: StripQueueItem[];
};

const clockRank = (time: string) => parseClock(time) ?? 9999;

const defaultName = (fencer: Fencer) => (fencer.hidden ? 'Name withheld' : fencer.name);

const visibleNation = (fencer: Fencer) => (fencer.hidden ? '' : fencer.nation);

/**
 * Competition-wide strip assignments ("Now fencing" + "Up next") derived from all active pools,
 * non-held DE bouts, configured venue pistes, and live Cyrano/OpenPiste machine feeds.
 */
export function stripAssignments(
	state: State,
	events: readonly LiveTournamentCompetition[],
	livePistes: readonly LiveMachinePiste[] = [],
	options: {
		defaultDate?: string;
		venuePistes?: readonly string[];
		nameOfFencer?: (fencer: Fencer) => string;
	} = {}
): StripAssignment[] {
	const nameOf = options.nameOfFencer ?? defaultName;
	const fallbackDate = options.defaultDate?.trim() ?? '';
	const labels = new Map<string, string>();
	const queues = new Map<string, (StripQueueItem & { priority: number })[]>();

	const ensureStrip = (raw: string) => {
		const trimmed = raw.trim();
		if (!trimmed) return null;
		const key = trimmed.toLowerCase();
		if (!labels.has(key)) labels.set(key, trimmed);
		let list = queues.get(key);
		if (!list) {
			list = [];
			queues.set(key, list);
		}
		return { key, list };
	};

	for (const piste of options.venuePistes ?? []) ensureStrip(piste);
	for (const piste of pistesGiven(state)) ensureStrip(piste);

	const machinesByKey = new Map<string, LiveMachinePiste>();
	for (const entry of livePistes) {
		if (entry.source !== 'machine') continue;
		const strip = ensureStrip(entry.piste);
		if (strip) machinesByKey.set(strip.key, entry);
	}

	for (const ev of events) {
		const evDate = ev.date?.trim() || fallbackDate;
		const evStages = stages(state, ev.id);
		const poolCount = evStages.filter((s) => s.kind === 'pools').length;
		const team = isTeamCompetition(ev);
		const seeds = initialSeeds(state, ev.id);

		for (const stage of evStages) {
			if (stage.kind === 'pools' && stage.drawn) {
				const roundPrefix = poolCount > 1 ? `R${stage.ordinal} ` : '';
				stage.drawn.pools.forEach((pool, index) => {
					const slots = pool.second
						? [
								{ where: pool.where, suffix: ' (P1)', slotPiste: 1 as const },
								{ where: pool.second.where, suffix: ' (P2)', slotPiste: 2 as const }
							]
						: [{ where: pool.where, suffix: '', slotPiste: null }];
					for (const slot of slots) {
						const strip = ensureStrip(slot.where.piste);
						if (!strip) continue;
						const slotBouts = pool.bouts.filter(
							(b) => !b.annulled && (slot.slotPiste === null || b.piste === slot.slotPiste)
						);
						const scored = slotBouts.filter((b) => Boolean(b.result)).length;
						if (slotBouts.length > 0 && scored === slotBouts.length) continue;
						const nextBout = slotBouts.find((b) => !b.result);
						const pairing = nextBout
							? `${nameOf(nextBout.right)} vs ${nameOf(nextBout.left)}`
							: `${pool.fencers.length} ${team ? 'teams' : 'fencers'}`;
						const pBlack =
							!team && nextBout
								? poolPBlackSide(nextBout.right, nextBout.left, nextBout.poolPCards, seeds)
								: null;
						const sides: StripQueueSide[] | undefined = nextBout
							? [
									{
										name: nameOf(nextBout.right),
										nation: visibleNation(nextBout.right),
										...(pBlack === 0 ? { pBlack: true } : {})
									},
									{
										name: nameOf(nextBout.left),
										nation: visibleNation(nextBout.left),
										...(pBlack === 1 ? { pBlack: true } : {})
									}
								]
							: undefined;
						strip.list.push({
							eventId: ev.id,
							eventName: ev.name,
							eventAddress: ev.address,
							kind: 'pool',
							label: `${roundPrefix}Pool ${index + 1}${slot.suffix}`,
							pairing,
							...(sides ? { sides } : {}),
							progress: slotBouts.length ? `${scored}/${slotBouts.length}` : '',
							date: slot.where.date?.trim() || evDate,
							time: slot.where.time?.trim() ?? '',
							referee: printed(slot.where.referee).trim(),
							video: '',
							live: scored > 0,
							machine: null,
							priority: scored > 0 ? 0 : 1
						});
					}
				});
			} else if (stage.kind === 'de' && stage.table && !stage.table.held) {
				for (const bout of tableauBouts(stage.table)) {
					if (bout.bye || bout.winner) continue;
					const strip = ensureStrip(bout.where.piste);
					if (!strip) continue;
					const topName = bout.top ? nameOf(bout.top.fencer) : '';
					const bottomName = bout.bottom ? nameOf(bout.bottom.fencer) : '';
					const pairing =
						topName && bottomName ? `${topName} vs ${bottomName}` : topName || bottomName || 'TBD';
					const matchMeta =
						team && bout.top && bout.bottom
							? get(state, 'matchMeta', ev.id, `${stage.table.id}/${bout.key}`)
							: undefined;
					const fav =
						bout.top && bout.bottom
							? (matchMeta?.pBlackAdvantage ??
								pBlackSide(initialPair(seeds, bout.top.fencer.id, bout.bottom.fencer.id)))
							: null;
					const sides: StripQueueSide[] = [];
					if (bout.top) {
						sides.push({
							name: topName,
							nation: visibleNation(bout.top.fencer),
							...(fav === 0 ? { pBlack: true } : {})
						});
					}
					if (bout.bottom) {
						sides.push({
							name: bottomName,
							nation: visibleNation(bout.bottom.fencer),
							...(fav === 1 ? { pBlack: true } : {})
						});
					}
					const ready = Boolean(topName && bottomName);
					const video = (bout.where.assistants ?? [])
						.filter((a) => a.role === 'V')
						.map((a) => printed(a.referee))
						.filter(Boolean)
						.join(', ');
					strip.list.push({
						eventId: ev.id,
						eventName: ev.name,
						eventAddress: ev.address,
						kind: 'de',
						label: bout.name,
						pairing,
						...(sides.length ? { sides } : {}),
						progress: '',
						date: bout.where.date?.trim() || evDate,
						time: bout.where.time?.trim() ?? '',
						referee: printed(bout.where.referee).trim(),
						video,
						live: false,
						machine: null,
						priority: ready ? 1 : 2
					});
				}
			}
		}
	}

	const strips: StripAssignment[] = [];
	for (const [key, piste] of labels) {
		const rawItems = (queues.get(key) ?? []).toSorted(
			(a, b) =>
				a.priority - b.priority ||
				a.date.localeCompare(b.date) ||
				clockRank(a.time) - clockRank(b.time) ||
				a.eventName.localeCompare(b.eventName) ||
				a.label.localeCompare(b.label, undefined, { numeric: true })
		);
		const machine = machinesByKey.get(key);
		const machineSnap = machine
			? {
					rightName: machine.right.name,
					rightNation: machine.right.nation ?? '',
					rightScore: machine.right.score,
					leftName: machine.left.name,
					leftNation: machine.left.nation ?? '',
					leftScore: machine.left.score,
					clock: machine.stopwatch,
					state: machine.state ?? ''
				}
			: null;

		const items: StripQueueItem[] = rawItems.map(({ priority: _, ...rest }) => rest);
		let current: StripQueueItem | null = null;
		let upNext: StripQueueItem[] = [];

		if (machineSnap) {
			const matchIndex = items.findIndex(
				(item) =>
					(machineSnap.rightName && matchesFencer(machineSnap.rightName, item.pairing)) ||
					(machineSnap.leftName && matchesFencer(machineSnap.leftName, item.pairing))
			);
			const pickedIndex = matchIndex >= 0 ? matchIndex : 0;
			const picked = items[pickedIndex];
			if (picked) {
				const matchedRight = picked.sides?.find((s) =>
					matchesFencer(machineSnap.rightName, s.name)
				);
				const matchedLeft = picked.sides?.find((s) => matchesFencer(machineSnap.leftName, s.name));
				const rightNation = machineSnap.rightNation || matchedRight?.nation || '';
				const leftNation = machineSnap.leftNation || matchedLeft?.nation || '';
				current = {
					...picked,
					live: true,
					machine: {
						...machineSnap,
						rightNation,
						leftNation,
						...(matchedRight?.pBlack ? { rightPBlack: true } : {}),
						...(matchedLeft?.pBlack ? { leftPBlack: true } : {})
					}
				};
				upNext = items.filter((_, i) => i !== pickedIndex).slice(0, 4);
			} else {
				const sides: StripQueueSide[] = [];
				if (machineSnap.rightName)
					sides.push({ name: machineSnap.rightName, nation: machineSnap.rightNation });
				if (machineSnap.leftName)
					sides.push({ name: machineSnap.leftName, nation: machineSnap.leftNation });
				current = {
					eventId: '',
					eventName: '',
					eventAddress: '',
					kind: 'de',
					label: machine?.context ?? '',
					pairing: [machineSnap.rightName, machineSnap.leftName].filter(Boolean).join(' vs '),
					...(sides.length ? { sides } : {}),
					progress: '',
					date: fallbackDate,
					time: '',
					referee: '',
					video: '',
					live: true,
					machine: machineSnap
				};
			}
		} else if (items.length > 0) {
			current = items[0] ?? null;
			upNext = items.slice(1, 5);
		}

		strips.push({ piste, current, upNext });
	}

	return strips.toSorted((a, b) => a.piste.localeCompare(b.piste, undefined, { numeric: true }));
}

export type PublicRefereeInput = {
	id: string;
	name: string;
	club?: string;
	nation?: string;
	category?: string;
	weapons?: string;
	desk?: boolean;
};

export type PublicRefereeAssignment = {
	date: string;
	time: string;
	piste: string;
	eventId: string;
	eventName: string;
	eventAddress: string;
	kind: 'pool' | 'de';
	label: string;
	detail: string;
	role: 'P' | 'V' | 'A';
	done: boolean;
};

export type PublicReferee = {
	key: string;
	name: string;
	club: string;
	nation: string;
	category: string;
	weapons: string[];
	current: PublicRefereeAssignment | null;
	assignments: PublicRefereeAssignment[];
};

const parseRefWeapons = (raw?: string) =>
	(raw ?? '')
		.split(/[\s,;/]+/)
		.map((s) => s.trim().toUpperCase())
		.filter(Boolean);

/**
 * Competition-wide public referee directory & live strip assignments derived from registered
 * non-desk referees (never emails or licences) and `where` assignments on drawn pools and DE bouts.
 */
export function publicRefereeRoster(
	state: State,
	events: readonly LiveTournamentCompetition[],
	roster: readonly PublicRefereeInput[] = [],
	options: { defaultDate?: string; nameOfFencer?: (fencer: Fencer) => string } = {}
): PublicReferee[] {
	const nameOf = options.nameOfFencer ?? defaultName;
	const fallbackDate = options.defaultDate?.trim() ?? '';
	const byId = new Map<string, PublicReferee>();
	const byName = new Map<string, PublicReferee>();
	const refs: PublicReferee[] = [];

	for (const entry of roster) {
		if (entry.desk) continue;
		const cleanName = printed(entry.name).trim();
		if (!cleanName) continue;
		const ref: PublicReferee = {
			key: entry.id || normName(cleanName),
			name: cleanName,
			club: entry.club?.trim() ?? '',
			nation: (entry.nation ?? '').trim().toUpperCase(),
			category: (entry.category ?? '').trim().toUpperCase(),
			weapons: parseRefWeapons(entry.weapons),
			current: null,
			assignments: []
		};
		refs.push(ref);
		if (entry.id) byId.set(entry.id, ref);
		byName.set(normName(cleanName), ref);
	}

	const ensureRef = (officialRaw: string | undefined, refereeRaw: string): PublicReferee | null => {
		const official = officialRaw?.trim() ?? '';
		const cleanName = printed(refereeRaw).trim();
		const known =
			(official ? byId.get(official) : undefined) ??
			(cleanName ? byName.get(normName(cleanName)) : undefined);
		if (known) return known;
		if (!cleanName) return null;
		const created: PublicReferee = {
			key: official || normName(cleanName),
			name: cleanName,
			club: '',
			nation: '',
			category: '',
			weapons: [],
			current: null,
			assignments: []
		};
		refs.push(created);
		if (official) byId.set(official, created);
		byName.set(normName(cleanName), created);
		return created;
	};

	for (const ev of events) {
		const evDate = ev.date?.trim() || fallbackDate;
		const evStages = stages(state, ev.id);
		const poolCount = evStages.filter((s) => s.kind === 'pools').length;

		for (const stage of evStages) {
			if (stage.kind === 'pools' && stage.drawn) {
				const roundPrefix = poolCount > 1 ? `R${stage.ordinal} ` : '';
				stage.drawn.pools.forEach((pool, index) => {
					const active = pool.bouts.filter((b) => !b.annulled);
					const done = active.length > 0 && pool.scored.length === active.length;
					const slots = pool.second
						? [
								{ where: pool.where, suffix: ' (P1)' },
								{ where: pool.second.where, suffix: ' (P2)' }
							]
						: [{ where: pool.where, suffix: '' }];
					for (const slot of slots) {
						const ref = ensureRef(slot.where.official, slot.where.referee);
						if (!ref) continue;
						ref.assignments.push({
							date: slot.where.date?.trim() || evDate,
							time: slot.where.time?.trim() ?? '',
							piste: slot.where.piste.trim(),
							eventId: ev.id,
							eventName: ev.name,
							eventAddress: ev.address,
							kind: 'pool',
							label: `${roundPrefix}Pool ${index + 1}${slot.suffix}`,
							detail: `${pool.fencers.length} ${isTeamCompetition(ev) ? 'teams' : 'fencers'}`,
							role: 'P',
							done
						});
					}
				});
			} else if (stage.kind === 'de' && stage.table && !stage.table.held) {
				for (const bout of tableauBouts(stage.table)) {
					if (bout.bye) continue;
					const topName = bout.top ? nameOf(bout.top.fencer) : '';
					const bottomName = bout.bottom ? nameOf(bout.bottom.fencer) : '';
					const detail =
						topName && bottomName ? `${topName} vs ${bottomName}` : topName || bottomName || 'TBD';
					const base = {
						date: bout.where.date?.trim() || evDate,
						time: bout.where.time?.trim() ?? '',
						piste: bout.where.piste.trim(),
						eventId: ev.id,
						eventName: ev.name,
						eventAddress: ev.address,
						kind: 'de' as const,
						label: bout.name,
						detail,
						done: Boolean(bout.winner)
					};
					const principal = ensureRef(bout.where.official, bout.where.referee);
					if (principal) principal.assignments.push({ ...base, role: 'P' });
					for (const assistant of bout.where.assistants ?? []) {
						const helper = ensureRef(assistant.official, assistant.referee);
						if (!helper) continue;
						helper.assignments.push({
							...base,
							role: assistant.role === 'V' ? 'V' : 'A'
						});
					}
				}
			}
		}
	}

	for (const ref of refs) {
		ref.assignments = ref.assignments.toSorted(
			(a, b) =>
				Number(a.done) - Number(b.done) ||
				a.date.localeCompare(b.date) ||
				clockRank(a.time) - clockRank(b.time) ||
				a.piste.localeCompare(b.piste, undefined, { numeric: true })
		);
		ref.current = ref.assignments.find((item) => !item.done) ?? null;
	}

	return refs.toSorted(
		(a, b) =>
			Number(!a.current) - Number(!b.current) ||
			b.assignments.length - a.assignments.length ||
			a.name.localeCompare(b.name)
	);
}

export type FollowedFencerSnapshot = {
	key: string;
	name: string;
	eventName: string;
	eventAddress: string;
	lines: readonly string[];
};

export type FencerAlert = {
	key: string;
	title: string;
	body: string;
	eventAddress: string;
};

/**
 * Compares consecutive snapshots of followed fencers and emits notifications only when an
 * already-tracked fencer's live status changes (never on the initial baseline snapshot).
 */
export function detectFencerAlerts(
	previous: readonly FollowedFencerSnapshot[],
	current: readonly FollowedFencerSnapshot[]
): FencerAlert[] {
	if (!previous.length) return [];
	const prevMap = new Map(previous.map((item) => [item.key, item]));
	const alerts: FencerAlert[] = [];
	for (const next of current) {
		const before = prevMap.get(next.key);
		if (!before) continue;
		const beforeJoined = before.lines.join('\n');
		const nextJoined = next.lines.join('\n');
		if (beforeJoined === nextJoined || !next.lines.length) continue;
		const beforeSet = new Set(before.lines);
		const changed = next.lines.find((line) => !beforeSet.has(line)) ?? next.lines[0] ?? '';
		if (!changed) continue;
		alerts.push({
			key: next.key,
			title: `${next.name} · ${next.eventName}`,
			body: changed,
			eventAddress: next.eventAddress
		});
	}
	return alerts;
}

export type TimetableFilter = {
	date?: string;
	eventId?: string;
	piste?: string;
	activeOnly?: boolean;
	query?: string;
};

/** Filters competition timetable rows by day, event, strip, completion state, and free-text query. */
export function filterTimetable(
	entries: readonly TimetableEntry[],
	filter: TimetableFilter
): TimetableEntry[] {
	const needle = filter.query ? normName(filter.query) : '';
	return entries.filter((entry) => {
		if (filter.date && entry.date !== filter.date) return false;
		if (filter.eventId && entry.eventId !== filter.eventId) return false;
		if (filter.piste && entry.piste.toLowerCase() !== filter.piste.toLowerCase()) return false;
		if (filter.activeOnly && entry.done) return false;
		if (needle) {
			const hay = normName(
				`${entry.eventName} ${entry.label} ${entry.detail} ${entry.referee} ${entry.piste}`
			);
			if (!hay.includes(needle)) return false;
		}
		return true;
	});
}

/**
 * Matches a spectator search query against an entrant's name, optional club, and optional team
 * squad member names, returning whether the entrant matched plus any matching squad member names.
 */
export function matchLiveEntrant(
	entrant: { name: string; club?: string; hidden?: boolean },
	query: string,
	options?: { matchClub?: boolean; members?: readonly { name: string; hidden?: boolean }[] }
): { matched: boolean; matchedMembers: string[] } {
	if (entrant.hidden) return { matched: false, matchedMembers: [] };
	const needle = normName(query);
	if (!needle) return { matched: false, matchedMembers: [] };
	const nameHit = normName(entrant.name).includes(needle);
	const clubHit = Boolean(
		options?.matchClub && entrant.club && normName(entrant.club).includes(needle)
	);
	const matchedMembers = (options?.members ?? [])
		.filter((member) => !member.hidden && normName(member.name).includes(needle))
		.map((member) => member.name);
	return {
		matched: nameHit || clubHit || matchedMembers.length > 0,
		matchedMembers
	};
}
