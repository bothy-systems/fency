import { internationalTeamEntry, veteranTeamEntry } from './entry-defaults.ts';
// Team fencing rules engine: FIE 45-touch relays (o.97–o.102, t.41, t.124), Best-of-9 / Winton
// Cup matches, BUCS 3-weapon 135-touch fixtures (FEN 9–21), and season leagues.
// Pure functions over domain records and the competition CRDT log (./kept.ts): zero UI or I/O.
import {
	LOCAL_RULES,
	type Regulations,
	type Round,
	compareRank,
	written,
	competitionRegulations,
	initialSeeds,
	stages,
	tableauBouts
} from './competition.ts';
import { birthYear } from './age-groups.ts';
import { canonicalJson } from './backup.ts';
import { fencerKey, type CompetitionFormat, type Weapon } from './events.ts';
import {
	get,
	keyOf,
	PLACES,
	type BestOfNineLegRecord,
	type FixtureApproval,
	type FixtureRecord,
	type LeagueConfig,
	type LeagueTieBreaker,
	type MatchMeta,
	type MemberDetails,
	type RelayLegRecord,
	type State,
	type TeamDetails,
	type TeamLineup
} from './kept.ts';
import { checkScore } from './ranking.ts';
import { at, sure } from './sure.ts';

export type TeamSide = 0 | 1;
export type LegNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type StarterIndex = 0 | 1 | 2;
export type RelaySlot = 1 | 2 | 3 | 4 | 5 | 6;

/** Minimal competitor contract shared by individual fencers and teams across pools/DE/seeding. */
export type Entrant = {
	id: string;
	name: string;
	club: string;
	nation: string;
	rank: number | null;
	second?: number;
	third?: number;
	fourth?: number;
	fifth?: number;
	present: boolean;
	hidden?: boolean;
};

export type Team = TeamDetails & {
	id: string;
	present: boolean;
};

export type TeamMember = MemberDetails & {
	id: string;
	teamId: string;
	name: string;
	present: boolean;
};

export type RosterPolicy =
	| { kind: 'fie_locked'; minStarters: 3; maxRoster: 4 }
	| { kind: 'bucs_squad'; minSquad: 3; allowDoubling: true }
	| { kind: 'open_squad'; minStarters: number; maxRoster?: number };

export type Substitution = NonNullable<MatchMeta['sub0']>;

/** Canonical FIE o.99.2–3 nine-leg relay order: `[slotOn123Side, slotOn456Side]`. */
export const RELAY_ORDER: readonly [1 | 2 | 3, 4 | 5 | 6][] = [
	[3, 6], // Leg 1 -> target 5
	[1, 5], // Leg 2 -> target 10
	[2, 4], // Leg 3 -> target 15
	[1, 6], // Leg 4 -> target 20
	[3, 4], // Leg 5 -> target 25
	[2, 5], // Leg 6 -> target 30
	[1, 4], // Leg 7 -> target 35
	[2, 6], // Leg 8 -> target 40
	[3, 5] // Leg 9 -> target 45
] as const;

/** Four-leg 20-touch relay order (2x2 youth / para relays). */
export const RELAY_ORDER_4: readonly [1 | 2 | 3, 4 | 5 | 6][] = [
	[2, 5], // Leg 1 -> target 5
	[1, 4], // Leg 2 -> target 10
	[1, 5], // Leg 3 -> target 15
	[2, 4] // Leg 4 -> target 20
] as const;

/** Shortened six-leg relay. Veteran Worlds use nine legs under FIE o.119.2. */
export const RELAY_ORDER_6: readonly [1 | 2 | 3, 4 | 5 | 6][] = RELAY_ORDER.slice(0, 6);

/** Eight-leg 40-touch relay order (IWAS / para 40-touch relay). */
export const RELAY_ORDER_8: readonly [1 | 2 | 3, 4 | 5 | 6][] = RELAY_ORDER.slice(0, 8);

/** USFA CBA nine-leg relay order (3=C, 2=B, 1=A vs 6=Z, 5=Y, 4=X). */
export const RELAY_ORDER_CBA: readonly [1 | 2 | 3, 4 | 5 | 6][] = [
	[3, 6],
	[2, 5],
	[1, 4],
	[2, 6],
	[3, 4],
	[1, 5],
	[2, 4],
	[1, 6],
	[3, 5]
] as const;

export type RelayLegsCount = 4 | 6 | 8 | 9;

export type RelaySpec = {
	kind: 'relay';
	tacticalReturn?: boolean;
	/** Reserves, and so substitutions, a team may use in a match (o.99.5, o.119.2.c). One if absent. */
	reserves?: number;
	/** At least one of the three reaches this age in the year (o.119.2). */
	teamOlder?: number;
	legs: RelayLegsCount;
	step: number;
	legSeconds: number;
	allowPenaltyOverTarget: boolean;
	pCardRule: 'fie_2026' | 'none';
	/** Custom bout order `[slot123, slot456]` per leg; defaults to standard order for `legs`. */
	order?: readonly [1 | 2 | 3, 4 | 5 | 6][];
	/** Optional gender requirement per starter slot (for mixed-gender team relays). */
	slotGenders?: readonly ('men' | 'women')[];
};

/** FIE t.41.1–4 sets the cumulative targets, leg duration and penalty exception. */
export const FIE_RELAY_SPEC: RelaySpec = {
	kind: 'relay',
	legs: 9,
	step: 5,
	legSeconds: 180,
	allowPenaltyOverTarget: true,
	pCardRule: 'fie_2026'
};

export const PARA_40_RELAY_SPEC: RelaySpec = {
	kind: 'relay',
	legs: 8,
	step: 5,
	legSeconds: 180,
	allowPenaltyOverTarget: true,
	pCardRule: 'fie_2026'
};

export const SHORT_RELAY_SPEC: RelaySpec = {
	kind: 'relay',
	legs: 6,
	step: 5,
	legSeconds: 180,
	allowPenaltyOverTarget: true,
	pCardRule: 'fie_2026'
};

export const PARA_20_RELAY_SPEC: RelaySpec = {
	kind: 'relay',
	legs: 4,
	step: 5,
	legSeconds: 180,
	allowPenaltyOverTarget: true,
	pCardRule: 'fie_2026'
};

export const USFA_CBA_RELAY_SPEC: RelaySpec = {
	kind: 'relay',
	legs: 9,
	step: 5,
	legSeconds: 180,
	allowPenaltyOverTarget: true,
	pCardRule: 'fie_2026',
	order: RELAY_ORDER_CBA
};

export const MIXED_6_RELAY_SPEC: RelaySpec = {
	kind: 'relay',
	legs: 6,
	step: 5,
	legSeconds: 180,
	allowPenaltyOverTarget: true,
	pCardRule: 'fie_2026',
	slotGenders: ['women', 'men', 'women']
};

/** Maps a team event round hit target (`20`, `30`, `40`, `45`) to its standard relay spec. */
export function relaySpecForHits(hits: number): RelaySpec {
	if (hits === 20) return PARA_20_RELAY_SPEC;
	if (hits === 30) return SHORT_RELAY_SPEC;
	if (hits === 40) return PARA_40_RELAY_SPEC;
	return FIE_RELAY_SPEC;
}

/** The drawn stage a team match belongs to, found by its actual draw identity. */
function stageForMatch(
	state: State,
	event: string,
	matchId: string
): { hits: number; policy: Regulations } | undefined {
	const rounds = get(state, 'rounds', event) ?? [];
	let pool = 0,
		de = 0;
	for (const round of rounds) {
		if (round.kind === 'cut') continue;
		const draw =
			round.kind === 'pools'
				? get(state, 'pools', event, ++pool)
				: get(state, 'tableau', event, ++de);
		if (!draw) continue;
		const prefix = round.kind === 'pools' ? `event/${event}/bout/${draw.id ?? ''}/` : `${draw.id}/`;
		if (!matchId.startsWith(prefix)) continue;
		return {
			hits: round.hits,
			policy: draw.basis?.regulations ?? competitionRegulations(state, event)
		};
	}
	return undefined;
}

/**
 * Resolve the stage by its actual draw identity. A competition may run
 * shorter pools and longer knockout matches. Older loose matches use 45.
 */
export function relaySpecForMatch(
	state: State,
	event: string,
	matchId: string,
	fallbackHits = 45
): RelaySpec {
	const stage = stageForMatch(state, event, matchId);
	if (!stage) return relaySpecForHits(fallbackHits);
	return {
		...relaySpecForHits(stage.hits),
		tacticalReturn: stage.policy.tacticalReturn ?? false,
		...(stage.policy.reserves && { reserves: stage.policy.reserves }),
		...(stage.policy.teamOlder && { teamOlder: stage.policy.teamOlder })
	};
}

export type BestOfNineSpec = {
	kind: 'best_of_9';
	boutHits: number;
	stopAtFiveWins: boolean;
	/** Whether a starter replaced tactically may come back once (o.99.5). */
	tacticalReturn?: boolean;
};

export const KNOCKOUT_BEST_OF_9_SPEC: BestOfNineSpec = {
	kind: 'best_of_9',
	boutHits: 5,
	stopAtFiveWins: true
};

export const WINTON_BEST_OF_9_SPEC: BestOfNineSpec = {
	kind: 'best_of_9',
	boutHits: 5,
	stopAtFiveWins: false
};

/** `round.hits` for a best-of-9 stage: the most bouts one team can win there. */
export const BEST_OF_9_ALL_BOUTS = 9;
export const BEST_OF_9_FIRST_TO_FIVE = 5;

/**
 * Maps a best-of-9 stage's `round.hits` to its spec, as `relaySpecForHits` does for relays.
 * 5 stops at five wins (5–0 to 5–4). Anything else fences all nine bouts (5–4 to 9–0).
 */
export function bestOfNineSpecForHits(hits: number): BestOfNineSpec {
	return hits === BEST_OF_9_FIRST_TO_FIVE ? KNOCKOUT_BEST_OF_9_SPEC : WINTON_BEST_OF_9_SPEC;
}

export const BUCS_WEAPONS: readonly Weapon[] = ['foil', 'epee', 'sabre'] as const;

export const WINTON_SUBMATCHES: readonly {
	key: string;
	weapon: Weapon;
	gender: 'men' | 'women';
}[] = [
	{ key: 'men_foil', weapon: 'foil', gender: 'men' },
	{ key: 'women_foil', weapon: 'foil', gender: 'women' },
	{ key: 'men_epee', weapon: 'epee', gender: 'men' },
	{ key: 'women_epee', weapon: 'epee', gender: 'women' },
	{ key: 'men_sabre', weapon: 'sabre', gender: 'men' },
	{ key: 'women_sabre', weapon: 'sabre', gender: 'women' }
] as const;

export const BUCS_LEAGUE_CONFIG: LeagueConfig = {
	meetings: 2,
	points: {
		win: 3,
		draw: 0,
		loss: 0,
		walkoverWin: 3,
		walkoverLoss: -3,
		voidMatch: 0
	},
	tieBreakers: ['points', 'wins', 'weapons_won', 'indicator', 'scored', 'head_to_head']
};

export const WINTON_LEAGUE_CONFIG: LeagueConfig = {
	meetings: 1,
	points: {
		win: 1,
		draw: 0.5,
		loss: 0,
		walkoverWin: 1,
		walkoverLoss: 0,
		voidMatch: 0
	},
	tieBreakers: ['points', 'wins', 'weapons_won', 'head_to_head', 'indicator', 'scored']
};

/** Default tournament rounds for a new FIE 45-touch team event: straight DE to 45, places 1–8 fenced. */
export const DEFAULT_TEAM_ROUNDS = [{ kind: 'de' as const, hits: 45, third: true, placement: 8 }];

/** Default rounds for a new best-of-9 team event: the same bracket, every match fenced to nine bouts. */
export const DEFAULT_BEST_OF_9_ROUNDS = [
	{ kind: 'de' as const, hits: BEST_OF_9_ALL_BOUTS, third: true, placement: 8 }
];

/** Local rules, plus the one tactical return that o.99.5 allows. The Format tab can turn it off. */
export const BEST_OF_9_RULES: Regulations = { ...LOCAL_RULES, tacticalReturn: true };

