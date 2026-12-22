/** ISO calendar dates in the organiser's local time. Calendar arithmetic survives DST changes. */
export function localDay(date: Date) {
	return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function saturday(date: Date, strictlyNext = false) {
	const result = new Date(date);
	const offset = (6 - date.getDay() + 7) % 7;
	result.setDate(date.getDate() + (offset || (strictlyNext ? 7 : 0)));
	return localDay(result);
}

type Period = { starts: string; ends: string };
export function isToday(period: Period, today: string) {
	return period.starts <= today && today <= (period.ends || period.starts);
}

export function duration(period: Period) {
	const days = (Date.parse(period.ends) - Date.parse(period.starts)) / 86400000 + 1;
	return Number.isInteger(days) && days > 0 && days <= 31 ? days : 1;
}

const lastVisitKey = 'fency-last-competition-visit';
export function rememberVisit(id: string) {
	try {
		localStorage.setItem(lastVisitKey, JSON.stringify({ id, at: Date.now() }));
	} catch {
		// Storage is optional. Resume still works through the competition switcher.
	}
}

export function lastVisit(): { id: string; at: number } | undefined {
	try {
		const visit = JSON.parse(localStorage.getItem(lastVisitKey) ?? 'null');
		if (
			typeof visit?.id === 'string' &&
			Number.isFinite(new Date(visit.at).getTime()) &&
			typeof visit.at === 'number'
		)
			return visit;
	} catch {
		// No history on this device.
	}
	return undefined;
}

/** Repeats keep their weekday. A past competition ends yesterday. */
export function setupDay(now: Date, past: boolean, club: boolean, source?: Period, days = 1) {
	const result = new Date(now);
	if (past) {
		result.setDate(
			result.getDate() - (Number.isInteger(days) && days >= 1 && days <= 31 ? days : 1)
		);
	} else if (source?.starts && Number.isFinite(Date.parse(source.starts))) {
		const weekday = new Date(source.starts).getUTCDay();
		result.setDate(result.getDate() + ((weekday - now.getDay() + 7) % 7));
		if (isToday(source, localDay(result)))
			result.setDate(result.getDate() + 7 * Math.ceil(duration(source) / 7));
	} else if (!club) return saturday(now);
	return localDay(result);
}
export function setupPeriod(starts: string, days: number | undefined) {
	if (!starts || !days || !Number.isInteger(days) || days < 1 || days > 31) return;
	const end = new Date(starts);
	if (!Number.isFinite(end.getTime())) return;
	end.setUTCDate(end.getUTCDate() + days - 1);
	return { starts, ends: end.toISOString().slice(0, 10) };
}

/** Suggest a distinct edition without stacking dates when a repeat becomes the template. */
export function repeatName(source: string, start: string, existing: readonly string[]) {
	const base = source.replace(/ · \d{4}-\d{2}-\d{2}(?: \(\d+\))?$/, '');
	const names = new Set(existing);
	for (let edition = 1; ; edition++) {
		const suffix = ' · ' + start + (edition > 1 ? ' (' + edition + ')' : '');
		const stem = base
			.slice(0, 100 - suffix.length)
			.replace(/[\uD800-\uDBFF]$/, '')
			.trimEnd();
		const candidate = stem + suffix;
		if (!names.has(candidate)) return candidate;
	}
}
