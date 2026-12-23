// Live piste scoreboard snapshots for StripView and multi-piste venue displays: protocol-agnostic
// types and log-derived state shared by @fency/cyrano, @fency/openpiste, and @fency/organizer.
import { initialSeeds, stages, tableauBouts } from '@fency/rules/competition';
import {
	isTeamCompetition,
	type CompetitionFormat,
	type CompetitionParticipants
} from '@fency/rules/events';
import { get, type MatchMeta, type State, type TeamLineup } from '@fency/rules/kept';
import { initialPair, pBlackSide } from '@fency/rules/tableau';
import {
	legFencers,
	teamMatchFromState,
	teamDefaultLineup,
	teamMembers,
	type LegNumber
} from '@fency/rules/team';

export type LiveSide = {
	name: string;
	nation: string;
	score: string;
	/** 'V', 'D', 'U', 'A', 'E', or ''. */
	status: string;
	yellow: boolean;
	red: boolean;
	/** On-target hit lamp lit on the scoring machine. */
	light: boolean;
	/** Off-target (white) lamp lit on the scoring machine. */
	white: boolean;
	/** Non-combativity P-card: '', '1'/'Y', '2'/'R', or '3'/'B'. */
	pcard: string;
	/** FIE t.124 passivity (P-black) tie-break advantage held by this side. */
	pBlack?: boolean;
};

export type LiveTeam = {
	leg: number;
	totalLegs: number;
	target: number;
	rightTeam: string;
	leftTeam: string;
};

export type LivePiste = {
	piste: string;
	/** 'F' fencing, 'H' halt, 'P' pause, 'E' ending, 'W' waiting, or ''. */
	state: string;
	/** 'F', 'E', 'S', or ''. */
	weapon: string;
	stopwatch: string;
	/** 'R', 'L', 'N', or ''. */
	priority: string;
	/** Human context for the bout, e.g. "Pool 1 · Bout 3" or "Table of 16". */
	context: string;
	right: LiveSide;
	left: LiveSide;
	/** Present for team relay matches (shows team names + active leg on StripView / venue TVs). */
	team?: LiveTeam;
	source: 'machine' | 'log';
	updatedAt: number;
};

const WEAPONS: Record<string, string> = { foil: 'F', epee: 'E', sabre: 'S' };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const emptySide = (name: string, nation: string, score = '', status = ''): LiveSide => ({
	name,
	nation,
	score,
	status,
	yellow: false,
	red: false,
	light: false,
	white: false,
	pcard: ''
});

function teamDisplayFromLog(
	state: State,
	eventId: string,
	matchId: string,
	stageHits: number,
	format: CompetitionFormat | undefined,
	rightTeam: { id: string; name: string; nation: string },
	leftTeam: { id: string; name: string; nation: string },
	finalHits: [number, number] | null,
	finalWinner: 'right' | 'left' | null
): {
	state: 'E' | 'F' | 'W';
	right: LiveSide;
	left: LiveSide;
	team?: LiveTeam;
} {
	const match = teamMatchFromState(state, eventId, matchId, format, stageHits);
	const hits = finalHits ?? (match.started ? match.score : null);
	const winner = finalWinner ?? (match.winner === 0 ? 'right' : match.winner === 1 ? 'left' : null);
	const done = finalWinner !== null || match.status === 'complete';
	const stateNow = done ? 'E' : match.started ? 'F' : 'W';
	// Several bouts of a best of 9 can be on at once, so no pair of fencers speaks for the match.
	// Show the teams and the bouts each has won.
	if (match.kind === 'best_of_9') {
		const side = (team: typeof rightTeam, index: 0 | 1, name: 'right' | 'left') =>
			emptySide(
				team.name,
				team.nation,
				hits ? String(hits[index]) : '',
				winner ? (winner === name ? 'V' : 'D') : 'U'
			);
		return {
			state: stateNow,
			right: side(rightTeam, 0, 'right'),
			left: side(leftTeam, 1, 'left')
		};
	}
	const { spec, relay } = match;
	const meta: MatchMeta = get(state, 'matchMeta', eventId, matchId) ?? {
		slots123: 0,
		pBlackAdvantage: null
	};
	const lineups: [TeamLineup | null, TeamLineup | null] = [
		get(state, 'lineup', eventId, matchId, 0) ?? teamDefaultLineup(state, eventId, rightTeam.id),
		get(state, 'lineup', eventId, matchId, 1) ?? teamDefaultLineup(state, eventId, leftTeam.id)
	];
	const LEG_NUMBERS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
	const activeIndex = done
		? Math.max(1, relay.legs.length) - 1
		: Math.min(spec.legs, relay.legs.length + 1) - 1;
	const activeLeg: LegNumber = LEG_NUMBERS[activeIndex] ?? 1;
	const resolved = legFencers(meta, lineups, activeLeg, spec);
	const rightRoster = new Map(teamMembers(state, eventId, rightTeam.id).map((m) => [m.id, m]));
	const leftRoster = new Map(teamMembers(state, eventId, leftTeam.id).map((m) => [m.id, m]));
	const rightMember = resolved.members[0] ? rightRoster.get(resolved.members[0]) : undefined;
	const leftMember = resolved.members[1] ? leftRoster.get(resolved.members[1]) : undefined;

	return {
		state: stateNow,
		right: emptySide(
			rightMember?.name || rightTeam.name,
			rightMember?.nation || rightTeam.nation,
			hits ? String(hits[0]) : '',
			winner ? (winner === 'right' ? 'V' : 'D') : 'U'
		),
		left: emptySide(
			leftMember?.name || leftTeam.name,
			leftMember?.nation || leftTeam.nation,
			hits ? String(hits[1]) : '',
			winner ? (winner === 'left' ? 'V' : 'D') : 'U'
		),
		team: {
			leg: activeLeg,
			totalLegs: spec.legs,
			target: activeLeg * spec.step,
			rightTeam: rightTeam.name,
			leftTeam: leftTeam.name
		}
	};
}

