// Bulk team entry import parsers & event-to-team squad builders.
// Supports FIE Team XML (BaseCompetitionParEquipes / CompetitionParEquipes), AskFRED /
// Sport:80 CSV/TSV with a Team column, quick "Team: Fencer 1, Fencer 2, ..." paste,
// plain one-team-per-line lists, and building teams grouped by club/nation from another event.
import { compareRank, type Fencer } from './competition.ts';
import { federationSnapshot, fencerKey } from './events.ts';
import { parseFieTeamEntries } from './fie-xml.ts';
import type { MemberDetails, TeamDetails } from './kept.ts';
import type { Team, TeamMember } from './team.ts';

export type ImportedTeam = TeamDetails & {
	members: MemberDetails[];
};

export type TeamImportFormat = 'empty' | 'xml' | 'csv' | 'tsv' | 'lines';

export type TeamImportResult = {
	format: TeamImportFormat;
	teams: ImportedTeam[];
	error?: string;
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const memberKey = (m: { family: string; given: string; licence: string; nation: string }) =>
	m.licence.trim() ? `lic:${fencerKey(m)}` : `name:${norm(m.family)}|${norm(m.given)}`;

function splitCsvRow(line: string, sep: string): string[] {
	const out: string[] = [];
	let cur = '';
	let quoted = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line.charAt(i);
		if (quoted) {
			if (ch === '"' && line.charAt(i + 1) === '"') {
				cur += '"';
				i++;
			} else if (ch === '"') {
				quoted = false;
			} else {
				cur += ch;
			}
		} else if (ch === '"') {
			quoted = true;
		} else if (ch === sep) {
			out.push(cur.trim());
			cur = '';
		} else {
			cur += ch;
		}
	}
	out.push(cur.trim());
	return out;
}

/** Splits a full name ("Oliver Harrington" or "HARRINGTON, Oliver") into `{ family, given }`. */
export function splitPersonName(raw: string): { family: string; given: string } {
	const cleaned = raw
		.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
		.replace(/\s+/g, ' ')
		.trim();
	if (!cleaned) return { family: '', given: '' };
	if (cleaned.includes(',')) {
		const [family = '', ...rest] = cleaned.split(',');
		return { family: family.trim(), given: rest.join(' ').trim() };
	}
	const parts = cleaned.split(' ');
	if (parts.length === 1) return { family: parts[0] ?? '', given: '' };
	// If leading word(s) are ALL CAPS (FIE style "HARRINGTON Oliver"), treat uppercase prefix as family.
	const upperPrefix: string[] = [];
	let i = 0;
	while (i < parts.length - 1) {
		const part = parts[i] ?? '';
		if (part.length >= 2 && part === part.toUpperCase() && /[A-Z]/.test(part)) {
			upperPrefix.push(part);
			i++;
		} else {
			break;
		}
	}
	if (upperPrefix.length > 0 && i < parts.length) {
		return { family: upperPrefix.join(' '), given: parts.slice(i).join(' ') };
	}
	return { family: parts.at(-1) ?? '', given: parts.slice(0, -1).join(' ') };
}

function intOrNull(raw: string): number | null {
	const trimmed = raw.trim();
	if (!/^\d+$/.test(trimmed)) return null;
	const n = Number(trimmed);
	return n > 0 && n <= 99999 ? n : null;
}

function cleanNation(raw: string): string {
	return raw
		.trim()
		.toUpperCase()
		.replace(/[^A-Z]/g, '')
		.slice(0, 3);
}

type TeamCol =
	| ''
	| 'team'
	| 'family'
	| 'given'
	| 'name'
	| 'club'
	| 'nation'
	| 'licence'
	| 'dob'
	| 'rank'
	| 'teamRank';

