// OpenPiste Protocol Level 3 (OPP3: tournament & competition data over MQTT) for fency.events.
// Spec: https://github.com/OpenPiste/protocols/blob/main/docs/level3.md
// Overview: https://github.com/OpenPiste/protocols/blob/main/docs/overview.md
//
// Level 3 shares the "OPP2" protocol identifier and version space with Level 2 (§22),
// uses retained QoS-1 JSON messages under `openpiste/{tournament_id}/...`, and aligns
// 1:1 with FIE XML 3.3 codes (§3, §21) and FIE Organisation Rules o.7 / o.8 terminology.
import {
	OPP2_PROTOCOL,
	OPP2_VERSION,
	iocNation,
	level3CompetitionId,
	parseTopic,
	type Opp2Publish
} from './level2.ts';

export { iocNation, level3CompetitionId };

// ---------------------------------------------------------------------------
// §21 Status & enumerated values (FIE XML 3.3 aligned)
// ---------------------------------------------------------------------------

/** Deroulement: lifecycle status for competitions, phases, pools, tableaux, and matches (§21.1). */
export type Level3Status = 'P' | 'R' | 'F' | 'L' | 'O';

/** Statut: athlete or team result status (§21.2). */
export type Level3ResultStatus = 'V' | 'D' | 'N' | 'Q' | 'X' | 'DNF' | 'DNS' | 'MED' | 'EXC';

/** Weapon code: identical to FIE XML `Arme` and Level 2 (§21.3). */
export type Level3Weapon = 'F' | 'E' | 'S';

/** Individual ("I") or Team ("T") competition (§11). */
export type Level3CompetitionType = 'I' | 'T';

/** Domain: identical to FIE XML `Domaine` (§21.4). */
export type Level3Domain = 'I' | 'N' | 'R' | 'L' | 'C' | 'Z';

/** Sex: FIE XML `Sexe` plus "X" for mixed (§21.5). */
export type Level3Sex = 'M' | 'F' | 'X';

/** Referee role: Piste ("P"), Assistant ("A"), Video ("V") (§21.6). */
export type Level3RefereeRole = 'P' | 'A' | 'V';

/** Official role: Director of Tournament ("DT"), Assistant ("DA"), Secretary ("S") (§21.7). */
export type Level3OfficialRole = 'DT' | 'DA' | 'S';

/** Laterality: Right ("R") or Left ("L"); maps to FIE XML "D" / "G" (§21.8). */
export type Level3Laterality = 'R' | 'L';

/** Phase type: consistent with Level 2 `match` message (§13). */
export type Level3PhaseType = 'pool' | 'DE' | 'repechage' | 'classification';

const enumMap = <T extends string>(values: readonly T[]): ReadonlyMap<string, T> =>
	new Map(values.map((v) => [v, v]));

const STATUS_MAP = enumMap<Level3Status>(['P', 'R', 'F', 'L', 'O']);
const RESULT_STATUS_MAP = enumMap<Level3ResultStatus>([
	'V',
	'D',
	'N',
	'Q',
	'X',
	'DNF',
	'DNS',
	'MED',
	'EXC'
]);
const WEAPON_MAP = enumMap<Level3Weapon>(['F', 'E', 'S']);
const COMP_TYPE_MAP = enumMap<Level3CompetitionType>(['I', 'T']);
const DOMAIN_MAP = enumMap<Level3Domain>(['I', 'N', 'R', 'L', 'C', 'Z']);
const SEX_MAP = enumMap<Level3Sex>(['M', 'F', 'X']);
const REF_ROLE_MAP = enumMap<Level3RefereeRole>(['P', 'A', 'V']);
const OFF_ROLE_MAP = enumMap<Level3OfficialRole>(['DT', 'DA', 'S']);
const LAT_MAP = enumMap<Level3Laterality>(['R', 'L']);
const PHASE_TYPE_MAP = enumMap<Level3PhaseType>(['pool', 'DE', 'repechage', 'classification']);

const lookupEnum = <T extends string>(map: ReadonlyMap<string, T>, value: unknown): T | undefined =>
	typeof value === 'string' ? map.get(value) : undefined;

/** Convert Level 3 laterality ("R"/"L") to FIE XML `Lateralite` ("D"/"G") (§21.8). */
export const toFieLaterality = (laterality: Level3Laterality): 'D' | 'G' =>
	laterality === 'L' ? 'G' : 'D';

/** Convert FIE XML `Lateralite` ("D"/"G") or English ("R"/"L") to Level 3 laterality (§21.8). */
export function fromFieLaterality(raw: string | null | undefined): Level3Laterality | undefined {
	const value = (raw ?? '').trim().toUpperCase();
	if (value === 'R' || value === 'D' || value === 'RIGHT') return 'R';
	if (value === 'L' || value === 'G' || value === 'LEFT') return 'L';
	return undefined;
}

/** Normalize weapon strings ("foil"/"epee"/"épée"/"sabre"/"F"/"E"/"S") to `Level3Weapon`. */
export function toLevel3Weapon(raw: string | null | undefined): Level3Weapon | undefined {
	const value = (raw ?? '')
		.normalize('NFKD')
		.replaceAll(/[\u0300-\u036f]/g, '')
		.trim()
		.toLowerCase();
	if (value === 'f' || value === 'foil' || value === 'fleuret') return 'F';
	if (value === 'e' || value === 'epee') return 'E';
	if (value === 's' || value === 'sabre' || value === 'saber') return 'S';
	return undefined;
}

/** Normalize gender/sex strings ("men"/"women"/"mixed"/"M"/"F"/"X") to Level 3 `Level3Sex`. */
export function toLevel3Sex(raw: string | null | undefined): Level3Sex | undefined {
	const value = (raw ?? '').trim().toLowerCase();
	if (value === 'm' || value === 'men' || value === 'male' || value === 'h') return 'M';
	if (value === 'f' || value === 'women' || value === 'female' || value === 'd') return 'F';
	if (value === 'x' || value === 'mixed' || value === 'open') return 'X';
	return undefined;
}

/** Normalize competition scope/domain strings to Level 3 `Level3Domain`. */
export function toLevel3Domain(raw: string | null | undefined): Level3Domain | undefined {
	const value = (raw ?? '').trim().toLowerCase();
	if (value === 'i' || value === 'international' || value === 'fie' || value === 'efc') return 'I';
	if (value === 'n' || value === 'national') return 'N';
	if (value === 'r' || value === 'regional') return 'R';
	if (value === 'l' || value === 'local' || value === 'open') return 'L';
	if (value === 'c' || value === 'club') return 'C';
	if (value === 'z' || value === 'other') return 'Z';
	return undefined;
}

