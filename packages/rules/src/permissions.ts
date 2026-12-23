// Which log keys a referee or check-in desk official may write. Shared between fency.events'
// server endpoint and the desktop app's embedded fency.local so both enforce the exact same ACLs.
import { keys, stages, tableauBouts } from './competition.ts';
import { get, type State } from './kept.ts';
import { teamKeys, teamMatchStarted, teamMembers, teams } from './team.ts';

export const SCORES_KEY = /^event\/[0-9a-f-]{36}\/(bout|de|card|matchMeta|lineup|leg|boutLeg)\//;
export const ARRIVALS_KEY = /^event\/[0-9a-f-]{36}\/(present|memberPresent)\//;
export const CAPTAIN_KEY = /^event\/[0-9a-f-]{36}\/(lineup|defaultLineup|memberPresent|approval)\//;

export type RefereeAllowlist = {
	exact: string[];
	prefixes: string[];
};

export type CaptainAllowlist = {
	exact: string[];
};

/** Exact bout/DE keys and card prefixes assigned to `officialId` across `eventIds`. */
export function refereeAllowedKeys(
	state: State,
	eventIds: readonly string[],
	officialId: string
): RefereeAllowlist {
	const exact = new Set<string>();
	const prefixes = new Set<string>();
	if (!officialId) return { exact: [], prefixes: [] };

	const allowTeamMatch = (eventId: string, matchId: string) => {
		exact.add(teamKeys.matchMeta(eventId, matchId));
		prefixes.add(`event/${eventId}/lineup/${matchId}/`);
		prefixes.add(`event/${eventId}/leg/${matchId}/`);
		prefixes.add(`event/${eventId}/boutLeg/${matchId}/`);
	};

	for (const eventId of eventIds) {
		const before = exact.size;
		const isTeam = teams(state, eventId).length > 0;
		for (const stage of stages(state, eventId)) {
			if (stage.kind === 'pools') {
				for (const pool of stage.drawn?.pools ?? []) {
					if (pool.where.official === officialId) {
						for (const bout of pool.bouts) {
							if (!pool.second || bout.piste === 1) {
								exact.add(bout.key);
								if (isTeam) allowTeamMatch(eventId, bout.key);
							}
						}
					}
					if (pool.second?.where.official === officialId) {
						for (const bout of pool.bouts) {
							if (bout.piste === 2) {
								exact.add(bout.key);
								if (isTeam) allowTeamMatch(eventId, bout.key);
							}
						}
					}
				}
			} else if (stage.table) {
				const table = stage.table;
				for (const bout of tableauBouts(table)) {
					if (bout.where.official === officialId) {
						const deKey = keys.de(eventId, table.id, bout.key);
						exact.add(deKey);
						if (isTeam) allowTeamMatch(eventId, `${table.id}/${bout.key}`);
					}
				}
			}
		}
		// Multi-weapon fixtures assigned to this referee via `where/match/<matchId>`.
		const fixturePrefix = teamKeys.fixture(eventId, '');
		for (const key of state.keys()) {
			if (!key.startsWith(fixturePrefix)) continue;
			const fixtureId = key.slice(fixturePrefix.length);
			const fixture = get(state, 'fixture', eventId, fixtureId);
			if (!fixture) continue;
			for (const matchId of Object.values(fixture.weaponMatches)) {
				const where = get(state, 'where', eventId, `match/${matchId}`);
				if (where?.official === officialId) allowTeamMatch(eventId, matchId);
			}
		}
		if (exact.size > before) prefixes.add(keys.card(eventId, ''));
	}

	return { exact: [...exact], prefixes: [...prefixes] };
}

/** Whether `key` is permitted by `allow` (always gated by `SCORES_KEY`). */
export function refereeMayWrite(allow: RefereeAllowlist, key: string): boolean {
	if (!SCORES_KEY.test(key)) return false;
	return allow.exact.includes(key) || allow.prefixes.some((prefix) => key.startsWith(prefix));
}