const HEADER_RULES: [RegExp, TeamCol][] = [
	[/^(team|team\s*name|equipe|équipe|squad|mannschaft|equipo|squadra)$/i, 'team'],
	[/^(team\s*rank|team\s*seed|seed)$/i, 'teamRank'],
	[/^(family|last|last\s*name|surname|nom|nachname|apellido|cognome)$/i, 'family'],
	[/^(given|first|first\s*name|forename|prenom|prénom|vorname|nombre|nome)$/i, 'given'],
	[/^(name|fencer|full\s*name|athlete|tireur)$/i, 'name'],
	[/^(club|school|university|uni|institution|verein|society)$/i, 'club'],
	[/^(nation|country|nat|fed|federation|noc|ioc|pays|land)$/i, 'nation'],
	[/^(licence|license|bf|bfa|usfa|fie|id|membership|member\s*id|number)$/i, 'licence'],
	[/\bdob\b|birth|naissance|geburt|nascita|nacimiento/i, 'dob'],
	[/^(rank|ranking|classement|rang|pos)$/i, 'rank']
];

function matchHeader(cell: string): TeamCol {
	const cleaned = cell.trim().toLowerCase();
	for (const [pattern, col] of HEADER_RULES) {
		if (pattern.test(cleaned)) return col;
	}
	return '';
}

function parseTabular(lines: string[], sep: ',' | '\t' | ';'): ImportedTeam[] | null {
	const rows = lines.map((line) => splitCsvRow(line, sep));
	const first = rows[0];
	if (!first) return null;
	const mapped = first.map(matchHeader);
	const teamIdx = mapped.indexOf('team');
	const hasPersonCol =
		mapped.includes('family') || mapped.includes('given') || mapped.includes('name');
	if (teamIdx === -1) return null;

	const dataRows = rows.slice(1);
	const byTeam = new Map<string, ImportedTeam>();
	for (const row of dataRows) {
		const teamName = (row[teamIdx] ?? '').trim();
		if (!teamName) continue;
		const key = norm(teamName);
		const col = (role: TeamCol) => {
			const idx = mapped.indexOf(role);
			return idx === -1 ? '' : (row[idx] ?? '').trim();
		};
		const club = col('club');
		const nation = cleanNation(col('nation'));
		const teamRank = intOrNull(col('teamRank'));

		let team = byTeam.get(key);
		if (!team) {
			team = { name: teamName, club, nation, rank: teamRank, members: [] };
			byTeam.set(key, team);
		} else {
			if (!team.club && club) team.club = club;
			if (!team.nation && nation) team.nation = nation;
			if (team.rank === null && teamRank !== null) team.rank = teamRank;
		}

		if (hasPersonCol) {
			let family = col('family');
			let given = col('given');
			if (!family && !given) {
				const split = splitPersonName(col('name'));
				family = split.family;
				given = split.given;
			}
			if (family || given) {
				team.members.push({
					family: family || given,
					given: family ? given : '',
					club: club || team.club,
					nation: nation || team.nation,
					licence: col('licence'),
					...(col('dob') && { dob: col('dob') }),
					rank: intOrNull(col('rank'))
				});
			}
		} else if (team.rank === null) {
			const fallbackRank = intOrNull(col('rank'));
			if (fallbackRank !== null) team.rank = fallbackRank;
		}
	}
	return [...byTeam.values()];
}

function parseQuickLines(lines: string[]): ImportedTeam[] {
	const out: ImportedTeam[] = [];
	const byKey = new Map<string, ImportedTeam>();

	for (const rawLine of lines) {
		const line = rawLine.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
		if (!line) continue;

		// Format: "Cambridge 1 (CUFC, GBR): Oliver Harrington, Dev Patel, Theo Whitaker"
		const colonIdx = line.indexOf(':');
		let head = line;
		let rosterPart = '';
		if (colonIdx > 0) {
			head = line.slice(0, colonIdx).trim();
			rosterPart = line.slice(colonIdx + 1).trim();
		}

		let name = head;
		let club = '';
		let nation = '';
		let rank: number | null = null;

		const parenMatch = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(head);
		if (parenMatch) {
			name = (parenMatch[1] ?? '').trim();
			const tags = (parenMatch[2] ?? '')
				.split(/[,/|]/)
				.map((s) => s.trim())
				.filter(Boolean);
			for (const tag of tags) {
				if (/^[A-Za-z]{3}$/.test(tag) && !nation && tag === tag.toUpperCase()) {
					nation = tag.toUpperCase();
				} else if (/^#?\d+$/.test(tag) && rank === null) {
					rank = intOrNull(tag.replace('#', ''));
				} else if (!club) {
					club = tag;
				}
			}
		} else if (!rosterPart && head.includes(',')) {
			// Simple CSV line without header: "Cambridge 1, CUFC, GBR, 1"
			const parts = splitCsvRow(head, ',');
			name = parts[0] ?? '';
			club = parts[1] ?? '';
			nation = cleanNation(parts[2] ?? '');
			rank = intOrNull(parts[3] ?? '');
		}

		if (!name) continue;
		const key = norm(name);
		let team = byKey.get(key);
		if (!team) {
			team = { name, club, nation, rank, members: [] };
			byKey.set(key, team);
			out.push(team);
		}

		if (rosterPart) {
			const people = rosterPart
				.split(/[,;]+/)
				.map((s) => s.trim())
				.filter(Boolean);
			for (const person of people) {
				const { family, given } = splitPersonName(person);
				if (!family && !given) continue;
				team.members.push({
					family: family || given,
					given: family ? given : '',
					club,
					nation,
					licence: '',
					rank: null
				});
			}
		}
	}

	return out;
}

