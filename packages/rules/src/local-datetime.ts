// Local wall-clock <-> UTC ISO-8601 conversions for HTML datetime-local inputs and
// unambiguous local timezone labels for organisers and fencers worldwide.

const pad2 = (value: number) => String(value).padStart(2, '0');

/**
 * Formats an ISO-8601 timestamp into a local wall-clock `YYYY-MM-DDTHH:MM` string
 * suitable for `<input type="datetime-local">`, using the runtime's local timezone.
 */
export function isoToLocalInput(iso: string | null | undefined): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (!Number.isFinite(date.getTime())) return '';
	return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Parses a `<input type="datetime-local">` local wall-clock value (`YYYY-MM-DDTHH:MM` or
 * `YYYY-MM-DDTHH:MM:SS`) into a UTC ISO-8601 string. Inputs that already carry an explicit
 * timezone offset (`Z` or `±HH:MM`) are parsed directly without re-applying local offset.
 */
export function localInputToIso(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	const bare = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
	if (bare) {
		const year = Number(bare[1]);
		const month = Number(bare[2]);
		const day = Number(bare[3]);
		const hour = Number(bare[4]);
		const minute = Number(bare[5]);
		const second = Number(bare[6] ?? '0');
		const local = new Date(year, month - 1, day, hour, minute, second);
		if (
			!Number.isFinite(local.getTime()) ||
			local.getFullYear() !== year ||
			local.getMonth() !== month - 1 ||
			local.getDate() !== day
		) {
			return null;
		}
		return local.toISOString();
	}
	const parsed = Date.parse(trimmed);
	return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Returns the runtime's short timezone label (e.g. `EST`, `PST`, `GMT`, `CET`, `JST`)
 * for displaying next to local date/time inputs and deadlines.
 */
export function localTimezoneLabel(locale = 'en-GB', reference: Date = new Date()): string {
	try {
		const parts = new Intl.DateTimeFormat(locale, { timeZoneName: 'short' }).formatToParts(
			reference
		);
		const name = parts.find((part) => part.type === 'timeZoneName')?.value?.trim();
		if (name) return name;
	} catch {
		// Fall through to resolvedOptions.
	}
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
	} catch {
		return 'UTC';
	}
}

/**
 * Formats an ISO-8601 deadline timestamp in the viewer's locale and local timezone,
 * including time and short timezone label when rendered in a browser context.
 */
export function formatLocalDeadline(iso: string, locale = 'en-GB', includeTime = false): string {
	const date = new Date(iso);
	if (!Number.isFinite(date.getTime())) return '';
	if (!includeTime) {
		return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
	}
	return date.toLocaleString(locale, {
		day: 'numeric',
		month: 'short',
		hour: 'numeric',
		minute: '2-digit',
		timeZoneName: 'short'
	});
}
