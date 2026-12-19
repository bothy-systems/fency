import type { TimetableEntry } from '@fency/rules/schedule';
import { searchText } from './competition/roster.ts';

/** Build once per schedule change. A name must resolve to one person, even in a large pool. */
export function timetableIndex(rows: TimetableEntry[]) {
	return rows.map((row) => ({
		row,
		context: searchText([row.eventName, row.label, row.date, row.time, row.piste].join(' ')).split(
			/\s+/
		),
		participants: (row.participantNames ?? []).map(person),
		officials: [row.referee, ...(row.assignment?.where.assistants ?? []).map((a) => a.referee)]
			.filter(Boolean)
			.map(person)
	}));
}
function person(name: string) {
	return { name, text: searchText(name) };
}

export function findSlots(
	index: ReturnType<typeof timetableIndex>,
	query: string,
	pisteLabel: string
) {
	const words = searchText(query).trim().split(/\s+/).filter(Boolean);
	const label = searchText(pisteLabel).trim();
	// Bare numbers mean pistes. "Pool 2" still searches the round.
	const poolAt = words.indexOf('pool');
	const pool =
		poolAt >= 0 && /^\d+$/.test(words[poolAt + 1] ?? '') ? words.splice(poolAt, 2)[1] : undefined;
	const at = words.indexOf(label);
	const piste =
		at >= 0 && words[at + 1]
			? words.splice(at, 2)[1]
			: words.length === 1 && /^\d+$/.test(words[0] ?? '')
				? words.pop()
				: undefined;
	const matches = new Map<TimetableEntry, { names: string[]; assistants: string[] }>();
	for (const { row, context, participants, officials } of index) {
		if (pool && row.label.match(/\bPool (\d+)\b/)?.[1] !== pool) continue;
		if (piste && searchText(row.piste) !== piste) continue;
		const remaining = words.filter((word) =>
			/^\d+$/.test(word)
				? !context.includes(word)
				: !context.some((token) => token.startsWith(word))
		);
		const match = ({ text }: ReturnType<typeof person>) =>
			remaining.every((word) => text.includes(word));
		const people = remaining.length ? participants.filter(match) : [];
		const crew = remaining.length ? officials.filter(match) : [];
		if (remaining.length && !people.length && !crew.length) continue;
		matches.set(row, {
			names: people.map((p) => p.name),
			assistants: crew.filter((p) => p.name !== row.referee).map((p) => p.name)
		});
	}
	return matches;
}