export const defaultTeamRegulations = (format: CompetitionFormat | undefined): Regulations =>
	format === 'best_of_9' ? BEST_OF_9_RULES : LOCAL_RULES;

export function defaultTeamRounds(format: CompetitionFormat | undefined): Round[] {
	return format === 'best_of_9' ? DEFAULT_BEST_OF_9_ROUNDS : DEFAULT_TEAM_ROUNDS;
}

// Organisation o.29, o.41.3, o.57, o.61.6. The delegation limit counts teams.
function internationalTeam(competitionClass: string, fixed: number, band: number): Regulations {
	return {
		...LOCAL_RULES,
		authority: 'FIE',
		competitionClass,
		edition: '2026-12',
		reportDays: 10,
		medicalMinutes: 5,
		entryChecks: { ...internationalTeamEntry },
		tacticalReturn: true,
		teamDraw: { fixed, band }
	};
}
// Organisation o.99.10 (a ten-minute rest) and o.105 (video from T16), Technical t.51, which
// applies t.50.3–7's neutral referees to teams (December 2026).
const internationalTeamDe: Round = {
	kind: 'de',
	hits: 45,
	third: true,
	placement: 16,
	judgesFrom: 2,
	videoFrom: 16,
	minimumRest: 10,
	quarterNeutral: true
};
// o.119 (December 2026). The table follows the two best individual places. Two reserves may each
// come on once and nobody replaced returns, so there is no tactical return. Video isn't mandatory.
const { videoFrom: _, ...veteranTeamDe } = internationalTeamDe;
const { tacticalReturn: __, ...veteranTeam } = internationalTeam('', 0, 1);
const veteranTeamRules = (
	competitionClass: string,
	older: number,
	entryChecks: Regulations['entryChecks']
): Regulations => ({
	...veteranTeam,
	competitionClass,
	entryChecks,
	reserves: 2,
	teamOlder: older,
	teamSeedPlaces: 2
});
export const TEAM_FORMAT_PRESETS = [
	{
		id: 'team_world_cup',
		regulations: internationalTeam('team_world_cup', 4, 2),
		label: 'FIE World Cup',
		rounds: [internationalTeamDe]
	},
	{
		id: 'team_worlds',
		regulations: internationalTeam('team_worlds', 0, 1),
		label: 'FIE World Championships',
		rounds: [internationalTeamDe]
	},
	{
		id: 'team_veterans',
		regulations: veteranTeamRules('team_veterans', 50, veteranTeamEntry(40, 60)),
		label: 'FIE Veterans (40–59)',
		rounds: [veteranTeamDe]
	},
	{
		id: 'team_grand_veterans',
		regulations: veteranTeamRules('team_grand_veterans', 70, veteranTeamEntry(60)),
		label: 'FIE Grand Veterans (60+)',
		rounds: [veteranTeamDe]
	},
	{
		regulations: LOCAL_RULES,
		id: 'team_de_8' as const,
		label: 'DE · Places 1–8',
		rounds: [{ kind: 'de' as const, hits: 45, third: true, placement: 8 }]
	},
	{
		regulations: LOCAL_RULES,
		id: 'team_de_16' as const,
		label: 'DE · Places 1–16',
		rounds: [{ kind: 'de' as const, hits: 45, third: true, placement: 16 }]
	},
	{
		regulations: LOCAL_RULES,
		id: 'team_pools_de_8' as const,
		label: 'Pools → DE · Places 1–8',
		rounds: [
			{ kind: 'pools' as const, hits: 45 },
			{ kind: 'de' as const, hits: 45, third: true, placement: 8 }
		]
	},
	{
		regulations: LOCAL_RULES,
		id: 'team_de_bronze' as const,
		label: 'DE + Bronze',
		rounds: [{ kind: 'de' as const, hits: 45, third: true }]
	}
] as const;

export const BEST_OF_9_FORMAT_PRESETS = [
	{
		regulations: BEST_OF_9_RULES,
		id: 'best_of_9_de_8' as const,
		label: 'DE · Places 1–8',
		rounds: DEFAULT_BEST_OF_9_ROUNDS
	},
	{
		regulations: BEST_OF_9_RULES,
		id: 'best_of_9_pools_de_8' as const,
		label: 'Pools → DE · Places 1–8',
		rounds: [
			{ kind: 'pools' as const, hits: BEST_OF_9_ALL_BOUTS },
			{ kind: 'de' as const, hits: BEST_OF_9_ALL_BOUTS, third: true, placement: 8 }
		]
	},
	{
		regulations: BEST_OF_9_RULES,
		id: 'best_of_9_pools_de_first_to_5' as const,
		label: 'Pools → DE first to 5 wins',
		rounds: [
			{ kind: 'pools' as const, hits: BEST_OF_9_ALL_BOUTS },
			{ kind: 'de' as const, hits: BEST_OF_9_FIRST_TO_FIVE, third: true, placement: 8 }
		]
	}
] as const;

/** The one-click presets for a team event's match format. */
export const teamFormatPresets = (format: CompetitionFormat | undefined) =>
	format === 'best_of_9' ? BEST_OF_9_FORMAT_PRESETS : TEAM_FORMAT_PRESETS;

export function matchingTeamPreset(
	rounds: Round[],
	regulations: Regulations,
	format?: CompetitionFormat
) {
	const current = canonicalJson([rounds, regulations]);
	return (
		teamFormatPresets(format).find((p) => canonicalJson([p.rounds, p.regulations]) === current)
			?.id ?? null
	);
}

const CAPTAIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Normalises user-typed captain access codes (uppercase, strips spaces and punctuation). */
export function normalizeCaptainCode(raw: string): string {
	return raw
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, '')
		.slice(0, 8);
}

/**
 * A cryptographically secure uniform value in [0, 1). The code alphabet has 32 symbols, which
 * divides 2^32 evenly, so flooring this into it is unbiased. Captain codes gate team control, so
 * they must not come from the predictable Math.random sequence.
 */
const secureUnit = (): number => {
	const buf = new Uint32Array(1);
	crypto.getRandomValues(buf);
	return (buf[0] ?? 0) / 0x1_0000_0000;
};

/** Generates a 4-character human-friendly captain access code avoiding 0/O/1/I ambiguity. */
export function generateCaptainCode(
	existing?: ReadonlySet<string>,
	random: () => number = secureUnit
): string {
	for (let attempt = 0; attempt < 32; attempt++) {
		let code = '';
		for (let i = 0; i < 4; i++) {
			const idx = Math.floor(random() * CAPTAIN_CODE_ALPHABET.length);
			code += CAPTAIN_CODE_ALPHABET[idx] ?? 'K';
		}
		if (!existing?.has(code)) return code;
	}
	return 'K7P2';
}

export const teamKeys = {
	team: (event: string, team: string) => keyOf('team', event, team),
	member: (event: string, team: string, member: string) => keyOf('member', event, team, member),
	memberPresent: (event: string, team: string, member: string) =>
		keyOf('memberPresent', event, team, member),
	defaultLineup: (event: string, team: string) => keyOf('defaultLineup', event, team),
	matchMeta: (event: string, match: string) => keyOf('matchMeta', event, match),
	lineup: (event: string, match: string, side: TeamSide) => keyOf('lineup', event, match, side),
	leg: (event: string, match: string, leg: LegNumber) => keyOf('leg', event, match, leg),
	boutLeg: (event: string, match: string, leg: LegNumber) => keyOf('boutLeg', event, match, leg),
	fixture: (event: string, fixture: string) => keyOf('fixture', event, fixture),
	approval: (event: string, fixture: string, side: TeamSide) =>
		keyOf('approval', event, fixture, side),
	league: (event: string) => keyOf('league', event)
};

/** A team's saved pre-draw / default 1-2-3 + reserve lineup, if the captain has set one. */
export function teamDefaultLineup(state: State, event: string, teamId: string): TeamLineup | null {
	return get(state, 'defaultLineup', event, teamId) ?? null;
}

// ---------------------------------------------------------------------------
// Layer 1: Squads, Members & Team Seeding
// ---------------------------------------------------------------------------

/** Every team entered in an event, sorted by team name. */
export function teams(state: State, event: string): Team[] {
	const prefix = teamKeys.team(event, '');
	const list: Team[] = [];
	for (const key of state.keys()) {
		if (!key.startsWith(prefix)) continue;
		const id = key.slice(prefix.length);
		const info = get(state, 'team', event, id);
		if (!info) continue;
		list.push({
			id,
			...info,
			present: get(state, 'present', event, id) === true
		});
	}
	return list.toSorted(
		(a, b) =>
			a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)
	);
}

/** Members of one team (or every team in the event when `teamId` is omitted), sorted by family name. */
export function teamMembers(state: State, event: string, teamId?: string): TeamMember[] {
	const prefix = teamId ? `event/${event}/member/${teamId}/` : `event/${event}/member/`;
	const list: TeamMember[] = [];
	for (const key of state.keys()) {
		if (!key.startsWith(prefix)) continue;
		const tail = key.slice(`event/${event}/member/`.length);
		const slash = tail.indexOf('/');
		if (slash <= 0) continue;
		const tid = tail.slice(0, slash);
		const mid = tail.slice(slash + 1);
		if (!mid || (teamId && tid !== teamId)) continue;
		const info = get(state, 'member', event, tid, mid);
		if (!info) continue;
		list.push({
			id: mid,
			teamId: tid,
			...info,
			name: written(info),
			present: get(state, 'memberPresent', event, tid, mid) === true
		});
	}
	const by = (m: TeamMember) => `${m.family} ${m.given}`;
	return list.toSorted(
		(a, b) =>
			by(a).localeCompare(by(b), undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)
	);
}

/** All distinct clubs represented by a team (its own club plus every member's club), for referee conflict checks. */
export function teamClubs(
	team: Pick<Team, 'club'>,
	members: readonly Pick<TeamMember, 'club'>[]
): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const raw of [team.club, ...members.map((m) => m.club)]) {
		const trimmed = raw.trim();
		const norm = trimmed.toLowerCase().replaceAll(/\s+/g, ' ');
		if (!norm || seen.has(norm)) continue;
		seen.add(norm);
		result.push(trimmed);
	}
	return result;
}

/**
 * Computes deterministic team ranks from the sum of each team's top 3 members' individual rankings
 * for club events. Missing primary rankings receive penalty `maxRank + 1`. For FIE team
 * ranking and the World Cup draw, see drawFieTeamSeeds.
 */
export function seedTeamsByMembers(
	teamList: readonly Pick<Team, 'id' | 'name' | 'rank'>[],
	membersByTeam: ReadonlyMap<
		string,
		readonly Pick<TeamMember, 'rank' | 'second' | 'third' | 'fourth' | 'fifth'>[]
	>
): Map<string, number> {
	let maxRank = 0;
	for (const members of membersByTeam.values()) {
		for (const member of members) {
			if (member.rank && member.rank > maxRank) maxRank = member.rank;
		}
	}
	const penalty = maxRank + 1;
	const scored = teamList.map((team) => {
		const members = (membersByTeam.get(team.id) ?? []).toSorted(compareRank);
		const rankAt = (i: number) => {
			const m = members[i];
			return m && m.rank ? m.rank : penalty;
		};
		const r0 = rankAt(0);
		const r1 = rankAt(1);
		const r2 = rankAt(2);
		const rankedCount = members.filter((m) => PLACES.some((p) => Boolean(m[p]))).length;
		return { id: team.id, explicit: team.rank, sum: r0 + r1 + r2, best: r0, rankedCount };
	});

	scored.sort((a, b) => {
		if (a.explicit !== null && b.explicit !== null) return a.explicit - b.explicit;
		if (a.explicit !== null) return -1;
		if (b.explicit !== null) return 1;
		if (a.rankedCount === 0 && b.rankedCount === 0) return 0;
		if (a.rankedCount === 0) return 1;
		if (b.rankedCount === 0) return -1;
		return a.sum - b.sum || a.best - b.best || b.rankedCount - a.rankedCount;
	});

	const out = new Map<string, number>();
	let currentRank = 1;
	scored.forEach((entry, index) => {
		if (entry.explicit === null && entry.rankedCount === 0) return;
		const prev = scored[index - 1];
		const tied =
			prev &&
			prev.explicit === entry.explicit &&
			(entry.explicit !== null ||
				(prev.sum === entry.sum &&
					prev.best === entry.best &&
					prev.rankedCount === entry.rankedCount));
		if (!tied) currentRank = index + 1;
		out.set(entry.id, currentRank);
	});
	return out;
}

