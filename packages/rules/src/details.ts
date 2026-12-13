// A competition's details as an organiser types them: checked the same on fency.events' server
// and, signed out, on the organiser's own device (@fency/organizer's local.ts).

import { isCompetitionScope, type CompetitionScope } from './events.ts';
import { isDescendant, resolveJurisdiction } from './geography.ts';

const isDate = (text: string) =>
	/^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

/** Compare the organizer's calendar day using server time and the browser's UTC offset.
 * Date.getTimezoneOffset() is positive west of UTC. Old clients use UTC. */
export function competitionToday(form: FormData, now = Date.now()) {
	const offset = Number(form.get('timezoneOffset'));
	const minutes = Number.isInteger(offset) && offset >= -840 && offset <= 720 ? offset : 0;
	return new Date(now - minutes * 60000).toISOString().slice(0, 10);
}

/**
 * A competition's name, place, scope and dates as a form sent them, and what's wrong with them if
 * anything. It can't start before `earliest`: today for a new one, and for one being changed
 * the day it starts already, if that's past.
 */
export function readDetails(
	form: FormData,
	t: (
		key:
			| 'give_the_competition_50990a'
			| 'keep_the_venue_a402ea'
			| 'choose_the_day_d5a07f'
			| 'that_day_has_34b035'
	) => string,
	earliest = competitionToday(form)
) {
	const text = (name: string) => String(form.get(name) ?? '').trim();
	const rawScope = text('scope');
	const scope: CompetitionScope = isCompetitionScope(rawScope) ? rawScope : 'tournament';
	const country = /^[A-Z]{3}$/.test(text('country')) ? text('country') : null;
	const rawJurisdiction = text('jurisdiction');
	const matchedJurisdiction = rawJurisdiction
		? resolveJurisdiction({ id: rawJurisdiction, country, region: rawJurisdiction })
		: undefined;
	const jurisdiction =
		matchedJurisdiction &&
		matchedJurisdiction.kind !== 'global' &&
		matchedJurisdiction.kind !== 'zone' &&
		(!country ||
			isDescendant(matchedJurisdiction.id, country.toLowerCase(), { includeSecondary: true }))
			? matchedJurisdiction.id
			: null;
	const details = {
		name: text('name'),
		venue: text('venue'),
		// Three letters or none: a country the select doesn't offer is none.
		country,
		jurisdiction,
		scope,
		starts: text('starts'),
		ends: text('starts')
	};
	// The last day is the first and so many after: asked as a number of days, so it's one date
	// to type and can't come before the first.
	const days = Math.min(Math.max(parseInt(text('days')) || 1, 1), 31);
	if (isDate(details.starts))
		details.ends = new Date(Date.parse(details.starts) + (days - 1) * 86_400_000)
			.toISOString()
			.slice(0, 10);
	const problem =
		!details.name || details.name.length > 100
			? t('give_the_competition_50990a')
			: details.venue.length > 200
				? t('keep_the_venue_a402ea')
				: !isDate(details.starts)
					? t('choose_the_day_d5a07f')
					: details.starts < earliest
						? t('that_day_has_34b035')
						: null;
	return { details, problem };
}