/**
 * Inspects and parses a team entry upload or paste:
 * - FIE `<BaseCompetitionParEquipes>` / `<CompetitionParEquipes>` XML (Engarde, Ophardt, Fency)
 * - CSV / TSV with a `Team` column (AskFRED, Sport:80, Excel, Google Sheets)
 * - Quick roster lines (`Team (Club, GBR): Fencer 1, Fencer 2, Fencer 3`) or one team per line
 */
export function parseTeamImport(raw: string): TeamImportResult {
	const text = raw.replace(/^\uFEFF/, '').trim();
	if (!text) return { format: 'empty', teams: [] };

	if (text.startsWith('<')) {
		try {
			const { equipes } = parseFieTeamEntries(text);
			return {
				format: 'xml',
				teams: equipes
					.filter((eq) => eq.name.trim().length > 0)
					.map((eq) => ({
						name: eq.name.trim(),
						club: eq.club.trim(),
						nation: cleanNation(eq.nation),
						rank: eq.initialRank,
						members: eq.members.map((m) => ({
							family: m.family.trim(),
							given: m.given.trim(),
							club: (m.club || eq.club).trim(),
							nation: cleanNation(m.nation || eq.nation),
							licence: m.licence.trim(),
							...(m.dob ? { dob: m.dob } : {}),
							rank: m.initialRank
						}))
					}))
			};
		} catch (caught) {
			return {
				format: 'xml',
				teams: [],
				error: caught instanceof Error ? caught.message : 'Could not read team XML'
			};
		}
	}

	const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
	const first = lines[0];
	if (!first) return { format: 'empty', teams: [] };

	const sep: '\t' | ';' | ',' | null = first.includes('\t')
		? '\t'
		: first.includes(';')
			? ';'
			: first.includes(',')
				? ','
				: null;

	if (sep) {
		const tabular = parseTabular(lines, sep);
		if (tabular) {
			return { format: sep === '\t' ? 'tsv' : 'csv', teams: tabular };
		}
	}

	return { format: 'lines', teams: parseQuickLines(lines) };
}

/** Parses a quick comma- or newline-separated list of fencer names for a single team's squad. */
export function parseQuickRosterNames(
	raw: string,
	defaults: { club: string; nation: string }
): MemberDetails[] {
	const items = raw
		.split(/[\n,;]+/)
		.map((s) => s.trim())
		.filter(Boolean);
	const out: MemberDetails[] = [];
	for (const item of items) {
		const { family, given } = splitPersonName(item);
		if (!family && !given) continue;
		out.push({
			family: family || given,
			given: family ? given : '',
			club: defaults.club,
			nation: defaults.nation,
			licence: '',
			rank: null
		});
	}
	return out;
}

/**
 * Groups entered fencers from an individual event into teams by club or nation, sorted by ranking.
 * This builds local squads. FIE o.41.3, o.42.5, o.57, o.59 and o.60 impose national entry limits
 * for specific competitions. Veteran Worlds also require age-band checks (o.119.2).
 * Clubs/nations with enough fencers for multiple full teams (e.g. 6+ fencers -> 2 teams of 3–4)
 * are split into `Club 1`, `Club 2`, etc. in ranking order.
 */
