import { stages, type Where } from '@fency/rules/competition';
import { isTeamCompetition } from '@fency/rules/events';
import { get, readAs, type State } from '@fency/rules/kept';
import type { Entry } from '@fency/rules/log';
import { teamMatchStarted } from '@fency/rules/team';
import type { CompetitionEventSummary } from './data/api.ts';
import { poolTeamMatch, deTeamMatch, type OpenTeamMatch } from './competition/team-export.ts';
import { stageTab } from './competition/bouts.ts';
import type { LocalServerPeerSession } from './lan.ts';
import type { CompetitionPerson } from './organizer.ts';
import { recent } from './venue-activity.ts';

type Event = CompetitionEventSummary;
export type Duty = { key: string; event: Event; where: Partial<Where>; tab: string; label: string };
export type Match = { event: Event; match: OpenTeamMatch; locked: [boolean, boolean] };

/** A peer is a device, not an invitation. Never match by a display name or a shared desk code. */
export function contact(peers: LocalServerPeerSession[], now: number) {
	const last = peers
		.filter((p) => !p.revoked && !p.isHost)
		.toSorted((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))[0];
	return { last, active: !!last && recent(Date.parse(last.lastSeenAt), now) };
}

/** Resolve a submitted score by device first. LAN writers share the host account prefix. */
export function scoreAuthor(
	entry: Entry,
	peers: LocalServerPeerSession[],
	people: CompetitionPerson[]
) {
	const peer = peers.find((p) => p.devicePrefix && entry.id.startsWith(p.devicePrefix + '-'));
	if (peer) {
		const ref = peer.role === 'referee' ? people.find((p) => p.id === peer.officialId) : undefined;
		return ref?.name || ref?.email || peer.label;
	}
	const match = /^([^.]+)\.[a-z0-9]{8}\/\d+$/i.exec(entry.id);
	const person = match && people.find((p) => p.id === match[1]);
	return person?.name || person?.email;
}

export function latestScore(log: State, events: Event[]) {
	const ids = new Set(events.filter((e) => !e.uploaded).map((e) => e.id));
	let latest: Entry | undefined;
	for (const [key, values] of log) {
		const entry = values[0];
		if (!entry || !entry.value || values.length !== 1) continue;
		const match = /^event\/([^/]+)\/(?:bout|de|leg|boutLeg|sparring)\//.exec(key);
		if (!match?.[1] || !ids.has(match[1]) || !Number.isFinite(Date.parse(entry.at))) continue;
		const value = readAs(key, entry.value);
		if (!value || (typeof value === 'object' && 'hits' in value && value.hits === null)) continue;
		if (!latest || Date.parse(entry.at) > Date.parse(latest.at)) latest = entry;
	}
	return latest;
}

/** The first leg or bout closes captain access even where the desk supplied the starters. */
export function lineupLocks(log: State, event: string, match: string): [boolean, boolean] {
	if (teamMatchStarted(log, event, match)) return [true, true];
	return [
		!!get(log, 'lineup', event, match, 0)?.locked,
		!!get(log, 'lineup', event, match, 1)?.locked
	];
}

/** Only current, playable assignments create an expectation of a referee or a lineup. */
export function handoff(
	log: State,
	events: Event[],
	write: (sets: [string, unknown][]) => unknown
) {
	const duties: Duty[] = [];
	const matches: Match[] = [];
	for (const event of events) {
		if (event.uploaded) continue;
		const team = isTeamCompetition(event);
		function addMatch(match: OpenTeamMatch | null) {
			if (match) matches.push({ event, match, locked: lineupLocks(log, event.id, match.matchId) });
		}
		for (const stage of stages(log, event.id)) {
			const tab = stageTab(stage);
			if (stage.kind === 'pools' && stage.drawn) {
				const drawn = stage.drawn;
				for (const [index, pool] of drawn.pools.entries()) {
					const pending = pool.bouts.filter((b) => !b.annulled && !b.result);
					const label = String(index + 1);
					if (pending.some((b) => !pool.second || b.piste === 1))
						duties.push({ key: label + '-1', event, tab, label, where: pool.where });
					if (pool.second && pending.some((b) => b.piste === 2))
						duties.push({ key: label + '-2', event, tab, label, where: pool.second.where });
					if (team)
						for (const bout of pending)
							addMatch(
								poolTeamMatch(
									event.id,
									drawn.draw,
									bout,
									bout.right.name + ' · ' + bout.left.name,
									write
								)
							);
				}
			} else if (stage.kind === 'de' && stage.table && !stage.table.held) {
				for (const bout of stage.table.ready) {
					if (bout.bye || bout.winner || !bout.top || !bout.bottom) continue;
					duties.push({ key: bout.key, event, tab, label: bout.name, where: bout.where });
					if (team) addMatch(deTeamMatch(event.id, stage.table.id, bout, bout.name, write));
				}
			}
		}
	}
	return { duties, matches };
}
