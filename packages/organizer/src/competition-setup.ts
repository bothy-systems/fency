import {
	GENDERS,
	WEAPONS,
	isCompetitionMode,
	kindOf,
	normalizeCompetitionFormat,
	type CompetitionMode,
	type CompetitionParticipants,
	type CompetitionFormat
} from '@fency/rules/events';
import type { EventSummary } from './data/api.ts';

export type Setup = {
	category: string;
	participants: CompetitionParticipants;
	format: CompetitionFormat;
	mode: CompetitionMode;
};

/** The message key that names an event format in the event forms. */
export const formatLabel = (format: CompetitionFormat) =>
	format === 'best_of_9'
		? 'event_format_team_best_of_9'
		: format === 'relay'
			? 'event_format_team_relay'
			: format === 'sparring'
				? 'event_format_sparring'
				: 'event_format_standard';

export function eventOptions(setup: Setup, events: EventSummary[]) {
	const category = setup.category.trim();
	// Matches the competition event key in both local storage and the server. Mode isn't a separate event.
	const existing = new Set(
		events
			.filter((e) => {
				const kind = normalizeCompetitionFormat(e.participants, e.format);
				return (
					e.category === category &&
					kind.format === setup.format &&
					kind.participants === setup.participants
				);
			})
			.map((e) => e.weapon + '/' + e.gender)
	);
	return Object.keys(WEAPONS).flatMap((weapon) =>
		Object.keys(GENDERS).flatMap((gender) => {
			const code = weapon + '/' + gender;
			const event = kindOf(weapon, gender, category, setup.mode, setup.format, setup.participants);
			return event ? [{ code, event, existing: existing.has(code) }] : [];
		})
	);
}

export function readSetup(id: string): Setup | undefined {
	try {
		const value = JSON.parse(localStorage.getItem('fency-event-setup:' + id) ?? 'null');
		if (
			typeof value?.category !== 'string' ||
			!value.category.trim() ||
			value.category.length > 40 ||
			!isCompetitionMode(value.mode)
		)
			return;
		if (!['standard', 'sparring', 'relay', 'best_of_9'].includes(value.format)) return;
		return {
			category: value.category,
			mode: value.mode,
			...normalizeCompetitionFormat(undefined, value.format)
		};
	} catch {
		return undefined;
	}
}

export function rememberSetup(id: string, body: FormData) {
	const event = kindOf(
		body.get('weapon'),
		body.get('gender'),
		body.get('category'),
		body.get('mode'),
		body.get('format'),
		body.get('participants')
	);
	if (!event) return;
	const { category, mode, format } = event;
	try {
		localStorage.setItem('fency-event-setup:' + id, JSON.stringify({ category, mode, format }));
	} catch {
		// Storage is optional on a shared device.
	}
}