export function buildTeamsFromFencers(
	fencers: Fencer[],
	groupBy: 'club' | 'nation' = 'club',
	maxPerTeam = 4
): ImportedTeam[] {
	const groups = new Map<string, { label: string; fencers: Fencer[] }>();
	for (const fencer of fencers) {
		const rawLabel = (groupBy === 'club' ? fencer.club : fencer.nation).trim();
		if (!rawLabel) continue;
		const key = norm(rawLabel);
		const existing = groups.get(key);
		if (existing) existing.fencers.push(fencer);
		else groups.set(key, { label: rawLabel, fencers: [fencer] });
	}

	const teamsOut: ImportedTeam[] = [];
	const sortedGroups = [...groups.values()].toSorted((a, b) => a.label.localeCompare(b.label));
	const cap = Math.max(3, maxPerTeam);

	for (const group of sortedGroups) {
		const ordered = group.fencers.toSorted(compareRank);
		// Split into chunks of up to `cap`, balancing so we don't leave a tiny 1-2 person remainder
		// when splitting into 3+ fencer teams (e.g. 6 fencers -> 3 + 3, 7 -> 4 + 3, 8 -> 4 + 4).
		const teamCount = ordered.length >= 6 ? Math.ceil(ordered.length / cap) : 1;
		const chunks: Fencer[][] = Array.from({ length: teamCount }, () => []);
		let cursor = 0;
		for (let t = 0; t < teamCount; t++) {
			const remaining = ordered.length - cursor;
			const teamsLeft = teamCount - t;
			const size = Math.ceil(remaining / teamsLeft);
			chunks[t] = ordered.slice(cursor, cursor + size);
			cursor += size;
		}

		for (const [idx, chunk] of chunks.entries()) {
			const suffix = teamCount > 1 ? ` ${idx + 1}` : ' 1';
			const nation =
				groupBy === 'nation'
					? cleanNation(group.label)
					: cleanNation(chunk.find((f) => f.nation)?.nation ?? '');
			const club = groupBy === 'club' ? group.label : (chunk.find((f) => f.club)?.club ?? '');
			teamsOut.push({
				name: `${group.label}${suffix}`,
				club,
				nation,
				rank: null,
				members: chunk.map((f) => ({
					family: f.family,
					given: f.given,
					club: f.club,
					nation: cleanNation(f.nation),
					licence: f.licence,
					...federationSnapshot(f, f.federationKeys),
					...(f.gender && { gender: f.gender }),
					...(f.dob ? { dob: f.dob } : {}),
					rank: f.rank
				}))
			});
		}
	}

	return teamsOut;
}

export type TeamMergePlan = {
	newTeams: ImportedTeam[];
	addMembers: { teamId: string; teamName: string; members: MemberDetails[] }[];
	skippedTeams: number;
	skippedMembers: number;
};

/** Plans a non-destructive merge of imported teams into existing event teams without duplicates. */
export function mergeTeamImport(
	existingTeams: Team[],
	existingMembersByTeam: ReadonlyMap<string, TeamMember[]>,
	imported: ImportedTeam[]
): TeamMergePlan {
	const existingByName = new Map(existingTeams.map((t) => [norm(t.name), t] as const));
	const newTeams: ImportedTeam[] = [];
	const addMembers: { teamId: string; teamName: string; members: MemberDetails[] }[] = [];
	let skippedTeams = 0;
	let skippedMembers = 0;

	for (const team of imported) {
		const match = existingByName.get(norm(team.name));
		if (!match) {
			newTeams.push(team);
			continue;
		}
		skippedTeams++;
		const existingKeys = new Set((existingMembersByTeam.get(match.id) ?? []).map(memberKey));
		const fresh: MemberDetails[] = [];
		for (const member of team.members) {
			const key = memberKey(member);
			if (existingKeys.has(key)) {
				skippedMembers++;
			} else {
				existingKeys.add(key);
				fresh.push(member);
			}
		}
		if (fresh.length) {
			addMembers.push({ teamId: match.id, teamName: match.name, members: fresh });
		}
	}

	return { newTeams, addMembers, skippedTeams, skippedMembers };
}