const normName = (value: string) =>
	value
		.normalize('NFD')
		.replaceAll(/\p{M}/gu, '')
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

/**
 * Seeds teams from individual results. For zonals (FIE o.42.4, o.102.2) this fallback
 * applies only to teams without an official ranking. The tie-break below is local policy.
 * Match members by ID, licence, or normalized name. Sum the best three places
 * (placing missing members after the last result), and break ties by best single place.
 * o.119.2.b takes the best two (`count`), whose places may come from two age groups' events:
 * pass both lists joined. o.119.2.a puts a fencer without a place after the last one.
 */
export function seedTeamsFromIndividualPlaces(
	teamList: readonly Team[],
	membersByTeam: ReadonlyMap<string, readonly TeamMember[]>,
	individualPlaces: readonly {
		place: number;
		fencer: { id: string; name: string; licence?: string; nation?: string };
	}[],
	tieBreak: 'best' | 'sum' = 'best',
	count = 3
): Map<string, number> {
	type Result = (typeof individualPlaces)[number];
	let penalty = tieBreak === 'sum' ? 1 : individualPlaces.length + 1;
	const byId = new Map<string, Result>();
	const byLicence = new Map<string, Result | null>();
	const byName = new Map<string, Result | null>();
	for (const row of individualPlaces) {
		// A partial classification can have gaps in its places.
		penalty = Math.max(penalty, row.place + 1);
		byId.set(row.fencer.id, row);
		const lic = fencerKey(row.fencer);
		if (lic) byLicence.set(lic, byLicence.has(lic) ? null : row);
		const key = normName(row.fencer.name);
		if (key) byName.set(key, byName.has(key) ? null : row);
	}

	const scored = teamList.map((team) => {
		// Namesakes, conflicting credentials and duplicate entries cannot donate a result.
		const matched = new Set<Result>();
		for (const member of membersByTeam.get(team.id) ?? []) {
			const lic = fencerKey(member);
			const nameMatch = byName.get(normName(member.name));
			const result =
				byId.get(member.id) ??
				(lic && byLicence.has(lic)
					? byLicence.get(lic)
					: lic && nameMatch?.fencer.licence?.trim()
						? null
						: nameMatch);
			if (result) matched.add(result);
		}
		const places = [...matched].map((row) => row.place).toSorted((a, b) => a - b);
		const best = places.slice(0, count);
		const sum = best.reduce((acc, p) => acc + p, 0) + Math.max(0, count - best.length) * penalty;
		return {
			id: team.id,
			matched: best.length,
			sum,
			best: tieBreak === 'sum' ? 0 : (best[0] ?? Infinity)
		};
	});

	scored.sort((a, b) => {
		if (a.matched === 0 && b.matched === 0) return 0;
		if (a.matched === 0) return 1;
		if (b.matched === 0) return -1;
		return a.sum - b.sum || a.best - b.best || (tieBreak === 'sum' ? 0 : b.matched - a.matched);
	});

	const out = new Map<string, number>();
	let currentRank = 1;
	scored.forEach((entry, index) => {
		if (entry.matched === 0) return;
		const prev = scored[index - 1];
		const tied =
			prev &&
			prev.sum === entry.sum &&
			prev.best === entry.best &&
			(tieBreak === 'sum' || prev.matched === entry.matched);
		if (!tied) currentRank = index + 1;
		out.set(entry.id, currentRank);
	});
	return out;
}

export type FieTeamSeedLot = {
	/** 1-based slot range drawn by lot, e.g. [5, 6] or [17, 24]. */
	band: [number, number];
	/** Team IDs eligible in this band before drawing lots. */
	ids: string[];
	/** Resulting team IDs in drawn slot order. */
	drawn: string[];
};

const shuffleBand = (ids: string[], random: () => number): string[] => {
	const copy = [...ids];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		const tmp = at(copy, i);
		copy[i] = at(copy, j);
		copy[j] = tmp;
	}
	return copy;
};

/**
 * FIE World Cup team seeding draw (o.102.1, o.109.1.c). World Championships
 * instead keep all ranked teams in order (o.98.2). At zonals, see o.42.4 and o.102.2
 * for the different treatment of unranked teams.
 * - Top 4 ranked teams take slots 1..4 strictly in FIE ranking order.
 * - Ranked teams from 5th onwards are drawn by lot in consecutive pairs (5-6, 7-8, 9-10, ...).
 * - Unranked teams (`rank === null`) are drawn by lot together for the remaining slots.
 * Returns the drawn seed order, a 1-based rank map ready to write to team entries, and the lot log.
 */
export function drawFieTeamSeeds(
	teamList: readonly { id: string; rank: number | null; name?: string }[],
	random: () => number = Math.random
): { seeds: string[]; rankById: Map<string, number>; lots: FieTeamSeedLot[] } {
	const ranked = teamList
		.filter((t): t is { id: string; rank: number; name?: string } => t.rank !== null && t.rank > 0)
		.toSorted((a, b) => a.rank - b.rank || (a.name ?? a.id).localeCompare(b.name ?? b.id));
	const unranked = teamList
		.filter((t) => t.rank === null || t.rank <= 0)
		.toSorted((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));

	const seeds: string[] = [];
	const lots: FieTeamSeedLot[] = [];

	// Top 4 ranked teams are placed strictly in ranking order (o.102.1).
	const top4 = ranked.slice(0, 4);
	for (const team of top4) seeds.push(team.id);

	// Remaining ranked teams are drawn by lot in pairs: 5-6, 7-8, 9-10, ...
	const restRanked = ranked.slice(4);
	for (let i = 0; i < restRanked.length; i += 2) {
		const group = restRanked.slice(i, i + 2).map((t) => t.id);
		const startSlot = seeds.length + 1;
		if (group.length === 2) {
			const drawn = shuffleBand(group, random);
			lots.push({ band: [startSlot, startSlot + 1], ids: group, drawn });
			seeds.push(...drawn);
		} else {
			seeds.push(...group);
		}
	}

	// Unranked teams are drawn by lot for all remaining slots.
	if (unranked.length > 0) {
		const ids = unranked.map((t) => t.id);
		const startSlot = seeds.length + 1;
		const drawn = ids.length > 1 ? shuffleBand(ids, random) : ids;
		if (ids.length > 1) {
			lots.push({ band: [startSlot, startSlot + ids.length - 1], ids, drawn });
		}
		seeds.push(...drawn);
	}

	const rankById = new Map<string, number>();
	seeds.forEach((id, index) => rankById.set(id, index + 1));
	return { seeds, rankById, lots };
}

/** The one a veteran team needs from its older age group, judged over these members' ages. */
export type OlderRule = { age: number; year: number; members: readonly TeamMember[] };

/** The older-age-group rule for a side, where a match or an event's regulations have one. */
export const olderRule = (
	rules: { teamOlder?: number } | null | undefined,
	year: number,
	members: readonly TeamMember[]
): OlderRule | undefined =>
	rules?.teamOlder ? { age: rules.teamOlder, year, members } : undefined;

const missesOlder = (ids: readonly string[], older: OlderRule | undefined) =>
	!!older &&
	lacksOlder(
		ids.map((id) => older.members.find((one) => one.id === id) ?? {}),
		older.age,
		older.year
	);

export type LineupPatch = {
	starterIndex?: StarterIndex;
	value?: string;
	reserve?: string | null;
	reserve2?: string | null;
	locked?: boolean;
};

/** A lineup with one place, a reserve or its lock changed. */
export function patchLineup(lineup: TeamLineup, patch: LineupPatch): TeamLineup {
	const [a, b, c] = lineup.starters;
	const starters: [string, string, string] = [a, b, c];
	if (patch.starterIndex !== undefined && patch.value !== undefined)
		starters[patch.starterIndex] = patch.value;
	const reserve2 = patch.reserve2 === undefined ? lineup.reserve2 : patch.reserve2;
	return {
		starters,
		reserve: (patch.reserve === undefined ? lineup.reserve : patch.reserve) || null,
		...(reserve2 && { reserve2 }),
		locked: patch.locked ?? lineup.locked
	};
}

/**
 * Validates one team's lineup for a weapon match (Invariant I7):
 * pairwise-distinct starters (2 for 4-leg relays, 3 otherwise), optional distinct reserve,
 * roster membership (FIE o.97 for the standard relay), and optional mixed-gender slot constraints (`slotGenders`).
 */
export function checkLineup(
	lineup: TeamLineup,
	eligibleMemberIds?: ReadonlySet<string>,
	options?: {
		minStarters?: 2 | 3;
		older?: OlderRule;
		slotGenders?: readonly ('men' | 'women')[];
		memberGenders?: ReadonlyMap<string, 'men' | 'women' | undefined>;
	}
): string[] {
	const errors: string[] = [];
	const minStarters = options?.minStarters ?? 3;
	const [s0, s1, s2] = lineup.starters;
	if (!s0 || !s1 || (minStarters === 3 && !s2)) {
		errors.push(
			minStarters === 2
				? 'First two starter slots must be filled.'
				: 'All three starter slots must be filled.'
		);
	}
	const activeStarters = minStarters === 2 ? [s0, s1] : [s0, s1, s2];
	const ids = [...activeStarters, lineup.reserve, lineup.reserve2].filter(
		(id): id is string => !!id
	);
	if (new Set(ids).size !== ids.length) {
		errors.push('Starters and reserve must be distinct fencers.');
	}
	if (
		options?.older &&
		activeStarters.every(Boolean) &&
		missesOlder(activeStarters, options.older)
	) {
		errors.push(
			`At least one of the three must be ${options.older.age} or over this year (FIE o.119.2).`
		);
	}
	if (eligibleMemberIds) {
		for (const id of ids) {
			if (!eligibleMemberIds.has(id)) {
				errors.push(`Member ${id} is not on the eligible team roster.`);
			}
		}
	}
	if (options?.slotGenders && options.memberGenders) {
		options.slotGenders.forEach((required, idx) => {
			const id = activeStarters[idx];
			if (!id) return;
			const actual = options.memberGenders?.get(id);
			if (actual && actual !== required) {
				errors.push(`Starter slot ${idx + 1} requires ${required} fencer (found ${actual}).`);
			}
		});
	}
	return errors;
}

/**
 * Validates a team's lineups across a tournament or multi-weapon fixture against its `RosterPolicy`
 * (Invariant I9: FIE locked 4-fencer tournament roster vs BUCS multi-weapon doubling-up).
 */
export function checkTournamentRoster(
	policy: RosterPolicy,
	lineups: readonly TeamLineup[],
	lockedRosterIds?: ReadonlySet<string>
): string[] {
	const errors: string[] = [];
	const used = new Set<string>();
	for (const lineup of lineups) {
		for (const id of lineup.starters) if (id) used.add(id);
		if (lineup.reserve) used.add(lineup.reserve);
		if (lineup.reserve2) used.add(lineup.reserve2);
	}
	if (policy.kind === 'fie_locked') {
		// FIE o.97 applies to each match, even when the tournament roster has four names.
		for (const lineup of lineups) errors.push(...checkLineup(lineup));
		const rosterSize = Math.max(used.size, lockedRosterIds?.size ?? 0);
		if (rosterSize > policy.maxRoster) {
			errors.push(
				`FIE team roster cannot exceed ${policy.maxRoster} fencers (found ${rosterSize}).`
			);
		}
		if (lockedRosterIds) {
			for (const id of used) {
				if (!lockedRosterIds.has(id)) {
					errors.push(`Fencer ${id} was not on the locked tournament team sheet.`);
				}
			}
		}
	} else if (policy.kind === 'bucs_squad') {
		if (lineups.length > 0 && used.size < policy.minSquad) {
			errors.push(`BUCS fixture requires at least ${policy.minSquad} distinct players (FEN 9).`);
		}
	} else if (policy.maxRoster !== undefined && used.size > policy.maxRoster) {
		errors.push(`Team roster cannot exceed ${policy.maxRoster} fencers (found ${used.size}).`);
	}
	return errors;
}

