import { isWeapon, type Weapon } from './events.ts';
import { normalizeClassification, parseClassification } from './usfa.ts';

export function isCalendarDay(value: unknown): value is string {
	if (typeof value !== 'string' || value.startsWith('0000') || !/^\d{4}-\d{2}-\d{2}$/.test(value))
		return false;
	const day = new Date(value);
	return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** USA Fencing Athlete Handbook 2026–27 §2.1.4. A lapse resets the year on 1 August.
 * This projects the last observation. Only the membership list can confirm renewals. */
export function classificationAt(raw: string, day: string) {
	if (!isCalendarDay(day)) return '';
	const normalized = normalizeClassification(raw);
	if (normalized === 'U') return 'U';
	const parsed = parseClassification(normalized);
	if (!parsed?.year || parsed.year > Number(day.slice(0, 4))) return '';
	const season = Number(day.slice(0, 4)) - (day.slice(5) < '08-01' ? 1 : 0);
	const drops = Math.max(0, Math.floor((season - parsed.year) / 4));
	const letter = 'ABCDE'['ABCDE'.indexOf(parsed.letter) + drops];
	return letter ? letter + String(parsed.year + 4 * drops).slice(-2) : 'U';
}

/** A dated report is evidence only. It must never be used as a seeding value by itself. */
export type RatingReport = {
	weapon: Weapon;
	event: string;
	source?: string;
	observed: string;
	asOf: string;
	reported: string;
	effective: string;
};

export function readRatingReport(value: unknown): RatingReport | undefined {
	if (!value || typeof value !== 'object') return;
	const { weapon, event, source, observed, asOf, reported } = value as Partial<RatingReport>;
	if (
		!isWeapon(weapon) ||
		typeof event !== 'string' ||
		!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(event) ||
		!isCalendarDay(observed) ||
		!isCalendarDay(asOf) ||
		observed > asOf ||
		typeof reported !== 'string'
	)
		return;
	const rating = normalizeClassification(reported);
	if (!classificationAt(rating, observed)) return;
	return {
		weapon,
		event,
		...(typeof source === 'string' && source ? { source: source.slice(0, 200) } : {}),
		observed,
		asOf,
		reported: rating,
		effective: classificationAt(rating, asOf)
	};
}

/** Only adjust dated USA classifications supplied for a new entry. Other systems and
 * snapshots from previously saved draws must be left alone. */
export function entryClassification(raw: string, day: string) {
	return isCalendarDay(day) && parseClassification(raw)?.year ? classificationAt(raw, day) : raw;
}
