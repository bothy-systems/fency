// Canonical fencing geography & sporting jurisdiction hierarchy:
// FIE (global) -> Continental Zone (EFC/CPE/FCA/CAE/OFC) -> Member Federation (IOC)
// -> Constituent Nation / Linguistic Body (ENG/SCO/WAL/NIR/VSB/FFCEB) / Super-Region (USA R1-R6)
// -> Operational Fencing Region / Division.
import { ADMIN_REGIONS } from './admin-regions.ts';
import {
	CONSTITUENTS,
	GEONAMES_ADMIN1,
	SUPER_REGIONS,
	ZONE_BY_IOC,
	ZONES,
	type ZoneId
} from './geography-data.ts';
import { ALL_IOC_CODES, flag, fromIso, isoOf, nameOf } from './nations.ts';
import { REGIONS_BY_NATION } from './regions-data.ts';

export type { ZoneId } from './geography-data.ts';

export type JurisdictionKind =
	| 'global'
	| 'zone'
	| 'federation'
	| 'constituent'
	| 'super_region'
	| 'region';

export type Jurisdiction = {
	id: string;
	kind: JurisdictionKind;
	name: string;
	shortName?: string;
	parentId: string | null;
	secondaryParents?: readonly string[];
	ioc?: string;
	iso2?: string;
	commonwealth?: string;
	flag?: string;
	geonamesAdmin1?: readonly string[];
	keywords?: readonly string[];
	zones?: readonly string[];
};

const fold = (raw: string) =>
	raw
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.trim();

const slugOf = (raw: string) =>
	fold(raw)
		.replaceAll(/[^a-z0-9]+/g, '-')
		.replaceAll(/^-+|-+$/g, '');

const slugFold = (raw: string) =>
	fold(raw)
		.replaceAll(/[-_/]+/g, ' ')
		.replaceAll(/\s+/g, ' ');

// Build the canonical jurisdiction graph once at module load from nations, zones, constituents,
// super-regions, and curated regional catalogues.
const NODES = new Map<string, Jurisdiction>();
const CHILDREN = new Map<string, Jurisdiction[]>();
const SECONDARY_CHILDREN = new Map<string, Jurisdiction[]>();

function register(node: Jurisdiction) {
	if (NODES.has(node.id)) return;
	NODES.set(node.id, node);
	if (node.parentId) {
		const list = CHILDREN.get(node.parentId) ?? [];
		list.push(node);
		CHILDREN.set(node.parentId, list);
	}
	for (const sec of node.secondaryParents ?? []) {
		const list = SECONDARY_CHILDREN.get(sec) ?? [];
		list.push(node);
		SECONDARY_CHILDREN.set(sec, list);
	}
}

// 1. Global root
register({
	id: 'fie',
	kind: 'global',
	name: 'FIE (International)',
	shortName: 'FIE',
	parentId: null,
	keywords: ['World', 'International']
});

// 2. Five FIE Continental Confederations
for (const zone of ZONES) {
	register({
		id: zone.id,
		kind: 'zone',
		name: zone.name,
		shortName: zone.shortName,
		parentId: 'fie',
		ioc: zone.code,
		keywords: [zone.code, zone.shortName, ...(zone.keywords ?? [])]
	});
}

// 3. All FIE/IOC Member Federations + Neutral/Special codes
for (const ioc of ALL_IOC_CODES) {
	const id = ioc.toLowerCase();
	const zone = ZONE_BY_IOC[ioc] ?? 'fie';
	register({
		id,
		kind: 'federation',
		name: nameOf(ioc),
		shortName: ioc,
		parentId: zone,
		ioc,
		iso2: isoOf(ioc) || undefined,
		flag: flag(ioc) || undefined
	});
}
register({
	id: 'ain',
	kind: 'federation',
	name: 'Individual Neutral Athletes',
	shortName: 'AIN',
	parentId: 'fie',
	ioc: 'AIN'
});
register({
	id: 'eor',
	kind: 'federation',
	name: 'Refugee Team',
	shortName: 'EOR',
	parentId: 'fie',
	ioc: 'EOR'
});