/**
 * Current bout on each assigned piste from the competition event log, so venue screens show
 * active bouts (and active team relay legs) even when no scoring machines are connected.
 */
export function fromLog(
	state: State,
	events: {
		id: string;
		weapon: string;
		title?: string;
		participants?: CompetitionParticipants;
		format?: CompetitionFormat;
	}[],
	updatedAt = Date.now()
): LivePiste[] {
	const found = new Map<string, LivePiste>();
	const setIf = (entry: LivePiste) => {
		const key = entry.piste.trim().toLowerCase();
		if (!key) return;
		const existing = found.get(key);
		// Prefer an active (unfenced) bout over an already-finished one on the same piste.
		if (!existing || (existing.state === 'E' && entry.state !== 'E')) found.set(key, entry);
	};

	for (const event of events) {
		const weapon = WEAPONS[event.weapon] ?? '';
		const prefix = event.title ? `${event.title} · ` : '';
		const team = isTeamCompetition({ participants: event.participants, format: event.format });
		const seeds = initialSeeds(state, event.id);
		for (const stage of stages(state, event.id)) {
			if (stage.kind === 'pools') {
				const drawn = stage.drawn;
				if (!drawn) continue;
				for (const [poolIndex, pool] of drawn.pools.entries()) {
					const slots = [
						{ num: 1 as const, where: pool.where },
						...(pool.second ? [{ num: 2 as const, where: pool.second.where }] : [])
					];
					for (const slot of slots) {
						const piste = slot.where.piste.trim();
						if (!piste) continue;
						const active = pool.bouts.filter(
							(bout) => !bout.annulled && (!pool.second || bout.piste === slot.num)
						);
						const next = active.find((bout) => !bout.result);
						const shown = next ?? active.at(-1);
						if (!shown) continue;
						const boutNum = active.indexOf(shown) + 1;
						const context = `${prefix}Pool ${poolIndex + 1} · ${boutNum}/${active.length}`;
						if (team) {
							const disp = teamDisplayFromLog(
								state,
								event.id,
								shown.key,
								stage.spec.hits,
								event.format,
								shown.right,
								shown.left,
								shown.result?.hits ?? null,
								shown.result?.winner ?? null
							);
							setIf({
								piste,
								state: disp.state,
								weapon,
								stopwatch: '',
								priority: '',
								context,
								right: disp.right,
								left: disp.left,
								...(disp.team ? { team: disp.team } : {}),
								source: 'log',
								updatedAt
							});
							continue;
						}
						const done = !!shown.result;
						setIf({
							piste,
							state: done ? 'E' : 'W',
							weapon,
							stopwatch: '',
							priority: '',
							context,
							right: emptySide(
								shown.right.name,
								shown.right.nation,
								shown.result ? String(shown.result.hits[0]) : '',
								shown.result ? (shown.result.winner === 'right' ? 'V' : 'D') : 'U'
							),
							left: emptySide(
								shown.left.name,
								shown.left.nation,
								shown.result ? String(shown.result.hits[1]) : '',
								shown.result ? (shown.result.winner === 'left' ? 'V' : 'D') : 'U'
							),
							source: 'log',
							updatedAt
						});
					}
				}
				continue;
			}
			const table = stage.table;
			if (!table) continue;
			const bouts = tableauBouts(table);
			for (const bout of bouts) {
				const piste = bout.where.piste.trim();
				if (!piste || bout.bye || !bout.top || !bout.bottom) continue;
				const context = `${prefix}${bout.name}`;
				const done = !!bout.winner;
				const matchMeta = team
					? get(state, 'matchMeta', event.id, `${table.id}/${bout.key}`)
					: undefined;
				const fav = done
					? null
					: (matchMeta?.pBlackAdvantage ??
						pBlackSide(initialPair(seeds, bout.top.fencer.id, bout.bottom.fencer.id)));
				if (team) {
					const disp = teamDisplayFromLog(
						state,
						event.id,
						`${table.id}/${bout.key}`,
						stage.spec.hits,
						event.format,
						bout.top.fencer,
						bout.bottom.fencer,
						bout.hits,
						bout.winner && (bout.winner === 'top' ? 'right' : 'left')
					);
					setIf({
						piste,
						state: disp.state,
						weapon,
						stopwatch: '',
						priority: '',
						context,
						right: fav === 0 ? { ...disp.right, pBlack: true } : disp.right,
						left: fav === 1 ? { ...disp.left, pBlack: true } : disp.left,
						...(disp.team ? { team: disp.team } : {}),
						source: 'log',
						updatedAt
					});
					continue;
				}
				setIf({
					piste,
					state: done ? 'E' : 'W',
					weapon,
					stopwatch: '',
					priority: '',
					context,
					right: {
						...emptySide(
							bout.top.fencer.name,
							bout.top.fencer.nation,
							bout.hits ? String(bout.hits[0]) : '',
							done ? (bout.winner === 'top' ? 'V' : 'D') : 'U'
						),
						...(fav === 0 ? { pBlack: true } : {})
					},
					left: {
						...emptySide(
							bout.bottom.fencer.name,
							bout.bottom.fencer.nation,
							bout.hits ? String(bout.hits[1]) : '',
							done ? (bout.winner === 'bottom' ? 'V' : 'D') : 'U'
						),
						...(fav === 1 ? { pBlack: true } : {})
					},
					source: 'log',
					updatedAt
				});
			}
		}
	}
	return [...found.values()].toSorted((a, b) =>
		a.piste.localeCompare(b.piste, undefined, { numeric: true })
	);
}

