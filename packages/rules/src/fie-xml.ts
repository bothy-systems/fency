// Pure FIE XML (CompetitionIndividuelle) decoder and structural parser for competition replay
// and verification. Handles UTF-8 and ISO-8859-1 encodings, v3.3 (RangFinal/Classement) and
// legacy (Classement) placing attributes, multiple pool rounds, direct elimination suites,
// repêchage, third-place bouts, and placement matches.

export type FieWeapon = 'foil' | 'epee' | 'sabre';
export type FieGender = 'men' | 'women' | 'mixed';
export type FieStatus = 'placed' | 'withdrew' | 'excluded' | 'dns';

export type FieTireur = {
	id: string;
	family: string;
	given: string;
	club: string;
	nation: string;
	ligue?: string;
	licence: string;
	dob: string;
	initialRank: number | null;
	finalPlace: number | null;
	status: FieStatus;
};

export type FieMatchSide = {
	ref: string;
	hits: number | null;
	status: string;
};

export type FieMatch = {
	id: string;
	sides: FieMatchSide[];
};

export type FiePoolLine = {
	ref: string;
	seat: number;
	victories: number | null;
	bouts: number | null;
	scored: number | null;
	received: number | null;
	rank: number | null;
};

export type FiePool = {
	id: string;
	fencers: FiePoolLine[];
	matches: FieMatch[];
};

export type FiePhaseRanking = {
	ref: string;
	initialRank: number | null;
	finalRank: number | null;
	status: string;
};

export type FiePoolPhase = {
	kind: 'pools';
	id: string;
	phaseId: string;
	qualifiersCount: number | null;
	rankings: FiePhaseRanking[];
	pools: FiePool[];
};

export type FieTableau = {
	id: string;
	title: string;
	size: number;
	matches: FieMatch[];
};

export type FieSuite = {
	id: string;
	letter: string;
	title: string;
	tables: FieTableau[];
};

export type FieTableauPhase = {
	kind: 'de';
	id: string;
	phaseId: string;
	rankings: FiePhaseRanking[];
	suites: FieSuite[];
};

export type FiePhase = FiePoolPhase | FieTableauPhase;

export type FieCompetition = {
	id: string;
	title: string;
	venue: string;
	date: string;
	version: string;
	weapon: FieWeapon;
	gender: FieGender;
	category: string;
	placingAttribute: 'RangFinal' | 'Classement';
	tireurs: FieTireur[];
	phases: FiePhase[];
};

export class FieXmlError extends Error {}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'"
};

function unescapeXml(text: string): string {
	return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
		if (body.startsWith('#x') || body.startsWith('#X')) {
			const code = Number.parseInt(body.slice(2), 16);
			return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
		}
		if (body.startsWith('#')) {
			const code = Number.parseInt(body.slice(1), 10);
			return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
		}
		return ENTITIES[body] ?? whole;
	});
}

function parseAttributes(raw: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [, name, dbl, sgl] of raw.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
		if (name) out[name] = unescapeXml(dbl ?? sgl ?? '').trim();
	}
	return out;
}

function intOrNull(value: string | undefined): number | null {
	if (!value || !/^\d+$/.test(value.trim())) return null;
	return Number.parseInt(value.trim(), 10);
}

function parseIsoDate(raw: string | undefined): string {
	if (!raw) return '';
	const value = raw.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
	const parts = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(value);
	if (!parts) return '';
	const day = (parts[1] ?? '').padStart(2, '0');
	const month = (parts[2] ?? '').padStart(2, '0');
	const yearRaw = parts[3] ?? '';
	const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;
	return `${year}-${month}-${day}`;
}

const WEAPON_MAP: Record<string, FieWeapon> = { F: 'foil', E: 'epee', S: 'sabre' };
const GENDER_MAP: Record<string, FieGender> = {
	M: 'men',
	H: 'men',
	F: 'women',
	D: 'women',
	X: 'mixed',
	FM: 'mixed'
};
const CATEGORY_MAP: Record<string, string> = {
	S: 'Senior',
	J: 'Junior',
	C: 'Cadet',
	V: 'Veteran',
	M: 'Under 14'
};