// 4. Constituent Nations / Linguistic Federations
for (const one of CONSTITUENTS) {
	register({
		id: one.id,
		kind: 'constituent',
		name: one.name,
		shortName: one.shortName,
		parentId: one.parentId,
		secondaryParents: one.secondaryParents,
		commonwealth: one.commonwealth,
		iso2: one.iso2,
		flag: one.flag,
		geonamesAdmin1: one.geonamesAdmin1,
		keywords: one.keywords
	});
}

// 5. Intermediate Super-Regions (USA Fencing Regions 1-6)
for (const sr of SUPER_REGIONS) {
	register({
		id: sr.id,
		kind: 'super_region',
		name: sr.name,
		shortName: sr.shortName,
		parentId: sr.parentId,
		keywords: sr.keywords
	});
}

// 6. Operational Fencing Regions / Divisions from curated catalogues
const CONSTITUENT_NAMES_BY_FED = new Map<string, Set<string>>();
for (const one of CONSTITUENTS) {
	const set = CONSTITUENT_NAMES_BY_FED.get(one.parentId) ?? new Set<string>();
	set.add(slugFold(one.name));
	CONSTITUENT_NAMES_BY_FED.set(one.parentId, set);
}

for (const [ioc, entries] of Object.entries(REGIONS_BY_NATION)) {
	const fedId = ioc.toLowerCase();
	const existingConstituents = CONSTITUENT_NAMES_BY_FED.get(fedId);
	for (const entry of entries) {
		if (existingConstituents?.has(slugFold(entry.name))) continue;
		const slug = entry.slug ?? slugOf(entry.name);
		if (!slug) continue;

		let parentId = fedId;
		if (ioc === 'GBR' && entry.detail === 'England') {
			parentId = 'gbr:eng';
		} else if (ioc === 'GBR' && entry.detail === 'Wales') {
			parentId = 'gbr:wal';
		} else if (ioc === 'GBR' && entry.detail === 'Scotland') {
			parentId = 'gbr:sco';
		} else if (ioc === 'USA' && entry.detail?.startsWith('Region ')) {
			const num = entry.detail.slice('Region '.length).trim();
			if (/^[1-6]$/.test(num)) parentId = `usa:r${num}`;
		} else if (ioc === 'BEL' && entry.detail === 'FFCEB') {
			parentId = 'bel:ffceb';
		}

		register({
			id: `${parentId}:${slug}`,
			kind: 'region',
			name: entry.name,
			shortName: entry.detail,
			parentId,
			keywords: entry.keywords,
			zones: entry.zones
		});
	}
}

// Where no sporting mapping exists, use a geographic region. Country-scoped codes keep
// links stable across renames and distinguish identically named subdivisions.
const administrative = new Map<string, Jurisdiction>();
for (const [ioc, areas] of Object.entries(ADMIN_REGIONS)) {
	const parentId = ioc.toLowerCase();
	for (const [code, name] of Object.entries(areas)) {
		if (GEONAMES_ADMIN1[ioc]?.[code]) continue;
		const node: Jurisdiction = {
			id: `${parentId}:geo-${code.toLowerCase()}`,
			kind: 'region',
			name,
			parentId
		};
		register(node);
		administrative.set(`${ioc}.${code}`, node);
	}
}

/** Look up a jurisdiction node by its canonical ID (case-insensitive). */
export function jurisdiction(id?: string | null): Jurisdiction | undefined {
	if (!id) return undefined;
	return NODES.get(id.trim().toLowerCase());
}

/** All canonical jurisdiction nodes. */
export function allJurisdictions(): readonly Jurisdiction[] {
	return [...NODES.values()];
}