const sameNameOrLast = (a: string, b: string) => {
	const na = a.trim().toLowerCase();
	const nb = b.trim().toLowerCase();
	if (!na || !nb) return false;
	if (na === nb) return true;
	const ta = na.split(/\s+/);
	const tb = nb.split(/\s+/);
	const la = ta.at(-1) ?? '';
	const lb = tb.at(-1) ?? '';
	return (la.length >= 2 && tb.includes(la)) || (lb.length >= 2 && ta.includes(lb));
};

/**
 * Overlay fresh machine snapshots (Cyrano or OpenPiste) onto log-derived pistes. Machine packets
 * win on live scores, clock, lights, cards, and priority; log context & team names enrich headings.
 */
export function mergeLive(
	machinePistes: LivePiste[],
	logPistes: LivePiste[],
	now = Date.now(),
	ttlMs = 120_000
): LivePiste[] {
	const merged = new Map<string, LivePiste>();
	for (const piste of logPistes) merged.set(piste.piste.trim().toLowerCase(), piste);
	for (const piste of machinePistes) {
		if (!piste.piste.trim() || now - piste.updatedAt > ttlMs) continue;
		const key = piste.piste.trim().toLowerCase();
		const fallback = merged.get(key);
		const team: LiveTeam | undefined =
			piste.team && fallback?.team
				? {
						leg: piste.team.leg || fallback.team.leg,
						totalLegs: fallback.team.totalLegs,
						target:
							(piste.team.leg || fallback.team.leg) *
							Math.round(fallback.team.target / Math.max(1, fallback.team.leg)),
						rightTeam: piste.team.rightTeam || fallback.team.rightTeam,
						leftTeam: piste.team.leftTeam || fallback.team.leftTeam
					}
				: (piste.team ?? fallback?.team);
		const rightTeamOrName = piste.team?.rightTeam || piste.right.name;
		const leftTeamOrName = piste.team?.leftTeam || piste.left.name;
		const fbRight = fallback?.team?.rightTeam || fallback?.right.name || '';
		const fbLeft = fallback?.team?.leftTeam || fallback?.left.name || '';
		const straight =
			fallback &&
			sameNameOrLast(rightTeamOrName, fbRight) &&
			sameNameOrLast(leftTeamOrName, fbLeft);
		const swapped =
			fallback &&
			!straight &&
			sameNameOrLast(rightTeamOrName, fbLeft) &&
			sameNameOrLast(leftTeamOrName, fbRight);
		const rightPBlack =
			piste.right.pBlack ??
			(straight ? fallback.right.pBlack : swapped ? fallback.left.pBlack : undefined);
		const leftPBlack =
			piste.left.pBlack ??
			(straight ? fallback.left.pBlack : swapped ? fallback.right.pBlack : undefined);
		merged.set(key, {
			...piste,
			right: rightPBlack ? { ...piste.right, pBlack: true } : piste.right,
			left: leftPBlack ? { ...piste.left, pBlack: true } : piste.left,
			context: fallback?.context || piste.context,
			...(team ? { team } : {})
		});
	}
	return [...merged.values()].toSorted((a, b) =>
		a.piste.localeCompare(b.piste, undefined, { numeric: true })
	);
}

