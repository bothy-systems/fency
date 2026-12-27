// Resolve defaults before the organiser saves. Reviews and draws only consume
// the resulting checks, never a profile ID, a country or today's date.
import type { Regulations } from './kept.ts';
import { fullDate, FIE_SEASON_START, seasonStartYear } from './events.ts';

type Checks = NonNullable<Regulations['entryChecks']>;
type Context = Pick<Regulations, 'authority' | 'competitionClass' | 'edition'> & {
	start: string;
	category: string;
	team: boolean;
	country: string;
};

export type EntryProfile = {
	name?: string;
	checks: Checks;
	country?: string;
	categories?: readonly string[];
	team?: boolean;
	season?: { starts: string; cutoff: string };
};

/** Organisation o.29, o.61.6. A number is a prompt to verify the current licence. */
export const international = { minAge: 13, issuer: 'FIE', authorization: true };
/** o.62 and o.41.3. Host exceptions remain explicit decisions. */
export const internationalIndividual = { ...international, perNation: 12 };
export const internationalTeamEntry = { ...international, perNation: 1 };
/** o.114, o.117.6 and o.119.1: one team per nation, its fencers in two adjoining age groups. */
export const veteranTeamEntry = (minAge: number, under?: number) => ({
	issuer: 'FIE',
	authorization: true,
	ageInYear: true,
	perNation: 1,
	minAge,
	...(under && { under })
});

// Match the August boundary used by the FIE calendar and results importer.
// o.29.2 uses December of the season, even when the event is in spring.
const youthSeason = { starts: FIE_SEASON_START, cutoff: '12-31' };
const profiles: EntryProfile[] = [
	{
		name: 'FIE',
		categories: ['Cadet', 'U17', 'Under 17'],
		team: false,
		season: youthSeason,
		checks: { ...international, under: 17 }
	},
	{
		name: 'FIE',
		categories: ['Junior', 'U20', 'Under 20'],
		season: youthSeason,
		checks: { ...international, under: 20 }
	},
	// Optional local calendar-year templates. Never infer a national age rule from a venue.
	...[10, 12, 14, 15, 16, 23].map((under) => ({
		categories: ['U' + under],
		checks: { under },
		season: { starts: '01-01', cutoff: '01-01' }
	})),
	// Domestic membership checks are independent of age-group conventions.
	{ name: 'British Fencing', country: 'GBR', checks: { issuer: 'GBR' } },
	{ name: 'USA Fencing', country: 'USA', checks: { issuer: 'USA' } }
];

const categoryKey = (s: string) =>
	s
		.trim()
		.toLowerCase()
		.replace(/\s+team$/, '')
		.replace(/^(?:under|u)\s*(?=\d)/, 'u');

// Ages and quotas that a competition class takes from its category: o.29.2, o.59 and o.60.
const cadet = { categories: ['Cadet', 'U17', 'Under 17'], season: youthSeason };
const junior = { categories: ['Junior', 'U20', 'Under 20'], season: youthSeason };
const classes: Record<string, readonly EntryProfile[]> = {
	junior_world_cup: [
		{ ...cadet, checks: { under: 17 } },
		{ ...junior, checks: { under: 20 } }
	],
	junior_worlds: [
		{ ...cadet, checks: { under: 17, perNation: 3 } },
		{ ...junior, checks: { under: 20, perNation: 4 } }
	],
	// o.60 leaves the cadet quota open.
	junior_zonal: [
		{ ...cadet, checks: { under: 17 } },
		{ ...junior, checks: { under: 20, perNation: 4 } }
	],
	zonal: [{ categories: ['Senior'], checks: { perNation: 4 } }]
};

/** The o.114 age group a category names: “Veteran 50”, “V60–69”, “Vet 70+”. A combined small
 * field (o.118.5) may name both its ends: “Veteran 60–70+”. */
function veteranAges(category: string): Checks {
	const [, from, to] =
		/\bv(?:et(?:eran)?s?)?\W*([4-7]0)(?:\s*(?:[-–/&]|to|and)\s*(\d0\+?|\d9))?/i.exec(category) ??
		[];
	if (!from) return {};
	const minAge = Number(from);
	if (minAge === 70 || to?.startsWith('70')) return { minAge };
	const last = to ? Number.parseInt(to) : minAge;
	return { minAge, under: (Math.floor(Math.max(last, minAge) / 10) + 1) * 10 };
}

/** A preset's checks with what its category adds. The dates are resolved here and stored. */
export function presetChecks(
	{ competitionClass, entryChecks }: Pick<Regulations, 'competitionClass' | 'entryChecks'>,
	{ category, start }: Pick<Context, 'category' | 'start'>
): Checks | undefined {
	if (!entryChecks) return;
	if (competitionClass === 'veteran_worlds') return { ...entryChecks, ...veteranAges(category) };
	const key = categoryKey(category);
	const profile = (classes[competitionClass] ?? []).find((one) =>
		one.categories?.some((name) => categoryKey(name) === key)
	);
	if (!profile) return { ...entryChecks };
	const dated = profile.season ? seasonChecks(profile.season, profile.checks, start) : undefined;
	if (dated) return { ...entryChecks, ...dated.checks };
	const { under: _, ...undated } = profile.checks;
	return { ...entryChecks, ...undated };
}

