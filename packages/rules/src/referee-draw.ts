// FIE neutral-nationality referee draw for pools and DE tables (T256, T128, T64 -> Final),
// competition-wide referee usage report, and FIE XML <Arbitres> parser (XML v20180201).
import {
	clubKey,
	nationKey,
	printed,
	stages,
	tableauBouts,
	type DrawnPools,
	type DrawnTableau,
	type Where
} from './competition.ts';
import {
	isTeamCompetition,
	type CompetitionFormat,
	type CompetitionParticipants
} from './events.ts';
import { get, keyOf, put, type Kept, type State } from './kept.ts';
import { crewRounds, principalFields } from './pods.ts';
import type { ConflictNotice, DrawnBout, WhereWrite, WorkingReferee } from './pods.ts';
import { defaultBoutMinutes, defaultPoolWaveMinutes, slotMinutes, parseClock } from './schedule.ts';
import { refereeIndex, refereeName } from './referee-identity.ts';
import { at } from './sure.ts';

function scheduledMinute(where: Where, defaultDate?: string) {
	const clock = parseClock(where.time ?? '');
	if (clock === null) return null;
	const date = Date.parse(where.date || defaultDate || '');
	return Number.isFinite(date) ? date / 60000 + clock : clock;
}
export type WeaponCode = 'F' | 'E' | 'S';
const WEAPON_CODE: Record<string, WeaponCode> = {
	foil: 'F',
	epee: 'E',
	épée: 'E',
	epée: 'E',
	sabre: 'S',
	saber: 'S',
	florett: 'F',
	degen: 'E',
	säbel: 'S',
	saebel: 'S',
	F: 'F',
	E: 'E',
	D: 'E',
	S: 'S'
};

export type FieReferee = WorkingReferee & {
	/** FIE / IOC 3-letter country code (e.g. "FRA", "ITA", "GBR"). */
	nation?: string;
	/** FIE or national referee licence number. */
	licence?: string;
	/** Referee qualification category: FIE "A", "B", "P", or national "N" / "C". */
	category?: string;
	/** Qualified weapons (e.g. ['F', 'E'] or ['foil', 'epee']). Empty/omitted means any weapon. */
	weapons?: string[];
};

export type ParsedXmlReferee = {
	given: string;
	family: string;
	nation: string;
	club: string;
	licence: string;
	category: string;
};

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'"
};

function attributesOf(attributes: string): Record<string, string> {
	const set: Record<string, string> = {};
	for (const [, name, double, single] of attributes.matchAll(
		/(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
	)) {
		const raw = double ?? single;
		if (!name || raw === undefined) continue;
		set[name] = raw
			.replaceAll(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) =>
				String.fromCodePoint(parseInt(code, hex ? 16 : 10))
			)
			.replaceAll(/&(\w+);/g, (whole, entity) => ENTITIES[entity] ?? whole)
			.replaceAll('\u00a0', ' ')
			.trim();
	}
	return set;
}

/**
 * Parses official FIE referee delegations from `<Arbitres><Arbitre .../></Arbitres>` in FIE XML.
 */