/**
 * Exact lineup, pre-draw default lineup, own-squad attendance, and BUCS sheet approval keys a
 * team captain may write:
 * - `defaultLineup/<teamId>` and `memberPresent/<teamId>/<memberId>` for their own squad
 * - `lineup/<match>/<side>` ONLY for their own side, while unlocked and before the match starts
 *   (relay leg 1, or any bout of a best of 9)
 * - `approval/<fixture>/<side>` ONLY for their own side (`0` = home, `1` = away)
 * Enforced identically on fency.events and the desktop fency.local (`fency.local`).
 */
export function captainAllowedKeys(
	state: State,
	eventIds: readonly string[],
	teamId: string
): CaptainAllowlist {
	const exact = new Set<string>();
	if (!teamId) return { exact: [] };

	const maybeAllowLineup = (eventId: string, matchId: string, side: 0 | 1) => {
		const existing = get(state, 'lineup', eventId, matchId, side);
		if (existing?.locked) return;
		if (teamMatchStarted(state, eventId, matchId)) return;
		exact.add(teamKeys.lineup(eventId, matchId, side));
	};

	for (const eventId of eventIds) {
		if (get(state, 'team', eventId, teamId)) {
			exact.add(teamKeys.defaultLineup(eventId, teamId));
			for (const member of teamMembers(state, eventId, teamId)) {
				exact.add(teamKeys.memberPresent(eventId, teamId, member.id));
			}
		}

		for (const stage of stages(state, eventId)) {
			if (stage.kind === 'pools') {
				for (const pool of stage.drawn?.pools ?? []) {
					for (const bout of pool.bouts) {
						if (bout.right.id === teamId) maybeAllowLineup(eventId, bout.key, 0);
						else if (bout.left.id === teamId) maybeAllowLineup(eventId, bout.key, 1);
					}
				}
			} else if (stage.table) {
				const table = stage.table;
				for (const bout of tableauBouts(table)) {
					if (bout.bye) continue;
					const matchId = `${table.id}/${bout.key}`;
					if (bout.top?.fencer.id === teamId) maybeAllowLineup(eventId, matchId, 0);
					else if (bout.bottom?.fencer.id === teamId) maybeAllowLineup(eventId, matchId, 1);
				}
			}
		}

		// Multi-weapon fixtures (BUCS / Winton): allow own-side lineups per weapon + fixture approval.
		const fixturePrefix = teamKeys.fixture(eventId, '');
		for (const key of state.keys()) {
			if (!key.startsWith(fixturePrefix)) continue;
			const fixtureId = key.slice(fixturePrefix.length);
			const fixture = get(state, 'fixture', eventId, fixtureId);
			if (!fixture) continue;
			const side: 0 | 1 | null = fixture.home === teamId ? 0 : fixture.away === teamId ? 1 : null;
			if (side === null) continue;
			exact.add(teamKeys.approval(eventId, fixtureId, side));
			for (const matchId of Object.values(fixture.weaponMatches)) {
				maybeAllowLineup(eventId, matchId, side);
			}
		}
	}

	return { exact: [...exact] };
}

/** Whether `key` is permitted by a captain allowlist (always gated by `CAPTAIN_KEY`). */
export function captainMayWrite(allow: CaptainAllowlist, key: string): boolean {
	if (!CAPTAIN_KEY.test(key)) return false;
	return allow.exact.includes(key);
}

/** Computes allowlists for every official ID, ready to push to the desktop fency.local. */
export function allRefereePermissions(
	state: State,
	eventIds: readonly string[],
	officialIds: readonly string[]
): Record<string, RefereeAllowlist> {
	const map: Record<string, RefereeAllowlist> = {};
	for (const id of officialIds) {
		if (!id) continue;
		map[id] = refereeAllowedKeys(state, eventIds, id);
	}
	return map;
}

/** Computes captain allowlists keyed by `<eventId>:<teamId>`, ready to push to the desktop fency.local. */
export function allCaptainPermissions(
	state: State,
	eventIds: readonly string[]
): Record<string, CaptainAllowlist> {
	const map: Record<string, CaptainAllowlist> = {};
	for (const eventId of eventIds) {
		for (const team of teams(state, eventId)) {
			map[`${eventId}:${team.id}`] = captainAllowedKeys(state, [eventId], team.id);
		}
	}
	return map;
}