/** Direct children of a jurisdiction node. */
export function childrenOf(
	id: string,
	options?: { includeSecondary?: boolean }
): readonly Jurisdiction[] {
	const key = id.trim().toLowerCase();
	const primary = CHILDREN.get(key) ?? [];
	if (!options?.includeSecondary) return primary;
	const secondary = SECONDARY_CHILDREN.get(key) ?? [];
	return secondary.length ? [...primary, ...secondary] : primary;
}

/** All descendants of a jurisdiction node (breadth-first, excluding the root itself). */
export function descendantsOf(
	id: string,
	options?: { includeSecondary?: boolean; kind?: JurisdictionKind }
): Jurisdiction[] {
	const root = id.trim().toLowerCase();
	const out: Jurisdiction[] = [];
	const seen = new Set<string>([root]);
	const queue = [...childrenOf(root, options)];
	while (queue.length) {
		const next = queue.shift();
		if (!next || seen.has(next.id)) continue;
		seen.add(next.id);
		if (!options?.kind || next.kind === options.kind) out.push(next);
		for (const child of childrenOf(next.id, options)) {
			if (!seen.has(child.id)) queue.push(child);
		}
	}
	return out;
}

/** Primary ancestry chain `[node, parent, grandparent, ..., fie]`. */
export function ancestorsOf(id?: string | null): Jurisdiction[] {
	const out: Jurisdiction[] = [];
	let current = jurisdiction(id);
	const seen = new Set<string>();
	while (current && !seen.has(current.id)) {
		seen.add(current.id);
		out.push(current);
		current = current.parentId ? NODES.get(current.parentId) : undefined;
	}
	return out;
}

/**
 * Whether `id` is equal to or nested beneath `ancestorId`.
 * When `includeSecondary: true`, also honours cross-border sporting links (e.g. `gbr:nir` -> `irl`).
 */
export function isDescendant(
	id?: string | null,
	ancestorId?: string | null,
	options?: { includeSecondary?: boolean }
): boolean {
	const start = jurisdiction(id);
	const target = jurisdiction(ancestorId);
	if (!start || !target) return false;
	if (start.id === target.id) return true;

	const seen = new Set<string>([start.id]);
	const stack: Jurisdiction[] = [start];
	while (stack.length) {
		const current = stack.pop();
		if (!current) continue;
		const parents = [
			...(current.parentId ? [current.parentId] : []),
			...(options?.includeSecondary ? (current.secondaryParents ?? []) : [])
		];
		for (const parentId of parents) {
			if (parentId === target.id) return true;
			if (seen.has(parentId)) continue;
			seen.add(parentId);
			const parent = NODES.get(parentId);
			if (parent) stack.push(parent);
		}
	}
	return false;
}

/** Walks up to the member federation node (e.g. `gbr:eng:london` -> `gbr`). */
export function federationOf(id?: string | null): Jurisdiction | undefined {
	return ancestorsOf(id).find((node) => node.kind === 'federation');
}

/** Walks up to the constituent nation / linguistic body if any (e.g. `gbr:eng:london` -> `gbr:eng`). */
export function constituentOf(id?: string | null): Jurisdiction | undefined {
	return ancestorsOf(id).find((node) => node.kind === 'constituent');
}

/** Walks up to the FIE continental zone (`efc`, `cpe`, `fca`, `cae`, `ofc`). */
export function zoneOf(id?: string | null): Jurisdiction | undefined {
	return ancestorsOf(id).find((node) => node.kind === 'zone');
}

/** All IOC federation codes belonging to an FIE continental zone (e.g. `zoneNations('efc')`). */
export function zoneNations(zoneId: ZoneId): string[] {
	return descendantsOf(zoneId, { kind: 'federation' })
		.map((node) => node.ioc ?? '')
		.filter(Boolean)
		.toSorted();
}

/**
 * Federation IOC code plus all its constituent/Commonwealth codes
 * (e.g. `constituentCodes('GBR')` -> `['GBR', 'ENG', 'SCO', 'WAL', 'NIR', 'JEY', 'GGY', 'IOM']`).
 */