// ---------------------------------------------------------------------------
// Layer 2A: FIE & International Relay State Machine (Invariants I1–I13)
// ---------------------------------------------------------------------------

function orderForSpec(legsOrSpec: RelayLegsCount | RelaySpec): readonly [1 | 2 | 3, 4 | 5 | 6][] {
	if (typeof legsOrSpec !== 'number') {
		if (legsOrSpec.order) return legsOrSpec.order;
		return orderForSpec(legsOrSpec.legs);
	}
	if (legsOrSpec === 4) return RELAY_ORDER_4;
	if (legsOrSpec === 6) return RELAY_ORDER_6;
	if (legsOrSpec === 8) return RELAY_ORDER_8;
	return RELAY_ORDER;
}

/** FIE o.99.4 assigns the sides by lot. Captains choose the fencers in those slots. */
export function legSlots(
	slots123: TeamSide,
	leg: LegNumber,
	legsOrSpec: RelayLegsCount | RelaySpec = 9
): [RelaySlot, RelaySlot] {
	const order = orderForSpec(legsOrSpec);
	const [s123, s456] = at(order, leg - 1);
	return slots123 === 0 ? [s123, s456] : [s456, s123];
}

const LEG_NUMBERS: readonly LegNumber[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const SLOT_INDEX: Record<RelaySlot, StarterIndex> = { 1: 0, 2: 1, 3: 2, 4: 0, 5: 1, 6: 2 };
export const slotToStarterIndex = (slot: RelaySlot): StarterIndex => SLOT_INDEX[slot];

/**
 * Whether a team match has started, which closes its lineups and side draw. A relay is fenced in
 * order, so its first leg says so. The bouts of a best of 9 are fenced in any order.
 */
export function teamMatchStarted(state: State, event: string, matchId: string): boolean {
	return (
		!!get(state, 'leg', event, matchId, 1) ||
		LEG_NUMBERS.some((bout) => !!get(state, 'boutLeg', event, matchId, bout))
	);
}

/**
 * Validates a substitution against a team's lineup and current match state (Invariants I8 & I10).
 * Returns hard `errors` (illegal state) and soft `warnings` (e.g. tactical notice rule o.99.5).
 */
export function checkSubstitution(
	sub: Substitution,
	lineup: TeamLineup | null,
	completedLegsBeforeSub: number,
	legsOrSpec: RelayLegsCount | RelaySpec = 9,
	slots123: TeamSide = 0,
	/** The side's first substitution, when `sub` is its second. */
	first?: Substitution
): { errors: string[]; warnings: string[] } {
	const errors: string[] = [];
	const warnings: string[] = [];
	if (!lineup) {
		errors.push('Cannot substitute before the team lineup is set.');
		return { errors, warnings };
	}
	if (!reserveOf(lineup, sub)) {
		errors.push('Cannot substitute: team has no nominated reserve (FIE o.99.5).');
	}
	if (sub.second && reservesOf(legsOrSpec) < 2)
		errors.push('Only one reserve may take part in this match (FIE o.99.5).');
	if (first) {
		if (reservesOf(legsOrSpec) < 2)
			errors.push('Only one substitution is allowed in this match (FIE o.99.5).');
		if (!!first.second === !!sub.second)
			errors.push('That reserve has already come on (FIE o.119.2.c).');
		if (sub.fromLeg < first.fromLeg)
			errors.push('The second substitution cannot come before the first.');
	}
	const maxLegs = typeof legsOrSpec === 'number' ? legsOrSpec : legsOrSpec.legs;
	if (
		sub.reason === 'tactical' &&
		!starterHasFenced(
			slots123,
			sub.side,
			sub.replacedIndex,
			Math.min(completedLegsBeforeSub, sub.fromLeg - 1, maxLegs),
			legsOrSpec,
			first?.replacedIndex === sub.replacedIndex ? first.fromLeg : 1
		)
	)
		errors.push('A tactical replacement requires an earlier bout by the starter (o.99.5).');
	if (sub.fromLeg < 1 || sub.fromLeg > maxLegs) {
		errors.push(`Substitution leg ${sub.fromLeg} is out of range 1..${maxLegs}.`);
	}
	if (
		sub.returnLeg !== undefined &&
		(sub.reason !== 'tactical' || sub.returnLeg <= sub.fromLeg || sub.returnLeg > maxLegs)
	)
		errors.push('Only a tactical replacement can return in a later leg (o.99.5–6).');
	// Tactical notice advisory (o.99.5): should be requested before the previous bout starts.
	if (sub.reason === 'tactical' && sub.fromLeg > 1 && completedLegsBeforeSub >= sub.fromLeg - 1) {
		warnings.push(
			`Tactical substitution for leg ${sub.fromLeg} was recorded after leg ${sub.fromLeg - 1} started (FIE o.99.5).`
		);
	}
	return { errors, warnings };
}

const reservesOf = (spec: RelayLegsCount | RelaySpec) =>
	typeof spec === 'number' ? 1 : (spec.reserves ?? 1);

/** The lineup's places for the reserves a team may name. */
export const reserveSlots = (reserves = 1): ('reserve' | 'reserve2')[] =>
	reserves > 1 ? ['reserve', 'reserve2'] : ['reserve'];

/** Who a substitution brings on. */
export const reserveOf = (lineup: TeamLineup, sub: Pick<Substitution, 'second'>) =>
	(sub.second ? lineup.reserve2 : lineup.reserve) || null;

/** A side's substitutions in the order they were made. */
export const substitutions = (
	meta: Pick<MatchMeta, 'sub0' | 'sub1' | 'again0' | 'again1'>,
	side: TeamSide
): Substitution[] =>
	(side === 0 ? [meta.sub0, meta.again0] : [meta.sub1, meta.again1]).filter((sub) => !!sub);

/** The match details with a side's substitutions replaced. */
export function withSubstitutions(
	meta: MatchMeta,
	side: TeamSide,
	[first, second]: readonly Substitution[]
): MatchMeta {
	const next = { ...meta };
	const [sub, again] = side === 0 ? (['sub0', 'again0'] as const) : (['sub1', 'again1'] as const);
	delete next[sub];
	delete next[again];
	return { ...next, ...(first && { [sub]: first }), ...(second && { [again]: second }) };
}

/** Takes back a side's latest step: a return, then its second substitution, then its first. */
export function undoSubstitution(meta: MatchMeta, side: TeamSide): MatchMeta {
	const subs = substitutions(meta, side);
	const last = subs.pop();
	if (last?.returnLeg !== undefined) {
		const { returnLeg: _leg, ...restored } = last;
		subs.push(restored);
	}
	return withSubstitutions(meta, side, subs);
}

export type SubstitutionChoice = {
	subs: Substitution[];
	member: string;
	returning: boolean;
	/** It would leave the three without anyone from the older age group (o.119.2.c). */
	lacksOlder: boolean;
};

/**
 * The substitutions a side can make as `leg` starts, each a full list to pass to
 * `withSubstitutions`: the starter's return (o.99.5), or one for each reserve still to come on.
 */
export function substitutionChoices(
	meta: MatchMeta,
	lineup: TeamLineup | null,
	side: TeamSide,
	leg: LegNumber,
	completed: number,
	spec: RelaySpec,
	{ medical = false, older }: { medical?: boolean; older?: OlderRule } = {}
): SubstitutionChoice[] {
	if (!lineup) return [];
	const made = substitutions(meta, side);
	const replacedIndex = slotToStarterIndex(legSlots(meta.slots123, leg, spec)[side]);
	const [first] = made;
	if (first && leg === completed + 1 && canReturn(first, meta.slots123, leg, spec))
		return [
			{
				subs: [{ ...first, returnLeg: leg }],
				member: lineup.starters[first.replacedIndex],
				returning: true,
				lacksOlder: false
			}
		];
	if (made.length >= Math.min(2, reservesOf(spec))) return [];
	return [false, true].flatMap((second) => {
		if (second && reservesOf(spec) < 2) return [];
		const sub: Substitution = {
			side,
			replacedIndex,
			fromLeg: leg,
			reason: medical ? 'medical' : 'tactical',
			...(second && { second })
		};
		const member = reserveOf(lineup, sub);
		if (
			!member ||
			checkSubstitution(sub, lineup, completed, spec, meta.slots123, first).errors.length
		)
			return [];
		const subs = [...made, sub];
		const three = teamOnLeg(withSubstitutions(meta, side, subs), lineup, side, leg);
		return [{ subs, member, returning: false, lacksOlder: missesOlder(three, older) }];
	});
}

/** A team's three as a leg starts, after its substitutions. */
export function teamOnLeg(
	meta: MatchMeta,
	lineup: TeamLineup,
	side: TeamSide,
	leg: LegNumber
): string[] {
	const three = [...lineup.starters];
	for (const sub of substitutions(meta, side)) {
		if (leg < sub.fromLeg || (sub.returnLeg !== undefined && leg >= sub.returnLeg)) continue;
		three[sub.replacedIndex] = reserveOf(lineup, sub) ?? '';
	}
	return three.filter(Boolean);
}

/**
 * Whether none of these fencers reaches `age` in `year` (o.114, o.119.2). A date of birth that's
 * missing leaves it open, for the entry checks to raise.
 */
export const lacksOlder = (
	members: readonly Pick<TeamMember, 'dob'>[],
	age: number,
	year: number
): boolean =>
	members.length > 0 &&
	year > 0 &&
	members.every(({ dob }) => {
		const born = birthYear(dob);
		return !!born && year - born < age;
	});

/** Only completed turns in the same slot count for a tactical replacement. */
export function starterHasFenced(
	slots123: TeamSide,
	side: TeamSide,
	index: StarterIndex,
	completed: number,
	spec: RelayLegsCount | RelaySpec,
	since = 1
) {
	return LEG_NUMBERS.slice(0, Math.max(0, completed)).some(
		(n) => n >= since && slotToStarterIndex(legSlots(slots123, n, spec)[side]) === index
	);
}

/** o.99.5 permits one more appearance in the same slot, after the reserve. */
export function canReturn(sub: Substitution, slots123: TeamSide, leg: LegNumber, spec: RelaySpec) {
	if (
		!spec.tacticalReturn ||
		sub.reason !== 'tactical' ||
		sub.returnLeg !== undefined ||
		leg <= sub.fromLeg ||
		leg > spec.legs
	)
		return false;
	const turns = LEG_NUMBERS.slice(0, spec.legs).filter(
		(n) => slotToStarterIndex(legSlots(slots123, n, spec)[sub.side]) === sub.replacedIndex
	);
	return (
		turns.at(-1) === leg &&
		turns.some((n) => n < sub.fromLeg) &&
		turns.some((n) => n >= sub.fromLeg && n < leg)
	);
}

/**
 * Resolves the active fencers for a given leg `1..legsCount` (Invariants I6 & I8).
 * A tactical swap can be reversed for one last appearance by the original
 * starter under o.99.5. Medical retirement (o.99.6) is permanent.
 */
export function legFencers(
	meta: Pick<MatchMeta, 'slots123' | 'sub0' | 'sub1' | 'again0' | 'again1'>,
	lineups: [TeamLineup | null, TeamLineup | null],
	leg: LegNumber,
	legsOrSpec: RelayLegsCount | RelaySpec = 9
): {
	slots: [RelaySlot, RelaySlot];
	members: [string | null, string | null];
	isReserve: [boolean, boolean];
} {
	const slots = legSlots(meta.slots123, leg, legsOrSpec);
	const members: [string | null, string | null] = [null, null];
	const isReserve: [boolean, boolean] = [false, false];

	for (const s of [0, 1] as const) {
		const lineup = lineups[s];
		if (!lineup) continue;
		const idx = slotToStarterIndex(slots[s]);
		// A second reserve can replace the first in the same slot, so the latest counts.
		const sub = substitutions(meta, s).findLast(
			(one) => one.side === s && one.replacedIndex === idx && leg >= one.fromLeg
		);
		const reserve = sub && reserveOf(lineup, sub);
		if (
			sub &&
			(sub.returnLeg === undefined || sub.reason !== 'tactical' || leg < sub.returnLeg) &&
			reserve
		) {
			members[s] = reserve;
			isReserve[s] = true;
		} else {
			members[s] = lineup.starters[idx];
		}
	}
	return { slots, members, isReserve };
}

/**
 * Validates one relay leg against previous cumulative score and FIE t.41 / t.124 rules
 * (Invariants I1, I2, I3, I4, I11).
 */
export function checkRelayLeg(
	legNumber: LegNumber,
	record: RelayLegRecord,
	prevCumulative: [number, number],
	spec: RelaySpec = FIE_RELAY_SPEC,
	prevPCards = 0
): string[] {
	const errors: string[] = [];
	const [a, b] = record.cumulative;
	const [pa, pb] = prevCumulative;
	const target = spec.step * legNumber;
	const finalTarget = spec.step * spec.legs;
	const isFinalLeg = legNumber === spec.legs;

	// I1: Cumulative scores are non-negative integers and monotonically non-decreasing.
	if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) {
		errors.push(`Leg ${legNumber}: scores must be whole numbers >= 0.`);
		return errors;
	}
	if (a < pa || b < pb) {
		errors.push(
			`Leg ${legNumber}: cumulative score ${a}–${b} cannot drop below previous leg ${pa}–${pb} (I1).`
		);
	}

	// FIE t.41.1: only a penalty accompanying the final hit can take a leg over its target.
	const maxScore = Math.max(a, b);
	const allowedCap =
		record.penaltyOverTarget && spec.allowPenaltyOverTarget && record.endedBy === 'target'
			? target + 1
			: target;
	if (Math.min(a, b) > target)
		errors.push(`Leg ${legNumber}: both teams cannot exceed the leg target.`);
	if (maxScore > allowedCap) {
		errors.push(`Leg ${legNumber}: score ${a}–${b} exceeds leg target ${target} (I2).`);
	}
	if (maxScore > finalTarget && !(record.penaltyOverTarget && spec.allowPenaltyOverTarget)) {
		errors.push(`Leg ${legNumber}: score ${a}–${b} exceeds match target ${finalTarget} (I2).`);
	}

	// t.124.3: the score at the sanction matters. A regulation P-red can precede
	// a P-black in the same leg or an extra minute later in the relay.
	const red = record.pRedAt;
	if (red) {
		const [x, y] = red;
		const ceiling = record.endedBy === 'overtime_hit' ? Math.min(a, b) : target;
		if (
			!record.pCard ||
			x < pa ||
			y < pb ||
			x >= a ||
			y >= b ||
			Math.max(x, y) >= ceiling ||
			(record.pCard === 'p-black' && Math.max(x, y) + 1 >= target)
		)
			errors.push(`Leg ${legNumber}: invalid score before P-red.`);
	}
	// Older records have only the final sanction and score.
	if (record.pCard) {
		if (spec.pCardRule === 'none') {
			errors.push(`Leg ${legNumber}: P-cards are disabled for this match format.`);
		}
		const [atA, atB] = record.pCard === 'p-red' && red ? red : record.cumulative;
		if (atA === finalTarget - 1 && atB === finalTarget - 1) {
			errors.push(
				`Leg ${legNumber}: P-cards cannot be awarded at ${finalTarget - 1}–${finalTarget - 1} (FIE t.124.3.a).`
			);
		}
		if (!red && (record.endedBy === 'overtime_hit' || record.endedBy === 'overtime_priority')) {
			errors.push(`Leg ${legNumber}: P-cards do not apply during overtime (FIE t.124.3.f).`);
		}
		if (record.pCard === 'p-black' && !red && prevPCards < 1) {
			errors.push(
				`Leg ${legNumber}: P-black requires a prior P-red card in the match (FIE t.124, 2026-27).`
			);
		}
		if ((record.pCard === 'p-red' || red) && prevPCards >= 1) {
			errors.push(
				`Leg ${legNumber}: second non-combativity sanction must be P-black, not P-red (FIE t.124, 2026-27).`
			);
		}
	}

	// Ending semantics (I3 & I4).
	if (record.pCard === 'p-black' && record.endedBy !== 'p_black') {
		errors.push(`Leg ${legNumber}: a P-black must end the match.`);
	}
	if (record.endedBy === 'p_black') {
		if (maxScore >= target)
			errors.push(`Leg ${legNumber}: P-black cannot be awarded after reaching the leg target.`);
		if (record.pCard !== 'p-black') {
			errors.push(`Leg ${legNumber}: endedBy 'p_black' requires pCard === 'p-black'.`);
		}
		return errors;
	}
	if (record.endedBy === 'forfeit') return errors;

	if (!isFinalLeg) {
		// I3: Non-final legs end at target (including épée double touch 5-5..40-40) or on time (< target).
		if (record.endedBy === 'overtime_hit' || record.endedBy === 'overtime_priority') {
			errors.push(`Leg ${legNumber}: overtime only occurs on the final leg (${spec.legs}).`);
		} else if (record.endedBy === 'target') {
			if (maxScore < target) {
				errors.push(
					`Leg ${legNumber}: endedBy 'target' requires at least one side to reach ${target}.`
				);
			}
		} else if (record.endedBy === 'time') {
			if (maxScore >= target) {
				errors.push(
					`Leg ${legNumber}: endedBy 'time' cannot have a score already at target ${target}.`
				);
			}
		}
	} else {
		// I4: Final leg (leg 9 -> 45) can NEVER end 45-45 or tied without priority.
		if (a === finalTarget && b === finalTarget) {
			errors.push(`Leg ${legNumber}: a relay match cannot end ${finalTarget}–${finalTarget} (I4).`);
		}
		if (record.endedBy === 'target') {
			if (maxScore < finalTarget || a === b) {
				errors.push(
					`Leg ${legNumber}: endedBy 'target' requires a unique winner reaching ${finalTarget}.`
				);
			}
		} else if (record.endedBy === 'time') {
			if (a === b) {
				errors.push(
					`Leg ${legNumber}: tied final leg at time must go to priority overtime (t.41.5).`
				);
			}
			if (maxScore >= finalTarget) {
				errors.push(
					`Leg ${legNumber}: endedBy 'time' should be 'target' when reaching ${finalTarget}.`
				);
			}
		} else if (record.endedBy === 'overtime_hit') {
			// FIE t.41.5: the last pair starts extra time level and fences to one decisive hit.
			if (Math.min(a, b) < Math.max(pa, pb))
				errors.push(
					`Leg ${legNumber}: the tie before overtime cannot be below the previous leg score.`
				);
			if (Math.abs(a - b) !== 1 || maxScore > finalTarget) {
				errors.push(
					`Leg ${legNumber}: overtime must break a tie by one hit within the match target.`
				);
			}
			if (record.priority === undefined) {
				errors.push(`Leg ${legNumber}: overtime requires a drawn priority side (t.41.5).`);
			}
		} else if (record.endedBy === 'overtime_priority') {
			if (a !== b) {
				errors.push(`Leg ${legNumber}: overtime priority win requires equal scores.`);
			}
			if (record.priority === undefined) {
				errors.push(
					`Leg ${legNumber}: overtime priority win requires specifying the priority side.`
				);
			}
		}
	}

	return errors;
}