export function parseReferees(xml: string): ParsedXmlReferee[] {
	const list = /<Arbitres[\s>][\s\S]*?<\/Arbitres>/.exec(xml)?.[0] ?? '';
	return [...list.matchAll(/<Arbitre\s((?:[^>"']|"[^"]*"|'[^']*')*)>/g)].flatMap(
		([, attributes]) => {
			const set = attributesOf(attributes ?? '');
			if (!set.Nom && !set.Prenom) return [];
			return [
				{
					given: set.Prenom ?? '',
					family: set.Nom ?? '',
					nation: (set.Nation ?? '').toUpperCase(),
					club: set.Club ?? '',
					licence: set.Licence ?? '',
					category: (set.Categorie ?? '').toUpperCase()
				}
			];
		}
	);
}

const lookupWeaponCode = (raw: string): WeaponCode | undefined => {
	const trimmed = raw.trim();
	return (
		WEAPON_CODE[trimmed] ?? WEAPON_CODE[trimmed.toUpperCase()] ?? WEAPON_CODE[trimmed.toLowerCase()]
	);
};

/** Parses comma/space-separated weapon codes (e.g. "F, E" or "foil,sabre") into normalized codes. */
export function parseWeapons(raw: string | undefined): WeaponCode[] {
	if (!raw) return [];
	const codes = raw
		.split(/[\s,;/]+/)
		.map(lookupWeaponCode)
		.filter((code): code is WeaponCode => !!code);
	return [...new Set(codes)];
}

/** Whether `ref` is qualified for `weapon` (unrestricted when `weapons` is empty). */
export function qualifiedForWeapon(ref: FieReferee, weapon?: 'foil' | 'epee' | 'sabre'): boolean {
	if (!weapon || !ref.weapons?.length) return true;
	const needed = WEAPON_CODE[weapon];
	return ref.weapons.some((w) => lookupWeaponCode(w) === needed);
}

/** Category priority for finals/semis/QF (lower is higher priority: A=0, B=1, P/C=2, other=3). */
function categoryTier(category: string | undefined): number {
	const code = (category ?? '').trim().toUpperCase();
	if (code === 'A' || code === 'FIE A') return 0;
	if (code === 'B' || code === 'FIE B') return 1;
	if (code === 'P' || code === 'C') return 2;
	return 3;
}

/** Checks whether `ref` shares nationality or club with either fencer. */
export function refereeConflict(
	ref: FieReferee,
	bout: DrawnBout
): { fencerName: string; kind: 'nation' | 'club' } | null {
	const rNation = ref.nation ? nationKey(ref.nation) : '';
	const rClub = ref.club ? clubKey(ref.club) : '';
	let clubConflict: string | undefined;
	for (const side of [bout.top, bout.bottom]) {
		if (!side) continue;
		if (rNation && side.fencer.nation && nationKey(side.fencer.nation) === rNation) {
			return { fencerName: side.fencer.name, kind: 'nation' };
		}
		if (rClub && side.fencer.club && clubKey(side.fencer.club) === rClub) {
			clubConflict ??= side.fencer.name;
		}
	}
	return clubConflict === undefined ? null : { fencerName: clubConflict, kind: 'club' };
}

export type RefereeRole = 'P' | 'V' | 'A';

/** Recheck kept and manual appointments when the next opponents become known.
 * Judges may share a nationality with one another (t.48.5), but not a person.
 * Only report required or already staffed roles for bouts that can be called.
 */
export function crewReview(table: DrawnTableau, refs: WorkingReferee[], videoFrom = 0) {
	const fields = principalFields(table);
	const notices: { place: string; role: RefereeRole; slot: number; name: string; bout: string }[] =
		[];
	const { resolve } = refereeIndex(refs);
	for (const round of crewRounds(table)) {
		for (const bout of round.bouts) {
			if (!bout.top || !bout.bottom || bout.winner || bout.bye) continue;
			const field = fields.get(bout.place);
			const judges = round.size <= (table.judgesFrom ?? videoFrom);
			const video = round.size <= videoFrom;
			const members = crewSlots(bout.where, video, judges);
			const seen = new Map<string, RefereeRole>();
			const assigned = new Set<string>();
			for (const { person, role, slot } of members) {
				const ref = person && resolve(person);
				const nation = nationKey(ref?.nation ?? '');
				const other = seen.get(nation);
				const conflict =
					!ref ||
					!nation ||
					assigned.has(ref.id) ||
					(other && !(role === 'A' && other === 'A')) ||
					(role === 'P' && (field?.pending || field?.nations.has(nation))) ||
					[bout.top, bout.bottom].some(
						(s) => !s.fencer.nation?.trim() || nationKey(s.fencer.nation) === nation
					);
				if (conflict)
					notices.push({
						place: bout.place,
						role,
						slot,
						name: person?.referee ?? '',
						bout: bout.top.fencer.name + ' / ' + bout.bottom.fencer.name
					});
				if (ref) assigned.add(ref.id);
				if (!other) seen.set(nation, role);
			}
		}
	}
	return notices;
}

function crewSlots(where: Where, video: boolean, judges: boolean) {
	const assistants = where.assistants ?? [];
	const v = assistants.find((a) => a.role === 'V');
	const assistantsOnPiste = assistants.filter((a) => a.role === 'A');
	return [
		{ role: 'P' as const, slot: 0, person: where },
		...(video || v ? [{ role: 'V' as const, slot: 0, person: v }] : []),
		...Array.from({ length: Math.max(assistantsOnPiste.length, judges ? 2 : 0) }, (_, slot) => ({
			role: 'A' as const,
			slot,
			person: assistantsOnPiste[slot]
		}))
	];
}

export type DrawTableRefereesOptions = {
	/** Restrict new appointments only. Retained officials still need full roster lookups. */
	candidateIds?: ReadonlySet<string>;
	/** Event weapon to filter qualified referees when referee weapons are recorded. */
	weapon?: 'foil' | 'epee' | 'sabre';
	/** Stop round size (e.g. 8 stops after QF; default 2 = draw through Final). */
	through?: number;
	/** Which referee slot role to draw: Principal ('P', default), Video ('V'), or Assistant ('A'). */
	role?: RefereeRole;
	/** Only draw rounds at or below this table size (e.g. videoFrom: 16 draws V only from T16 down). */
	fromRound?: number;
	/** Number of assistant referees to assign per bout when role === 'A' (default 2). */
	assistantCount?: 1 | 2;
	/** Only assign bouts that do not currently have a referee for the target role (default false). */
	onlyUnassigned?: boolean;
	/** Prefer FIE A/B category referees on QF, SF, and Final (default true). */
	preferCategoryInFinals?: boolean;
	/** Avoid booking the same referee onto overlapping scheduled `where.time` slots (default true). */
	respectSchedule?: boolean;
	/** Bout slot duration in minutes used to detect time-slot overlaps (default 20). */
	boutMinutes?: number;
	/** Earlier roles in the same unsaved crew draw. */
	assigned?: ReadonlyMap<string, Where>;
	defaultDate?: string;
	available?: (ref: FieReferee, where: Where, minutes: number) => boolean;
	/** Injectable PRNG for deterministic testing and auditable lot draws (default Math.random). */
	random?: () => number;
};

export type RefereeDrawEntry = {
	place: string;
	boutKey: string;
	roundSize: number;
	role: RefereeRole;
	refereeId: string;
	refereeName: string;
	nation: string;
	category: string;
};

/**
 * Proposes a random referee draw across incomplete or complete DE
 * tables (including repêchage, medal and placement rounds), supporting Principal (`P`),
 * Video (`V`), and Assistant (`A`, up to 2 per bout) slots for full 4-referee crews.
 *
 * FIE Technical Rules (December 2026), t.50.3–7 and t.51. This per-bout proposal cannot
 * replace delegate shortlists or quarter-wide review. `refereeDrawWrite` records it.
 * Recheck eligibility when either fencer or a previously unknown nationality resolves.
 *
 * Selection policy:
 * - Pairwise-distinct officials across Principal, Video, and Assistants on every bout.
 * - Prefer nationality neutrality, then club neutrality. Report unavoidable conflicts.
 * - Weapon qualification filtering when referees declare weapons.
 * - Zero overlapping scheduled time slots (`where.time`) across all roles when scheduled.
 * - Balanced bout workload with unbiased random selection (`random()`) among tied candidates.
 * - FIE Category A/B preference for Quarter-finals, Semi-finals, and Final.
 */
export function drawTableReferees(
	table: DrawnTableau,
	referees: FieReferee[],
	options: DrawTableRefereesOptions = {}
): {
	writes: WhereWrite[];
	conflicts: ConflictNotice[];
	audit: RefereeDrawEntry[];
	unfilled: string[];
	/** Everyone who could have been drawn. */
	submitted: FieReferee[];
} {
	const fields = principalFields(table);
	const through = options.through ?? 2;
	const role: RefereeRole = options.role ?? 'P';
	const fromRound = options.fromRound ?? Infinity;
	const slotsPerBout = role === 'A' ? (options.assistantCount ?? 2) : 1;
	const onlyUnassigned = options.onlyUnassigned ?? false;
	const preferCategoryInFinals = options.preferCategoryInFinals ?? true;
	const respectSchedule = options.respectSchedule ?? true;
	const boutMinutes = Math.max(5, Math.round(options.boutMinutes ?? 20));
	const random = options.random ?? Math.random;

	const pool = referees.filter(
		(ref) =>
			(!options.candidateIds || options.candidateIds.has(ref.id)) &&
			qualifiedForWeapon(ref, options.weapon)
	);
	const { idOf } = refereeIndex(referees);
	const nations = new Map(referees.map((ref) => [ref.id, nationKey(ref.nation ?? '')]));
	const unfilled: string[] = [];

	const load = new Map<string, number>(pool.map((r) => [r.id, 0]));
	const busyIntervals = new Map<string, [number, number][]>(pool.map((r) => [r.id, []]));
	const writes: WhereWrite[] = [];
	const conflicts: ConflictNotice[] = [];
	const audit: RefereeDrawEntry[] = [];

	const overlaps = (refId: string, startMin: number | null, where: Where): boolean => {
		if (!respectSchedule || startMin === null) return false;
		const endMin = startMin + slotMinutes(where, boutMinutes);
		const list = busyIntervals.get(refId) ?? [];
		return list.some(([s, e]) => startMin < e && endMin > s);
	};

	const book = (refId: string, startMin: number | null, where: Where) => {
		if (!load.has(refId)) return;
		load.set(refId, (load.get(refId) ?? 0) + 1);
		if (startMin !== null) {
			const list = busyIntervals.get(refId) ?? [];
			list.push([startMin, startMin + slotMinutes(where, boutMinutes)]);
			busyIntervals.set(refId, list);
		}
	};

	// Seed busy intervals & loads from already-assigned officials we are keeping intact.
	const allRounds = crewRounds(table).map((round) =>
		options.assigned
			? {
					...round,
					bouts: round.bouts.map((bout) => ({
						...bout,
						where: options.assigned?.get(bout.place) ?? bout.where
					}))
				}
			: round
	);

	for (const round of allRounds) {
		for (const bout of round.bouts) {
			if (bout.bye || bout.winner) continue;
			const startMin = scheduledMinute(bout.where, options.defaultDate);
			const outsideDraw =
				round.size < through ||
				round.size > fromRound ||
				((round.sideDraw || fields.has(bout.place)) && (!bout.top || !bout.bottom));
			const keepPrincipal = role !== 'P' || onlyUnassigned || outsideDraw;
			const principal = idOf(bout.where);
			if (keepPrincipal && principal) book(principal, startMin, bout.where);
			for (const a of bout.where.assistants ?? []) {
				const keepAssistant = a.role !== role || onlyUnassigned || outsideDraw;
				const id = idOf(a);
				if (keepAssistant && id) book(id, startMin, bout.where);
			}
		}
	}

	const pickOne = (
		bout: DrawnTableau['tables'][number]['bouts'][number],
		startMin: number | null,
		isFinals: boolean,
		exclude: Set<string>
	): FieReferee | null => {
		// FIE t.48.5 and t.49. Judges and video referees cannot share a known
		// nationality with a fencer, the principal or each other across roles.
		// Check retained appointments too, including when replacing the principal.
		const barred = new Set<string>();
		if (role !== 'P') {
			for (const side of [bout.top, bout.bottom]) barred.add(nationKey(side?.fencer.nation ?? ''));
			barred.add(nations.get(idOf(bout.where) ?? '') ?? '');
		}
		for (const member of bout.where.assistants ?? []) {
			if (member.role !== role) barred.add(nations.get(idOf(member) ?? '') ?? '');
		}
		barred.delete('');
		const field = fields.get(bout.place);
		// Leave an unverifiable appointment open for review rather than claiming neutrality.
		if (field?.pending || (field && (!bout.top || !bout.bottom))) return null;
		if (field && role === 'P') for (const nation of field.nations.keys()) barred.add(nation);
		const timeFree = pool.filter(
			(ref) =>
				(!field || !!ref.nation?.trim()) &&
				!exclude.has(ref.id) &&
				!barred.has(nations.get(ref.id) ?? '') &&
				!overlaps(ref.id, startMin, bout.where) &&
				(options.available?.(ref, bout.where, slotMinutes(bout.where, boutMinutes)) ?? true)
		);
		const neutral: FieReferee[] = [];
		const clubOnly: FieReferee[] = [];
		for (const ref of timeFree) {
			const conflict = refereeConflict(ref, bout);
			if (!conflict) neutral.push(ref);
			else if (conflict.kind === 'club') clubOnly.push(ref);
		}
		const candidates = neutral.length ? neutral : clubOnly.length ? clubOnly : timeFree;
		if (!candidates.length) return null;
		const tagged = candidates.map((ref) => ({
			ref,
			tier: isFinals ? categoryTier(ref.category) : 0,
			count: load.get(ref.id) ?? 0,
			lot: random()
		}));
		tagged.sort((a, b) => a.tier - b.tier || a.count - b.count || a.lot - b.lot);
		return at(tagged, 0).ref;
	};

	for (const round of allRounds) {
		if (round.size < through || round.size > fromRound) continue;
		const isFinals = preferCategoryInFinals && round.size <= 8;
		for (const bout of round.bouts) {
			if ((round.sideDraw || fields.has(bout.place)) && (!bout.top || !bout.bottom)) continue;
			if (bout.bye || bout.winner) continue;
			const startMin = scheduledMinute(bout.where, options.defaultDate);
			const existingAssistants = bout.where.assistants ?? [];

			if (role === 'P') {
				if (onlyUnassigned && (bout.where.referee.trim() || bout.where.official)) continue;
				const exclude = new Set(
					existingAssistants.map((a) => idOf(a)).filter((id): id is string => Boolean(id))
				);
				const chosen = pickOne(bout, startMin, isFinals, exclude);
				if (!chosen) {
					unfilled.push(bout.place);
					continue;
				}
				const conflict = refereeConflict(chosen, bout);
				if (conflict) {
					conflicts.push({
						boutKey: bout.key,
						place: bout.place,
						refereeName: chosen.label,
						fencerName: conflict.fencerName,
						piste: bout.where.piste
					});
				}
				book(chosen.id, startMin, bout.where);
				const next: Where = {
					...bout.where,
					referee: chosen.label,
					official: chosen.id
				};
				writes.push({ place: bout.place, where: next });
				audit.push({
					place: bout.place,
					boutKey: bout.key,
					roundSize: round.size,
					role: 'P',
					refereeId: chosen.id,
					refereeName: chosen.label,
					nation: chosen.nation ?? '',
					category: chosen.category ?? ''
				});
				continue;
			}

			// Video ('V') or Assistant ('A') role draw: keep principal and other roles intact.
			const kept = existingAssistants.filter((a) => a.role !== role);
			const existingSame = onlyUnassigned ? existingAssistants.filter((a) => a.role === role) : [];
			const needed = Math.max(0, slotsPerBout - existingSame.length);
			if (needed === 0) continue;

			const exclude = new Set<string>(
				[idOf(bout.where), ...kept.map((a) => idOf(a)), ...existingSame.map((a) => idOf(a))].filter(
					(id): id is string => Boolean(id)
				)
			);
			const added: NonNullable<Where['assistants']> = [];
			for (let s = 0; s < needed; s++) {
				const chosen = pickOne(bout, startMin, isFinals, exclude);
				if (!chosen) {
					unfilled.push(bout.place);
					break;
				}
				exclude.add(chosen.id);
				book(chosen.id, startMin, bout.where);
				const conflict = refereeConflict(chosen, bout);
				if (conflict) {
					conflicts.push({
						boutKey: bout.key,
						place: bout.place,
						refereeName: chosen.label,
						fencerName: conflict.fencerName,
						piste: bout.where.piste
					});
				}
				added.push({ role, referee: chosen.label, official: chosen.id });
				audit.push({
					place: bout.place,
					boutKey: bout.key,
					roundSize: round.size,
					role,
					refereeId: chosen.id,
					refereeName: chosen.label,
					nation: chosen.nation ?? '',
					category: chosen.category ?? ''
				});
			}
			if (!added.length) continue;
			const nextAssistants = [...kept, ...existingSame, ...added];
			writes.push({
				place: bout.place,
				where: { ...bout.where, assistants: nextAssistants }
			});
		}
	}

	// An unwritten slot retains its original crew. Retry with those bookings reserved
	// before a partial replacement can assign the same person a second time.
	if (!onlyUnassigned && unfilled.length) {
		const missing = new Set(unfilled);
		if (
			allRounds.some((round) =>
				round.bouts.some(
					({ place, where }) =>
						missing.has(place) &&
						(role === 'P'
							? where.referee.trim() || where.official
							: where.assistants?.some((a) => a.role === role))
				)
			)
		)
			return drawTableReferees(table, referees, { ...options, onlyUnassigned: true });
	}
	return { writes, conflicts, audit, unfilled, submitted: pool };
}

export type DrawPoolRefereesOptions = {
	/** Event weapon to filter qualified referees when referee weapons are recorded. */
	weapon?: 'foil' | 'epee' | 'sabre';
	/** Only assign pools that do not currently have a referee (default true). */
	onlyUnassigned?: boolean;
	/** Avoid double-booking a referee onto two pools in the same scheduled wave (default true). */
	respectSchedule?: boolean;
	/** Pool wave length in minutes for time-slot overlap checks (default 90). */
	waveMinutes?: number;
	defaultDate?: string;
	available?: (ref: FieReferee, where: Where, minutes: number) => boolean;
	/** Number of randomised trials to run, keeping the lowest-conflict balanced draw (default 10). */
	trials?: number;
	/** Optional existing open loads per referee id from other stages in this event. */
	existingLoad?: Record<string, number>;
	/** Injectable PRNG for deterministic tests (default Math.random). */
	random?: () => number;
};

type PoolSlot = {
	poolNumber: number;
	place: string;
	where: Where;
	fencers: { name: string; club: string; nation?: string }[];
};

function poolConflictDetails(ref: FieReferee, fencers: PoolSlot['fencers']) {
	const rNation = ref.nation ? nationKey(ref.nation) : '';
	const rClub = ref.club ? clubKey(ref.club) : '';
	let nationMatches = 0;
	let clubMatches = 0;
	let firstMatch = '';
	for (const f of fencers) {
		if (rNation && f.nation && nationKey(f.nation) === rNation) {
			nationMatches++;
			if (!firstMatch) firstMatch = f.name;
		}
		if (rClub && f.club && clubKey(f.club) === rClub) {
			clubMatches++;
			if (!firstMatch) firstMatch = f.name;
		}
	}
	return { nationMatches, clubMatches, firstMatch };
}

/**
 * Wave-aware, multi-trial conflict-minimised referee draw for pool rounds (single-piste and
 * two-piste wheelchair pools). Runs `trials` randomised passes (default 10) and keeps the
 * assignment minimizing compatriot, clubmate, wave-overlap, and workload penalties.
 */
export function drawPoolReferees(
	drawn: DrawnPools,
	referees: FieReferee[],
	options: DrawPoolRefereesOptions = {}
): {
	writes: WhereWrite[];
	conflicts: ConflictNotice[];
	/** Everyone who could have been drawn. */
	submitted: FieReferee[];
} {
	const onlyUnassigned = options.onlyUnassigned ?? true;
	const respectSchedule = options.respectSchedule ?? true;
	const waveMinutes = Math.max(15, Math.round(options.waveMinutes ?? 90));
	const trials = Math.max(1, Math.round(options.trials ?? 10));
	const random = options.random ?? Math.random;

	const { idOf } = refereeIndex(referees);
	const eligible = referees.filter((ref) => qualifiedForWeapon(ref, options.weapon));
	if (!eligible.length) return { writes: [], conflicts: [], submitted: [] };

	const allSlots: PoolSlot[] = drawn.pools.flatMap((pool, idx) => {
		const base = { poolNumber: idx + 1, fencers: pool.fencers };
		return pool.second
			? [
					{ ...base, place: pool.place, where: pool.where },
					{ ...base, place: pool.second.place, where: pool.second.where }
				]
			: [{ ...base, place: pool.place, where: pool.where }];
	});

	const targets = onlyUnassigned
		? allSlots.filter((slot) => !slot.where.referee.trim() && !slot.where.official)
		: allSlots;
	if (!targets.length) return { writes: [], conflicts: [], submitted: eligible };

	const runTrial = () => {
		const load = new Map<string, number>(
			eligible.map((r) => [r.id, options.existingLoad?.[r.id] ?? 0])
		);
		const busy = new Map<string, [number, number][]>(eligible.map((r) => [r.id, []]));

		const overlaps = (refId: string, startMin: number | null, where: Where) => {
			if (!respectSchedule || startMin === null) return false;
			const endMin = startMin + slotMinutes(where, waveMinutes);
			return (busy.get(refId) ?? []).some(([s, e]) => startMin < e && endMin > s);
		};
		const book = (refId: string, startMin: number | null, where: Where) => {
			load.set(refId, (load.get(refId) ?? 0) + 1);
			if (startMin !== null) {
				const list = busy.get(refId) ?? [];
				list.push([startMin, startMin + slotMinutes(where, waveMinutes)]);
				busy.set(refId, list);
			}
		};

		// Seed busy waves from already-assigned pools when keeping existing assignments.
		if (onlyUnassigned) {
			for (const slot of allSlots) {
				const id = idOf(slot.where);
				if (id && load.has(id))
					book(id, scheduledMinute(slot.where, options.defaultDate), slot.where);
			}
		}

		// Randomise pool visit order per trial so harder conflict clusters get first pick.
		const order = targets
			.map((slot) => ({ slot, lot: random() }))
			.toSorted((a, b) => a.lot - b.lot)
			.map((item) => item.slot);

		const writes: WhereWrite[] = [];
		const conflicts: ConflictNotice[] = [];
		let penalty = 0;

		for (const slot of order) {
			const startMin = scheduledMinute(slot.where, options.defaultDate);
			const scored = eligible
				.filter(
					(ref) =>
						!overlaps(ref.id, startMin, slot.where) &&
						(options.available?.(ref, slot.where, slotMinutes(slot.where, waveMinutes)) ?? true)
				)
				.map((ref) => {
					const { nationMatches, clubMatches, firstMatch } = poolConflictDetails(ref, slot.fencers);
					const refLoad = load.get(ref.id) ?? 0;
					const cost = clubMatches * 50 + refLoad * 10;
					return { ref, nationMatches, clubMatches, firstMatch, cost, lot: random() };
				});
			// FIE t.50.2. Prefer an available non-compatriot before balancing workload.
			// Club separation is an additional local preference.
			scored.sort((a, b) => a.nationMatches - b.nationMatches || a.cost - b.cost || a.lot - b.lot);
			if (!scored.length) continue;
			const chosen = at(scored, 0);
			penalty += chosen.nationMatches * 100 + chosen.clubMatches * 50;
			book(chosen.ref.id, startMin, slot.where);
			writes.push({
				place: slot.place,
				where: { ...slot.where, referee: chosen.ref.label, official: chosen.ref.id }
			});
			if (chosen.firstMatch) {
				conflicts.push({
					boutKey: `pool-${slot.poolNumber}`,
					place: slot.place,
					refereeName: chosen.ref.label,
					fencerName: chosen.firstMatch,
					piste: slot.where.piste
				});
			}
		}

		const counts = [...load.values()];
		const spread = counts.length ? Math.max(...counts) - Math.min(...counts) : 0;
		penalty += spread * 5;
		// Preserve original pool order in returned writes.
		const byPlace = new Map(writes.map((w) => [w.place, w]));
		const orderedWrites = targets
			.map((slot) => byPlace.get(slot.place))
			.filter((w): w is WhereWrite => Boolean(w));
		return { writes: orderedWrites, conflicts, penalty };
	};

	let best = runTrial();
	for (let i = 1; i < trials; i++) {
		const candidate = runTrial();
		if (
			candidate.writes.length > best.writes.length ||
			(candidate.writes.length === best.writes.length && candidate.penalty < best.penalty)
		)
			best = candidate;
	}
	if (!onlyUnassigned && best.writes.length < targets.length) {
		const filled = new Set(best.writes.map((w) => w.place));
		if (
			targets.some(
				(slot) => !filled.has(slot.place) && (slot.where.referee.trim() || slot.where.official)
			)
		)
			return drawPoolReferees(drawn, referees, { ...options, onlyUnassigned: true });
	}
	return { writes: best.writes, conflicts: best.conflicts, submitted: eligible };
}

/**
 * Records one drawing of lots (FIE t.50.6, December 2026): who was submitted, and who it picked
 * for each place. Written apart from the appointments, so that undoing those keeps the record.
 */
export function refereeDrawWrite(
	event: string,
	id: string,
	role: RefereeRole,
	submitted: readonly FieReferee[],
	picks: readonly { place: string; referee: string }[],
	now = new Date()
): [string, unknown] {
	const drawnAt = now.toISOString();
	return put('refereeDraw', event, `${drawnAt}-${id}`, {
		at: drawnAt,
		role,
		submitted: submitted.map(({ id: referee, label, nation }) => ({
			id: referee,
			name: label,
			...(nation?.trim() && { nation: nation.trim() })
		})),
		picks: picks.map(({ place, referee }) => ({ place, referee }))
	});
}

export type RefereeDraw = Omit<Kept<'refereeDraw'>, 'picks'> & {
	id: string;
	/** `redone`: an earlier draw had already picked somebody for this place and role. */
	picks: { place: string; referee: string; name: string; redone: boolean }[];
};

/** Every drawing of lots for referees in an event, in the order they were made. */
export function refereeDraws(state: State, event: string): RefereeDraw[] {
	const prefix = keyOf('refereeDraw', event, '');
	const draws = [...state.keys()].flatMap((key) => {
		if (!key.startsWith(prefix)) return [];
		const id = key.slice(prefix.length);
		const kept = get(state, 'refereeDraw', event, id);
		return kept ? [{ id, ...kept }] : [];
	});
	const drawn = new Map<string, number>();
	return draws
		.toSorted((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
		.map((draw, index) => {
			const named = new Map(draw.submitted.map((one) => [one.id, one.name]));
			const picks = draw.picks.map((pick) => {
				// A draw of two judges picks twice for one place, which is no redraw.
				const slot = `${draw.role}|${pick.place}`;
				const before = drawn.get(slot);
				if (before === undefined) drawn.set(slot, index);
				return {
					...pick,
					name: named.get(pick.referee) ?? pick.referee,
					redone: before !== undefined && before !== index
				};
			});
			return { ...draw, picks };
		});
}

export type RefereeUsageCompetition = {
	id: string;
	weapon?: string;
	participants?: CompetitionParticipants | null;
	format?: CompetitionFormat | null;
	date?: string;
};

export type RefereeUsageRow = {
	date: string;
	refereeId: string;
	refereeName: string;
	nation: string;
	club: string;
	category: string;
	pools: number;
	poolBouts: number;
	deBouts: number;
	videoBouts: number;
	assistantBouts: number;
	teamMatches: number;
	estimatedMinutes: number;
};

/**
 * Pure competition-wide referee usage report derived directly from `where` assignments on drawn
 * pools and DE bouts across all events (including principal, video, and assistant referee slots).
 * Groups by `(date, referee)` with counts and estimated officiated minutes for grading and payment.
 */
export function refereeUsage(
	state: State,
	events: RefereeUsageCompetition[],
	referees: FieReferee[] = [],
	defaultDate = ''
): RefereeUsageRow[] {
	const { resolve } = refereeIndex(referees);
	const rows = new Map<string, RefereeUsageRow>();

	const ensureByRef = (
		date: string,
		officialRaw: string | undefined,
		refereeRaw: string
	): RefereeUsageRow | null => {
		const official = officialRaw?.trim() ?? '';
		const rawName = printed(refereeRaw).trim();
		const known = resolve({ official: officialRaw?.trim(), referee: rawName });
		const name = known?.label || rawName;
		if (!name && !official) return null;
		const id = known?.id ?? official;
		const key = `${date}|${id ? 'id:' + id : 'name:' + refereeName(name)}`;
		let row = rows.get(key);
		if (!row) {
			row = {
				date,
				refereeId: id,
				refereeName: name || id,
				nation: known?.nation ?? '',
				club: known?.club ?? '',
				category: known?.category ?? '',
				pools: 0,
				poolBouts: 0,
				deBouts: 0,
				videoBouts: 0,
				assistantBouts: 0,
				teamMatches: 0,
				estimatedMinutes: 0
			};
			rows.set(key, row);
		}
		return row;
	};

	const ensure = (date: string, where: Where) => ensureByRef(date, where.official, where.referee);

	for (const ev of events) {
		const evDate = ev.date?.trim() || defaultDate.trim();
		const isTeam = isTeamCompetition(ev);
		const boutMin = defaultBoutMinutes(ev.weapon, ev.format);

		for (const stage of stages(state, ev.id)) {
			if (stage.kind === 'pools' && stage.drawn) {
				for (const pool of stage.drawn.pools) {
					const active = pool.bouts.filter((b) => !b.annulled);
					if (isTeam) {
						const creditedPool = new Set<RefereeUsageRow>();
						for (const bout of active) {
							const matchWhere =
								bout.where && (bout.where.official || bout.where.referee.trim())
									? bout.where
									: pool.where;
							const date = matchWhere.date?.trim() || pool.where.date?.trim() || evDate;
							const row = ensure(date, matchWhere);
							if (row) {
								if (!creditedPool.has(row)) {
									creditedPool.add(row);
									row.pools += 1;
								}
								row.teamMatches += 1;
								row.estimatedMinutes += boutMin;
							}
							for (const assistant of matchWhere.assistants ?? []) {
								const aRow = ensureByRef(date, assistant.official, assistant.referee);
								if (!aRow) continue;
								if (assistant.role === 'V') aRow.videoBouts += 1;
								else aRow.assistantBouts += 1;
								aRow.estimatedMinutes += boutMin;
							}
						}
						continue;
					}
					const slots = pool.second
						? [
								{ where: pool.where, bouts: active.filter((b) => b.piste !== 2).length },
								{ where: pool.second.where, bouts: active.filter((b) => b.piste === 2).length }
							]
						: [{ where: pool.where, bouts: active.length }];
					const waveMin = defaultPoolWaveMinutes(pool.fencers.length, ev.weapon, ev.format);
					for (const slot of slots) {
						const row = ensure(slot.where.date?.trim() || evDate, slot.where);
						if (!row) continue;
						row.pools += 1;
						row.poolBouts += slot.bouts;
						row.estimatedMinutes += Math.round(waveMin / (pool.second ? 2 : 1));
					}
				}
			} else if (stage.kind === 'de' && stage.table) {
				for (const bout of tableauBouts(stage.table)) {
					if (bout.bye) continue;
					const date = bout.where.date?.trim() || evDate;
					const row = ensure(date, bout.where);
					if (row) {
						if (isTeam) row.teamMatches += 1;
						else row.deBouts += 1;
						row.estimatedMinutes += boutMin;
					}
					for (const assistant of bout.where.assistants ?? []) {
						const aRow = ensureByRef(date, assistant.official, assistant.referee);
						if (!aRow) continue;
						if (assistant.role === 'V') aRow.videoBouts += 1;
						else aRow.assistantBouts += 1;
						aRow.estimatedMinutes += boutMin;
					}
				}
			}
		}
	}

	return [...rows.values()].toSorted(
		(a, b) =>
			a.date.localeCompare(b.date) ||
			b.estimatedMinutes - a.estimatedMinutes ||
			a.refereeName.localeCompare(b.refereeName)
	);
}