/** The birthday cutoff of the season a date falls in, or nothing without a usable date. */
function seasonChecks(season: NonNullable<EntryProfile['season']>, checks: Checks, start: string) {
	if (
		!checks.under ||
		!start ||
		fullDate(start) !== start ||
		fullDate('2001-' + season.starts) !== '2001-' + season.starts
	)
		return;
	const year = seasonStartYear(start, season.starts);
	const cutoff = String(year + Number(season.cutoff < season.starts)) + '-' + season.cutoff;
	if (year < 1000 || fullDate(cutoff) !== cutoff) return;
	return { year, checks: { ...checks, cutoff } };
}

export type EntryDefault = { name?: string; checks: Checks; season?: string };

/** A saved competition class takes precedence over suggestions for a local event.
 * Supply the available formats as data so a custom preset can restore its own checks. */
export function entryDefaults(
	context: Context,
	formats: readonly { regulations?: Regulations }[],
	catalog: readonly EntryProfile[] = profiles
): EntryDefault[] {
	const { start, category, country, team, authority, edition, competitionClass } = context;
	const original = formats.find(
		({ regulations: r }) =>
			r?.authority === authority &&
			r.edition === edition &&
			r.competitionClass === competitionClass &&
			r.entryChecks
	)?.regulations?.entryChecks;
	if (original)
		return [
			{
				name: authority,
				checks: presetChecks({ competitionClass, entryChecks: original }, context) ?? {
					...original
				}
			}
		];
	if (authority !== 'local') return [];
	const key = categoryKey(category);
	const options: EntryDefault[] = [];
	for (const profile of catalog) {
		if (profile.team !== undefined && profile.team !== team) continue;
		if (profile.country && profile.country !== country.trim().toUpperCase()) continue;
		if (profile.categories && !profile.categories.some((c) => categoryKey(c) === key)) continue;
		const checks = { ...profile.checks };
		const season = profile.season;
		if (!season) {
			options.push({ name: profile.name, checks });
			continue;
		}
		const dated = seasonChecks(season, checks, start);
		if (!dated) continue;
		const { year } = dated;
		options.push({
			name: profile.name,
			checks: dated.checks,
			season: season.starts === '01-01' ? String(year) : year + '/' + String(year + 1).slice(-2)
		});
	}
	return options;
}

/** Keep age and credential actions independent. Only a visible season correction
 * can replace an existing value, and never after the organiser edited it. */
export function entrySuggestions(defaults: EntryDefault[], current: Checks, saved?: Checks) {
	const suggestions: EntryDefault[] = [];
	let checkSeason = false;
	for (const { name, checks, season } of defaults) {
		const {
			minAge,
			under,
			cutoff,
			issuer,
			authorization,
			perNation,
			guardianUnder,
			ageInYear,
			host,
			hostLimit
		} = checks;
		if (
			under &&
			cutoff &&
			current.under === under &&
			current.cutoff &&
			current.cutoff.slice(5) === cutoff.slice(5) &&
			current.cutoff !== cutoff &&
			current.cutoff === saved?.cutoff
		) {
			checkSeason = true;
			suggestions.push({ season, checks: { cutoff } });
		} else if (
			under &&
			!current.cutoff &&
			(!current.under || (cutoff && current.under === under))
		) {
			const age: Checks = { under };
			if (cutoff) age.cutoff = cutoff;
			if (minAge && !current.minAge) age.minAge = minAge;
			if (ageInYear) age.ageInYear = true;
			suggestions.push({ name, season, checks: age });
		} else if (
			minAge &&
			!current.minAge &&
			(!under || (under === current.under && cutoff === current.cutoff))
		)
			suggestions.push({ name, checks: { minAge, ...(ageInYear && { ageInYear }) } });
		if (issuer && !current.issuer) {
			const membership: Checks = { issuer };
			if (authorization && !current.authorization) membership.authorization = true;
			suggestions.push({ name, checks: membership });
		} else if (authorization && !current.authorization && issuer === current.issuer) {
			suggestions.push({ name, checks: { authorization: true } });
		}
		if (perNation && !current.perNation) suggestions.push({ name, checks: { perNation } });
		if (guardianUnder && !current.guardianUnder)
			suggestions.push({ name, checks: { guardianUnder } });
		if (host && hostLimit && !current.host && !current.hostLimit)
			suggestions.push({ name, checks: { host, hostLimit } });
	}
	return { suggestions, checkSeason };
}
