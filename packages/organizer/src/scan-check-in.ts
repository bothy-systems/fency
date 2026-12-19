import { fencers, stages, put } from '@fency/rules/competition';
import { fencerKey, federationSnapshot, isTeamCompetition, licenceOf } from '@fency/rules/events';
import type { State } from '@fency/rules/kept';
import { teamMembers } from '@fency/rules/team';
import type { EventSummary } from './data/api.ts';

type RosterEvent = EventSummary & { uploaded?: unknown };
export type Arrival = {
	event: RosterEvent;
	key: string;
	name: string;
	club: string;
	team?: string;
	primary: string;
	numbers: string[];
	present: boolean;
	locked: boolean;
};

// The closed control only needs the first usable number. Defer alias expansion until opened.
function* arrivals(log: State, events: RosterEvent[]) {
	for (const event of events) {
		if (event.uploaded) continue;
		const entered = fencers(log, event.id);
		const teams = new Map(entered.map((team) => [team.id, team.name]));
		const drawn = new Set(
			stages(log, event.id).flatMap((stage) =>
				stage.kind === 'pools'
					? (stage.drawn?.pools ?? []).flatMap((pool) => pool.fencers.map((one) => one.id))
					: (stage.table?.seeds ?? []).map((seed) => seed.fencer.id)
			)
		);
		const people = isTeamCompetition(event) ? teamMembers(log, event.id) : entered;
		for (const person of people) {
			const team =
				'teamId' in person && typeof person.teamId === 'string' ? person.teamId : undefined;
			if (team && !teams.has(team)) continue;
			const [key] = team
				? put('memberPresent', event.id, team, person.id, true)
				: put('present', event.id, person.id, true);
			const primary = fencerKey(person);
			yield {
				person,
				row: {
					event,
					key,
					team: team ? teams.get(team) : undefined,
					name: person.name,
					club: person.club,
					primary,
					present: person.present,
					locked: drawn.has(team ?? person.id) || (log.get(key)?.length ?? 0) > 1
				}
			};
		}
	}
}

export function canScan(log: State, events: RosterEvent[]) {
	for (const { row } of arrivals(log, events)) {
		if (!row.locked && licenceOf(row.primary, '')) return true;
	}
	return false;
}

export function scanRoster(
	log: State,
	events: RosterEvent[],
	aliases: Record<string, string[]> = {}
) {
	const roster: Arrival[] = [];
	for (const { row, person } of arrivals(log, events)) {
		const { primary } = row;
		const cached = federationSnapshot(person, aliases[primary]).federationKeys ?? [];
		const linked = federationSnapshot(person, [...cached, ...(person.federationKeys ?? [])]);
		roster.push({
			...row,
			numbers: licenceOf(primary, '') ? (linked.federationKeys ?? [primary]) : []
		});
	}
	// A manually entered second event may have only the primary ID. Reuse a
	// verified snapshot from another entry even if the desk has no connection.
	const links = new Map<string, Set<string>>();
	for (const row of roster) {
		if (row.numbers.length < 2) continue;
		const group = new Set(row.numbers.flatMap((number) => [...(links.get(number) ?? [number])]));
		for (const number of group) links.set(number, group);
	}
	for (const row of roster) {
		const group = links.get(row.primary);
		if (group) row.numbers = [...group];
	}
	return roster;
}

const fold = (text: string) =>
	text
		.normalize('NFD')
		.replaceAll(/\p{Diacritic}/gu, '')
		.trim()
		.toLowerCase()
		.replaceAll(/\s+/g, ' ');

/** Match the entire code. Never extract a number from an arbitrary URL or use a name for automatic check-in. */
export function scanMatches(roster: Arrival[], text: string) {
	const raw = text.trim();
	const code = /^[a-z0-9][a-z0-9 -]*$/i.test(raw) ? fencerKey({ licence: raw }) : '';
	const bare = /^\d+$/.test(code);
	const matches = code
		? roster.filter((row) =>
				row.numbers.some(
					(id) => id === code || (bare && /^[A-Z]{3}\d+$/.test(id) && id.slice(3) === code)
				)
			)
		: [];
	if (!matches.length) {
		const query = fold(raw);
		return {
			auto: false,
			groups: query
				? roster.filter((row) => fold(row.name).includes(query)).map((row) => [row])
				: []
		};
	}
	// A bare number can belong to different federations. Only link entries across events
	// when the credentials overlap and the names agree. Duplicate entries in one event need a choice.
	const groups: Arrival[][] = [];
	for (const row of matches) {
		const group = groups.find((candidate) =>
			candidate.every(
				(other) =>
					fold(other.name) === fold(row.name) &&
					other.event.id !== row.event.id &&
					other.numbers.some((id) => row.numbers.includes(id))
			)
		);
		if (group) group.push(row);
		else groups.push([row]);
	}
	return { auto: groups.length === 1, groups };
}
