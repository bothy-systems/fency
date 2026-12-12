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
