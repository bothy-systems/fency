import {
	entriesFromTable,
	sameEntry,
	needsIdentityReview,
	matchingEntry,
	type Fencer,
	type Details,
	type EntryColumn,
	type InspectedEntries
} from '@fency/rules/competition';

export type EditingRow = { index: number; cells: string[] };
export type Correction = { cells?: string[]; skip?: boolean };
export type Corrections = Record<number, Correction>;
export type ReviewRow = {
	index: number;
	line: number;
	cells: string[];
	entry?: Details;
	invalid: number[];
	skipped: boolean;
	duplicate?: number;
	exact?: boolean;
	paired?: boolean;
	corrected: boolean;
};
export function badRank(column: EntryColumn | undefined, value: string) {
	return (
		!!value &&
		['rank', 'second', 'third', 'fourth', 'fifth'].includes(column ?? '') &&
		(!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)
	);
}

/** Keep original positions through edits and skips. Only identical repetitions are safe to omit. */
export function reviewImport(
	source: InspectedEntries,
	columns: readonly EntryColumn[],
	headed: boolean,
	changes: Corrections,
	entered: Fencer[] = [],
	editing?: number
) {
	const rows: ReviewRow[] = [];
	const entries: Details[] = [];
	const kept: ReviewRow[] = [];
	const targets = new Map<string, ReviewRow>();
	const count =
		source.format === 'empty'
			? 0
			: source.format === 'xml'
				? source.entries.length
				: source.rows.length;
	const hasName =
		source.format === 'xml' ||
		columns.some((col) => col === 'name' || col === 'given' || col === 'family');
	const ambiguous = columns.filter((role, i) => role && columns.indexOf(role) !== i);
	let blockers = 0;
	for (let index = headed ? 1 : 0; index < count; index++) {
		if (source.format === 'empty') break;
		const change = changes[index];
		const cells = change?.cells ?? (source.format === 'xml' ? [] : (source.rows[index] ?? []));
		const entry =
			source.format === 'xml'
				? source.entries[index]
				: entriesFromTable(headed ? [source.rows[0] ?? [], cells] : [cells], columns, headed)[0];
		const skipped = !!change?.skip;
		const invalid = cells.flatMap((cell, i) => (badRank(columns[i], cell) ? [i] : []));
		const row: ReviewRow = {
			index,
			line: source.format === 'xml' ? index + 1 : (source.lineNumbers?.[index] ?? index + 1),
			cells,
			entry,
			invalid,
			skipped,
			corrected: !!change?.cells
		};
		rows.push(row);
		if (skipped || !hasName) continue;
		if (!entry || invalid.length) {
			blockers++;
			continue;
		}
		const target = matchingEntry(entered, entry);
		const found =
			(target && targets.get(target.id)) ??
			kept.find(
				(other) =>
					other.entry && (sameEntry(other.entry, entry) || needsIdentityReview(other.entry, entry))
			);
		if (found) {
			row.duplicate = found.index;
			row.exact = JSON.stringify(found.entry) === JSON.stringify(entry);
			if (!row.exact) {
				blockers++;
				found.paired = true;
			}
			continue;
		}
		if (target) targets.set(target.id, row);
		kept.push(row);
		entries.push(entry);
	}
	const review = hasName
		? rows.filter(
				(r) =>
					!r.entry ||
					r.invalid.length ||
					r.duplicate !== undefined ||
					r.paired ||
					r.skipped ||
					r.corrected ||
					r.index === editing
			)
		: [];
	review.sort((a, b) => (a.duplicate ?? a.index) - (b.duplicate ?? b.index));
	return {
		rows,
		review,
		entries,
		ambiguous,
		blockers,
		blocked: !hasName || !!ambiguous.length || !!blockers
	};
}
export type ImportReview = ReturnType<typeof reviewImport>;