export function constituentCodes(federationIoc: string): string[] {
	const fed = resolveFederationId(federationIoc);
	if (!fed) return [];
	const root = NODES.get(fed);
	if (!root?.ioc) return [];
	const out = [root.ioc];
	for (const child of descendantsOf(fed, { kind: 'constituent' })) {
		if (child.commonwealth) out.push(child.commonwealth);
	}
	return out;
}

/** Whether a federation has constituent sub-nations (e.g. GBR Home Nations). */
export function hasConstituents(federationIoc?: string | null): boolean {
	const fed = resolveFederationId(federationIoc);
	return fed ? descendantsOf(fed, { kind: 'constituent' }).length > 0 : false;
}

/** Constituent Home Nation choices for a federation (e.g. UK Home Nations + Crown Dependencies). */
export function homeNationOptions(
	federationIoc?: string | null
): { code: string; id: string; name: string; flag: string }[] {
	const fed = resolveFederationId(federationIoc);
	if (!fed) return [];
	return descendantsOf(fed, { kind: 'constituent' })
		.filter((node) => Boolean(node.commonwealth))
		.map((node) => ({
			code: node.commonwealth ?? '',
			id: node.id,
			name: node.name,
			flag: node.flag ?? ''
		}));
}

/** Normalise any Home Nation code/name/GeoNames alias (e.g. `SCT`, `Scotland`, `gbr:sco`) to its canonical code (`SCO`). */
export function normaliseHomeNation(raw?: string | null): string {
	const text = (raw ?? '').trim();
	if (!text) return '';
	const direct = jurisdiction(text);
	if (direct?.kind === 'constituent' && direct.commonwealth) return direct.commonwealth;
	const key = slugFold(text);
	const upper = text.toUpperCase();
	for (const node of CONSTITUENTS) {
		if (!node.commonwealth) continue;
		if (
			node.commonwealth === upper ||
			node.geonamesAdmin1?.includes(upper) ||
			slugFold(node.name) === key ||
			node.keywords?.some((kw) => slugFold(kw) === key)
		) {
			return node.commonwealth;
		}
	}
	return '';
}

/**
 * Infers a constituent Home Nation code (e.g. `ENG`, `SCO`, `WAL`, `NIR`) from a federation
 * country and region/division name (e.g. `('GBR', 'Eastern')` -> `'ENG'`, `('GBR', 'Scotland')` -> `'SCO'`).
 */
export function homeNationFromRegion(country?: string | null, region?: string | null): string {
	const cleanRegion = (region ?? '').trim();
	if (!cleanRegion) return '';
	const resolved = resolveJurisdiction({ country: country ?? undefined, region: cleanRegion });
	return constituentOf(resolved?.id)?.commonwealth ?? '';
}

function resolveFederationId(raw?: string | null): string {
	const up = (raw ?? '').trim().toUpperCase();
	if (!up) return '';
	if (NODES.has(up.toLowerCase()) && NODES.get(up.toLowerCase())?.kind === 'federation') {
		return up.toLowerCase();
	}
	if (up.length === 2) {
		const ioc = fromIso(up);
		if (ioc && NODES.has(ioc.toLowerCase())) return ioc.toLowerCase();
	}
	return '';
}

function matchSubtree(fedId: string, raw: string): Jurisdiction | undefined {
	const direct = jurisdiction(raw);
	if (direct && isDescendant(direct.id, fedId)) return direct;

	const key = slugFold(raw);
	const upper = raw.trim().toUpperCase();
	if (!key) return undefined;

	const subtree = descendantsOf(fedId);
	// 1. Exact ID leaf slug, canonical name, Commonwealth code, or GeoNames admin1 match
	for (const node of subtree) {
		const leaf = node.id.split(':').at(-1) ?? '';
		if (
			slugFold(node.name) === key ||
			(leaf && slugFold(leaf) === key) ||
			node.commonwealth === upper ||
			node.geonamesAdmin1?.includes(upper)
		) {
			return node;
		}
	}
	// 2. Alias / keyword exact match
	for (const node of subtree) {
		if (node.keywords?.some((kw) => slugFold(kw) === key)) return node;
	}
	return undefined;
}