export type EvaluatedRelayLeg = RelayLegRecord & {
	leg: LegNumber;
	target: number;
	delta: [number, number];
	slots: [RelaySlot, RelaySlot];
	members: [string | null, string | null];
	isReserve: [boolean, boolean];
};

export type RelayMatchStatus = 'pending' | 'live' | 'complete' | 'invalid';

export type EvaluatedRelay = {
	status: RelayMatchStatus;
	legs: EvaluatedRelayLeg[];
	score: [number, number];
	winner: TeamSide | null;
	/** How the match concluded, once complete. */
	decidedBy:
		| 'target'
		| 'time'
		| 'overtime_hit'
		| 'overtime_priority'
		| 'p_black'
		| 'withdrew'
		| 'excluded'
		| 'incomplete'
		| 'walkover'
		| null;
	/** True on normal loss or P-black (t.124.3.b); false on Group 4 disciplinary exclusion. */
	loserKeepsPlacement: boolean;
	pCards: number;
	errors: string[];
	warnings: string[];
};

/**
 * Evaluates a complete or in-progress FIE relay match from its metadata, per-side lineups, and
 * recorded legs (Invariants I1–I13). Pure and deterministic.
 */
export function evaluateRelay(
	meta: MatchMeta,
	lineups: [TeamLineup | null, TeamLineup | null],
	legsMap: ReadonlyMap<LegNumber, RelayLegRecord>,
	spec: RelaySpec = FIE_RELAY_SPEC,
	eligibleBySide?: [ReadonlySet<string> | undefined, ReadonlySet<string> | undefined],
	memberGenders?: ReadonlyMap<string, 'men' | 'women' | undefined>
): EvaluatedRelay {
	const errors: string[] = [];
	const warnings: string[] = [];
	const minStarters: 2 | 3 = spec.legs === 4 ? 2 : 3;

	// Validate lineups if present.
	for (const s of [0, 1] as const) {
		const lineup = lineups[s];
		if (lineup) {
			for (const err of checkLineup(lineup, eligibleBySide?.[s], {
				minStarters,
				slotGenders: spec.slotGenders,
				memberGenders
			})) {
				errors.push(`Side ${s}: ${err}`);
			}
		}
	}

	// Validate substitutions (I8, I10).
	const made = ([0, 1] as const).flatMap((side) =>
		substitutions(meta, side).map((one, i, all) => ({
			s: side,
			sub: one,
			first: i ? all[0] : undefined
		}))
	);
	for (const { s, sub, first } of made) {
		if (sub.side !== s) {
			errors.push(`Substitution slot sub${s} has mismatched side ${sub.side}.`);
			continue;
		}
		if (sub.returnLeg !== undefined) {
			if (!spec.tacticalReturn) errors.push('A return is not allowed in this relay.');
			else if (!canReturn({ ...sub, returnLeg: undefined }, meta.slots123, sub.returnLeg, spec))
				errors.push('The starter can only return for their final turn after the reserve fenced.');
		}
		const completedBefore = [...legsMap.keys()].filter((k) => k < sub.fromLeg).length;
		const res = checkSubstitution(sub, lineups[s], completedBefore, spec, meta.slots123, first);
		errors.push(...res.errors);
		warnings.push(...res.warnings);
	}

	// Check contiguous legs (I5) and evaluate sequentially.
	const recordedKeys = [...legsMap.keys()].toSorted((a, b) => a - b);
	const evaluatedLegs: EvaluatedRelayLeg[] = [];
	let prevCumulative: [number, number] = [0, 0];
	let pCards = 0;
	let pBlackEnded = false;
	let forfeited = false;

	for (const key of recordedKeys) {
		if (key > spec.legs) {
			errors.push(`Leg ${key} exceeds format leg count ${spec.legs}.`);
			continue;
		}
		if (forfeited) {
			errors.push(`Leg ${key} recorded after a forfeit.`);
			continue;
		}
		if (pBlackEnded) {
			errors.push(`Leg ${key} recorded after match already ended by P-black.`);
			continue;
		}
		const expectedNext = evaluatedLegs.length + 1;
		if (key !== expectedNext) {
			errors.push(`Missing leg ${expectedNext} before leg ${key} (I5).`);
		}
		const record = sure(legsMap.get(key));
		if (record.endedBy === 'forfeit') {
			// The losing side may be ahead. Never infer a forfeit from the score.
			forfeited = true;
			if (!meta.terminated) errors.push(`Leg ${key}: a forfeit requires the losing side.`);
		}
		const legErrors = checkRelayLeg(key, record, prevCumulative, spec, pCards);
		errors.push(...legErrors);

		const delta: [number, number] = [
			record.cumulative[0] - prevCumulative[0],
			record.cumulative[1] - prevCumulative[1]
		];
		const resolved = legFencers(meta, lineups, key, spec);
		evaluatedLegs.push({
			...record,
			leg: key,
			target: spec.step * key,
			delta,
			...resolved
		});

		if (record.pCard === 'p-red' || record.pRedAt) pCards += 1;
		if (record.pCard === 'p-black') {
			pCards += 1;
			pBlackEnded = true;
		}
		prevCumulative = record.cumulative;
	}

	const finalRecord = evaluatedLegs.at(-1);
	if (
		finalRecord?.endedBy === 'p_black' &&
		finalRecord.cumulative[0] === finalRecord.cumulative[1] &&
		meta.pBlackAdvantage === null
	)
		errors.push('Assign the P-black advantage before deciding a tied match (t.124.2.b).');

	// FIE o.99.7 distinguishes loss by an incomplete team from exclusion without a placing.
	if (meta.terminated) {
		const winner: TeamSide = meta.terminated.loser === 0 ? 1 : 0;
		return {
			status: errors.length ? 'invalid' : 'complete',
			legs: evaluatedLegs,
			score: prevCumulative,
			winner: errors.length ? null : winner,
			decidedBy: meta.terminated.reason,
			loserKeepsPlacement: meta.terminated.reason !== 'excluded',
			pCards,
			errors,
			warnings
		};
	}

	if (errors.length) {
		return {
			status: 'invalid',
			legs: evaluatedLegs,
			score: prevCumulative,
			winner: null,
			decidedBy: null,
			loserKeepsPlacement: true,
			pCards,
			errors,
			warnings
		};
	}

	const last = evaluatedLegs.at(-1);
	if (!last) {
		return {
			status: 'pending',
			legs: [],
			score: [0, 0],
			winner: null,
			decidedBy: null,
			loserKeepsPlacement: true,
			pCards: 0,
			errors: [],
			warnings
		};
	}

	// FIE t.124.2.b resolves a tied P-black on the initial seed, otherwise on the score.
	if (last.endedBy === 'p_black') {
		const [a, b] = last.cumulative;
		const winner = a !== b ? (a > b ? 0 : 1) : meta.pBlackAdvantage;
		return {
			status: 'complete',
			legs: evaluatedLegs,
			score: last.cumulative,
			winner,
			decidedBy: 'p_black',
			loserKeepsPlacement: true, // FIE t.124.3.b treats this as a ranked loss.
			pCards,
			errors: [],
			warnings
		};
	}

	// Normal completion on final leg.
	if (last.leg === spec.legs) {
		const [a, b] = last.cumulative;
		const winner: TeamSide =
			last.endedBy === 'overtime_priority' ? sure(last.priority) : a > b ? 0 : 1;
		const decidedBy = last.endedBy === 'forfeit' ? 'incomplete' : last.endedBy;
		return {
			status: 'complete',
			legs: evaluatedLegs,
			score: last.cumulative,
			winner,
			decidedBy,
			loserKeepsPlacement: true,
			pCards,
			errors: [],
			warnings
		};
	}

	return {
		status: 'live',
		legs: evaluatedLegs,
		score: last.cumulative,
		winner: null,
		decidedBy: null,
		loserKeepsPlacement: true,
		pCards,
		errors: [],
		warnings
	};
}

