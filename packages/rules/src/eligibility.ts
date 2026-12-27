// Organisation o.29, o.57–62. These checks identify evidence to review.
// They never infer a suspension, refuse an entry or change who is in a draw.
import { competitionRegulations, fencers } from './competition.ts';
import { sha256Hex } from './backup.ts';
import { fullDate as day, federationSnapshot, fencerKey } from './events.ts';
import { get, keyOf, put, type State, type Regulations } from './kept.ts';
import { lacksOlder, teamMembers } from './team.ts';

export type EntryChecks = NonNullable<Regulations['entryChecks']>;
type Issue =
	| 'dob'
	| 'minAge'
	| 'under'
	| 'guardianUnder'
	| 'issuer'
	| 'licence'
	| 'authorization'
	| 'nation'
	| 'perNation'
	| 'roster'
	| 'teamOlder';

// o.29.1–4: a birthday on competition day and a season cutoff are distinct.
// A year alone is sufficient only if every possible birthday gives the same answer.
function below(dob: string, when: string, limit: number) {
	const date = day(when);
	if (!date) return;
	const years = Number(date.slice(0, 4)) - Number(dob.slice(0, 4));
	if (dob.length === 4) {
		if (years === limit && date.slice(5) !== '12-31') return;
		return years < limit;
	}
	return years - Number(date.slice(5) < dob.slice(5)) < limit;
}

export function ageIssues(raw: string | undefined, start: string, policy: EntryChecks): Issue[] {
	const { minAge, under, cutoff, guardianUnder, ageInYear } = policy;
	if (!minAge && !under && !guardianUnder) return [];
	const value = raw?.trim() ?? '';
	const dob = /^[1-9]\d{3}$/.test(value) ? value : day(value);
	const event = day(start);
	if (!dob || !event || dob > event) return ['dob'];
	const issues = new Set<Issue>();
	for (const field of ['minAge', 'under', 'guardianUnder'] as const) {
		const limit = policy[field];
		if (!limit) continue;
		// o.114 counts the age reached in the year of the competition, so 31 December decides.
		const when =
			ageInYear && field !== 'guardianUnder'
				? event.slice(0, 4) + '-12-31'
				: field === 'under' && cutoff
					? cutoff
					: event;
		const result = below(dob, when, limit);
		if (result === undefined) issues.add('dob');
		else if (result !== (field === 'under')) issues.add(field);
	}
	return [...issues];
}

const code = (s: string) => s.trim().toUpperCase();
export function entryReviews(state: State, event: string, start: string, team: boolean) {
	const { entryChecks: policy, teamOlder } = competitionRegulations(state, event);
	if (!policy) return [];
	const entries = fencers(state, event);
	const groups = new Map<string, string[]>();
	const people = new Map<string, ReturnType<typeof teamMembers>>();
	if (team)
		for (const member of teamMembers(state, event)) {
			const group = people.get(member.teamId) ?? [];
			group.push(member);
			people.set(member.teamId, group);
		}
	// o.57–62: count entries, not arrivals. Never choose which members of
	// an oversubscribed delegation should lose their places.
	for (const entry of entries) {
		const nation = code(entry.nation);
		const group = groups.get(nation) ?? [];
		group.push(entry.id);
		groups.set(nation, group);
	}
	const version = (key: string) =>
		state
			.get(key)
			?.map((e) => e.id)
			.toSorted();
	// One digest per affected delegation. Order of offline merges must not matter.
	const digests = new Map<string, string>();
	const issuer = code(policy.issuer ?? '');
	const rounds = version(keyOf('rounds', event));
	return entries.flatMap((entry) => {
		const nation = code(entry.nation);
		const quota =
			policy.host && nation === code(policy.host)
				? (policy.hostLimit ?? policy.perNation)
				: policy.perNation;
		let group = groups.get(nation) ?? [];
		const over = !!quota && group.length > quota;
		if (over && !digests.has(nation)) {
			group = group.toSorted();
			groups.set(nation, group);
			digests.set(nation, sha256Hex(JSON.stringify(group)));
		}
		const members = people.get(entry.id) ?? [];
		const roster = team && members.length ? members : [entry];
		const empty = team && !members.length;
		// o.119.2: a veteran team needs someone from its older age group.
		const older =
			team && !empty && !!teamOlder && lacksOlder(members, teamOlder, Number(start.slice(0, 4)));
		const owner = version(team ? keyOf('team', event, entry.id) : keyOf('fencer', event, entry.id));
		return roster.flatMap((person) => {
			const id = team && !empty ? person.id : 'self';
			const participant = team && !empty ? version(keyOf('member', event, entry.id, id)) : owner;
			const issues: Issue[] = [];
			let licence = person.licence;
			if ((policy.perNation || policy.hostLimit) && !/^[A-Z]{3}$/.test(nation))
				issues.push('nation');
			else if (over) issues.push('perNation');
			if (empty) {
				if (policy.minAge || policy.under || policy.guardianUnder || issuer || policy.authorization)
					issues.push('roster');
			} else {
				issues.push(...ageIssues(person.dob, start, policy));
				if (older) issues.push('teamOlder');
				// o.61.6: even one exact membership match proves neither current
				// entitlement nor that the national federation requested this entry.
				if (issuer) {
					const keys = federationSnapshot(person, person.federationKeys).federationKeys ?? [
						fencerKey(person)
					];
					const matches = keys.filter(
						(k) => k.startsWith(issuer) && /^\d+$/.test(k.slice(issuer.length))
					);
					if (matches.length === 1) licence = matches[0] ?? licence;
					issues.push(matches.length === 1 ? 'licence' : 'issuer');
				}
				if (policy.authorization) issues.push('authorization');
			}
			const key = keyOf('entryReview', event, entry.id, id);
			const conflict =
				rounds?.length !== 1 ||
				owner?.length !== 1 ||
				participant?.length !== 1 ||
				(state.get(key)?.length ?? 0) > 1;
			if (!issues.length && !conflict) return [];
			const basisFor = (delegation: string | string[] | null) =>
				JSON.stringify([start, policy, owner, participant, delegation, issues]);
			const basis = basisFor(digests.get(nation) ?? null);
			const saved = get(state, 'entryReview', event, entry.id, id);
			// v0.1.510 stored the sorted IDs in place of the digest. Only compare that
			// representation on a miss, and never write it back for new reviews.
			const review =
				!conflict && saved && (saved.basis === basis || (over && saved.basis === basisFor(group)))
					? saved
					: undefined;
			return [
				{
					key,
					basis,
					entry: entry.id,
					id,
					name: team && !empty ? person.name + ' · ' + entry.name : entry.name,
					issues,
					review,
					conflict,
					empty,
					club: person.club || entry.club,
					licence,
					nation,
					quota,
					total: group.length
				}
			];
		});
	});
}

export type EntryReview = ReturnType<typeof entryReviews>[number];
/** Keep the official and input revisions, never copy a date of birth or credential into this record. */
export function reviewWrite(event: string, row: EntryReview, by: string | null, at: number) {
	if (row.conflict || row.issues.includes('roster') || (by !== null && !by.trim())) return;
	return put(
		'entryReview',
		event,
		row.entry,
		row.id,
		by === null ? null : { basis: row.basis, by: by.trim(), at }
	);
}