/**
 * Resolves any combination of canonical ID, IOC/ISO country, Home Nation / area, region/division,
 * and GeoNames admin1 code into the most specific canonical `Jurisdiction` node.
 */
export function resolveJurisdiction(input: {
	id?: string | null;
	country?: string | null;
	nation?: string | null;
	region?: string | null;
	area?: string | null;
	geonamesAdmin1?: string | null;
}): Jurisdiction | undefined {
	const byId = jurisdiction(input.id);
	if (byId) return byId;

	const fedId = resolveFederationId(input.country);
	if (!fedId) {
		// Try constituent/commonwealth code directly (e.g. nation = 'SCO' or 'ENG')
		const nat = (input.nation ?? '').trim();
		if (nat) {
			const code = normaliseHomeNation(nat);
			if (code) {
				const found = CONSTITUENTS.find((c) => c.commonwealth === code);
				if (found) return NODES.get(found.id);
			}
			const asFed = resolveFederationId(nat);
			if (asFed) return NODES.get(asFed);
		}
		return undefined;
	}

	const fedIoc = NODES.get(fedId)?.ioc ?? '';

	// Resolve constituent first when area/nation is given so shared leaf slugs (e.g. Wales 'north' vs Scotland 'north') disambiguate cleanly.
	let constituentMatch: Jurisdiction | undefined;
	for (const candidate of [input.nation, input.area]) {
		if (!candidate?.trim()) continue;
		const matched = matchSubtree(fedId, candidate);
		if (matched) {
			constituentMatch = matched;
			break;
		}
	}

	// 1. Most specific: explicit region / division string (within constituent subtree first, then federation)
	if (input.region?.trim()) {
		if (constituentMatch) {
			const scoped = matchSubtree(constituentMatch.id, input.region);
			if (scoped) return scoped;
		}
		const matched = matchSubtree(fedId, input.region);
		if (matched) return matched;
	}

	// 2. GeoNames admin1 code (e.g. FRA '11' -> fra:ile-de-france, GBR 'WLS' -> gbr:wal)
	if (input.geonamesAdmin1?.trim()) {
		const adminCode = input.geonamesAdmin1.trim().toUpperCase();
		const geographic = administrative.get(`${fedIoc}.${adminCode}`);
		if (geographic) return geographic;
		const mappedId = GEONAMES_ADMIN1[fedIoc]?.[adminCode];
		if (mappedId) {
			const mapped = NODES.get(mappedId);
			if (mapped) return mapped;
		}
	}

	// 3. Constituent / Home Nation / area string (e.g. 'England', 'Scotland', 'Vlaanderen')
	if (constituentMatch) return constituentMatch;

	// 4. Fallback to federation itself
	return NODES.get(fedId);
}

/**
 * Projects a canonical jurisdiction ID back onto legacy `competitions` columns
 * (`country`, `nation`, `region`) so old queries and APIs stay 100% in sync.
 */
export function legacyPlaceFields(id?: string | null): {
	country: string | null;
	nation: string | null;
	region: string | null;
} {
	const node = jurisdiction(id);
	if (!node) return { country: null, nation: null, region: null };
	const fed = federationOf(node.id);
	const constituent = constituentOf(node.id);
	const region = node.kind === 'region' ? (node.id.split(':').at(-1) ?? null) : null;
	return {
		country: fed?.ioc ?? null,
		nation: constituent?.name ?? null,
		region
	};
}

export type FilterJurisdictionOption = {
	id: string;
	label: string;
	group?: string;
};

/**
 * Structured filter options for browsing competitions or clubs within a selected country:
 * groups constituents / super-regions alongside operational regions so users can filter at
 * any level (e.g. "England" OR "London" for GBR; "Region 3" OR "Metropolitan NYC" for USA).
 */