/**
 * Returns the slot label (e.g. `"1"`, `"4"`, or `reserveLabel`) if `memberId` is already
 * assigned to a different slot in `lineup`, or `null` when available for `currentSlot`.
 */
export function memberTakenSlot(
	lineup: Pick<TeamLineup, 'starters' | 'reserve' | 'reserve2'>,
	memberId: string,
	currentSlot: StarterIndex | 'reserve' | 'reserve2',
	slotLabels: readonly string[],
	reserveLabel: string,
	minStarters = 3
): string | null {
	if (!memberId) return null;
	for (let i = 0; i < minStarters; i++) {
		if (currentSlot !== i && lineup.starters[i] === memberId) {
			return slotLabels[i] ?? String(i + 1);
		}
	}
	if (currentSlot !== 'reserve' && lineup.reserve === memberId) return reserveLabel;
	if (currentSlot !== 'reserve2' && lineup.reserve2 === memberId) return reserveLabel + '2';
	return null;
}

/**
 * Groups `evaluateRelay` error messages by leg number so the relay table can show
 * target/monotonicity errors directly on the offending row.
 */
export function relayLegErrors(errors: readonly string[]): Map<LegNumber, string[]> {
	const byLeg = new Map<LegNumber, string[]>();
	const push = (leg: LegNumber, message: string) => {
		const list = byLeg.get(leg);
		if (list) list.push(message);
		else byLeg.set(leg, [message]);
	};
	for (const error of errors) {
		const legMatch = /^Leg ([1-9])(?::\s*(.+)|\s+(.+))$/.exec(error);
		if (legMatch) {
			const leg = LEG_NUMBERS[Number(legMatch[1]) - 1];
			if (leg) push(leg, (legMatch[2] ?? error).trim());
			continue;
		}
		const missingMatch = /^Missing leg [1-9] before leg ([1-9])\b/.exec(error);
		if (missingMatch) {
			const leg = LEG_NUMBERS[Number(missingMatch[1]) - 1];
			if (leg) push(leg, error);
		}
	}
	return byLeg;
}

/**
 * Quick-fill relay helper ("5..45"): given a final match score and winner, synthesises
 * valid monotonic cumulative legs `1..spec.legs` so DT can record paper results fast without
 * skipping leg structure.
 */
export function quickFillRelayLegs(
	finalScore: [number, number],
	winner: TeamSide,
	spec: RelaySpec = FIE_RELAY_SPEC
): Map<LegNumber, RelayLegRecord> {
	const map = new Map<LegNumber, RelayLegRecord>();
	const [fa, fb] = finalScore;
	const finalTarget = spec.step * spec.legs;
	const wonAtTarget = Math.max(fa, fb) === finalTarget && fa !== fb;

	let prev: [number, number] = [0, 0];
	for (const leg of LEG_NUMBERS.slice(0, spec.legs)) {
		const target = spec.step * leg;
		const isLast = leg === spec.legs;
		const a = isLast ? fa : Math.min(target, Math.round((fa * leg) / spec.legs));
		const b = isLast ? fb : Math.min(target, Math.round((fb * leg) / spec.legs));
		const ca = Math.max(prev[0], a);
		const cb = Math.max(prev[1], b);
		if (isLast) {
			const endedBy: RelayLegRecord['endedBy'] =
				ca === cb ? 'overtime_priority' : wonAtTarget ? 'target' : 'time';
			map.set(leg, {
				cumulative: [ca, cb],
				endedBy,
				...(ca === cb && { priority: winner })
			});
		} else {
			const endedBy: RelayLegRecord['endedBy'] = Math.max(ca, cb) >= target ? 'target' : 'time';
			map.set(leg, { cumulative: [ca, cb], endedBy });
		}
		prev = [ca, cb];
	}
	return map;
}

/** Resolve t.124.2.b before writing any match metadata, including a reserve change. */
export function relayMetaForMatch(
	state: State,
	event: string,
	matchId: string,
	pair?: readonly [{ id: string }, { id: string }],
	seeds?: ReadonlyMap<string, number>
): MatchMeta {
	const saved = get(state, 'matchMeta', event, matchId);
	if (saved && saved.pBlackAdvantage !== null) return saved;
	const drawn = pair ? undefined : stages(state, event);
	for (const stage of drawn ?? []) {
		if (stage.kind === 'pools') {
			const bout = stage.drawn?.pools.flatMap((pool) => pool.bouts).find((b) => b.key === matchId);
			if (bout) pair = [bout.right, bout.left];
		} else if (stage.table && matchId.startsWith(stage.table.id + '/')) {
			const table = stage.table;
			const bout = tableauBouts(table).find((b) => table.id + '/' + b.key === matchId);
			if (bout?.top && bout.bottom) pair = [bout.top.fencer, bout.bottom.fencer];
		}
		if (pair) break;
	}
	const order = seeds ?? initialSeeds(state, event, drawn);
	const a = pair && order.get(pair[0].id);
	const b = pair && order.get(pair[1].id);
	return {
		slots123: 0,
		...saved,
		pBlackAdvantage: a === undefined || b === undefined || a === b ? null : a < b ? 0 : 1
	};
}

/** Reads and evaluates a relay match directly from the CRDT log `State`. */
export function relayMatchFromState(
	state: State,
	event: string,
	matchId: string,
	spec: RelaySpec = relaySpecForMatch(state, event, matchId),
	meta: MatchMeta = get(state, 'matchMeta', event, matchId) ?? {
		slots123: 0,
		pBlackAdvantage: null
	}
): EvaluatedRelay {
	const lineups: [TeamLineup | null, TeamLineup | null] = [
		get(state, 'lineup', event, matchId, 0) ?? null,
		get(state, 'lineup', event, matchId, 1) ?? null
	];
	const legs = new Map<LegNumber, RelayLegRecord>();
	for (const leg of LEG_NUMBERS.slice(0, spec.legs)) {
		const rec = get(state, 'leg', event, matchId, leg);
		if (rec) legs.set(leg, rec);
		if (rec?.endedBy === 'p_black' && meta.pBlackAdvantage === null)
			meta = relayMetaForMatch(state, event, matchId);
	}
	return evaluateRelay(meta, lineups, legs, spec);
}

/**
 * ---------------------------------------------------------------------------
 * Layer 2B: Best-of-9 / All-Fight-All Engine (Winton Cup & Club Matches)
 *
 * Each bout stands on its own, so nothing here may depend on the order in which
 * they were fenced: clubs run several at once on different pistes.
 * ---------------------------------------------------------------------------
 */
export type EvaluatedBestOfNineBout = BestOfNineLegRecord & {
	leg: LegNumber;
	slots: [RelaySlot, RelaySlot];
	members: [string | null, string | null];
	isReserve: [boolean, boolean];
};

export type EvaluatedBestOfNine = {
	status: RelayMatchStatus;
	bouts: EvaluatedBestOfNineBout[];
	victories: [number, number];
	hits: [number, number];
	winner: TeamSide | null;
	errors: string[];
};

/** The bouts `1..9` that one starter slot fences in a best of 9. */
const slotBouts = (slots123: TeamSide, side: TeamSide, index: StarterIndex): LegNumber[] =>
	LEG_NUMBERS.filter((bout) => slotToStarterIndex(legSlots(slots123, bout)[side]) === index);

/**
 * Whether the reserve may come in from `fromLeg`. A substitution is kept as "from this bout on",
 * so one that starts before a bout the starter has already fenced would credit that bout to the
 * reserve. A tactical replacement also needs an earlier bout by the starter, as in a relay (o.99.5).
 */
export function canSubInBestOfNine(
	slots123: TeamSide,
	side: TeamSide,
	index: StarterIndex,
	fromLeg: LegNumber,
	recorded: ReadonlySet<LegNumber>,
	medical = false
): boolean {
	const fenced = slotBouts(slots123, side, index).filter((bout) => recorded.has(bout));
	return fenced.every((bout) => bout < fromLeg) && (medical || fenced.length > 0);
}

/**
 * Whether the starter may come back for `leg`: once, in their own slot, for its last bout, after
 * the reserve has fenced (o.99.5). A medical replacement is final (o.99.6).
 */
export function canReturnInBestOfNine(
	sub: Substitution,
	slots123: TeamSide,
	leg: LegNumber,
	recorded: ReadonlySet<LegNumber>,
	spec: BestOfNineSpec
): boolean {
	return (
		!recorded.has(leg) &&
		returnFits(sub, slots123, leg, spec) &&
		slotBouts(slots123, sub.side, sub.replacedIndex)
			.filter((bout) => bout >= sub.fromLeg && bout < leg)
			.every((bout) => recorded.has(bout))
	);
}

/** The bouts are numbered as in a nine-leg relay, so a return fits the same one place in a slot. */
const returnFits = (sub: Substitution, slots123: TeamSide, leg: LegNumber, spec: BestOfNineSpec) =>
	canReturn(sub, slots123, leg, {
		...FIE_RELAY_SPEC,
		tacticalReturn: spec.tacticalReturn ?? false
	});

function checkBestOfNineSub(
	sub: Substitution,
	lineup: TeamLineup | null,
	recorded: ReadonlySet<LegNumber>,
	slots123: TeamSide,
	spec: BestOfNineSpec
): string[] {
	if (!lineup) return ['Cannot substitute before the team lineup is set.'];
	const errors: string[] = [];
	if (!lineup.reserve) errors.push('Cannot substitute: team has no nominated reserve.');
	if (sub.returnLeg !== undefined) {
		if (!spec.tacticalReturn) errors.push('A return is not allowed in this match.');
		else if (!returnFits({ ...sub, returnLeg: undefined }, slots123, sub.returnLeg, spec))
			errors.push('The starter can only return for their last bout after the reserve fenced.');
	}
	if (
		sub.reason === 'tactical' &&
		!slotBouts(slots123, sub.side, sub.replacedIndex).some(
			(bout) => bout < sub.fromLeg && recorded.has(bout)
		)
	)
		errors.push('A tactical replacement requires an earlier bout by the starter.');
	return errors;
}