/** Decode raw FIE XML bytes, honouring declared ISO-8859-1 / Windows-1252 or UTF-8 encoding. */
export function decodeFieXml(bytes: Uint8Array): string {
	const head = new TextDecoder('latin1').decode(bytes.slice(0, 200));
	const declared = /encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1]?.toLowerCase() ?? 'utf-8';
	const latin = /8859-1|latin-?1|windows-1252/.test(declared);
	return new TextDecoder(latin ? 'windows-1252' : 'utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

function parseMatches(block: string): FieMatch[] {
	const matches: FieMatch[] = [];
	for (const [, attrsRaw = '', body = ''] of block.matchAll(
		/<Match(?:\s([^>]*))?>([\s\S]*?)<\/Match>/g
	)) {
		const attrs = parseAttributes(attrsRaw);
		const sides: FieMatchSide[] = [];
		for (const [, sideRaw = ''] of body.matchAll(/<Tireur(?:\s([^>]*?))?\/?>/g)) {
			const s = parseAttributes(sideRaw);
			if (!s.REF) continue;
			sides.push({
				ref: s.REF,
				hits: intOrNull(s.Score),
				status: (s.Statut ?? '').toUpperCase()
			});
		}
		matches.push({ id: attrs.ID ?? String(matches.length + 1), sides });
	}
	return matches;
}

function parsePhaseRankings(blockWithoutChildren: string): FiePhaseRanking[] {
	const rankings: FiePhaseRanking[] = [];
	for (const [, attrsRaw = ''] of blockWithoutChildren.matchAll(/<Tireur\s([^>]*?)\/?>/g)) {
		const t = parseAttributes(attrsRaw);
		if (!t.REF) continue;
		rankings.push({
			ref: t.REF,
			initialRank: intOrNull(t.RangInitial),
			finalRank: intOrNull(t.RangFinal),
			status: (t.Statut ?? '').toUpperCase()
		});
	}
	return rankings;
}

function parsePoolPhase(attrsRaw: string, body: string, index: number): FiePoolPhase {
	const attrs = parseAttributes(attrsRaw);
	const withoutPools = body.replace(/<Poule\b[\s\S]*?<\/Poule>/g, '');
	const rankings = parsePhaseRankings(withoutPools);
	const pools: FiePool[] = [];

	for (const [, poolAttrsRaw = '', poolBody = ''] of body.matchAll(
		/<Poule(?:\s([^>]*))?>([\s\S]*?)<\/Poule>/g
	)) {
		const poolAttrs = parseAttributes(poolAttrsRaw);
		const matches = parseMatches(poolBody);
		const withoutMatches = poolBody.replace(/<Match\b[\s\S]*?<\/Match>/g, '');
		const fencers: FiePoolLine[] = [];
		for (const [, fRaw = ''] of withoutMatches.matchAll(/<Tireur\s([^>]*?)\/?>/g)) {
			const f = parseAttributes(fRaw);
			if (!f.REF) continue;
			fencers.push({
				ref: f.REF,
				seat: intOrNull(f.NoDansLaPoule) ?? fencers.length + 1,
				victories: intOrNull(f.NbVictoires),
				bouts: intOrNull(f.NbMatches),
				scored: intOrNull(f.TD),
				received: intOrNull(f.TR),
				rank: intOrNull(f.RangPoule)
			});
		}
		// Some FIE XML exports omit pool-level <Tireur> tags and only emit <Match> pairs.
		if (!fencers.length) {
			const seen = new Set<string>();
			for (const m of matches) {
				for (const side of m.sides) {
					if (seen.has(side.ref)) continue;
					seen.add(side.ref);
					fencers.push({
						ref: side.ref,
						seat: fencers.length + 1,
						victories: null,
						bouts: null,
						scored: null,
						received: null,
						rank: null
					});
				}
			}
		}
		fencers.sort((a, b) => a.seat - b.seat);
		pools.push({
			id: poolAttrs.ID ?? String(pools.length + 1),
			fencers,
			matches
		});
	}

	const qualByIndex = intOrNull(attrs.NbQualifiesParIndice);
	return {
		kind: 'pools',
		id: attrs.ID ?? String(index + 1),
		phaseId: attrs.PhaseID ?? `Poules ${index + 1}`,
		qualifiersCount: qualByIndex && qualByIndex > 0 ? qualByIndex : null,
		rankings,
		pools
	};
}

function parseTableauPhase(attrsRaw: string, body: string, index: number): FieTableauPhase {
	const attrs = parseAttributes(attrsRaw);
	const withoutSuites = body.replace(/<SuiteDeTableaux\b[\s\S]*?<\/SuiteDeTableaux>/g, '');
	const rankings = parsePhaseRankings(withoutSuites);
	const suites: FieSuite[] = [];

	for (const [, suiteAttrsRaw = '', suiteBody = ''] of body.matchAll(
		/<SuiteDeTableaux(?:\s([^>]*))?>([\s\S]*?)<\/SuiteDeTableaux>/g
	)) {
		const sAttrs = parseAttributes(suiteAttrsRaw);
		const tables: FieTableau[] = [];
		for (const [, tabAttrsRaw = '', tabBody = ''] of suiteBody.matchAll(
			/<Tableau(?:\s([^>]*))?>([\s\S]*?)<\/Tableau>/g
		)) {
			const tAttrs = parseAttributes(tabAttrsRaw);
			tables.push({
				id: tAttrs.ID ?? String(tables.length + 1),
				title: tAttrs.Titre ?? '',
				size: intOrNull(tAttrs.Taille) ?? 0,
				matches: parseMatches(tabBody)
			});
		}
		suites.push({
			id: sAttrs.ID ?? String(suites.length + 1),
			letter: sAttrs.Lettre ?? sAttrs.ID ?? '',
			title: sAttrs.Titre ?? '',
			tables
		});
	}

	// Fallback for files that place <Tableau> directly inside <PhaseDeTableaux> without a suite.
	if (!suites.length) {
		const tables: FieTableau[] = [];
		for (const [, tabAttrsRaw = '', tabBody = ''] of body.matchAll(
			/<Tableau(?:\s([^>]*))?>([\s\S]*?)<\/Tableau>/g
		)) {
			const tAttrs = parseAttributes(tabAttrsRaw);
			tables.push({
				id: tAttrs.ID ?? String(tables.length + 1),
				title: tAttrs.Titre ?? '',
				size: intOrNull(tAttrs.Taille) ?? 0,
				matches: parseMatches(tabBody)
			});
		}
		if (tables.length) {
			suites.push({ id: 'A', letter: 'A', title: 'Direct elimination', tables });
		}
	}

	return {
		kind: 'de',
		id: attrs.ID ?? String(index + 1),
		phaseId: attrs.PhaseID ?? `Tableau ${index + 1}`,
		rankings,
		suites
	};
}

/** Parse a finished individual FIE XML competition file into structured entries and phases. */
export function parseFieXml(text: string): FieCompetition {
	const root =
		/<(CompetitionIndividuelle|CompetitionParEquipes|BaseCompetitionIndividuelle|BaseCompetitionParEquipes)\b([^>]*)>/.exec(
			text
		);
	if (!root) throw new FieXmlError('Not an FIE XML competition file');
	const tag = root[1] ?? '';
	if (tag.startsWith('Base')) {
		throw new FieXmlError('Entry list (BaseCompetition) rather than finished competition results');
	}
	if (tag === 'CompetitionParEquipes') {
		throw new FieXmlError('Team competition XML is not supported in individual replay yet');
	}

	const meta = parseAttributes(root[2] ?? '');
	const tireursBlock = /<Tireurs>([\s\S]*?)<\/Tireurs>/.exec(text)?.[1];
	if (!tireursBlock) throw new FieXmlError('Missing <Tireurs> section');

	const rawTireurs = [...tireursBlock.matchAll(/<Tireur\s([^>]*?)\/?>/g)].map(([, raw = '']) =>
		parseAttributes(raw)
	);
	if (!rawTireurs.length) throw new FieXmlError('No <Tireur> entries found');

	const versionNum = Number.parseFloat(meta.Version ?? '');
	const usesRangFinal =
		(Number.isFinite(versionNum) && versionNum >= 3.3) ||
		rawTireurs.some((t) => 'RangFinal' in t && t.RangFinal !== '');
	const placingAttribute: 'RangFinal' | 'Classement' = usesRangFinal ? 'RangFinal' : 'Classement';

	const tireurs: FieTireur[] = rawTireurs.map((t, index) => {
		const rawStatus = (t.Statut ?? '').toUpperCase();
		const place = intOrNull(t[placingAttribute]);
		const initialRank = usesRangFinal
			? (intOrNull(t.RangInitial) ?? intOrNull(t.Classement))
			: intOrNull(t.RangInitial);
		const status: FieStatus =
			rawStatus === 'E'
				? 'excluded'
				: rawStatus === 'A'
					? 'withdrew'
					: rawStatus === 'F'
						? place
							? 'withdrew'
							: 'dns'
						: place
							? 'placed'
							: 'dns';
		const ligue = t.Ligue?.trim() || t.Division?.trim();
		return {
			id: t.ID ?? String(index + 1),
			family: t.Nom ?? '',
			given: t.Prenom ?? '',
			club: t.Club ?? '',
			nation: (t.Nation ?? '').toUpperCase(),
			...(ligue && { ligue }),
			licence: (t.Licence || t.License || t.LicenceNat || '').replace(/\s+/g, ''),
			dob: t.DateNaissance ?? '',
			initialRank,
			finalPlace: status === 'excluded' ? null : place,
			status
		};
	});

	const phasesBlock = /<Phases>([\s\S]*?)<\/Phases>/.exec(text)?.[1] ?? '';
	const phases: FiePhase[] = [];
	const phaseRegex = /<(TourDePoules|PhaseDeTableaux)(?:\s([^>]*))?>([\s\S]*?)<\/\1>/g;
	for (const match of phasesBlock.matchAll(phaseRegex)) {
		const kind = match[1];
		const attrsRaw = match[2] ?? '';
		const body = match[3] ?? '';
		if (kind === 'TourDePoules') {
			phases.push(parsePoolPhase(attrsRaw, body, phases.length));
		} else if (kind === 'PhaseDeTableaux') {
			phases.push(parseTableauPhase(attrsRaw, body, phases.length));
		}
	}

	const rawCategory = meta.Categorie ?? 'S';
	return {
		id: meta.ID ?? 'replay-event',
		title: meta.TitreLong || meta.TitreCourt || meta.Championnat || 'Competition',
		venue: meta.Lieu ?? '',
		date: parseIsoDate(meta.Date) || '2026-01-01',
		version: meta.Version ?? '3.3',
		weapon: WEAPON_MAP[(meta.Arme ?? 'E').toUpperCase()] ?? 'epee',
		gender: GENDER_MAP[(meta.Sexe ?? 'M').toUpperCase()] ?? 'men',
		category: CATEGORY_MAP[rawCategory] ?? rawCategory,
		placingAttribute,
		tireurs,
		phases
	};
}

/**
 * ---------------------------------------------------------------------------
 * FIE Team Competition XML (CompetitionParEquipes)
 * ---------------------------------------------------------------------------
 */
export type FieTeamAssaut = {
	id: string;
	sides: FieMatchSide[];
};

export type FieTeamMatch = {
	id: string;
	sides: FieMatchSide[];
	/** Individual relay legs (<Assaut>) carrying cumulative running scores (5-3, 10-9, ..., 45-31). */
	assauts: FieTeamAssaut[];
};

export type FieEquipe = {
	id: string;
	name: string;
	club: string;
	nation: string;
	ligue?: string;
	initialRank: number | null;
	finalPlace: number | null;
	status: FieStatus;
	members: FieTireur[];
};

export type FieTeamPool = {
	id: string;
	teams: FiePoolLine[];
	matches: FieTeamMatch[];
};

export type FieTeamPoolPhase = {
	kind: 'pools';
	id: string;
	phaseId: string;
	qualifiersCount: number | null;
	rankings: FiePhaseRanking[];
	pools: FieTeamPool[];
};

export type FieTeamTableau = {
	id: string;
	title: string;
	size: number;
	matches: FieTeamMatch[];
};

export type FieTeamSuite = {
	id: string;
	letter: string;
	title: string;
	tables: FieTeamTableau[];
};

export type FieTeamTableauPhase = {
	kind: 'de';
	id: string;
	phaseId: string;
	rankings: FiePhaseRanking[];
	suites: FieTeamSuite[];
};

export type FieTeamPhase = FieTeamPoolPhase | FieTeamTableauPhase;

export type FieTeamCompetition = {
	id: string;
	title: string;
	venue: string;
	date: string;
	version: string;
	weapon: FieWeapon;
	gender: FieGender;
	category: string;
	placingAttribute: 'RangFinal' | 'Classement';
	equipes: FieEquipe[];
	phases: FieTeamPhase[];
};

function parseTeamMatches(block: string): FieTeamMatch[] {
	const matches: FieTeamMatch[] = [];
	for (const [, attrsRaw = '', body = ''] of block.matchAll(
		/<Match(?:\s([^>]*))?>([\s\S]*?)<\/Match>/g
	)) {
		const attrs = parseAttributes(attrsRaw);
		const assauts: FieTeamAssaut[] = [];
		for (const [, aAttrsRaw = '', aBody = ''] of body.matchAll(
			/<Assaut(?:\s([^>]*))?>([\s\S]*?)<\/Assaut>/g
		)) {
			const aAttrs = parseAttributes(aAttrsRaw);
			const aSides: FieMatchSide[] = [];
			for (const [, sideRaw = ''] of aBody.matchAll(/<Tireur(?:\s([^>]*?))?\/?>/g)) {
				const s = parseAttributes(sideRaw);
				if (!s.REF) continue;
				aSides.push({
					ref: s.REF,
					hits: intOrNull(s.Score),
					status: (s.Statut ?? '').toUpperCase()
				});
			}
			assauts.push({ id: aAttrs.ID ?? String(assauts.length + 1), sides: aSides });
		}
		const withoutAssauts = body.replace(/<Assaut\b[\s\S]*?<\/Assaut>/g, '');
		const sides: FieMatchSide[] = [];
		for (const [, sideRaw = ''] of withoutAssauts.matchAll(/<Equipe(?:\s([^>]*?))?\/?>/g)) {
			const s = parseAttributes(sideRaw);
			if (!s.REF) continue;
			sides.push({
				ref: s.REF,
				hits: intOrNull(s.Score),
				status: (s.Statut ?? '').toUpperCase()
			});
		}
		matches.push({ id: attrs.ID ?? String(matches.length + 1), sides, assauts });
	}
	return matches;
}

function parseTeamPhaseRankings(blockWithoutChildren: string): FiePhaseRanking[] {
	const rankings: FiePhaseRanking[] = [];
	for (const [, attrsRaw = ''] of blockWithoutChildren.matchAll(/<Equipe\s([^>]*?)\/?>/g)) {
		const e = parseAttributes(attrsRaw);
		if (!e.REF) continue;
		rankings.push({
			ref: e.REF,
			initialRank: intOrNull(e.RangInitial),
			finalRank: intOrNull(e.RangFinal),
			status: (e.Statut ?? '').toUpperCase()
		});
	}
	return rankings;
}

function parseTeamPoolPhase(attrsRaw: string, body: string, index: number): FieTeamPoolPhase {
	const attrs = parseAttributes(attrsRaw);
	const withoutPools = body.replace(/<Poule\b[\s\S]*?<\/Poule>/g, '');
	const rankings = parseTeamPhaseRankings(withoutPools);
	const pools: FieTeamPool[] = [];

	for (const [, poolAttrsRaw = '', poolBody = ''] of body.matchAll(
		/<Poule(?:\s([^>]*))?>([\s\S]*?)<\/Poule>/g
	)) {
		const poolAttrs = parseAttributes(poolAttrsRaw);
		const matches = parseTeamMatches(poolBody);
		const withoutMatches = poolBody.replace(/<Match\b[\s\S]*?<\/Match>/g, '');
		const teams: FiePoolLine[] = [];
		for (const [, eRaw = ''] of withoutMatches.matchAll(/<Equipe\s([^>]*?)\/?>/g)) {
			const e = parseAttributes(eRaw);
			if (!e.REF) continue;
			teams.push({
				ref: e.REF,
				seat: intOrNull(e.NoDansLaPoule) ?? teams.length + 1,
				victories: intOrNull(e.NbVictoires),
				bouts: intOrNull(e.NbMatches),
				scored: intOrNull(e.TD),
				received: intOrNull(e.TR),
				rank: intOrNull(e.RangPoule)
			});
		}
		if (!teams.length) {
			const seen = new Set<string>();
			for (const m of matches) {
				for (const side of m.sides) {
					if (seen.has(side.ref)) continue;
					seen.add(side.ref);
					teams.push({
						ref: side.ref,
						seat: teams.length + 1,
						victories: null,
						bouts: null,
						scored: null,
						received: null,
						rank: null
					});
				}
			}
		}
		teams.sort((a, b) => a.seat - b.seat);
		pools.push({ id: poolAttrs.ID ?? String(pools.length + 1), teams, matches });
	}

	const qualByIndex = intOrNull(attrs.NbQualifiesParIndice);
	return {
		kind: 'pools',
		id: attrs.ID ?? String(index + 1),
		phaseId: attrs.PhaseID ?? `Poules ${index + 1}`,
		qualifiersCount: qualByIndex && qualByIndex > 0 ? qualByIndex : null,
		rankings,
		pools
	};
}

function parseTeamTableauPhase(attrsRaw: string, body: string, index: number): FieTeamTableauPhase {
	const attrs = parseAttributes(attrsRaw);
	const withoutSuites = body.replace(/<SuiteDeTableaux\b[\s\S]*?<\/SuiteDeTableaux>/g, '');
	const rankings = parseTeamPhaseRankings(withoutSuites);
	const suites: FieTeamSuite[] = [];

	for (const [, suiteAttrsRaw = '', suiteBody = ''] of body.matchAll(
		/<SuiteDeTableaux(?:\s([^>]*))?>([\s\S]*?)<\/SuiteDeTableaux>/g
	)) {
		const sAttrs = parseAttributes(suiteAttrsRaw);
		const tables: FieTeamTableau[] = [];
		for (const [, tabAttrsRaw = '', tabBody = ''] of suiteBody.matchAll(
			/<Tableau(?:\s([^>]*))?>([\s\S]*?)<\/Tableau>/g
		)) {
			const tAttrs = parseAttributes(tabAttrsRaw);
			tables.push({
				id: tAttrs.ID ?? String(tables.length + 1),
				title: tAttrs.Titre ?? '',
				size: intOrNull(tAttrs.Taille) ?? 0,
				matches: parseTeamMatches(tabBody)
			});
		}
		suites.push({
			id: sAttrs.ID ?? String(suites.length + 1),
			letter: sAttrs.Lettre ?? sAttrs.ID ?? '',
			title: sAttrs.Titre ?? '',
			tables
		});
	}

	if (!suites.length) {
		const tables: FieTeamTableau[] = [];
		for (const [, tabAttrsRaw = '', tabBody = ''] of body.matchAll(
			/<Tableau(?:\s([^>]*))?>([\s\S]*?)<\/Tableau>/g
		)) {
			const tAttrs = parseAttributes(tabAttrsRaw);
			tables.push({
				id: tAttrs.ID ?? String(tables.length + 1),
				title: tAttrs.Titre ?? '',
				size: intOrNull(tAttrs.Taille) ?? 0,
				matches: parseTeamMatches(tabBody)
			});
		}
		if (tables.length) {
			suites.push({ id: 'A', letter: 'A', title: 'Direct elimination', tables });
		}
	}

	return {
		kind: 'de',
		id: attrs.ID ?? String(index + 1),
		phaseId: attrs.PhaseID ?? `Tableau ${index + 1}`,
		rankings,
		suites
	};
}

/** Parse `<Equipes>` team rosters from either `<BaseCompetitionParEquipes>` or `<CompetitionParEquipes>`. */
export function parseFieTeamEntries(text: string): {
	meta: Record<string, string>;
	equipes: FieEquipe[];
	placingAttribute: 'RangFinal' | 'Classement';
} {
	const root = /<(CompetitionParEquipes|BaseCompetitionParEquipes)\b([^>]*)>/.exec(text);
	if (!root) throw new FieXmlError('Not an FIE team competition XML file');
	const meta = parseAttributes(root[2] ?? '');
	const equipesBlock = /<Equipes>([\s\S]*?)<\/Equipes>/.exec(text)?.[1];
	if (!equipesBlock) throw new FieXmlError('Missing <Equipes> section');

	const rawEquipes: { attrs: Record<string, string>; body: string }[] = [];
	for (const [, attrsRaw = '', selfClose = '', body = ''] of equipesBlock.matchAll(
		/<Equipe\s([^>]*?)(?:(\/)\s*>|>([\s\S]*?)<\/Equipe>)/g
	)) {
		rawEquipes.push({ attrs: parseAttributes(attrsRaw), body: selfClose ? '' : body });
	}
	if (!rawEquipes.length) throw new FieXmlError('No <Equipe> entries found');

	const versionNum = Number.parseFloat(meta.Version ?? '');
	const usesRangFinal =
		(Number.isFinite(versionNum) && versionNum >= 3.3) ||
		rawEquipes.some(({ attrs }) => 'RangFinal' in attrs && attrs.RangFinal !== '');
	const placingAttribute: 'RangFinal' | 'Classement' = usesRangFinal ? 'RangFinal' : 'Classement';

	const equipes: FieEquipe[] = rawEquipes.map(({ attrs, body }, index) => {
		const rawStatus = (attrs.Statut ?? '').toUpperCase();
		const place = intOrNull(attrs[placingAttribute]);
		const initialRank = usesRangFinal
			? (intOrNull(attrs.RangInitial) ?? intOrNull(attrs.Classement))
			: intOrNull(attrs.RangInitial);
		const status: FieStatus =
			rawStatus === 'E'
				? 'excluded'
				: rawStatus === 'A'
					? 'withdrew'
					: rawStatus === 'F'
						? place
							? 'withdrew'
							: 'dns'
						: place
							? 'placed'
							: 'dns';
		const teamLigue = attrs.Ligue?.trim() || attrs.Division?.trim();
		const members: FieTireur[] = [...body.matchAll(/<Tireur\s([^>]*?)\/?>/g)].map(
			([, tRaw = ''], mIdx) => {
				const t = parseAttributes(tRaw);
				const memberLigue = t.Ligue?.trim() || t.Division?.trim() || teamLigue;
				return {
					id: t.ID ?? `${attrs.ID ?? index + 1}-${mIdx + 1}`,
					family: t.Nom ?? '',
					given: t.Prenom ?? '',
					club: t.Club ?? attrs.Club ?? '',
					nation: (t.Nation ?? attrs.Nation ?? '').toUpperCase(),
					...(memberLigue && { ligue: memberLigue }),
					licence: (t.Licence || t.License || t.LicenceNat || '').replace(/\s+/g, ''),
					dob: t.DateNaissance ?? '',
					initialRank: intOrNull(t.RangInitial) ?? intOrNull(t.Classement),
					finalPlace: null,
					status: 'placed'
				};
			}
		);
		return {
			id: attrs.ID ?? String(index + 1),
			name: attrs.Nom ?? '',
			club: attrs.Club ?? '',
			nation: (attrs.Nation ?? '').toUpperCase(),
			...(teamLigue && { ligue: teamLigue }),
			initialRank,
			finalPlace: status === 'excluded' ? null : place,
			status,
			members
		};
	});

	return { meta, equipes, placingAttribute };
}

/** Parse a finished FIE team XML competition file (`<CompetitionParEquipes>`). */
export function parseFieTeamXml(text: string): FieTeamCompetition {
	const root = /<(CompetitionParEquipes|BaseCompetitionParEquipes)\b([^>]*)>/.exec(text);
	if (!root) throw new FieXmlError('Not an FIE team competition XML file');
	if (root[1] === 'BaseCompetitionParEquipes') {
		throw new FieXmlError(
			'Team entry list (BaseCompetitionParEquipes) rather than finished results'
		);
	}
	const { meta, equipes, placingAttribute } = parseFieTeamEntries(text);

	const phasesBlock = /<Phases>([\s\S]*?)<\/Phases>/.exec(text)?.[1] ?? '';
	const phases: FieTeamPhase[] = [];
	const phaseRegex = /<(TourDePoules|PhaseDeTableaux)(?:\s([^>]*))?>([\s\S]*?)<\/\1>/g;
	for (const match of phasesBlock.matchAll(phaseRegex)) {
		const kind = match[1];
		const attrsRaw = match[2] ?? '';
		const body = match[3] ?? '';
		if (kind === 'TourDePoules') {
			phases.push(parseTeamPoolPhase(attrsRaw, body, phases.length));
		} else if (kind === 'PhaseDeTableaux') {
			phases.push(parseTeamTableauPhase(attrsRaw, body, phases.length));
		}
	}

	const rawCategory = meta.Categorie ?? 'S';
	return {
		id: meta.ID ?? 'replay-team-event',
		title: meta.TitreLong || meta.TitreCourt || meta.Championnat || 'Team Competition',
		venue: meta.Lieu ?? '',
		date: parseIsoDate(meta.Date) || '2026-01-01',
		version: meta.Version ?? '3.3',
		weapon: WEAPON_MAP[(meta.Arme ?? 'E').toUpperCase()] ?? 'epee',
		gender: GENDER_MAP[(meta.Sexe ?? 'M').toUpperCase()] ?? 'men',
		category: CATEGORY_MAP[rawCategory] ?? rawCategory,
		placingAttribute,
		equipes,
		phases
	};
}