/** URL-safe Level 3 identifier per §5 (lowercase letters, digits, hyphens; no spaces/special chars). */
export function slugifyLevel3Id(raw: string): string {
	return raw
		.normalize('NFKD')
		.replaceAll(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replaceAll(/[^a-z0-9-]+/g, '-')
		.replaceAll(/-{2,}/g, '-')
		.replaceAll(/^-+|-+$/g, '');
}

/**
 * Deterministic tournament-scoped `match_id` joining Level 2 bout identity (`compe`/`phase`/`poultab`/`match`)
 * to Level 3 `openpiste/{tournament_id}/match/{match_id}` (§5, §18, §19).
 */
export function level3MatchId(
	competitionId: string,
	phaseId: string,
	poultab: string,
	match: string
): string {
	return [competitionId, phaseId, poultab, match]
		.map((part) => slugifyLevel3Id(part))
		.filter(Boolean)
		.join('-');
}

/** Common Level 3 header fields shared with Level 2 (§7). */
export type Level3Common = {
	protocol: typeof OPP2_PROTOCOL;
	version: string;
	seq: number;
	ts?: number;
};

/** Software provenance and public attribution block (§8.1). */
export type Level3Software = {
	name: string;
	vendor?: string;
	version?: string;
	url?: string;
	logo_url?: string;
};

/** Standard Fency software provenance block (§8.1). */
export function fencySoftware(version?: string): Level3Software {
	return {
		name: 'fency.events',
		vendor: 'Bothy Systems Ltd',
		...(version ? { version } : {}),
		url: 'https://fency.events',
		logo_url: 'https://fency.events/favicon.svg'
	};
}

// ---------------------------------------------------------------------------
// §31.5 Level 2 Tournament Identity (cloud catalogue & local bridge Option B)
// ---------------------------------------------------------------------------

/** Level 2 §31.5.1 tournament block inside a tournament identity message. */
export type Level2IdentityTournament = {
	id: string;
	name: string;
	city: string;
	country: string;
	start_date: string;
	end_date: string;
	organiser?: string;
	ext_id?: string;
};

/** Level 2 §31.5.1 competition entry inside a tournament identity message. */
export type Level2IdentityCompetition = {
	id: string;
	name: string;
	weapon: Level3Weapon;
	type: Level3CompetitionType;
	category?: string;
	gender?: Level3Sex;
};

/** Body data for a Level 2 §31.5 tournament identity message. */
export type Level2TournamentIdentityData = {
	tournament: Level2IdentityTournament;
	competitions: Level2IdentityCompetition[];
};

/** Level 2 §31.5 `openpiste/{country}/{year}/{month}/{day}/{tournament_id}/identity` payload. */
export type Level2TournamentIdentity = {
	protocol: typeof OPP2_PROTOCOL;
	version: string;
	seq?: number;
	ts?: string;
	tournament: Level2IdentityTournament;
	competitions: Level2IdentityCompetition[];
};

/** Input accepted by `buildTournamentIdentity`. */
export type BuildTournamentIdentityInput = Level2TournamentIdentityData & {
	seq?: number;
	ts?: string;
	/** Optional §20/§31.2 cloud prefix; when provided, publishes directly to the cloud topic. */
	cloud?: CloudBridgePrefix;
};

// ---------------------------------------------------------------------------
// §8-§18 Message payload definitions (all 11 Level 3 topics)
// ---------------------------------------------------------------------------

/** §8 `openpiste/{tournament_id}/meta` */
export type TournamentMetaData = {
	tournament_id: string;
	name: string;
	venue?: string;
	city?: string;
	nation?: string;
	start_date?: string;
	end_date?: string;
	year: number;
	domain?: Level3Domain;
	live_url?: string;
	video_url?: string;
	software?: Level3Software;
};
export type TournamentMetaPayload = Level3Common & TournamentMetaData;

/** §9 `openpiste/{tournament_id}/pistes` */
export type TournamentPistesData = {
	pistes: string[];
};
export type TournamentPistesPayload = Level3Common & TournamentPistesData;

/** §10 `openpiste/{tournament_id}/officials` */
export type Level3Official = {
	id: string;
	name: string;
	nation: string;
	role: Level3OfficialRole;
};
export type Level3Referee = {
	id: string;
	name: string;
	nation: string;
	role: Level3RefereeRole;
};
export type TournamentOfficialsData = {
	officials: Level3Official[];
	referees: Level3Referee[];
};
export type TournamentOfficialsPayload = Level3Common & TournamentOfficialsData;

/** §11 `openpiste/{tournament_id}/competition/{competition_id}/meta` */
export type CompetitionMetaData = {
	competition_id: string;
	tournament_id: string;
	weapon: Level3Weapon;
	type: Level3CompetitionType;
	category?: string;
	sex?: Level3Sex;
	domain?: Level3Domain;
	title: string;
	status: Level3Status;
	software?: Level3Software;
};
export type CompetitionMetaPayload = Level3Common & CompetitionMetaData;

/** §12 `openpiste/{tournament_id}/competition/{competition_id}/athletes` */
export type Level3Athlete = {
	id: string;
	name: string;
	first_name?: string;
	nation: string;
	licence?: string;
	club?: string;
	laterality?: Level3Laterality;
	initial_rank?: number;
	final_rank?: number | null;
	status?: Level3ResultStatus | null;
	photo_url?: string;
};
export type Level3TeamMember = {
	id: string;
	name: string;
	first_name?: string;
	licence?: string;
	laterality?: Level3Laterality;
};
export type Level3Team = {
	id: string;
	name: string;
	nation: string;
	/** Vendor extension (L2 §29.5): seeded rank at competition start. */
	x_fency_initial_rank?: number | null;
	/** Vendor extension (L2 §29.5): final rank after completion. */
	x_fency_final_rank?: number | null;
	/** Backwards-compatible alias populated from `x_fency_initial_rank ?? initial_rank`. */
	initial_rank?: number;
	/** Backwards-compatible alias populated from `x_fency_final_rank ?? final_rank`. */
	final_rank?: number | null;
	status?: Level3ResultStatus | null;
	members: Level3TeamMember[];
};
export type CompetitionAthletesData =
	| { athletes: Level3Athlete[]; teams?: undefined }
	| { teams: Level3Team[]; athletes?: undefined };
export type CompetitionAthletesPayload = Level3Common & CompetitionAthletesData;

/** §13 `openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/meta` */
export type PhaseMetaData = {
	phase_id: string;
	competition_id: string;
	phase_type: Level3PhaseType;
	title?: string;
	status: Level3Status;
	nb_athletes?: number;
	nb_qualifiers?: number;
};
export type PhaseMetaPayload = Level3Common & PhaseMetaData;

/** §14 `openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/pool/{pool_id}/composition` */
export type PoolCompositionData = {
	pool_id: string;
	phase_id: string;
	competition_id: string;
	piste?: string | null;
	scheduled?: string | null;
	status: Level3Status;
	athletes: string[];
};
export type PoolCompositionPayload = Level3Common & PoolCompositionData;

/** §15 `openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/pool/{pool_id}/results` */
export type PoolResultEntry = {
	athlete_id: string;
	rank?: number | null;
	victories: number;
	touches_scored: number;
	touches_received: number;
	status?: Level3ResultStatus | null;
};
export type PoolResultsData = {
	pool_id: string;
	phase_id: string;
	competition_id: string;
	status: Level3Status;
	results: PoolResultEntry[];
};
export type PoolResultsPayload = Level3Common & PoolResultsData;

/** §16 `openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/ranking` */
export type PhaseRankingEntry = {
	rank?: number | null;
	athlete_id: string;
	status?: Level3ResultStatus | null;
};
export type PhaseRankingData = {
	phase_id: string;
	competition_id: string;
	status: Level3Status;
	ranking: PhaseRankingEntry[];
};
export type PhaseRankingPayload = Level3Common & PhaseRankingData;

/** §17 `openpiste/{tournament_id}/competition/{competition_id}/phase/{phase_id}/tableau` */
export type TableauMatchEntry = {
	match_id: string;
	position: number;
	athlete_left_id?: string | null;
	athlete_right_id?: string | null;
	score_left?: number | null;
	score_right?: number | null;
	status: Level3Status;
	winner_id?: string | null;
	loser_destination?: string | null;
};
export type PhaseTableauData = {
	phase_id: string;
	competition_id: string;
	size: number;
	title?: string;
	status: Level3Status;
	matches: TableauMatchEntry[];
};
export type PhaseTableauPayload = Level3Common & PhaseTableauData;

/** §18 `openpiste/{tournament_id}/match/{match_id}` */
export type Level3MatchData = {
	match_id: string;
	competition_id: string;
	phase_id: string;
	phase_type: Level3PhaseType;
	pool_id?: string | null;
	piste?: string | null;
	referee_id?: string | null;
	scheduled?: string | null;
	status: Level3Status;
	athlete_left_id?: string | null;
	athlete_right_id?: string | null;
	round?: number;
	score_left?: number | null;
	score_right?: number | null;
	winner_id?: string | null;
};
export type Level3MatchPayload = Level3Common & Level3MatchData;

/** Federation cloud bridge topic prefix (§20). */
export type CloudBridgePrefix = {
	/** 3-letter uppercase country/IOC code (e.g. "FRA", "GBR", "BEL"). */
	country: string;
	/** Start date as "YYYY-MM-DD". */
	startDate: string;
	/** Tournament identifier matching the local `{tournament_id}`. */
	tournamentId: string;
};

const INVALID_SEGMENT_RE = /[/+#\0\s]/;

/** True when `segment` is a safe single MQTT topic level without wildcards, slashes, NUL, or whitespace. */
export const isValidTopicSegment = (segment: string): boolean =>
	segment.length > 0 && !INVALID_SEGMENT_RE.test(segment);

function assertSegment(label: string, value: string): string {
	if (!isValidTopicSegment(value)) {
		throw new RangeError(`Invalid MQTT topic segment for ${label}: ${JSON.stringify(value)}`);
	}
	return value;
}

function assertTournamentSegment(value: string): string {
	if (!isValidTopicSegment(value) || value === '_provision') {
		throw new RangeError(`Invalid MQTT topic segment for tournamentId: ${JSON.stringify(value)}`);
	}
	return value;
}

/** Topic builders for all 11 Level 3 topics (§5) plus Level 2 §31.5 tournament identity. */
export const level3Topics = {
	identity: (tournamentId: string) => `openpiste/${assertTournamentSegment(tournamentId)}/identity`,
	tournamentMeta: (tournamentId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/meta`,
	tournamentPistes: (tournamentId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/pistes`,
	tournamentOfficials: (tournamentId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/officials`,
	competitionMeta: (tournamentId: string, competitionId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/competition/${assertSegment('competitionId', competitionId)}/meta`,
	competitionAthletes: (tournamentId: string, competitionId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/competition/${assertSegment('competitionId', competitionId)}/athletes`,
	phaseMeta: (tournamentId: string, competitionId: string, phaseId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/competition/${assertSegment('competitionId', competitionId)}/phase/${assertSegment('phaseId', phaseId)}/meta`,
	poolComposition: (tournamentId: string, competitionId: string, phaseId: string, poolId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/competition/${assertSegment('competitionId', competitionId)}/phase/${assertSegment('phaseId', phaseId)}/pool/${assertSegment('poolId', poolId)}/composition`,
	poolResults: (tournamentId: string, competitionId: string, phaseId: string, poolId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/competition/${assertSegment('competitionId', competitionId)}/phase/${assertSegment('phaseId', phaseId)}/pool/${assertSegment('poolId', poolId)}/results`,
	phaseRanking: (tournamentId: string, competitionId: string, phaseId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/competition/${assertSegment('competitionId', competitionId)}/phase/${assertSegment('phaseId', phaseId)}/ranking`,
	phaseTableau: (tournamentId: string, competitionId: string, phaseId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/competition/${assertSegment('competitionId', competitionId)}/phase/${assertSegment('phaseId', phaseId)}/tableau`,
	match: (tournamentId: string, matchId: string) =>
		`openpiste/${assertTournamentSegment(tournamentId)}/match/${assertSegment('matchId', matchId)}`
} as const;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const COUNTRY_RE = /^[A-Z]{3}$/;

export function isValidCalendarDate(yearStr: string, monthStr: string, dayStr: string): boolean {
	if (!/^\d{4}$/.test(yearStr) || !/^\d{2}$/.test(monthStr) || !/^\d{2}$/.test(dayStr)) {
		return false;
	}
	const year = Number(yearStr);
	const month = Number(monthStr);
	const day = Number(dayStr);
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	const dt = new Date(Date.UTC(year, month - 1, day));
	return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/** Build the cloud prefix `openpiste/{country}/{year}/{month}/{day}/{tournament_id}` (§20). */
export function cloudPrefixString(prefix: CloudBridgePrefix): string | null {
	const country = iocNation(prefix.country);
	const dateMatch = DATE_RE.exec(prefix.startDate.trim());
	const tid = prefix.tournamentId.trim();
	if (
		!COUNTRY_RE.test(country) ||
		!dateMatch ||
		!isValidTopicSegment(tid) ||
		tid === '_provision'
	) {
		return null;
	}
	const [, year, month, day] = dateMatch;
	if (!year || !month || !day || !isValidCalendarDate(year, month, day)) return null;
	return `openpiste/${country}/${year}/${month}/${day}/${tid}`;
}

/**
 * Rewrite a local Level 3 topic `openpiste/{tournament_id}/...` to its federation cloud topic
 * `openpiste/{country}/{year}/{month}/{day}/{tournament_id}/...` (§20), or a valid local Level 2
 * topic `openpiste/{piste_id}/{publisher}/{type}` under the same cloud prefix (Level 2 §31.2).
 * Returns `null` for unrelated tournaments or malformed topics.
 */
export function toCloudTopic(localTopic: string, prefix: CloudBridgePrefix): string | null {
	const base = cloudPrefixString(prefix);
	if (!base) return null;
	// The piste may have the same name as the tournament. Preserve both segments.
	if (parseTopic(localTopic)) {
		return `${base}/${localTopic.slice('openpiste/'.length)}`;
	}
	const tid = prefix.tournamentId.trim();
	const l3Head = `openpiste/${tid}/`;
	if (localTopic.startsWith(l3Head)) {
		const suffix = localTopic.slice(l3Head.length);
		if (!suffix) return null;
		return `${base}/${suffix}`;
	}
	return null;
}

/**
 * Strip the federation cloud prefix `openpiste/{country}/{YYYY}/{MM}/{DD}/{tournament_id}/...`
 * returning the parsed cloud metadata, raw suffix, and the equivalent local topic:
 * - `localLevel2Topic`: `openpiste/{piste}/{publisher}/{type}` when the suffix is a valid Level 2 topic, else `null`.
 * - `localLevel3Topic`: `openpiste/{tournament_id}/{suffix}` when not a Level 2 topic, else `null`.
 */
export function fromCloudTopic(topic: string): {
	cloud: CloudBridgePrefix;
	suffix: string;
	localLevel3Topic: string | null;
	localLevel2Topic: string | null;
} | null {
	const parts = topic.split('/');
	if (parts.length < 7 || parts[0] !== 'openpiste') return null;
	const country = parts[1] ?? '';
	const year = parts[2] ?? '';
	const month = parts[3] ?? '';
	const day = parts[4] ?? '';
	const tournamentId = parts[5] ?? '';
	if (
		!COUNTRY_RE.test(country) ||
		!isValidCalendarDate(year, month, day) ||
		!isValidTopicSegment(tournamentId) ||
		tournamentId === '_provision'
	) {
		return null;
	}
	const suffix = parts.slice(6).join('/');
	if (!suffix) return null;
	const level2Candidate = `openpiste/${suffix}`;
	const isLevel2 = parseTopic(level2Candidate) !== null;
	return {
		cloud: { country, startDate: `${year}-${month}-${day}`, tournamentId },
		suffix,
		localLevel2Topic: isLevel2 ? level2Candidate : null,
		localLevel3Topic: isLevel2 ? null : `openpiste/${tournamentId}/${suffix}`
	};
}

export type ParsedLevel3Topic =
	| { kind: 'identity'; tournamentId: string; cloud?: CloudBridgePrefix }
	| { kind: 'tournament_meta'; tournamentId: string; cloud?: CloudBridgePrefix }
	| { kind: 'tournament_pistes'; tournamentId: string; cloud?: CloudBridgePrefix }
	| { kind: 'tournament_officials'; tournamentId: string; cloud?: CloudBridgePrefix }
	| {
			kind: 'competition_meta';
			tournamentId: string;
			competitionId: string;
			cloud?: CloudBridgePrefix;
	  }
	| {
			kind: 'competition_athletes';
			tournamentId: string;
			competitionId: string;
			cloud?: CloudBridgePrefix;
	  }
	| {
			kind: 'phase_meta';
			tournamentId: string;
			competitionId: string;
			phaseId: string;
			cloud?: CloudBridgePrefix;
	  }
	| {
			kind: 'pool_composition';
			tournamentId: string;
			competitionId: string;
			phaseId: string;
			poolId: string;
			cloud?: CloudBridgePrefix;
	  }
	| {
			kind: 'pool_results';
			tournamentId: string;
			competitionId: string;
			phaseId: string;
			poolId: string;
			cloud?: CloudBridgePrefix;
	  }
	| {
			kind: 'phase_ranking';
			tournamentId: string;
			competitionId: string;
			phaseId: string;
			cloud?: CloudBridgePrefix;
	  }
	| {
			kind: 'phase_tableau';
			tournamentId: string;
			competitionId: string;
			phaseId: string;
			cloud?: CloudBridgePrefix;
	  }
	| {
			kind: 'match';
			tournamentId: string;
			matchId: string;
			cloud?: CloudBridgePrefix;
	  };

/**
 * Parse either a local (`openpiste/{tournament_id}/...`) or federation cloud
 * (`openpiste/{country}/{YYYY}/{MM}/{DD}/{tournament_id}/...`) Level 3 or §31.5 identity topic.
 * Returns `null` for Level 2 piste topics (local or cloud-bridged) or invalid/wildcard paths.
 */
export function parseLevel3Topic(topic: string): ParsedLevel3Topic | null {
	const cloudParsed = fromCloudTopic(topic);
	if (cloudParsed && cloudParsed.localLevel3Topic === null) {
		return null;
	}
	const cloud = cloudParsed?.cloud;
	const local = cloudParsed?.localLevel3Topic ?? topic;
	const parts = local.split('/');
	if (parts.length < 3 || parts[0] !== 'openpiste') return null;
	const tournamentId = parts[1] ?? '';
	if (!isValidTopicSegment(tournamentId) || tournamentId === '_provision') return null;

	const rest = parts.slice(2);
	const withCloud = cloud ? { cloud } : {};

	if (rest.length === 1) {
		if (rest[0] === 'identity') return { kind: 'identity', tournamentId, ...withCloud };
		if (rest[0] === 'meta') return { kind: 'tournament_meta', tournamentId, ...withCloud };
		if (rest[0] === 'pistes') return { kind: 'tournament_pistes', tournamentId, ...withCloud };
		if (rest[0] === 'officials')
			return { kind: 'tournament_officials', tournamentId, ...withCloud };
		return null;
	}
	if (rest.length === 2 && rest[0] === 'match') {
		const matchId = rest[1] ?? '';
		if (!isValidTopicSegment(matchId)) return null;
		return { kind: 'match', tournamentId, matchId, ...withCloud };
	}
	if (rest[0] !== 'competition') return null;
	const competitionId = rest[1] ?? '';
	if (!isValidTopicSegment(competitionId)) return null;
	if (rest.length === 3) {
		if (rest[2] === 'meta')
			return { kind: 'competition_meta', tournamentId, competitionId, ...withCloud };
		if (rest[2] === 'athletes')
			return { kind: 'competition_athletes', tournamentId, competitionId, ...withCloud };
		return null;
	}
	if (rest[2] !== 'phase') return null;
	const phaseId = rest[3] ?? '';
	if (!isValidTopicSegment(phaseId)) return null;
	if (rest.length === 5) {
		if (rest[4] === 'meta')
			return { kind: 'phase_meta', tournamentId, competitionId, phaseId, ...withCloud };
		if (rest[4] === 'ranking')
			return { kind: 'phase_ranking', tournamentId, competitionId, phaseId, ...withCloud };
		if (rest[4] === 'tableau')
			return { kind: 'phase_tableau', tournamentId, competitionId, phaseId, ...withCloud };
		return null;
	}
	if (rest.length === 7 && rest[4] === 'pool') {
		const poolId = rest[5] ?? '';
		if (!isValidTopicSegment(poolId)) return null;
		if (rest[6] === 'composition') {
			return {
				kind: 'pool_composition',
				tournamentId,
				competitionId,
				phaseId,
				poolId,
				...withCloud
			};
		}
		if (rest[6] === 'results') {
			return { kind: 'pool_results', tournamentId, competitionId, phaseId, poolId, ...withCloud };
		}
	}
	return null;
}

// ---------------------------------------------------------------------------
// Message builders (QoS 1, retained, protocol "OPP2", version "1.0")
// ---------------------------------------------------------------------------

const publishFrame = (
	topic: string,
	data: Record<string, unknown>,
	seq: number,
	ts?: number
): Opp2Publish => {
	// Strip any inherited header keys first so commonFields always wins and order stays canonical.
	const clean: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(data)) {
		if (k === 'protocol' || k === 'version' || k === 'seq' || k === 'ts') continue;
		clean[k] = v;
	}
	return {
		topic,
		payload: JSON.stringify({ ...commonFields(seq, ts), ...clean }),
		qos: 1,
		retain: true
	};
};

const commonFields = (seq: number, ts?: number): Level3Common => ({
	protocol: OPP2_PROTOCOL,
	version: OPP2_VERSION,
	seq,
	...(ts !== undefined ? { ts } : {})
});

/** Empty-payload retained message to clear a removed Level 3 topic on the broker. */
export const clearRetainedTopic = (topic: string): Opp2Publish => ({
	topic,
	payload: '',
	qos: 1,
	retain: true
});

/** Build a Level 2 §31.5 tournament identity frame (QoS 1, retained; `seq` and `ts` optional). */
export const buildTournamentIdentity = (
	input: BuildTournamentIdentityInput,
	seq?: number,
	ts?: string
): Opp2Publish => {
	let topic: string;
	if (input.cloud) {
		const base = cloudPrefixString(input.cloud);
		if (!base) {
			throw new RangeError(
				`Invalid cloud prefix for tournament identity: ${JSON.stringify(input.cloud)}`
			);
		}
		topic = `${base}/identity`;
	} else {
		topic = level3Topics.identity(input.tournament.id);
	}
	const effectiveSeq = seq ?? input.seq;
	const effectiveTs = ts ?? input.ts;
	const payload: Level2TournamentIdentity = {
		protocol: OPP2_PROTOCOL,
		version: OPP2_VERSION,
		...(effectiveSeq !== undefined ? { seq: effectiveSeq } : {}),
		...(effectiveTs !== undefined ? { ts: effectiveTs } : {}),
		tournament: input.tournament,
		competitions: input.competitions
	};
	return {
		topic,
		payload: JSON.stringify(payload),
		qos: 1,
		retain: true
	};
};

export const buildTournamentMeta = (
	data: TournamentMetaData,
	seq: number,
	ts?: number
): Opp2Publish => publishFrame(level3Topics.tournamentMeta(data.tournament_id), data, seq, ts);

export const buildTournamentPistes = (
	tournamentId: string,
	data: TournamentPistesData,
	seq: number,
	ts?: number
): Opp2Publish => publishFrame(level3Topics.tournamentPistes(tournamentId), data, seq, ts);

export const buildTournamentOfficials = (
	tournamentId: string,
	data: TournamentOfficialsData,
	seq: number,
	ts?: number
): Opp2Publish => publishFrame(level3Topics.tournamentOfficials(tournamentId), data, seq, ts);

export const buildCompetitionMeta = (
	data: CompetitionMetaData,
	seq: number,
	ts?: number
): Opp2Publish =>
	publishFrame(
		level3Topics.competitionMeta(data.tournament_id, data.competition_id),
		data,
		seq,
		ts
	);

/** Serialize competition athletes/teams roster, emitting `x_fency_*` vendor rank fields on teams (§12 / L2 §29.5). */
function serializeCompetitionAthletes(data: CompetitionAthletesData): Record<string, unknown> {
	if (!data.teams) return data;
	return {
		teams: data.teams.map((team) => {
			const { initial_rank, final_rank, x_fency_initial_rank, x_fency_final_rank, ...rest } = team;
			const xInit = x_fency_initial_rank !== undefined ? x_fency_initial_rank : initial_rank;
			const xFinal = x_fency_final_rank !== undefined ? x_fency_final_rank : final_rank;
			return {
				...rest,
				...(xInit !== undefined ? { x_fency_initial_rank: xInit } : {}),
				...(xFinal !== undefined ? { x_fency_final_rank: xFinal } : {})
			};
		})
	};
}

export const buildCompetitionAthletes = (
	tournamentId: string,
	competitionId: string,
	data: CompetitionAthletesData,
	seq: number,
	ts?: number
): Opp2Publish =>
	publishFrame(
		level3Topics.competitionAthletes(tournamentId, competitionId),
		serializeCompetitionAthletes(data),
		seq,
		ts
	);

export const buildPhaseMeta = (
	tournamentId: string,
	data: PhaseMetaData,
	seq: number,
	ts?: number
): Opp2Publish =>
	publishFrame(
		level3Topics.phaseMeta(tournamentId, data.competition_id, data.phase_id),
		data,
		seq,
		ts
	);

export const buildPoolComposition = (
	tournamentId: string,
	data: PoolCompositionData,
	seq: number,
	ts?: number
): Opp2Publish =>
	publishFrame(
		level3Topics.poolComposition(tournamentId, data.competition_id, data.phase_id, data.pool_id),
		data,
		seq,
		ts
	);

export const buildPoolResults = (
	tournamentId: string,
	data: PoolResultsData,
	seq: number,
	ts?: number
): Opp2Publish =>
	publishFrame(
		level3Topics.poolResults(tournamentId, data.competition_id, data.phase_id, data.pool_id),
		data,
		seq,
		ts
	);

export const buildPhaseRanking = (
	tournamentId: string,
	data: PhaseRankingData,
	seq: number,
	ts?: number
): Opp2Publish =>
	publishFrame(
		level3Topics.phaseRanking(tournamentId, data.competition_id, data.phase_id),
		data,
		seq,
		ts
	);

export const buildPhaseTableau = (
	tournamentId: string,
	data: PhaseTableauData,
	seq: number,
	ts?: number
): Opp2Publish =>
	publishFrame(
		level3Topics.phaseTableau(tournamentId, data.competition_id, data.phase_id),
		data,
		seq,
		ts
	);

export const buildMatch = (
	tournamentId: string,
	data: Level3MatchData,
	seq: number,
	ts?: number
): Opp2Publish => publishFrame(level3Topics.match(tournamentId, data.match_id), data, seq, ts);

// ---------------------------------------------------------------------------
// Runtime message parser & validator (strict on mandatory fields & route IDs,
// tolerant on unknown future fields & optional enums per §22)
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const optStr = (v: unknown): string | null | undefined =>
	v === null ? null : typeof v === 'string' ? v : undefined;
const nnInt = (v: unknown): number | undefined =>
	typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;
const posInt = (v: unknown): number | undefined =>
	typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined;
const optNnInt = (v: unknown): number | null | undefined => (v === null ? null : nnInt(v));
const optPosInt = (v: unknown): number | null | undefined => (v === null ? null : posInt(v));
const strArr = (v: unknown): string[] | undefined =>
	Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined;

const VERSION_RE = /^\d+\.\d+(?:\.\d+)?$/;

function parseSoftware(v: unknown): Level3Software | undefined {
	if (!isObj(v)) return undefined;
	const name = str(v.name);
	if (!name) return undefined;
	return {
		name,
		...(str(v.vendor) !== undefined ? { vendor: str(v.vendor) } : {}),
		...(str(v.version) !== undefined ? { version: str(v.version) } : {}),
		...(str(v.url) !== undefined ? { url: str(v.url) } : {}),
		...(str(v.logo_url) !== undefined ? { logo_url: str(v.logo_url) } : {})
	};
}

function parseCommon(raw: Record<string, unknown>): Level3Common | null {
	const protocol = str(raw.protocol);
	const version = str(raw.version);
	const seq = nnInt(raw.seq);
	if (protocol !== OPP2_PROTOCOL || !version || !VERSION_RE.test(version) || seq === undefined) {
		return null;
	}
	if (raw.ts !== undefined && nnInt(raw.ts) === undefined) return null;
	const ts = nnInt(raw.ts);
	return { protocol: OPP2_PROTOCOL, version, seq, ...(ts !== undefined ? { ts } : {}) };
}

function parseStatus(v: unknown): Level3Status | undefined {
	return lookupEnum(STATUS_MAP, v);
}

function parseResultStatus(v: unknown): Level3ResultStatus | null | undefined {
	if (v === null) return null;
	return lookupEnum(RESULT_STATUS_MAP, v);
}

export type ParsedLevel3Message =
	| { kind: 'cleared'; route: ParsedLevel3Topic; cleared: true }
	| {
			kind: 'identity';
			route: Extract<ParsedLevel3Topic, { kind: 'identity' }>;
			cleared?: false;
			payload: Level2TournamentIdentity;
	  }
	| {
			kind: 'tournament_meta';
			route: Extract<ParsedLevel3Topic, { kind: 'tournament_meta' }>;
			cleared?: false;
			payload: TournamentMetaPayload;
	  }
	| {
			kind: 'tournament_pistes';
			route: Extract<ParsedLevel3Topic, { kind: 'tournament_pistes' }>;
			cleared?: false;
			payload: TournamentPistesPayload;
	  }
	| {
			kind: 'tournament_officials';
			route: Extract<ParsedLevel3Topic, { kind: 'tournament_officials' }>;
			cleared?: false;
			payload: TournamentOfficialsPayload;
	  }
	| {
			kind: 'competition_meta';
			route: Extract<ParsedLevel3Topic, { kind: 'competition_meta' }>;
			cleared?: false;
			payload: CompetitionMetaPayload;
	  }
	| {
			kind: 'competition_athletes';
			route: Extract<ParsedLevel3Topic, { kind: 'competition_athletes' }>;
			cleared?: false;
			payload: CompetitionAthletesPayload;
	  }
	| {
			kind: 'phase_meta';
			route: Extract<ParsedLevel3Topic, { kind: 'phase_meta' }>;
			cleared?: false;
			payload: PhaseMetaPayload;
	  }
	| {
			kind: 'pool_composition';
			route: Extract<ParsedLevel3Topic, { kind: 'pool_composition' }>;
			cleared?: false;
			payload: PoolCompositionPayload;
	  }
	| {
			kind: 'pool_results';
			route: Extract<ParsedLevel3Topic, { kind: 'pool_results' }>;
			cleared?: false;
			payload: PoolResultsPayload;
	  }
	| {
			kind: 'phase_ranking';
			route: Extract<ParsedLevel3Topic, { kind: 'phase_ranking' }>;
			cleared?: false;
			payload: PhaseRankingPayload;
	  }
	| {
			kind: 'phase_tableau';
			route: Extract<ParsedLevel3Topic, { kind: 'phase_tableau' }>;
			cleared?: false;
			payload: PhaseTableauPayload;
	  }
	| {
			kind: 'match';
			route: Extract<ParsedLevel3Topic, { kind: 'match' }>;
			cleared?: false;
			payload: Level3MatchPayload;
	  };

const textDecoder = new TextDecoder();

/** Parse and validate an incoming Level 3 or §31.5 identity MQTT message (local or cloud-prefixed). */
export function parseLevel3Message(
	topic: string,
	rawPayload: string | Uint8Array
): ParsedLevel3Message | null {
	const route = parseLevel3Topic(topic);
	if (!route) return null;

	// MQTT 3.1.1 §3.3.1.3: only an exact 0-byte payload clears a retained topic.
	const isEmpty =
		typeof rawPayload === 'string' ? rawPayload.length === 0 : rawPayload.byteLength === 0;
	if (isEmpty) return { kind: 'cleared', route, cleared: true };

	const text = typeof rawPayload === 'string' ? rawPayload : textDecoder.decode(rawPayload);

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isObj(parsed)) return null;

	// Level 2 §31.5 tournament identity allows optional `seq` and optional string `ts`.
	if (route.kind === 'identity') {
		const protocol = str(parsed.protocol);
		const version = str(parsed.version);
		if (protocol !== OPP2_PROTOCOL || !version || !VERSION_RE.test(version)) return null;
		let seq: number | undefined;
		if (parsed.seq !== undefined) {
			seq = nnInt(parsed.seq);
			if (seq === undefined) return null;
		}
		let ts: string | undefined;
		if (parsed.ts !== undefined) {
			if (typeof parsed.ts === 'string') ts = parsed.ts;
			else if (nnInt(parsed.ts) === undefined) return null;
		}
		if (!isObj(parsed.tournament) || !Array.isArray(parsed.competitions)) return null;
		const t = parsed.tournament;
		const id = str(t.id);
		const name = str(t.name);
		const city = str(t.city);
		const country = str(t.country);
		const start_date = str(t.start_date);
		const end_date = str(t.end_date);
		if (
			!id ||
			id !== route.tournamentId ||
			!name ||
			city === undefined ||
			!country ||
			!start_date ||
			!end_date
		) {
			return null;
		}
		const organiser = str(t.organiser);
		const ext_id = str(t.ext_id);
		const tournament: Level2IdentityTournament = {
			id,
			name,
			city,
			country,
			start_date,
			end_date,
			...(organiser !== undefined ? { organiser } : {}),
			...(ext_id !== undefined ? { ext_id } : {})
		};
		const competitions: Level2IdentityCompetition[] = [];
		for (const item of parsed.competitions) {
			if (!isObj(item)) continue;
			const cid = str(item.id);
			const cname = str(item.name);
			const weapon = lookupEnum(WEAPON_MAP, item.weapon);
			const type = lookupEnum(COMP_TYPE_MAP, item.type);
			if (!cid || !cname || !weapon || !type) continue;
			const category = str(item.category);
			const gender = lookupEnum(SEX_MAP, item.gender);
			competitions.push({
				id: cid,
				name: cname,
				weapon,
				type,
				...(category !== undefined ? { category } : {}),
				...(gender !== undefined ? { gender } : {})
			});
		}
		return {
			kind: 'identity',
			route,
			payload: {
				protocol: OPP2_PROTOCOL,
				version,
				...(seq !== undefined ? { seq } : {}),
				...(ts !== undefined ? { ts } : {}),
				tournament,
				competitions
			}
		};
	}

	const common = parseCommon(parsed);
	if (!common) return null;

	switch (route.kind) {
		case 'tournament_meta': {
			const tournament_id = str(parsed.tournament_id);
			const name = str(parsed.name);
			const year = posInt(parsed.year);
			if (
				!tournament_id ||
				tournament_id !== route.tournamentId ||
				!name ||
				year === undefined ||
				year < 1900
			) {
				return null;
			}
			const domain = lookupEnum(DOMAIN_MAP, parsed.domain);
			const software = parseSoftware(parsed.software);
			return {
				kind: 'tournament_meta',
				route,
				payload: {
					...common,
					tournament_id,
					name,
					year,
					...(str(parsed.venue) !== undefined ? { venue: str(parsed.venue) } : {}),
					...(str(parsed.city) !== undefined ? { city: str(parsed.city) } : {}),
					...(str(parsed.nation) !== undefined ? { nation: str(parsed.nation) } : {}),
					...(str(parsed.start_date) !== undefined ? { start_date: str(parsed.start_date) } : {}),
					...(str(parsed.end_date) !== undefined ? { end_date: str(parsed.end_date) } : {}),
					...(domain !== undefined ? { domain } : {}),
					...(str(parsed.live_url) !== undefined ? { live_url: str(parsed.live_url) } : {}),
					...(str(parsed.video_url) !== undefined ? { video_url: str(parsed.video_url) } : {}),
					...(software ? { software } : {})
				}
			};
		}

		case 'tournament_pistes': {
			const pistes = strArr(parsed.pistes);
			if (!pistes) return null;
			return { kind: 'tournament_pistes', route, payload: { ...common, pistes } };
		}

		case 'tournament_officials': {
			const hasOfficials = parsed.officials !== undefined;
			const hasReferees = parsed.referees !== undefined;
			if (
				(hasOfficials && !Array.isArray(parsed.officials)) ||
				(hasReferees && !Array.isArray(parsed.referees))
			) {
				return null;
			}
			const rawOfficials = Array.isArray(parsed.officials) ? parsed.officials : [];
			const rawReferees = Array.isArray(parsed.referees) ? parsed.referees : [];
			const officials: Level3Official[] = [];
			for (const entry of rawOfficials) {
				if (!isObj(entry)) continue;
				const id = str(entry.id);
				const name = str(entry.name);
				const nation = str(entry.nation) ?? '';
				const role = lookupEnum(OFF_ROLE_MAP, entry.role);
				if (id && name && role) officials.push({ id, name, nation, role });
			}
			const referees: Level3Referee[] = [];
			for (const entry of rawReferees) {
				if (!isObj(entry)) continue;
				const id = str(entry.id);
				const name = str(entry.name);
				const nation = str(entry.nation) ?? '';
				const role = lookupEnum(REF_ROLE_MAP, entry.role);
				if (id && name && role) referees.push({ id, name, nation, role });
			}
			return { kind: 'tournament_officials', route, payload: { ...common, officials, referees } };
		}

		case 'competition_meta': {
			const competition_id = str(parsed.competition_id);
			const tournament_id = str(parsed.tournament_id);
			const title = str(parsed.title);
			const weapon = lookupEnum(WEAPON_MAP, parsed.weapon);
			const type = lookupEnum(COMP_TYPE_MAP, parsed.type);
			const status = parseStatus(parsed.status);
			if (
				!competition_id ||
				competition_id !== route.competitionId ||
				!tournament_id ||
				tournament_id !== route.tournamentId ||
				!title ||
				!weapon ||
				!type ||
				!status
			) {
				return null;
			}
			const sex = lookupEnum(SEX_MAP, parsed.sex);
			const domain = lookupEnum(DOMAIN_MAP, parsed.domain);
			const software = parseSoftware(parsed.software);
			return {
				kind: 'competition_meta',
				route,
				payload: {
					...common,
					competition_id,
					tournament_id,
					weapon,
					type,
					title,
					status,
					...(str(parsed.category) !== undefined ? { category: str(parsed.category) } : {}),
					...(sex !== undefined ? { sex } : {}),
					...(domain !== undefined ? { domain } : {}),
					...(software ? { software } : {})
				}
			};
		}

		case 'competition_athletes': {
			if (Array.isArray(parsed.teams)) {
				const teams: Level3Team[] = [];
				for (const item of parsed.teams) {
					if (!isObj(item)) continue;
					const id = str(item.id);
					const name = str(item.name);
					const nation = str(item.nation) ?? '';
					if (!id || !name || !Array.isArray(item.members)) continue;
					const members: Level3TeamMember[] = [];
					for (const member of item.members) {
						if (!isObj(member)) continue;
						const mid = str(member.id);
						const mname = str(member.name);
						if (!mid || !mname) continue;
						const lat = lookupEnum(LAT_MAP, member.laterality);
						members.push({
							id: mid,
							name: mname,
							...(str(member.first_name) !== undefined
								? { first_name: str(member.first_name) }
								: {}),
							...(str(member.licence) !== undefined ? { licence: str(member.licence) } : {}),
							...(lat ? { laterality: lat } : {})
						});
					}
					const rawInit =
						item.x_fency_initial_rank !== undefined ? item.x_fency_initial_rank : item.initial_rank;
					const rawFinal =
						item.x_fency_final_rank !== undefined ? item.x_fency_final_rank : item.final_rank;
					const x_fency_initial_rank = optPosInt(rawInit);
					const x_fency_final_rank = optPosInt(rawFinal);
					const initial_rank = posInt(rawInit);
					const final_rank = optPosInt(rawFinal);
					const status = parseResultStatus(item.status);
					teams.push({
						id,
						name,
						nation,
						...(x_fency_initial_rank !== undefined ? { x_fency_initial_rank } : {}),
						...(x_fency_final_rank !== undefined ? { x_fency_final_rank } : {}),
						...(initial_rank !== undefined ? { initial_rank } : {}),
						...(final_rank !== undefined ? { final_rank } : {}),
						...(status !== undefined ? { status } : {}),
						members
					});
				}
				return { kind: 'competition_athletes', route, payload: { ...common, teams } };
			}
			if (!Array.isArray(parsed.athletes)) return null;
			const athletes: Level3Athlete[] = [];
			for (const item of parsed.athletes) {
				if (!isObj(item)) continue;
				const id = str(item.id);
				const name = str(item.name);
				const nation = str(item.nation) ?? '';
				if (!id || !name) continue;
				const lat = lookupEnum(LAT_MAP, item.laterality);
				const initial_rank = posInt(item.initial_rank);
				const final_rank = optPosInt(item.final_rank);
				const status = parseResultStatus(item.status);
				athletes.push({
					id,
					name,
					nation,
					...(str(item.first_name) !== undefined ? { first_name: str(item.first_name) } : {}),
					...(str(item.licence) !== undefined ? { licence: str(item.licence) } : {}),
					...(str(item.club) !== undefined ? { club: str(item.club) } : {}),
					...(lat ? { laterality: lat } : {}),
					...(initial_rank !== undefined ? { initial_rank } : {}),
					...(final_rank !== undefined ? { final_rank } : {}),
					...(status !== undefined ? { status } : {}),
					...(str(item.photo_url) !== undefined ? { photo_url: str(item.photo_url) } : {})
				});
			}
			return { kind: 'competition_athletes', route, payload: { ...common, athletes } };
		}

		case 'phase_meta': {
			const phase_id = str(parsed.phase_id);
			const competition_id = str(parsed.competition_id);
			const phase_type = lookupEnum(PHASE_TYPE_MAP, parsed.phase_type);
			const status = parseStatus(parsed.status);
			if (
				!phase_id ||
				phase_id !== route.phaseId ||
				!competition_id ||
				competition_id !== route.competitionId ||
				!phase_type ||
				!status
			) {
				return null;
			}
			const nb_athletes = nnInt(parsed.nb_athletes);
			const nb_qualifiers = nnInt(parsed.nb_qualifiers);
			return {
				kind: 'phase_meta',
				route,
				payload: {
					...common,
					phase_id,
					competition_id,
					phase_type,
					status,
					...(str(parsed.title) !== undefined ? { title: str(parsed.title) } : {}),
					...(nb_athletes !== undefined ? { nb_athletes } : {}),
					...(nb_qualifiers !== undefined ? { nb_qualifiers } : {})
				}
			};
		}

		case 'pool_composition': {
			const pool_id = str(parsed.pool_id);
			const phase_id = str(parsed.phase_id);
			const competition_id = str(parsed.competition_id);
			const athletes = strArr(parsed.athletes);
			const status = parseStatus(parsed.status);
			if (
				!pool_id ||
				pool_id !== route.poolId ||
				!phase_id ||
				phase_id !== route.phaseId ||
				!competition_id ||
				competition_id !== route.competitionId ||
				!athletes ||
				!status
			) {
				return null;
			}
			const piste = optStr(parsed.piste);
			const scheduled = optStr(parsed.scheduled);
			return {
				kind: 'pool_composition',
				route,
				payload: {
					...common,
					pool_id,
					phase_id,
					competition_id,
					status,
					athletes,
					...(piste !== undefined ? { piste } : {}),
					...(scheduled !== undefined ? { scheduled } : {})
				}
			};
		}

		case 'pool_results': {
			const pool_id = str(parsed.pool_id);
			const phase_id = str(parsed.phase_id);
			const competition_id = str(parsed.competition_id);
			const status = parseStatus(parsed.status);
			if (
				!pool_id ||
				pool_id !== route.poolId ||
				!phase_id ||
				phase_id !== route.phaseId ||
				!competition_id ||
				competition_id !== route.competitionId ||
				!status ||
				!Array.isArray(parsed.results)
			) {
				return null;
			}
			const results: PoolResultEntry[] = [];
			for (const entry of parsed.results) {
				if (!isObj(entry)) continue;
				const athlete_id = str(entry.athlete_id);
				const victories = nnInt(entry.victories);
				const touches_scored = nnInt(entry.touches_scored);
				const touches_received = nnInt(entry.touches_received);
				if (
					!athlete_id ||
					victories === undefined ||
					touches_scored === undefined ||
					touches_received === undefined
				) {
					continue;
				}
				const rank = optPosInt(entry.rank);
				const entryStatus = parseResultStatus(entry.status);
				results.push({
					athlete_id,
					victories,
					touches_scored,
					touches_received,
					...(rank !== undefined ? { rank } : {}),
					...(entryStatus !== undefined ? { status: entryStatus } : {})
				});
			}
			return {
				kind: 'pool_results',
				route,
				payload: { ...common, pool_id, phase_id, competition_id, status, results }
			};
		}

		case 'phase_ranking': {
			const phase_id = str(parsed.phase_id);
			const competition_id = str(parsed.competition_id);
			const status = parseStatus(parsed.status);
			if (
				!phase_id ||
				phase_id !== route.phaseId ||
				!competition_id ||
				competition_id !== route.competitionId ||
				!status ||
				!Array.isArray(parsed.ranking)
			) {
				return null;
			}
			const ranking: PhaseRankingEntry[] = [];
			for (const entry of parsed.ranking) {
				if (!isObj(entry)) continue;
				const athlete_id = str(entry.athlete_id);
				if (!athlete_id) continue;
				const rank = optPosInt(entry.rank);
				const entryStatus = parseResultStatus(entry.status);
				ranking.push({
					athlete_id,
					...(rank !== undefined ? { rank } : {}),
					...(entryStatus !== undefined ? { status: entryStatus } : {})
				});
			}
			return {
				kind: 'phase_ranking',
				route,
				payload: { ...common, phase_id, competition_id, status, ranking }
			};
		}

		case 'phase_tableau': {
			const phase_id = str(parsed.phase_id);
			const competition_id = str(parsed.competition_id);
			const size = posInt(parsed.size);
			const status = parseStatus(parsed.status);
			if (
				!phase_id ||
				phase_id !== route.phaseId ||
				!competition_id ||
				competition_id !== route.competitionId ||
				size === undefined ||
				!status ||
				!Array.isArray(parsed.matches)
			) {
				return null;
			}
			const matches: TableauMatchEntry[] = [];
			for (const entry of parsed.matches) {
				if (!isObj(entry)) continue;
				const match_id = str(entry.match_id);
				const position = posInt(entry.position);
				const mStatus = parseStatus(entry.status);
				if (!match_id || position === undefined || !mStatus) continue;
				const athlete_left_id = optStr(entry.athlete_left_id);
				const athlete_right_id = optStr(entry.athlete_right_id);
				const score_left = optNnInt(entry.score_left);
				const score_right = optNnInt(entry.score_right);
				const winner_id = optStr(entry.winner_id);
				const loser_destination = optStr(entry.loser_destination);
				matches.push({
					match_id,
					position,
					status: mStatus,
					...(athlete_left_id !== undefined ? { athlete_left_id } : {}),
					...(athlete_right_id !== undefined ? { athlete_right_id } : {}),
					...(score_left !== undefined ? { score_left } : {}),
					...(score_right !== undefined ? { score_right } : {}),
					...(winner_id !== undefined ? { winner_id } : {}),
					...(loser_destination !== undefined ? { loser_destination } : {})
				});
			}
			return {
				kind: 'phase_tableau',
				route,
				payload: {
					...common,
					phase_id,
					competition_id,
					size,
					status,
					matches,
					...(str(parsed.title) !== undefined ? { title: str(parsed.title) } : {})
				}
			};
		}

		case 'match': {
			const match_id = str(parsed.match_id);
			const competition_id = str(parsed.competition_id);
			const phase_id = str(parsed.phase_id);
			const phase_type = lookupEnum(PHASE_TYPE_MAP, parsed.phase_type);
			const status = parseStatus(parsed.status);
			if (
				!match_id ||
				match_id !== route.matchId ||
				!competition_id ||
				!phase_id ||
				!phase_type ||
				!status
			) {
				return null;
			}
			const pool_id = optStr(parsed.pool_id);
			const piste = optStr(parsed.piste);
			const referee_id = optStr(parsed.referee_id);
			const scheduled = optStr(parsed.scheduled);
			const athlete_left_id = optStr(parsed.athlete_left_id);
			const athlete_right_id = optStr(parsed.athlete_right_id);
			const round = posInt(parsed.round);
			const score_left = optNnInt(parsed.score_left);
			const score_right = optNnInt(parsed.score_right);
			const winner_id = optStr(parsed.winner_id);
			return {
				kind: 'match',
				route,
				payload: {
					...common,
					match_id,
					competition_id,
					phase_id,
					phase_type,
					status,
					...(pool_id !== undefined ? { pool_id } : {}),
					...(piste !== undefined ? { piste } : {}),
					...(referee_id !== undefined ? { referee_id } : {}),
					...(scheduled !== undefined ? { scheduled } : {}),
					...(athlete_left_id !== undefined ? { athlete_left_id } : {}),
					...(athlete_right_id !== undefined ? { athlete_right_id } : {}),
					...(round !== undefined ? { round } : {}),
					...(score_left !== undefined ? { score_left } : {}),
					...(score_right !== undefined ? { score_right } : {}),
					...(winner_id !== undefined ? { winner_id } : {})
				}
			};
		}
	}
}

/** Declarative snapshot of one phase for incremental Level 3 publishing. */
export type Level3PhaseSnapshot = {
	meta: PhaseMetaData;
	pools?: {
		composition: PoolCompositionData;
		results?: PoolResultsData;
	}[];
	tableau?: PhaseTableauData;
	ranking?: PhaseRankingData;
};

export type Level3CompetitionSnapshot = {
	meta: CompetitionMetaData;
	roster: CompetitionAthletesData;
	phases: Level3PhaseSnapshot[];
};

export type Level3TournamentSnapshot = {
	meta: TournamentMetaData;
	pistes: string[];
	officials: Level3Official[];
	referees: Level3Referee[];
	competitions: Level3CompetitionSnapshot[];
	matches: Level3MatchData[];
};

/**
 * §19 cross-layer consistency checker: verifies parent-child IDs, competition roster type,
 * declared pistes/referees/phases/pools, athlete references across pools/rankings/tableaux/matches,
 * and optional active Level 2 piste bindings.
 */
export function verifyLevel3Consistency(
	snapshot: Level3TournamentSnapshot,
	level2Bindings?: { piste: string; competitionId: string; leftId: string; rightId: string }[]
): string[] {
	const problems: string[] = [];
	const tid = snapshot.meta.tournament_id;
	const pisteSet = new Set(snapshot.pistes);
	const refereeSet = new Set(snapshot.referees.map((r) => r.id));
	const compSet = new Set<string>();
	const participantIds = new Map<string, Set<string>>();
	const phaseIdsByComp = new Map<string, Set<string>>();
	const poolIdsByPhase = new Map<string, Set<string>>();
	const matchIdSet = new Set(snapshot.matches.map((m) => m.match_id));

	for (const comp of snapshot.competitions) {
		const cid = comp.meta.competition_id;
		if (compSet.has(cid)) {
			problems.push(`Duplicate competition_id ${cid} in tournament ${tid}`);
		}
		compSet.add(cid);
		if (comp.meta.tournament_id !== tid) {
			problems.push(`Competition ${cid} tournament_id ${comp.meta.tournament_id} != ${tid}`);
		}
		if (comp.meta.type === 'I' && !comp.roster.athletes) {
			problems.push(`Individual competition ${cid} must provide athletes roster`);
		}
		if (comp.meta.type === 'T' && !comp.roster.teams) {
			problems.push(`Team competition ${cid} must provide teams roster`);
		}

		const ids = new Set<string>();
		if (comp.roster.athletes) {
			for (const a of comp.roster.athletes) ids.add(a.id);
		} else if (comp.roster.teams) {
			for (const t of comp.roster.teams) {
				ids.add(t.id);
				for (const m of t.members) ids.add(m.id);
			}
		}
		participantIds.set(cid, ids);

		const phases = new Set<string>();
		phaseIdsByComp.set(cid, phases);
		for (const phase of comp.phases) {
			const pid = phase.meta.phase_id;
			phases.add(pid);
			if (phase.meta.competition_id !== cid) {
				problems.push(`Phase ${pid} competition_id ${phase.meta.competition_id} != ${cid}`);
			}
			const poolSet = new Set<string>();
			poolIdsByPhase.set(`${cid}/${pid}`, poolSet);
			if (phase.pools) {
				for (const pool of phase.pools) {
					const poolId = pool.composition.pool_id;
					poolSet.add(poolId);
					if (pool.composition.competition_id !== cid || pool.composition.phase_id !== pid) {
						problems.push(`Pool ${poolId} composition parent IDs do not match ${cid}/${pid}`);
					}
					if (
						pool.composition.piste &&
						pisteSet.size > 0 &&
						!pisteSet.has(pool.composition.piste)
					) {
						problems.push(`Pool ${poolId} references undeclared piste ${pool.composition.piste}`);
					}
					for (const aid of pool.composition.athletes) {
						if (!ids.has(aid)) {
							problems.push(`Pool ${poolId} composition athlete ${aid} missing from ${cid} roster`);
						}
					}
					if (pool.results) {
						if (
							pool.results.pool_id !== poolId ||
							pool.results.phase_id !== pid ||
							pool.results.competition_id !== cid
						) {
							problems.push(
								`Pool ${poolId} results parent IDs do not match ${cid}/${pid}/${poolId}`
							);
						}
						for (const row of pool.results.results) {
							if (!ids.has(row.athlete_id)) {
								problems.push(
									`Pool ${poolId} result athlete ${row.athlete_id} missing from ${cid} roster`
								);
							}
						}
					}
				}
			}
			if (phase.ranking) {
				if (phase.ranking.competition_id !== cid || phase.ranking.phase_id !== pid) {
					problems.push(`Phase ${pid} ranking parent IDs do not match ${cid}/${pid}`);
				}
				for (const row of phase.ranking.ranking) {
					if (!ids.has(row.athlete_id)) {
						problems.push(
							`Phase ${pid} ranking athlete ${row.athlete_id} missing from ${cid} roster`
						);
					}
				}
			}
			if (phase.tableau) {
				if (phase.tableau.competition_id !== cid || phase.tableau.phase_id !== pid) {
					problems.push(`Phase ${pid} tableau parent IDs do not match ${cid}/${pid}`);
				}
				for (const tm of phase.tableau.matches) {
					if (tm.athlete_left_id && tm.athlete_right_id && !matchIdSet.has(tm.match_id)) {
						problems.push(`Tableau ${pid} references match ${tm.match_id} missing from matches`);
					}
					if (tm.athlete_left_id && !ids.has(tm.athlete_left_id)) {
						problems.push(
							`Tableau ${pid} match ${tm.match_id} left athlete ${tm.athlete_left_id} missing from ${cid} roster`
						);
					}
					if (tm.athlete_right_id && !ids.has(tm.athlete_right_id)) {
						problems.push(
							`Tableau ${pid} match ${tm.match_id} right athlete ${tm.athlete_right_id} missing from ${cid} roster`
						);
					}
				}
			}
		}
	}

	const seenMatches = new Set<string>();
	for (const match of snapshot.matches) {
		if (seenMatches.has(match.match_id)) {
			problems.push(`Duplicate match_id ${match.match_id} in tournament ${tid}`);
		}
		seenMatches.add(match.match_id);
		if (!compSet.has(match.competition_id)) {
			problems.push(
				`Match ${match.match_id} references unknown competition ${match.competition_id}`
			);
		} else {
			const phases = phaseIdsByComp.get(match.competition_id);
			if (phases && !phases.has(match.phase_id)) {
				problems.push(
					`Match ${match.match_id} references unknown phase ${match.phase_id} in ${match.competition_id}`
				);
			}
			if (match.pool_id) {
				const pools = poolIdsByPhase.get(`${match.competition_id}/${match.phase_id}`);
				if (pools && !pools.has(match.pool_id)) {
					problems.push(
						`Match ${match.match_id} references unknown pool ${match.pool_id} in ${match.competition_id}/${match.phase_id}`
					);
				}
			}
		}
		if (match.piste && pisteSet.size > 0 && !pisteSet.has(match.piste)) {
			problems.push(`Match ${match.match_id} references undeclared piste ${match.piste}`);
		}
		if (match.referee_id && refereeSet.size > 0 && !refereeSet.has(match.referee_id)) {
			problems.push(`Match ${match.match_id} references unknown referee ${match.referee_id}`);
		}
		if (
			match.winner_id &&
			match.winner_id !== match.athlete_left_id &&
			match.winner_id !== match.athlete_right_id
		) {
			problems.push(
				`Match ${match.match_id} winner ${match.winner_id} is neither left nor right athlete`
			);
		}
		const roster = participantIds.get(match.competition_id);
		if (roster) {
			if (match.athlete_left_id && !roster.has(match.athlete_left_id)) {
				problems.push(
					`Match ${match.match_id} left athlete ${match.athlete_left_id} missing from ${match.competition_id} roster`
				);
			}
			if (match.athlete_right_id && !roster.has(match.athlete_right_id)) {
				problems.push(
					`Match ${match.match_id} right athlete ${match.athlete_right_id} missing from ${match.competition_id} roster`
				);
			}
		}
	}
	if (level2Bindings) {
		for (const binding of level2Bindings) {
			if (pisteSet.size > 0 && !pisteSet.has(binding.piste)) {
				problems.push(`Level 2 piste ${binding.piste} missing from Level 3 tournament/pistes`);
			}
			if (!compSet.has(binding.competitionId)) {
				problems.push(
					`Level 2 piste ${binding.piste} competition ${binding.competitionId} missing from Level 3`
				);
			}
			const roster = participantIds.get(binding.competitionId);
			if (roster) {
				if (binding.leftId && !roster.has(binding.leftId)) {
					problems.push(
						`Level 2 piste ${binding.piste} left fencer ${binding.leftId} missing from Level 3 roster`
					);
				}
				if (binding.rightId && !roster.has(binding.rightId)) {
					problems.push(
						`Level 2 piste ${binding.piste} right fencer ${binding.rightId} missing from Level 3 roster`
					);
				}
			}
		}
	}
	return problems;
}

/** Deterministic key-sorted JSON serializer for order-independent diffing. */
function canonicalJson(value: unknown, stripTopHeader = false): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) {
		return `[${value.map((item) => (item === undefined ? 'null' : canonicalJson(item))).join(',')}]`;
	}
	const keys = Object.keys(value).toSorted();
	const parts: string[] = [];
	for (const key of keys) {
		if (
			stripTopHeader &&
			(key === 'protocol' || key === 'version' || key === 'seq' || key === 'ts')
		) {
			continue;
		}
		const val = Object.getOwnPropertyDescriptor(value, key)?.value;
		if (val === undefined) continue;
		parts.push(`${JSON.stringify(key)}:${canonicalJson(val)}`);
	}
	return `{${parts.join(',')}}`;
}

/**
 * Stateful incremental Level 3 publisher.
 * Tracks canonical key-sorted content hashes per topic (ignoring `protocol`/`version`/`seq`/`ts`),
 * emits only changed retained QoS-1 messages with a global uint32 monotonic `seq`, and clears
 * removed topics via empty retained payloads. Call `reset()` on broker reconnect or transport
 * send failure so the next `publish()` re-emits the full retained snapshot.
 */
export class Level3Publisher {
	private seq: number;
	private readonly published = new Map<string, string>();

	constructor(initialSeq = 0) {
		if (!Number.isInteger(initialSeq) || initialSeq < 0 || initialSeq > 0xffff_ffff) {
			throw new RangeError(`initialSeq must be a uint32 integer (got ${initialSeq})`);
		}
		this.seq = initialSeq;
	}

	/** Current global sequence number. */
	currentSeq(): number {
		return this.seq;
	}

	/** Number of retained Level 3 topics currently active in the last published snapshot. */
	topicCount(): number {
		return this.published.size;
	}

	private nextSeq(): number {
		this.seq = (this.seq + 1) >>> 0 || 1;
		return this.seq;
	}

	/** Compute the diff against the last published snapshot and emit only changed/removed topics. */
	publish(snapshot: Level3TournamentSnapshot, ts?: number): Opp2Publish[] {
		const tid = snapshot.meta.tournament_id;
		const desired = new Map<string, Record<string, unknown>>();

		desired.set(level3Topics.tournamentMeta(tid), snapshot.meta);
		desired.set(level3Topics.tournamentPistes(tid), { pistes: snapshot.pistes });
		desired.set(level3Topics.tournamentOfficials(tid), {
			officials: snapshot.officials,
			referees: snapshot.referees
		});

		for (const comp of snapshot.competitions) {
			const cid = comp.meta.competition_id;
			desired.set(level3Topics.competitionMeta(tid, cid), comp.meta);
			desired.set(
				level3Topics.competitionAthletes(tid, cid),
				serializeCompetitionAthletes(comp.roster)
			);
			for (const phase of comp.phases) {
				const pid = phase.meta.phase_id;
				desired.set(level3Topics.phaseMeta(tid, cid, pid), phase.meta);
				if (phase.pools) {
					for (const pool of phase.pools) {
						const poolId = pool.composition.pool_id;
						desired.set(level3Topics.poolComposition(tid, cid, pid, poolId), pool.composition);
						if (pool.results) {
							desired.set(level3Topics.poolResults(tid, cid, pid, poolId), pool.results);
						}
					}
				}
				if (phase.tableau) {
					desired.set(level3Topics.phaseTableau(tid, cid, pid), phase.tableau);
				}
				if (phase.ranking) {
					desired.set(level3Topics.phaseRanking(tid, cid, pid), phase.ranking);
				}
			}
		}

		for (const match of snapshot.matches) {
			desired.set(level3Topics.match(tid, match.match_id), match);
		}

		const out: Opp2Publish[] = [];

		// 1. Emit new or modified retained topics.
		for (const [topic, data] of desired) {
			const fingerprint = canonicalJson(data, true);
			if (this.published.get(topic) === fingerprint) continue;
			const seq = this.nextSeq();
			this.published.set(topic, fingerprint);
			out.push(publishFrame(topic, data, seq, ts));
		}

		// 2. Clear removed topics via empty retained payloads.
		for (const topic of this.published.keys()) {
			if (!desired.has(topic)) {
				this.published.delete(topic);
				out.push(clearRetainedTopic(topic));
			}
		}

		return out;
	}

	/** Emit empty retained payloads for every topic previously published by this instance. */
	clearAll(): Opp2Publish[] {
		const out: Opp2Publish[] = [];
		for (const topic of this.published.keys()) {
			out.push(clearRetainedTopic(topic));
		}
		this.published.clear();
		return out;
	}

	/** Reset internal cache without emitting clears (e.g. after reconnecting to a fresh broker). */
	reset(): void {
		this.published.clear();
	}
}

/** Consumer-side view of one phase reconstructed from retained Level 3 messages. */
export type Level3PhaseView = {
	meta?: PhaseMetaPayload;
	pools: Map<string, { composition?: PoolCompositionPayload; results?: PoolResultsPayload }>;
	tableau?: PhaseTableauPayload;
	ranking?: PhaseRankingPayload;
};

export type Level3CompetitionView = {
	meta?: CompetitionMetaPayload;
	roster?: CompetitionAthletesPayload;
	phases: Map<string, Level3PhaseView>;
};

export type Level3TournamentView = {
	tournamentId: string;
	cloud?: CloudBridgePrefix;
	identity?: Level2TournamentIdentity;
	meta?: TournamentMetaPayload;
	pistes: string[];
	officials: Level3Official[];
	referees: Level3Referee[];
	competitions: Map<string, Level3CompetitionView>;
	matches: Map<string, Level3MatchPayload>;
};

function synthesizeMetaFromIdentity(identity: Level2TournamentIdentity): TournamentMetaPayload {
	const t = identity.tournament;
	const yearMatch = /^(\d{4})/.exec(t.start_date.trim());
	const parsedYear = yearMatch ? Number(yearMatch[1]) : Number.NaN;
	const year =
		Number.isInteger(parsedYear) && parsedYear >= 1900 ? parsedYear : new Date().getUTCFullYear();
	return {
		protocol: identity.protocol,
		version: identity.version,
		seq: identity.seq ?? 0,
		tournament_id: t.id,
		name: t.name,
		...(t.city ? { city: t.city } : {}),
		...(t.country ? { nation: t.country } : {}),
		...(t.start_date ? { start_date: t.start_date } : {}),
		...(t.end_date ? { end_date: t.end_date } : {}),
		year
	};
}

function synthesizeCompMetaFromIdentity(
	identity: Level2TournamentIdentity,
	comp: Level2IdentityCompetition
): CompetitionMetaPayload {
	return {
		protocol: identity.protocol,
		version: identity.version,
		seq: identity.seq ?? 0,
		competition_id: comp.id,
		tournament_id: identity.tournament.id,
		weapon: comp.weapon,
		type: comp.type,
		title: comp.name,
		status: 'P',
		...(comp.category !== undefined ? { category: comp.category } : {}),
		...(comp.gender !== undefined ? { sex: comp.gender } : {})
	};
}

function isPhaseEmpty(phase: Level3PhaseView): boolean {
	return (
		phase.meta === undefined &&
		phase.tableau === undefined &&
		phase.ranking === undefined &&
		phase.pools.size === 0
	);
}

function isCompetitionEmpty(comp: Level3CompetitionView): boolean {
	return comp.meta === undefined && comp.roster === undefined && comp.phases.size === 0;
}

function isTournamentEmpty(t: Level3TournamentView): boolean {
	return (
		t.identity === undefined &&
		t.meta === undefined &&
		t.pistes.length === 0 &&
		t.officials.length === 0 &&
		t.referees.length === 0 &&
		t.competitions.size === 0 &&
		t.matches.size === 0
	);
}

/**
 * Reconstructs structured tournament state from an arbitrary stream of retained/live Level 3
 * and §31.5 identity MQTT messages (both local and cloud-prefixed), enforcing per-tournament
 * `seq` ordering with CMS-reboot detection and pruning cleared entries.
 */
const MAX_STORE_TOURNAMENTS = 64;
const MAX_STORE_TOPIC_SEQ = 32_768;

export class Level3Store {
	readonly tournaments = new Map<string, Level3TournamentView>();
	/** Per-tournament topic sequence watermarks (`tournamentKey -> (topic -> { seq, ts })`). */
	private readonly topicSeq = new Map<string, Map<string, { seq: number; ts?: number }>>();
	/** Independent per-tournament `identity` sequence watermarks so identity updates never clear Level 3 watermarks. */
	private readonly identitySeq = new Map<string, { seq: number; ts?: number }>();
	private topicSeqCount = 0;
	/** Tournament keys with authoritative Level 3 `tournament/meta` (§31.5 precedence). */
	private readonly l3MetaKeys = new Set<string>();
	/** Competition keys (`${tournamentKey}\0${competitionId}`) with authoritative Level 3 `competition/meta`. */
	private readonly l3CompMetaKeys = new Set<string>();

	/** Clear all stored tournaments and per-topic sequence watermarks (e.g. on reconnect). */
	reset(): void {
		this.tournaments.clear();
		this.topicSeq.clear();
		this.identitySeq.clear();
		this.topicSeqCount = 0;
		this.l3MetaKeys.clear();
		this.l3CompMetaKeys.clear();
	}

	/** Drop one tournament's cached state and sequence entries (e.g. before re-subscribing). */
	deleteTournament(key: string): void {
		const view = this.tournaments.get(key);
		if (!view) return;
		this.tournaments.delete(key);
		this.identitySeq.delete(key);
		this.l3MetaKeys.delete(key);
		for (const compKey of this.l3CompMetaKeys) {
			if (compKey.startsWith(`${key}\0`)) this.l3CompMetaKeys.delete(compKey);
		}
		const tourneySeq = this.topicSeq.get(key);
		if (tourneySeq) {
			this.topicSeqCount -= tourneySeq.size;
			this.topicSeq.delete(key);
		}
	}

	/** Drop one tournament's detail cache and detail sequence watermarks, keeping discovery meta/identity. */
	clearTournamentDetails(key: string): void {
		const view = this.tournaments.get(key);
		if (!view) return;
		view.competitions.clear();
		view.matches.clear();
		view.pistes = [];
		view.officials = [];
		view.referees = [];
		for (const compKey of this.l3CompMetaKeys) {
			if (compKey.startsWith(`${key}\0`)) this.l3CompMetaKeys.delete(compKey);
		}
		const prefix = view.cloud
			? `openpiste/${view.cloud.country}/${view.cloud.startDate.replaceAll('-', '/')}/${view.tournamentId}/`
			: `openpiste/${view.tournamentId}/`;
		const metaTopic = `${prefix}meta`;
		const tourneySeq = this.topicSeq.get(key);
		if (tourneySeq) {
			for (const topic of tourneySeq.keys()) {
				if (topic !== metaTopic) {
					tourneySeq.delete(topic);
					this.topicSeqCount -= 1;
				}
			}
			if (tourneySeq.size === 0) this.topicSeq.delete(key);
		}
	}

	private keyFor(tournamentId: string, cloud?: CloudBridgePrefix): string {
		return cloud ? `${cloud.country}/${cloud.startDate}/${tournamentId}` : tournamentId;
	}

	private ensureTournament(
		tournamentId: string,
		cloud?: CloudBridgePrefix
	): Level3TournamentView | null {
		const key = this.keyFor(tournamentId, cloud);
		let view = this.tournaments.get(key);
		if (!view) {
			if (this.tournaments.size >= MAX_STORE_TOURNAMENTS) return null;
			view = {
				tournamentId,
				...(cloud ? { cloud } : {}),
				pistes: [],
				officials: [],
				referees: [],
				competitions: new Map(),
				matches: new Map()
			};
			this.tournaments.set(key, view);
		}
		return view;
	}

	private ensureCompetition(
		tournament: Level3TournamentView,
		competitionId: string
	): Level3CompetitionView {
		let comp = tournament.competitions.get(competitionId);
		if (!comp) {
			comp = { phases: new Map() };
			tournament.competitions.set(competitionId, comp);
		}
		return comp;
	}

	private ensurePhase(comp: Level3CompetitionView, phaseId: string): Level3PhaseView {
		let phase = comp.phases.get(phaseId);
		if (!phase) {
			phase = { pools: new Map() };
			comp.phases.set(phaseId, phase);
		}
		return phase;
	}

	private deleteTopicSeq(tournamentKey: string, topic: string): void {
		const tourneySeq = this.topicSeq.get(tournamentKey);
		if (tourneySeq?.delete(topic)) {
			this.topicSeqCount -= 1;
			if (tourneySeq.size === 0) this.topicSeq.delete(tournamentKey);
		}
	}

	private acceptIdentitySeq(tournamentKey: string, seq: number, ts?: number): boolean {
		const prev = this.identitySeq.get(tournamentKey);
		if (prev) {
			// A pre-restart identity may carry a higher sequence than the latest announcement.
			if (ts !== undefined && prev.ts !== undefined && ts < prev.ts) return false;
			const strictlyNewerTs = ts !== undefined && prev.ts !== undefined && ts > prev.ts;
			if (seq === prev.seq) {
				if (!strictlyNewerTs) return false;
			} else if (seq < prev.seq) {
				const uint32Wrap = prev.seq - seq > 0x7fff_ffff;
				if (!uint32Wrap) {
					const rebootReset = strictlyNewerTs || seq <= 5;
					if (!rebootReset) return false;
				}
			}
		}
		this.identitySeq.set(tournamentKey, { seq, ...(ts !== undefined ? { ts } : {}) });
		return true;
	}

	private acceptSeq(
		tournamentKey: string,
		topic: string,
		routeKind: ParsedLevel3Topic['kind'],
		seq: number,
		ts?: number
	): boolean {
		let tourneySeq = this.topicSeq.get(tournamentKey);
		const prev = tourneySeq?.get(topic);
		if (prev) {
			// A delayed frame from before a reboot or wrap can have a higher sequence.
			if (ts !== undefined && prev.ts !== undefined && ts < prev.ts) return false;
			const strictlyNewerTs = ts !== undefined && prev.ts !== undefined && ts > prev.ts;
			if (seq === prev.seq) {
				if (!strictlyNewerTs) return false;
				// Equal seq with strictly newer timestamp updates only this topic's watermark.
			} else if (seq < prev.seq) {
				const uint32Wrap = prev.seq - seq > 0x7fff_ffff;
				if (!uint32Wrap) {
					const metaTsLessReboot =
						routeKind === 'tournament_meta' &&
						(ts === undefined || prev.ts === undefined) &&
						seq <= 5;
					const rebootReset = strictlyNewerTs || metaTsLessReboot;
					if (!rebootReset) return false;
					// A metadata reboot restarts the sequence for all topics, including
					// those without timestamps. Keep timestamp barriers against old retries.
					if (routeKind === 'tournament_meta' && tourneySeq) {
						for (const watermark of tourneySeq.values()) watermark.seq = -1;
					}
				}
			}
		} else if (this.topicSeqCount >= MAX_STORE_TOPIC_SEQ) {
			for (const [k, m] of this.topicSeq) {
				const oldest = m.keys().next().value;
				if (typeof oldest === 'string') {
					m.delete(oldest);
					this.topicSeqCount -= 1;
					if (m.size === 0) this.topicSeq.delete(k);
					break;
				}
			}
		}
		if (!tourneySeq) {
			tourneySeq = new Map();
			this.topicSeq.set(tournamentKey, tourneySeq);
		}
		const existed = tourneySeq.has(topic);
		tourneySeq.set(topic, { seq, ...(ts !== undefined ? { ts } : {}) });
		if (!existed) this.topicSeqCount += 1;
		return true;
	}

	private pruneEmpty(key: string, competitionId?: string, phaseId?: string, poolId?: string): void {
		const tournament = this.tournaments.get(key);
		if (!tournament) return;
		if (competitionId) {
			const comp = tournament.competitions.get(competitionId);
			if (comp) {
				if (phaseId) {
					const phase = comp.phases.get(phaseId);
					if (phase) {
						if (poolId) {
							const pool = phase.pools.get(poolId);
							if (pool && pool.composition === undefined && pool.results === undefined) {
								phase.pools.delete(poolId);
							}
						}
						if (isPhaseEmpty(phase)) comp.phases.delete(phaseId);
					}
				}
				if (isCompetitionEmpty(comp)) tournament.competitions.delete(competitionId);
			}
		}
		if (isTournamentEmpty(tournament)) {
			this.tournaments.delete(key);
			this.l3MetaKeys.delete(key);
		}
	}

	/** Ingest a single MQTT `(topic, payload)` pair; returns true if the store was updated. */
	ingest(topic: string, rawPayload: string | Uint8Array): boolean {
		const msg = parseLevel3Message(topic, rawPayload);
		if (!msg) return false;
		const key = this.keyFor(msg.route.tournamentId, msg.route.cloud);

		if (msg.kind === 'cleared') {
			if (msg.route.kind === 'identity') {
				this.identitySeq.delete(key);
			} else {
				this.deleteTopicSeq(key, topic);
			}
			const existing = this.tournaments.get(key);
			if (!existing) return false;
			let changed = false;
			switch (msg.route.kind) {
				case 'identity':
					if (existing.identity !== undefined) {
						existing.identity = undefined;
						changed = true;
						if (!this.l3MetaKeys.has(key)) {
							existing.meta = undefined;
						}
						for (const [cid, comp] of existing.competitions.entries()) {
							if (!this.l3CompMetaKeys.has(`${key}\0${cid}`) && comp.meta !== undefined) {
								comp.meta = undefined;
								this.pruneEmpty(key, cid);
							}
						}
					}
					this.pruneEmpty(key);
					return changed;
				case 'tournament_meta':
					this.l3MetaKeys.delete(key);
					if (existing.meta !== undefined) {
						existing.meta = existing.identity
							? synthesizeMetaFromIdentity(existing.identity)
							: undefined;
						changed = true;
					}
					this.pruneEmpty(key);
					return changed;
				case 'tournament_pistes':
					if (existing.pistes.length > 0) {
						existing.pistes = [];
						changed = true;
					}
					this.pruneEmpty(key);
					return changed;
				case 'tournament_officials':
					if (existing.officials.length > 0 || existing.referees.length > 0) {
						existing.officials = [];
						existing.referees = [];
						changed = true;
					}
					this.pruneEmpty(key);
					return changed;
				case 'competition_meta': {
					const { competitionId } = msg.route;
					this.l3CompMetaKeys.delete(`${key}\0${competitionId}`);
					const comp = existing.competitions.get(competitionId);
					if (comp && comp.meta !== undefined) {
						const fallbackComp = existing.identity?.competitions.find(
							(c) => c.id === competitionId
						);
						comp.meta =
							existing.identity && fallbackComp
								? synthesizeCompMetaFromIdentity(existing.identity, fallbackComp)
								: undefined;
						changed = true;
					}
					this.pruneEmpty(key, competitionId);
					return changed;
				}
				case 'competition_athletes': {
					const comp = existing.competitions.get(msg.route.competitionId);
					if (comp && comp.roster !== undefined) {
						comp.roster = undefined;
						changed = true;
					}
					this.pruneEmpty(key, msg.route.competitionId);
					return changed;
				}
				case 'phase_meta': {
					const phase = existing.competitions
						.get(msg.route.competitionId)
						?.phases.get(msg.route.phaseId);
					if (phase && phase.meta !== undefined) {
						phase.meta = undefined;
						changed = true;
					}
					this.pruneEmpty(key, msg.route.competitionId, msg.route.phaseId);
					return changed;
				}
				case 'pool_composition': {
					const pool = existing.competitions
						.get(msg.route.competitionId)
						?.phases.get(msg.route.phaseId)
						?.pools.get(msg.route.poolId);
					if (pool && pool.composition !== undefined) {
						pool.composition = undefined;
						changed = true;
					}
					this.pruneEmpty(key, msg.route.competitionId, msg.route.phaseId, msg.route.poolId);
					return changed;
				}
				case 'pool_results': {
					const pool = existing.competitions
						.get(msg.route.competitionId)
						?.phases.get(msg.route.phaseId)
						?.pools.get(msg.route.poolId);
					if (pool && pool.results !== undefined) {
						pool.results = undefined;
						changed = true;
					}
					this.pruneEmpty(key, msg.route.competitionId, msg.route.phaseId, msg.route.poolId);
					return changed;
				}
				case 'phase_ranking': {
					const phase = existing.competitions
						.get(msg.route.competitionId)
						?.phases.get(msg.route.phaseId);
					if (phase && phase.ranking !== undefined) {
						phase.ranking = undefined;
						changed = true;
					}
					this.pruneEmpty(key, msg.route.competitionId, msg.route.phaseId);
					return changed;
				}
				case 'phase_tableau': {
					const phase = existing.competitions
						.get(msg.route.competitionId)
						?.phases.get(msg.route.phaseId);
					if (phase && phase.tableau !== undefined) {
						phase.tableau = undefined;
						changed = true;
					}
					this.pruneEmpty(key, msg.route.competitionId, msg.route.phaseId);
					return changed;
				}
				case 'match': {
					changed = existing.matches.delete(msg.route.matchId);
					this.pruneEmpty(key);
					return changed;
				}
			}
		}

		if (!this.tournaments.has(key) && this.tournaments.size >= MAX_STORE_TOURNAMENTS) {
			return false;
		}
		if (msg.kind === 'identity') {
			if (msg.payload.seq !== undefined) {
				const parsedTs = msg.payload.ts !== undefined ? Date.parse(msg.payload.ts) : undefined;
				const validTs = parsedTs !== undefined && Number.isFinite(parsedTs) ? parsedTs : undefined;
				if (!this.acceptIdentitySeq(key, msg.payload.seq, validTs)) return false;
			}
		} else {
			if (!this.acceptSeq(key, topic, msg.route.kind, msg.payload.seq, msg.payload.ts))
				return false;
		}

		const tournament = this.ensureTournament(msg.route.tournamentId, msg.route.cloud);
		if (!tournament) return false;
		switch (msg.kind) {
			case 'identity': {
				tournament.identity = msg.payload;
				// §31.5: Level 3 tournament/meta and competition/meta are authoritative when present.
				if (!this.l3MetaKeys.has(key)) {
					tournament.meta = synthesizeMetaFromIdentity(msg.payload);
				}
				const identityCompIds = new Set<string>();
				for (const compInfo of msg.payload.competitions) {
					identityCompIds.add(compInfo.id);
					if (!this.l3CompMetaKeys.has(`${key}\0${compInfo.id}`)) {
						this.ensureCompetition(tournament, compInfo.id).meta = synthesizeCompMetaFromIdentity(
							msg.payload,
							compInfo
						);
					}
				}
				// Prune previously synthesized competitions removed from an updated identity message.
				for (const [cid, comp] of tournament.competitions.entries()) {
					if (
						!identityCompIds.has(cid) &&
						!this.l3CompMetaKeys.has(`${key}\0${cid}`) &&
						comp.meta !== undefined
					) {
						comp.meta = undefined;
						this.pruneEmpty(key, cid);
					}
				}
				return true;
			}
			case 'tournament_meta':
				tournament.meta = msg.payload;
				this.l3MetaKeys.add(key);
				return true;
			case 'tournament_pistes':
				tournament.pistes = msg.payload.pistes;
				return true;
			case 'tournament_officials':
				tournament.officials = msg.payload.officials;
				tournament.referees = msg.payload.referees;
				return true;
			case 'competition_meta':
				this.ensureCompetition(tournament, msg.route.competitionId).meta = msg.payload;
				this.l3CompMetaKeys.add(`${key}\0${msg.route.competitionId}`);
				return true;
			case 'competition_athletes':
				this.ensureCompetition(tournament, msg.route.competitionId).roster = msg.payload;
				return true;
			case 'phase_meta': {
				const comp = this.ensureCompetition(tournament, msg.route.competitionId);
				this.ensurePhase(comp, msg.route.phaseId).meta = msg.payload;
				return true;
			}
			case 'pool_composition': {
				const comp = this.ensureCompetition(tournament, msg.route.competitionId);
				const phase = this.ensurePhase(comp, msg.route.phaseId);
				const pool = phase.pools.get(msg.route.poolId) ?? {};
				pool.composition = msg.payload;
				phase.pools.set(msg.route.poolId, pool);
				return true;
			}
			case 'pool_results': {
				const comp = this.ensureCompetition(tournament, msg.route.competitionId);
				const phase = this.ensurePhase(comp, msg.route.phaseId);
				const pool = phase.pools.get(msg.route.poolId) ?? {};
				pool.results = msg.payload;
				phase.pools.set(msg.route.poolId, pool);
				return true;
			}
			case 'phase_ranking': {
				const comp = this.ensureCompetition(tournament, msg.route.competitionId);
				this.ensurePhase(comp, msg.route.phaseId).ranking = msg.payload;
				return true;
			}
			case 'phase_tableau': {
				const comp = this.ensureCompetition(tournament, msg.route.competitionId);
				this.ensurePhase(comp, msg.route.phaseId).tableau = msg.payload;
				return true;
			}
			case 'match':
				tournament.matches.set(msg.route.matchId, msg.payload);
				return true;
		}
	}

	/**
	 * §19 piste join helper: returns all currently running matches (`status === 'R'`) mapped by
	 * their assigned Level 2 `piste` ID so a display can subscribe to `openpiste/{piste}/apparatus/score`.
	 * When multiple running matches claim the same piste, the highest `(ts, seq)` wins deterministically.
	 */
	runningMatchesByPiste(tournamentKey: string): Map<string, Level3MatchPayload> {
		const out = new Map<string, Level3MatchPayload>();
		const tournament = this.tournaments.get(tournamentKey);
		if (!tournament) return out;
		for (const match of tournament.matches.values()) {
			if (match.status !== 'R' || !match.piste) continue;
			const existing = out.get(match.piste);
			if (!existing) {
				out.set(match.piste, match);
				continue;
			}
			const existingTs = existing.ts ?? 0;
			const matchTs = match.ts ?? 0;
			if (matchTs > existingTs || (matchTs === existingTs && match.seq > existing.seq)) {
				out.set(match.piste, match);
			}
		}
		return out;
	}
}
