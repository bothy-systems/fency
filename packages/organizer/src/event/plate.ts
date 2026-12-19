import { normalizeCompetitionFormat, type Gender, type Weapon } from '@fency/rules/events';
import type { EventSummary } from '../data/api.ts';

/** Derived events are individual standard events. The event index ignores fencing mode. */
export function takenCategories(events: EventSummary[], weapon: Weapon, gender: Gender) {
	return new Set(
		events
			.filter(
				(one) =>
					one.weapon === weapon &&
					one.gender === gender &&
					normalizeCompetitionFormat(one.participants, one.format).format === 'standard'
			)
			.map((one) => one.category)
	);
}

/** Reserve space for the suffix even when the source already reaches the 40-character limit. */
export function plateCategory(category: string, taken: ReadonlySet<string>) {
	const base = category.trim().replace(/(?:^|\s+)plate(?:\s+\d+)?$/i, '');
	for (let n = 1; ; n++) {
		const suffix = n === 1 ? 'Plate' : 'Plate ' + n;
		const prefix = base
			.slice(0, 39 - suffix.length)
			.replace(/[\uD800-\uDBFF]$/, '')
			.trimEnd();
		const name = prefix ? prefix + ' ' + suffix : suffix;
		if (!taken.has(name)) return name;
	}
}