export function filterJurisdictionOptions(countryIoc?: string | null): FilterJurisdictionOption[] {
	const fedId = resolveFederationId(countryIoc);
	if (!fedId) return [];

	const out: FilterJurisdictionOption[] = [];
	const directChildren = childrenOf(fedId);
	const constituents = directChildren.filter((c) => c.kind === 'constituent');
	const superRegions = directChildren.filter((c) => c.kind === 'super_region');
	const regions = directChildren.filter((c) => c.kind === 'region');

	if (constituents.length) {
		for (const c of constituents) {
			out.push({
				id: c.id,
				label: c.name,
				group: fedId === 'gbr' ? 'Home Nations' : 'Federations'
			});
		}
		for (const c of constituents) {
			const sub = childrenOf(c.id).filter((child) => child.kind === 'region');
			for (const r of sub) {
				out.push({ id: r.id, label: r.name, group: c.name });
			}
		}
		for (const r of regions) {
			out.push({ id: r.id, label: r.name, group: 'Other' });
		}
		return out;
	}

	if (superRegions.length) {
		for (const sr of superRegions) {
			out.push({ id: sr.id, label: sr.name, group: 'Regions' });
		}
		for (const sr of superRegions) {
			for (const div of childrenOf(sr.id)) {
				out.push({ id: div.id, label: div.name, group: sr.name });
			}
		}
		return out;
	}

	for (const r of regions) {
		out.push({ id: r.id, label: r.name });
	}
	return out;
}

/**
 * Search sub-national sporting jurisdictions (Home Nations, federations, super-regions, and regions)
 * by name, slug, Commonwealth code, or alias. Exact and word-prefix matches come first.
 */
export function findJurisdictions(query: string, limit = 6): Jurisdiction[] {
	const clean = query.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().trim();
	if (clean.length < 2) return [];
	const words = clean.split(/\s+/).filter(Boolean);
	if (!words.length) return [];

	const scored: { node: Jurisdiction; rank: number }[] = [];
	for (const node of NODES.values()) {
		if (node.kind !== 'constituent' && node.kind !== 'super_region' && node.kind !== 'region') {
			continue;
		}
		const fields = [
			node.name,
			node.shortName ?? '',
			node.commonwealth ?? '',
			...(node.keywords ?? [])
		]
			.filter(Boolean)
			.map((s) => s.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().trim());
		const allMatch = words.every((w) => fields.some((f) => f.includes(w)));
		if (!allMatch) continue;
		const exact = fields.some((f) => f === clean);
		const prefix = fields.some(
			(f) => f.startsWith(clean) || f.split(/[^a-z0-9]+/).some((part) => part.startsWith(clean))
		);
		const kindBoost = node.kind === 'constituent' ? 0 : node.kind === 'super_region' ? 1 : 2;
		const rank = (exact ? 0 : prefix ? 10 : 20) + kindBoost;
		scored.push({ node, rank });
	}
	return scored
		.toSorted((a, b) => a.rank - b.rank || a.node.name.localeCompare(b.node.name))
		.slice(0, limit)
		.map((s) => s.node);
}

/**
 * Preferred flag lookup code for a sporting jurisdiction (e.g. `gbr:eng` -> `'ENG'`,
 * `gbr:eng:london` -> `'ENG'`, `gbr:sco` -> `'SCO'`, `gbr:wal` -> `'WAL'`, `gbr:nir` -> `'NIR'`,
 * `gbr` -> `'GBR'`). Falls back to `fallbackCountry` when the jurisdiction has no specific flag.
 */
export function flagCodeForJurisdiction(
	jurisdictionId?: string | null,
	fallbackCountry?: string | null
): string | null {
	if (jurisdictionId) {
		const node = jurisdiction(jurisdictionId);
		if (node) {
			const sub = constituentOf(node.id)?.commonwealth;
			if (sub) return sub;
			const legacy = legacyPlaceFields(node.id).country;
			if (legacy) return legacy;
		}
	}
	return fallbackCountry?.trim() || null;
}
