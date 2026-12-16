// Organisation o.29, o.57–62. These checks identify evidence to review.
// They never infer a suspension, refuse an entry or change who is in a draw.
import { eventRegulations, fencers } from './competition.ts';
import { federationSnapshot, fencerKey } from './events.ts';
import { get, keyOf, put, type State, type Regulations } from './kept.ts';
import { teamMembers } from './team.ts';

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
	| 'roster';

function day(raw: string) {
	const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
	const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
	const year = iso?.[1] ?? local?.[3],
		month = iso?.[2] ?? local?.[2],
		date = iso?.[3] ?? local?.[1];
	if (!year || !month || !date) return;
	const value = year + '-' + month.padStart(2, '0') + '-' + date.padStart(2, '0');
	const parsed = new Date(value);
	if (Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value)) return value;
}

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
	const { minAge, under, cutoff, guardianUnder } = policy;
	if (!minAge && !under && !guardianUnder) return [];
	const value = raw?.trim() ?? '';
	const dob = /^[1-9]\d{3}$/.test(value) ? value : day(value);
	const event = day(start);
	if (!dob || !event || dob > event) return ['dob'];
	const issues = new Set<Issue>();
	for (const field of ['minAge', 'under', 'guardianUnder'] as const) {
		const limit = policy[field];
		if (!limit) continue;
		const result = below(dob, field === 'under' && cutoff ? cutoff : event, limit);
		if (result === undefined) issues.add('dob');
		else if (result !== (field === 'under')) issues.add(field);
	}
	return [...issues];
}

const code = (s: string) => s.trim().toUpperCase();
export function entryReviews(state: State, event: string, start: string, team: boolean) {
	const policy = eventRegulations(state, event).entryChecks;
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
	const issuer = code(policy.issuer ?? '');
	const rounds = version(keyOf('rounds', event));
	return entries.flatMap((entry) => {
		const nation = code(entry.nation);
		const quota =
			policy.host && nation === code(policy.host)
				? (policy.hostLimit ?? policy.perNation)
				: policy.perNation;
		const group = groups.get(nation) ?? [];
		const over = !!quota && group.length > quota;
		const members = people.get(entry.id) ?? [];
		const roster = team && members.length ? members : [entry];
		const empty = team && !members.length;
		const owner = version(team ? keyOf('team', event, entry.id) : keyOf('fencer', event, entry.id));
		return roster.flatMap((person) => {
			const id = team && !empty ? person.id : 'self';
			const participant = team && !empty ? version(keyOf('member', event, entry.id, id)) : owner;
			const issues: Issue[] = [];
			if (quota && !/^[A-Z]{3}$/.test(nation)) issues.push('nation');
			else if (over) issues.push('perNation');
			if (empty) {
				if (policy.minAge || policy.under || policy.guardianUnder || issuer || policy.authorization)
					issues.push('roster');
			} else {
				issues.push(...ageIssues(person.dob, start, policy));
				// o.61.6: even one exact membership match proves neither current
				// entitlement nor that the national federation requested this entry.
				if (issuer) {
					const keys = federationSnapshot(person, person.federationKeys).federationKeys ?? [
						fencerKey(person)
					];
					const matches = keys.filter(
						(k) => k.startsWith(issuer) && /^\d+$/.test(k.slice(issuer.length))
					);
					issues.push(matches.length === 1 ? 'licence' : 'issuer');
				}
				if (policy.authorization) issues.push('authorization');
			}
			if (!issues.length) return [];
			const key = keyOf('entryReview', event, entry.id, id);
			const basis = JSON.stringify([
				start,
				policy,
				owner,
				participant,
				over ? group.toSorted() : null,
				issues
			]);
			const saved = get(state, 'entryReview', event, entry.id, id);
			const conflict =
				rounds?.length !== 1 ||
				owner?.length !== 1 ||
				participant?.length !== 1 ||
				(state.get(key)?.length ?? 0) > 1;
			const review = !conflict && saved?.basis === basis ? saved : undefined;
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
	if (row.conflict || row.empty || (by !== null && !by.trim())) return;
	return put(
		'entryReview',
		event,
		row.entry,
		row.id,
		by === null ? null : { basis: row.basis, by: by.trim(), at }
	);
}
