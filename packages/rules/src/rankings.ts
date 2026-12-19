import { names, written } from './competition.ts';

/** The countries whose official lists are retained here. */
export const rankingCountries = {
	uk: 'GBR',
	us: 'USA',
	belgium: 'BEL',
	bulgaria: 'BUL',
	denmark: 'DEN',
	france: 'FRA',
	germany: 'GER',
	hungary: 'HUN',
	ireland: 'IRL',
	italy: 'ITA',
	japan: 'JPN',
	netherlands: 'NED',
	norway: 'NOR',
	portugal: 'POR',
	spain: 'ESP',
	sweden: 'SWE',
	turkiye: 'TUR',
	ukraine: 'UKR'
} as const;
export type RankingCountry = keyof typeof rankingCountries;

/**
 * Where an event's rankings can come from, as the event keeps them: fency.events' own ratings,
 * the FIE's ranking, or a country's national ranking by its three letters. Five at most.
 */
export const rankingSources = ['elo', 'fie', ...Object.values(rankingCountries)] as const;
export type RankingSource = (typeof rankingSources)[number];
export const isRankingSource = (source: string): source is RankingSource =>
	rankingSources.some((one) => one === source);
/** The country whose national ranking a source is, if it's one. */
export const countryOf = (source: string) =>
	Object.keys(rankingCountries)
		.filter((key): key is RankingCountry => Object.hasOwn(rankingCountries, key))
		.find((country) => rankingCountries[country] === source);

/** A source's name for display; its original spelling still owns searches and identity links. */
export function rankingName(
	row: { name: string; given?: string; family?: string },
	country: RankingCountry
) {
	return row.name.toLowerCase() === row.name.toUpperCase()
		? row.name
		: written(
				row.given !== undefined && row.family !== undefined
					? { given: row.given, family: row.family }
					: names(row.name, !['us', 'portugal'].includes(country))
			);
}