/** Evaluates a complete or in-progress best-of-9 match, whatever order its bouts were fenced in. */
export function evaluateBestOfNine(
	meta: MatchMeta,
	lineups: [TeamLineup | null, TeamLineup | null],
	boutsMap: ReadonlyMap<LegNumber, BestOfNineLegRecord>,
	spec: BestOfNineSpec = WINTON_BEST_OF_9_SPEC,
	eligibleBySide?: [ReadonlySet<string> | undefined, ReadonlySet<string> | undefined]
): EvaluatedBestOfNine {
	const errors: string[] = [];
	const evaluated: EvaluatedBestOfNine['bouts'] = [];
	const victories: [number, number] = [0, 0];
	const hits: [number, number] = [0, 0];
	const recorded = new Set(boutsMap.keys());

	for (const s of [0, 1] as const) {
		const lineup = lineups[s];
		if (lineup)
			for (const err of checkLineup(lineup, eligibleBySide?.[s])) errors.push(`Side ${s}: ${err}`);
		const sub = s === 0 ? meta.sub0 : meta.sub1;
		if (!sub) continue;
		if (sub.side !== s) errors.push(`Substitution slot sub${s} has mismatched side ${sub.side}.`);
		else errors.push(...checkBestOfNineSub(sub, lineup, recorded, meta.slots123, spec));
	}

	const keys = [...recorded].toSorted((a, b) => a - b);
	for (const leg of keys) {
		const rec = sure(boutsMap.get(leg));
		const problem = checkScore(rec.hits, rec.winner === 0 ? 'left' : 'right', spec.boutHits);
		if (problem) errors.push(`Bout ${leg}: ${problem}`);
		victories[rec.winner] += 1;
		hits[0] += rec.hits[0];
		hits[1] += rec.hits[1];
		evaluated.push({ ...rec, leg, ...legFencers(meta, lineups, leg) });
	}
	// The log keeps no fencing order, so only a sixth win proves a bout was fenced too many.
	if (spec.stopAtFiveWins && Math.max(...victories) > 5)
		errors.push(
			`A team has ${Math.max(...victories)} wins, but this match stops at 5. Clear the extra bout.`
		);

	if (meta.terminated) {
		const winner: TeamSide = meta.terminated.loser === 0 ? 1 : 0;
		return {
			status: errors.length ? 'invalid' : 'complete',
			bouts: evaluated,
			victories,
			hits,
			winner: errors.length ? null : winner,
			errors
		};
	}

	if (errors.length) {
		return { status: 'invalid', bouts: evaluated, victories, hits, winner: null, errors };
	}

	const done = spec.stopAtFiveWins
		? victories[0] >= 5 || victories[1] >= 5
		: evaluated.length === 9;
	if (!evaluated.length) {
		return { status: 'pending', bouts: [], victories, hits, winner: null, errors: [] };
	}
	if (!done) {
		return { status: 'live', bouts: evaluated, victories, hits, winner: null, errors: [] };
	}
	const winner: TeamSide = victories[0] > victories[1] ? 0 : 1;
	return { status: 'complete', bouts: evaluated, victories, hits, winner, errors: [] };
}

export function bestOfNineFromState(
	state: State,
	event: string,
	matchId: string,
	spec: BestOfNineSpec = WINTON_BEST_OF_9_SPEC,
	meta: MatchMeta = get(state, 'matchMeta', event, matchId) ?? {
		slots123: 0,
		pBlackAdvantage: null
	}
): EvaluatedBestOfNine {
	const lineups: [TeamLineup | null, TeamLineup | null] = [
		get(state, 'lineup', event, matchId, 0) ?? null,
		get(state, 'lineup', event, matchId, 1) ?? null
	];
	const bouts = new Map<LegNumber, BestOfNineLegRecord>();
	for (const leg of LEG_NUMBERS) {
		const rec = get(state, 'boutLeg', event, matchId, leg);
		if (rec) bouts.set(leg, rec);
	}
	return evaluateBestOfNine(meta, lineups, bouts, spec);
}

/** One team match in whichever format its event uses. `score` is hits in a relay, bout wins in a best of 9. */
export type TeamMatch = {
	status: RelayMatchStatus;
	score: [number, number];
	winner: TeamSide | null;
	started: boolean;
} & (
	| { kind: 'relay'; spec: RelaySpec; relay: EvaluatedRelay }
	| { kind: 'best_of_9'; spec: BestOfNineSpec; bestOfNine: EvaluatedBestOfNine }
);

/**
 * Reads and evaluates a team match by its event's format, so callers need not branch to find its
 * score. The drawn stage decides the target; `stageHits` covers a match that isn't in a draw.
 */
export function teamMatchFromState(
	state: State,
	event: string,
	matchId: string,
	format: CompetitionFormat | undefined,
	stageHits?: number,
	meta?: MatchMeta
): TeamMatch {
	if (format === 'best_of_9') {
		const stage = stageForMatch(state, event, matchId);
		const spec: BestOfNineSpec = {
			...bestOfNineSpecForHits(stage?.hits ?? stageHits ?? BEST_OF_9_ALL_BOUTS),
			tacticalReturn: stage?.policy.tacticalReturn ?? false
		};
		const bestOfNine = bestOfNineFromState(state, event, matchId, spec, meta);
		return {
			kind: 'best_of_9',
			spec,
			bestOfNine,
			status: bestOfNine.status,
			score: bestOfNine.victories,
			winner: bestOfNine.winner,
			started: bestOfNine.bouts.length > 0
		};
	}
	const spec = relaySpecForMatch(state, event, matchId, stageHits);
	const relay = relayMatchFromState(state, event, matchId, spec, meta);
	return {
		kind: 'relay',
		spec,
		relay,
		status: relay.status,
		score: relay.score,
		winner: relay.winner,
		started: relay.legs.length > 0
	};
}

/**
 * ---------------------------------------------------------------------------
 * Layer 2C: Multi-Weapon Composite Fixtures (BUCS 135-Touch & Winton 6-Weapon)
 * ---------------------------------------------------------------------------
 */
export type WeaponResultSummary = {
	key: string;
	matchId: string;
	status: RelayMatchStatus;
	/** For BUCS: cumulative hits (0..45). For Winton: individual bout victories (0..9). */
	primary: [number, number];
	/** Hit totals (for indicator calculation). */
	hits: [number, number];
	winner: TeamSide | null;
};

export type EvaluatedFixture = {
	id: string;
	home: string;
	away: string;
	kind: FixtureRecord['kind'];
	status: 'pending' | 'live' | 'complete' | 'walkover' | 'void' | 'invalid';
	weapons: WeaponResultSummary[];
	/** BUCS: total hits (0..135). Winton: total individual bout victories (0..54). */
	total: [number, number];
	/** Number of weapon matches won by [home, away]. */
	weaponsWon: [number, number];
	/** Total hits scored across all weapons [home, away] (for indicator tie-breaks). */
	hits: [number, number];
	/** Unique winner (0 = home, 1 = away), or null if incomplete, void, or Winton draw. */
	winner: TeamSide | null;
	/** True when BUCS hit totals tied and weapon count (2-1) broke the tie (FEN 11.1). */
	decidedByWeaponCount: boolean;
	isDraw: boolean;
	approvals: [FixtureApproval | null, FixtureApproval | null];
	errors: string[];
};

/**
 * Evaluates a multi-weapon composite fixture (Invariants I14 & I15):
 * - **BUCS 3-weapon 135-touch (`bucs_135`)**: sums hits across Foil, Épée, Sabre (max 135).
 *   On equal total hits, winner is the team winning 2 of 3 weapons (FEN 11.1). Because 3 is odd
 *   and every weapon match has a unique winner, a completed BUCS fixture NEVER draws.
 * - **Winton Cup 6-weapon (`winton_6w`)**: sums individual bout victories across 6×9 = 54 bouts
 *   (target 28); 27–27 is a valid draw (0.5 league points each).
 */
export function evaluateMultiWeaponFixture(
	id: string,
	fixture: FixtureRecord,
	weaponSummaries: readonly WeaponResultSummary[],
	approvals: [FixtureApproval | null, FixtureApproval | null] = [null, null]
): EvaluatedFixture {
	const expectedKeys =
		fixture.kind === 'bucs_135' ? BUCS_WEAPONS : WINTON_SUBMATCHES.map((s) => s.key);
	const errors: string[] = [];

	const byKey = new Map(weaponSummaries.map((w) => [w.key, w]));
	const ordered: WeaponResultSummary[] = expectedKeys.map((key) => {
		const found = byKey.get(key);
		if (found) return found;
		return {
			key,
			matchId: fixture.weaponMatches[key] ?? '',
			status: 'pending',
			primary: [0, 0],
			hits: [0, 0],
			winner: null
		};
	});

	for (const w of ordered) {
		if (w.status === 'invalid') errors.push(`Weapon ${w.key} has invalid score state.`);
	}

	const total: [number, number] = [0, 0];
	const weaponsWon: [number, number] = [0, 0];
	const hits: [number, number] = [0, 0];
	for (const w of ordered) {
		total[0] += w.primary[0];
		total[1] += w.primary[1];
		hits[0] += w.hits[0];
		hits[1] += w.hits[1];
		if (w.winner === 0) weaponsWon[0] += 1;
		else if (w.winner === 1) weaponsWon[1] += 1;
	}

	// Handle fixture-level overrides (walkover, void, incomplete hall-time claim per FEN 10/16/21).
	if (fixture.outcomeOverride) {
		const ov = fixture.outcomeOverride;
		const scored = ov.awardedHits ?? total;
		if (ov.kind === 'void') {
			return {
				id,
				home: fixture.home,
				away: fixture.away,
				kind: fixture.kind,
				status: 'void',
				weapons: ordered,
				total: scored,
				weaponsWon,
				hits: scored,
				winner: null,
				decidedByWeaponCount: false,
				isDraw: false,
				approvals,
				errors
			};
		}
		if (ov.kind === 'walkover_home' || ov.kind === 'walkover_away') {
			return {
				id,
				home: fixture.home,
				away: fixture.away,
				kind: fixture.kind,
				status: 'walkover',
				weapons: ordered,
				total: scored,
				weaponsWon,
				hits: scored,
				winner: ov.kind === 'walkover_home' ? 0 : 1,
				decidedByWeaponCount: false,
				isDraw: false,
				approvals,
				errors
			};
		}
		// incomplete_claim: decide on awardedHits (then weaponsWon).
		const w: TeamSide | null =
			scored[0] !== scored[1]
				? scored[0] > scored[1]
					? 0
					: 1
				: weaponsWon[0] !== weaponsWon[1]
					? weaponsWon[0] > weaponsWon[1]
						? 0
						: 1
					: null;
		return {
			id,
			home: fixture.home,
			away: fixture.away,
			kind: fixture.kind,
			status: w !== null ? 'complete' : 'invalid',
			weapons: ordered,
			total: scored,
			weaponsWon,
			hits: scored,
			winner: w,
			decidedByWeaponCount: scored[0] === scored[1] && w !== null,
			isDraw: false,
			approvals,
			errors: w === null ? [...errors, 'Incomplete fixture claim must determine a winner.'] : errors
		};
	}

	if (errors.length) {
		return {
			id,
			home: fixture.home,
			away: fixture.away,
			kind: fixture.kind,
			status: 'invalid',
			weapons: ordered,
			total,
			weaponsWon,
			hits,
			winner: null,
			decidedByWeaponCount: false,
			isDraw: false,
			approvals,
			errors
		};
	}

	const allPending = ordered.every((w) => w.status === 'pending');
	const allComplete = ordered.every((w) => w.status === 'complete' && w.winner !== null);
	if (allPending) {
		return {
			id,
			home: fixture.home,
			away: fixture.away,
			kind: fixture.kind,
			status: 'pending',
			weapons: ordered,
			total,
			weaponsWon,
			hits,
			winner: null,
			decidedByWeaponCount: false,
			isDraw: false,
			approvals,
			errors: []
		};
	}
	if (!allComplete) {
		return {
			id,
			home: fixture.home,
			away: fixture.away,
			kind: fixture.kind,
			status: 'live',
			weapons: ordered,
			total,
			weaponsWon,
			hits,
			winner: null,
			decidedByWeaponCount: false,
			isDraw: false,
			approvals,
			errors: []
		};
	}

	if (fixture.kind === 'bucs_135') {
		const decidedByWeaponCount = total[0] === total[1];
		const winner: TeamSide =
			total[0] !== total[1] ? (total[0] > total[1] ? 0 : 1) : weaponsWon[0] > weaponsWon[1] ? 0 : 1;
		return {
			id,
			home: fixture.home,
			away: fixture.away,
			kind: fixture.kind,
			status: 'complete',
			weapons: ordered,
			total,
			weaponsWon,
			hits,
			winner,
			decidedByWeaponCount,
			isDraw: false,
			approvals,
			errors: []
		};
	}

	// Winton 6-weapon: total individual victories (54 bouts; 27-27 is a draw).
	const isDraw = total[0] === total[1];
	const winner: TeamSide | null = isDraw ? null : total[0] > total[1] ? 0 : 1;
	return {
		id,
		home: fixture.home,
		away: fixture.away,
		kind: fixture.kind,
		status: 'complete',
		weapons: ordered,
		total,
		weaponsWon,
		hits,
		winner,
		decidedByWeaponCount: false,
		isDraw,
		approvals,
		errors: []
	};
}