const str = (value: unknown, max: number) =>
	typeof value === 'string' ? value.trim().slice(0, max) : '';
const num = (value: unknown, min: number, max: number) =>
	typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : 0;
const bool = (value: unknown) => value === true;
const pick = (raw: object, key: string): unknown => Reflect.get(raw, key);

function readSide(raw: unknown): LiveSide | null {
	if (!raw || typeof raw !== 'object') return null;
	return {
		name: str(pick(raw, 'name'), 60),
		nation: str(pick(raw, 'nation'), 3).toUpperCase(),
		score: str(pick(raw, 'score'), 3),
		status: str(pick(raw, 'status'), 1),
		yellow: bool(pick(raw, 'yellow')),
		red: bool(pick(raw, 'red')),
		light: bool(pick(raw, 'light')),
		white: bool(pick(raw, 'white')),
		pcard: str(pick(raw, 'pcard'), 2)
	};
}

function readTeam(raw: unknown): LiveTeam | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const leg = num(pick(raw, 'leg'), 1, 9);
	const totalLegs = num(pick(raw, 'totalLegs'), 1, 9);
	const target = num(pick(raw, 'target'), 1, 99);
	if (!leg || !totalLegs || !target) return undefined;
	return {
		leg,
		totalLegs,
		target,
		rightTeam: str(pick(raw, 'rightTeam'), 60),
		leftTeam: str(pick(raw, 'leftTeam'), 60)
	};
}

/** Validate and bound an untrusted LivePiste payload posted from the desktop app. */
export function readLivePiste(raw: unknown, now = Date.now()): LivePiste | null {
	if (!raw || typeof raw !== 'object') return null;
	const piste = str(pick(raw, 'piste'), 40);
	const right = readSide(pick(raw, 'right'));
	const left = readSide(pick(raw, 'left'));
	if (!piste || !right || !left) return null;
	const team = readTeam(pick(raw, 'team'));
	return {
		piste,
		state: str(pick(raw, 'state'), 1),
		weapon: str(pick(raw, 'weapon'), 1),
		stopwatch: str(pick(raw, 'stopwatch'), 8),
		priority: str(pick(raw, 'priority'), 1),
		context: str(pick(raw, 'context'), 80),
		right,
		left,
		...(team ? { team } : {}),
		source: 'machine',
		updatedAt: now
	};
}

/** Filter a list of pistes by an optional comma-separated selection (case-insensitive). */
export function selectPistes(pistes: LivePiste[], wanted: string[]) {
	if (!wanted.length) return pistes;
	return pistes.filter((one) => wanted.some((name) => same(one.piste, name)));
}