/** Reads and evaluates a multi-weapon fixture directly from the CRDT log `State`. */
export function fixtureFromState(
	state: State,
	event: string,
	fixtureId: string
): EvaluatedFixture | null {
	const fixture = get(state, 'fixture', event, fixtureId);
	if (!fixture) return null;
	const expectedKeys =
		fixture.kind === 'bucs_135' ? BUCS_WEAPONS : WINTON_SUBMATCHES.map((s) => s.key);
	const summaries: WeaponResultSummary[] = expectedKeys.map((key) => {
		const matchId = fixture.weaponMatches[key] ?? '';
		if (!matchId) {
			return {
				key,
				matchId: '',
				status: 'pending',
				primary: [0, 0],
				hits: [0, 0],
				winner: null
			};
		}
		if (fixture.kind === 'bucs_135') {
			const evaluated = relayMatchFromState(state, event, matchId, FIE_RELAY_SPEC);
			return {
				key,
				matchId,
				status: evaluated.status,
				primary: evaluated.score,
				hits: evaluated.score,
				winner: evaluated.winner
			};
		}
		const evaluated = bestOfNineFromState(state, event, matchId, WINTON_BEST_OF_9_SPEC);
		return {
			key,
			matchId,
			status: evaluated.status,
			primary: evaluated.victories,
			hits: evaluated.hits,
			winner: evaluated.winner
		};
	});
	const approvals: [FixtureApproval | null, FixtureApproval | null] = [
		get(state, 'approval', event, fixtureId, 0) ?? null,
		get(state, 'approval', event, fixtureId, 1) ?? null
	];
	return evaluateMultiWeaponFixture(fixtureId, fixture, summaries, approvals);
}

/**
 * ---------------------------------------------------------------------------
 * Layer 3: League Scheduler & Standings Table (Invariants I15, I16)
 * ---------------------------------------------------------------------------
 */
export type ScheduledFixture = {
	round: number;
	home: string;
	away: string;
	/** Default side for 1-2-3: home (0) in double-round-robin BUCS leagues (FEN 12.2); null = coin toss. */
	defaultSlots123: TeamSide | null;
};

/**
 * Circle-method round-robin fixture scheduler (`meetings: 1` single or `2` home-and-away).
 * Every pair meets exactly `meetings` times; in double round-robin, home and away reverse in the
 * second half and `defaultSlots123` is `0` (home team = 1-2-3 per BUCS FEN 12.2).
 */
export function scheduleLeague(
	teamIds: readonly string[],
	meetings: 1 | 2 = 2
): ScheduledFixture[] {
	if (teamIds.length < 2) return [];
	const positions = new Map(teamIds.map((id, i) => [id, i]));
	const ring: (string | null)[] = [...teamIds];
	if (ring.length % 2 === 1) ring.push(null); // bye slot
	const n = ring.length;
	const firstHalfRounds = n - 1;
	const firstHalf: ScheduledFixture[] = [];

	const rotated = ring.slice();
	for (let r = 0; r < firstHalfRounds; r++) {
		for (let i = 0; i < n / 2; i++) {
			const a = rotated[i];
			const b = rotated[n - 1 - i];
			if (!a || !b) continue;
			// In a single round robin each team hosts the next half of the field cyclically.
			// Opposite teams in an even field split the extra home date by seed.
			// Preserve the existing mirrored home/away fixtures for two meetings.
			const distance = sure(positions.get(b)) - sure(positions.get(a));
			const swap =
				meetings === 2
					? i === 0
						? r % 2 === 1
						: (r + i) % 2 === 1
					: distance > teamIds.length / 2 || (distance < 0 && distance >= -teamIds.length / 2);
			firstHalf.push({
				round: r + 1,
				home: swap ? b : a,
				away: swap ? a : b,
				defaultSlots123: meetings === 2 ? 0 : null
			});
		}
		// Keep index 0 fixed, rotate indices 1..n-1 clockwise.
		const last = rotated.pop();
		if (last !== undefined) rotated.splice(1, 0, last);
	}

	if (meetings === 1) return firstHalf;
	const secondHalf: ScheduledFixture[] = firstHalf.map((f) => ({
		round: f.round + firstHalfRounds,
		home: f.away,
		away: f.home,
		defaultSlots123: 0
	}));
	return [...firstHalf, ...secondHalf];
}

export type LeagueResultInput = {
	home: string;
	away: string;
	status: 'complete' | 'walkover' | 'void';
	winner: TeamSide | null;
	scored: [number, number];
	weaponsWon?: [number, number];
	isDraw?: boolean;
};

export type LeagueRow = {
	id: string;
	played: number;
	wins: number;
	draws: number;
	losses: number;
	walkoversFor: number;
	walkoversAgainst: number;
	voids: number;
	points: number;
	weaponsWon: number;
	weaponsLost: number;
	scored: number;
	received: number;
	indicator: number;
	place: number;
};

/**
 * Computes deterministic league standings (Invariant I16) honoring walkover deductions
 * (e.g. BUCS `+3 / -3` per FEN 21), configured tie-breakers, and shared places on exact ties.
 */
export function rankLeague(
	teamIds: readonly string[],
	results: readonly LeagueResultInput[],
	config: LeagueConfig = BUCS_LEAGUE_CONFIG
): LeagueRow[] {
	const rows = new Map<string, LeagueRow>();
	for (const id of teamIds) {
		rows.set(id, {
			id,
			played: 0,
			wins: 0,
			draws: 0,
			losses: 0,
			walkoversFor: 0,
			walkoversAgainst: 0,
			voids: 0,
			points: 0,
			weaponsWon: 0,
			weaponsLost: 0,
			scored: 0,
			received: 0,
			indicator: 0,
			place: 0
		});
	}

	// Head-to-head point differential between pairs (for 'head_to_head' tie-breaker).
	const h2h = new Map<string, number>();
	const addH2h = (a: string, b: string, delta: number) => {
		const key = `${a}\0${b}`;
		h2h.set(key, (h2h.get(key) ?? 0) + delta);
	};

	for (const res of results) {
		const home = rows.get(res.home);
		const away = rows.get(res.away);
		if (!home || !away) continue;

		if (res.status === 'void') {
			home.voids += 1;
			away.voids += 1;
			home.points += config.points.voidMatch;
			away.points += config.points.voidMatch;
			continue;
		}

		home.played += 1;
		away.played += 1;
		home.scored += res.scored[0];
		home.received += res.scored[1];
		away.scored += res.scored[1];
		away.received += res.scored[0];
		home.indicator = home.scored - home.received;
		away.indicator = away.scored - away.received;

		if (res.weaponsWon) {
			home.weaponsWon += res.weaponsWon[0];
			home.weaponsLost += res.weaponsWon[1];
			away.weaponsWon += res.weaponsWon[1];
			away.weaponsLost += res.weaponsWon[0];
		}

		if (res.status === 'walkover' && res.winner !== null) {
			if (res.winner === 0) {
				home.wins += 1;
				home.walkoversFor += 1;
				home.points += config.points.walkoverWin;
				away.losses += 1;
				away.walkoversAgainst += 1;
				away.points += config.points.walkoverLoss;
				addH2h(res.home, res.away, 1);
				addH2h(res.away, res.home, -1);
			} else {
				away.wins += 1;
				away.walkoversFor += 1;
				away.points += config.points.walkoverWin;
				home.losses += 1;
				home.walkoversAgainst += 1;
				home.points += config.points.walkoverLoss;
				addH2h(res.away, res.home, 1);
				addH2h(res.home, res.away, -1);
			}
			continue;
		}

		if (res.isDraw || res.winner === null) {
			home.draws += 1;
			away.draws += 1;
			home.points += config.points.draw;
			away.points += config.points.draw;
		} else if (res.winner === 0) {
			home.wins += 1;
			home.points += config.points.win;
			away.losses += 1;
			away.points += config.points.loss;
			addH2h(res.home, res.away, 1);
			addH2h(res.away, res.home, -1);
		} else {
			away.wins += 1;
			away.points += config.points.win;
			home.losses += 1;
			home.points += config.points.loss;
			addH2h(res.away, res.home, 1);
			addH2h(res.home, res.away, -1);
		}
	}

	const cmpCriterion = (a: LeagueRow, b: LeagueRow, criterion: LeagueTieBreaker): number => {
		switch (criterion) {
			case 'points':
				return b.points - a.points;
			case 'wins':
				return b.wins - a.wins;
			case 'weapons_won':
				return b.weaponsWon - a.weaponsWon;
			case 'indicator':
				return b.indicator - a.indicator;
			case 'scored':
				return b.scored - a.scored;
			case 'head_to_head':
				return (h2h.get(`${b.id}\0${a.id}`) ?? 0) - (h2h.get(`${a.id}\0${b.id}`) ?? 0);
		}
	};

	const compare = (a: LeagueRow, b: LeagueRow): number => {
		for (const criterion of config.tieBreakers) {
			const diff = cmpCriterion(a, b, criterion);
			if (diff !== 0) return diff;
		}
		return 0;
	};

	const ordered = [...rows.values()].toSorted((a, b) => compare(a, b) || a.id.localeCompare(b.id));
	ordered.forEach((row, index) => {
		const above = ordered[index - 1];
		row.place = above && compare(above, row) === 0 ? above.place : index + 1;
	});
	return ordered;
}

/** Reads every multi-weapon fixture in `event` from the CRDT log and computes the league table. */
export function leagueTableFromState(
	state: State,
	event: string,
	fallbackConfig: LeagueConfig = BUCS_LEAGUE_CONFIG
): { config: LeagueConfig; fixtures: EvaluatedFixture[]; table: LeagueRow[] } {
	const config = get(state, 'league', event) ?? fallbackConfig;
	const teamIds = teams(state, event).map((t) => t.id);
	const prefix = teamKeys.fixture(event, '');
	const fixtures: EvaluatedFixture[] = [];
	for (const key of state.keys()) {
		if (!key.startsWith(prefix)) continue;
		const fixtureId = key.slice(prefix.length);
		const evaluated = fixtureFromState(state, event, fixtureId);
		if (evaluated) fixtures.push(evaluated);
	}
	fixtures.sort((a, b) => a.id.localeCompare(b.id));

	const inputs: LeagueResultInput[] = fixtures.flatMap((f) =>
		f.status === 'complete' || f.status === 'walkover' || f.status === 'void'
			? [
					{
						home: f.home,
						away: f.away,
						status: f.status,
						winner: f.winner,
						scored: f.hits,
						weaponsWon: f.weaponsWon,
						isDraw: f.isDraw
					}
				]
			: []
	);
	return { config, fixtures, table: rankLeague(teamIds, inputs, config) };
}
