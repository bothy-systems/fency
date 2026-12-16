// The organiser's pages before anyone signs in: competitions, venues and their events kept on
// this device, answering the same requests fency.events' API does (./organizer.ts sends them
// here), so every page works the same. What happens in them is the log, kept here as it always
// is (./laptop.ts), under this device's name rather than an account's. Signing in takes them to
// fency.events (claimLocal) to sync across devices and publish.
import { localDay } from './competition-start.ts';
import { DEFAULT_TEN_TOUCH_ROUNDS, formatWrite } from '@fency/rules/competition';
import { readDetails } from '@fency/rules/details';
import { randomId } from '@fency/rules/id';
import { Log } from '@fency/rules/log';
import { readPistes, readScreen } from '@fency/rules/pistes';
import { DEFAULT_TEAM_ROUNDS } from '@fency/rules/team';
import { useI18n } from './i18n/index.ts';
import {
	categoriesForCountry,
	isGender,
	isTenTouchCategory,
	isWeapon,
	kindOf,
	normalizeEventFormat,
	slug,
	type EventFormat,
	type EventMode,
	type EventParticipants,
	type Gender,
	type Weapon
} from '@fency/rules/events';
import type { Competition, Venue } from './organizer.ts';
import { open } from './store.ts';
import { vaultDeleteCompetition } from './vault.ts';

/** Whose the log's entries are before signing in: `local.<page>/000001`. */
export const LOCAL = 'local';

type Event = {
	id: string;
	weapon: Weapon;
	gender: Gender;
	category: string;
	mode?: EventMode;
	participants?: EventParticipants;
	format?: EventFormat;
};
type Kept = Competition & { events: Event[]; removedEvents?: Event[] };

// As in the server's event index, changing the fencing mode does not create another event.
const sameEvent = (one: Event, kind: NonNullable<ReturnType<typeof kindOf>>) => {
	const norm = normalizeEventFormat(one.participants, one.format);
	return (
		one.weapon === kind.weapon &&
		one.gender === kind.gender &&
		one.category === kind.category &&
		norm.participants === kind.participants &&
		norm.format === kind.format
	);
};
type I18n = Pick<ReturnType<typeof useI18n>, 't' | 'title'>;

const KEY = 'fency-local';
const competitions = (): Kept[] => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '[]');
	} catch {
		return [];
	}
};
const keep = (all: Kept[]) => localStorage.setItem(KEY, JSON.stringify(all));

const VENUES_OLD = 'fency-local-venues';
const VENUES_KEY = 'fency-local-venues-v2';
const named = (venue: string) => venue.trim().toLowerCase();

/** Saved local venues, migrating any legacy name -> pistes map on first read. */
const localVenues = (): Venue[] => {
	try {
		const raw = localStorage.getItem(VENUES_KEY);
		if (raw) {
			const parsed: Venue[] = JSON.parse(raw);
			if (Array.isArray(parsed)) return parsed;
		}
		const legacy = localStorage.getItem(VENUES_OLD);
		if (legacy) {
			const map: Record<string, unknown> = JSON.parse(legacy);
			if (map && typeof map === 'object' && !Array.isArray(map)) {
				const migrated: Venue[] = Object.entries(map).map(([name, pistes]) => ({
					id: randomId(),
					name,
					country: null,
					slug: slug(name) || 'venue',
					pistes: Array.isArray(pistes)
						? pistes.filter((p): p is string => typeof p === 'string')
						: [],
					screens: []
				}));
				localStorage.setItem(VENUES_KEY, JSON.stringify(migrated));
				return migrated;
			}
		}
		return [];
	} catch {
		return [];
	}
};
const keepVenues = (all: Venue[]) => localStorage.setItem(VENUES_KEY, JSON.stringify(all));
const venueByName = (name: string) => localVenues().find((one) => named(one.name) === named(name));
const listedCompetition = ({ removedEvents: _removed, ...one }: Kept) => ({
	...one,
	place: venueByName(one.venue)?.id ?? null
});
const pistesAt = (venue: string) => venueByName(venue)?.pistes ?? [];
const change = (id: string, changed: (one: Kept) => Kept | null) =>
	keep(competitions().flatMap((one) => (one.id === id ? (changed(one) ?? []) : [one])));
const changeVenue = (id: string, changed: (one: Venue) => Venue | null) =>
	keepVenues(localVenues().flatMap((one) => (one.id === id ? (changed(one) ?? []) : [one])));

const answer = (body: unknown, status = 200) => Response.json(body, { status });
const days = ({ starts, ends }: { starts: string; ends: string }) =>
	String(Math.round((Date.parse(ends) - Date.parse(starts)) / 86_400_000) + 1);
/** Whether the event has anything in the log yet: its fencers, its draw, its scores. */
const fencedIn = async (competition: string, event: string) =>
	(await (await open(`competition-${competition}`)).all()).some((entry) =>
		entry.key.startsWith(`event/${event}/`)
	);

function handleVenues(path: string, posted: boolean, form: FormData, { t }: I18n): Response {
	const [, , id] = path.split(/[/?]/);
	if (path === '/venues') {
		if (!posted)
			return answer({
				venues: localVenues().toSorted((a, b) =>
					a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
				)
			});
		const name = String(form.get('name') ?? '').trim();
		const country =
			String(form.get('country') ?? '')
				.trim()
				.toUpperCase() || null;
		const jurisdiction =
			String(form.get('jurisdiction') ?? '')
				.trim()
				.toLowerCase() || null;
		const pistes = readPistes(String(form.get('pistes') ?? ''));
		if (!name || name.length > 200)
			return answer(
				{ name, country, jurisdiction, pistes, problem: t('venue_name_required') },
				400
			);
		if (venueByName(name))
			return answer({ name, country, jurisdiction, pistes, problem: t('venue_name_taken') }, 400);
		const made: Venue = {
			id: randomId(),
			name,
			country,
			jurisdiction,
			slug: slug(name) || 'venue',
			pistes,
			screens: []
		};
		keepVenues([...localVenues(), made]);
		return answer({ id: made.id, venue: made });
	}
	const venue = localVenues().find((one) => one.id === id);
	if (!venue) return answer({ gone: true }, 404);
	if (!posted) {
		const all = competitions().map(listedCompetition);
		const linked = all.filter((one) => one.place === venue.id);
		const others = all.filter((one) => one.place !== venue.id);
		return answer({ venue, competitions: [...linked, ...others] });
	}
	const action = form.get('action');
	if (action === 'details') {
		const name = String(form.get('name') ?? '').trim();
		const country =
			String(form.get('country') ?? '')
				.trim()
				.toUpperCase() || null;
		const jurisdiction = form.has('jurisdiction')
			? String(form.get('jurisdiction') ?? '')
					.trim()
					.toLowerCase() || null
			: (venue.jurisdiction ?? null);
		const pistes = form.has('pistes') ? readPistes(String(form.get('pistes') ?? '')) : venue.pistes;
		if (!name || name.length > 200) return answer({ problem: t('venue_name_required') }, 400);
		const clash = localVenues().find(
			(one) => one.id !== venue.id && named(one.name) === named(name)
		);
		if (clash) return answer({ problem: t('venue_name_taken') }, 400);
		const updated = { ...venue, name, country, jurisdiction, pistes };
		changeVenue(venue.id, () => updated);
		if (named(venue.name) !== named(name)) {
			keep(
				competitions().map((one) =>
					named(one.venue) === named(venue.name) ? { ...one, venue: name } : one
				)
			);
		}
		return answer({ done: 'changed', venue: updated });
	}
	if (action === 'link_competition') {
		const competitionId = String(form.get('competitionId') ?? '').trim();
		const target = competitions().find((one) => one.id === competitionId);
		if (!target) return answer({ problem: t('not_found_e3ebaa') }, 404);
		change(target.id, (one) => ({
			...one,
			venue: venue.name,
			...(!one.country && venue.country ? { country: venue.country } : {}),
			...(!one.jurisdiction && venue.jurisdiction ? { jurisdiction: venue.jurisdiction } : {})
		}));
		return answer({ done: 'linked' });
	}
	if (action === 'pistes') {
		const pistes = readPistes(String(form.get('pistes') ?? ''));
		const updated = { ...venue, pistes };
		changeVenue(venue.id, () => updated);
		return answer({ done: 'pistes', venue: updated });
	}
	if (action === 'add_screen') {
		if (venue.screens.length >= 20) return answer({ problem: t('venue_screens_limit') }, 400);
		const screen = readScreen(
			String(form.get('name') ?? ''),
			String(form.get('pistes') ?? ''),
			form.get('mirror') === 'yes',
			randomId().slice(0, 8)
		);
		if (!screen) return answer({ problem: t('venue_screen_name_required') }, 400);
		const updated = { ...venue, screens: [...venue.screens, screen] };
		changeVenue(venue.id, () => updated);
		return answer({ done: 'screen_added', venue: updated });
	}
	if (action === 'remove_screen') {
		const screenId = String(form.get('id') ?? '');
		const updated = { ...venue, screens: venue.screens.filter((one) => one.id !== screenId) };
		changeVenue(venue.id, () => updated);
		return answer({ done: 'screen_removed', venue: updated });
	}
	if (action === 'delete') {
		if (form.get('sure') !== 'yes') return answer({ problem: t('tick_the_box_242ca2') }, 400);
		changeVenue(venue.id, () => null);
		return answer({ gone: true });
	}
	return answer({ problem: t('not_found_e3ebaa') }, 400);
}

/** Answers a request to the API (its path under /api) from what's kept on this device. */
export async function local(path: string, init: RequestInit, i18n: I18n): Promise<Response> {
	const { t, title } = i18n;
	const form = init.body instanceof FormData ? init.body : new FormData();
	const posted = init.method === 'POST';
	if (path === '/venues' || path.startsWith('/venues/'))
		return handleVenues(path, posted, form, i18n);

	const [, , id, , event] = path.split(/[/?]/);
	const competition = competitions().find((one) => one.id === id);

	if (path === '/competitions') {
		if (!posted)
			return answer({
				competitions: competitions().map(listedCompetition),
				refereeing: []
			});
		const { details, problem } = readDetails(
			form,
			t,
			form.has('over') ? '1900-01-01' : localDay(new Date())
		);
		if (problem) return answer({ ...details, problem }, 400);
		const made: Kept = {
			...details,
			id: randomId(),
			slug: '',
			published: false,
			test: false,
			events: []
		};
		keep([...competitions(), made]);
		return answer({ id: made.id });
	}
	if (!competition) return answer({ gone: true }, 404);
	const { events, removedEvents = [], ...stored } = competition;
	const matched = venueByName(stored.venue);
	const shown = { ...stored, place: matched?.id ?? null, pistes: matched?.pistes ?? [] };
	if (path.endsWith('/log'))
		return answer({ entries: [], next: 0, events: events.map((one) => one.id) });
	if (event) {
		const found = events.find((one) => one.id === event);
		return found
			? answer({ competition: shown, event: found, events, bf: true, referees: [] })
			: answer({}, 404);
	}
	if (!posted)
		return answer({
			competition: shown,
			events: events.map((one) => ({ ...one, uploaded: false })),
			organisers: [],
			referees: [],
			categories: categoriesForCountry(stored.country)
		});

	const action = form.get('action');
	if (action === 'add') {
		const file = form.get('results');
		if (file instanceof File && file.size > 0) return answer({ problem: t('sign_in_needed') }, 400);
		if (!isWeapon(form.get('weapon')) || !isGender(form.get('gender')))
			return answer({ problem: t('choose_a_weapon_37bba1') }, 400);
		const kind = kindOf(
			form.get('weapon'),
			form.get('gender'),
			form.get('category'),
			form.get('mode'),
			form.get('format'),
			form.get('participants')
		);
		if (!kind) return answer({ problem: t('give_the_age_cb7201') }, 400);
		if (events.some((one) => sameEvent(one, kind)))
			return answer({ problem: t('already_has_event', { event: title(kind) }) }, 400);
		// The vault's entries are keyed by event id. Reuse that address without reseeding the rounds.
		const restored = removedEvents.find((one) => sameEvent(one, kind));
		const added = { id: restored?.id ?? randomId(), ...kind };
		change(competition.id, (one) => ({
			...one,
			events: [...one.events, added],
			removedEvents: one.removedEvents?.filter((kept) => kept.id !== added.id)
		}));
		if (restored) return answer({ done: 'added', id: added.id });
		if (added.participants === 'team') {
			const store = await open(`competition-${competition.id}`);
			const localLog = new Log(`${LOCAL}.init`, await store.all());
			const [key, value] = formatWrite(added.id, DEFAULT_TEAM_ROUNDS);
			await store.add([localLog.write(key, value)]);
		} else if (added.format === 'standard' && isTenTouchCategory(added.category)) {
			const store = await open(`competition-${competition.id}`);
			const localLog = new Log(`${LOCAL}.init`, await store.all());
			const [key, value] = formatWrite(added.id, DEFAULT_TEN_TOUCH_ROUNDS);
			await store.add([localLog.write(key, value)]);
		}
		return answer({ done: 'added', id: added.id });
	}
	if (action === 'remove') {
		const removing = String(form.get('id') ?? '');
		if (form.get('sure') !== 'yes' && (await fencedIn(competition.id, removing)))
			return answer({ removing }, 400);
		change(competition.id, (one) => ({
			...one,
			events: one.events.filter((kept) => kept.id !== removing),
			removedEvents: [
				...(one.removedEvents ?? []),
				...one.events.filter((kept) => kept.id === removing)
			]
		}));
		return answer({ done: 'removed' });
	}
	if (action === 'rename') {
		const renaming = events.find((one) => one.id === form.get('id'));
		if (!renaming) return answer({ done: 'changed' });
		const kind = kindOf(
			renaming.weapon,
			renaming.gender,
			form.get('category'),
			renaming.mode,
			renaming.format,
			renaming.participants
		);
		if (!kind) return answer({ problem: t('give_the_age_cb7201') }, 400);
		if ([...events, ...removedEvents].some((one) => one.id !== renaming.id && sameEvent(one, kind)))
			return answer({ problem: t('already_has_event', { event: title(kind) }) }, 400);
		change(competition.id, (one) => ({
			...one,
			events: one.events.map((kept) => (kept.id === renaming.id ? { ...kept, ...kind } : kept))
		}));
		return answer({ done: 'changed' });
	}
	if (action === 'change') {
		const today = new Date().toISOString().slice(0, 10);
		const { details, problem } = readDetails(
			form,
			t,
			competition.starts < today ? competition.starts : today
		);
		if (problem) return answer({ changing: details, problem }, 400);
		change(competition.id, (one) => ({ ...one, ...details }));
		return answer({ done: 'changed' });
	}
	if (action === 'pistes') {
		if (!competition.venue.trim()) return answer({ problem: t('pistes_need_venue') }, 400);
		const pistes = readPistes(String(form.get('pistes') ?? ''));
		const existing = venueByName(competition.venue);
		if (existing) {
			changeVenue(existing.id, (one) => ({ ...one, pistes }));
		} else {
			keepVenues([
				...localVenues(),
				{
					id: randomId(),
					name: competition.venue.trim(),
					country: competition.country ?? null,
					slug: slug(competition.venue) || 'venue',
					pistes,
					screens: []
				}
			]);
		}
		return answer({ done: 'pistes' });
	}
	if (action === 'venue') {
		const venueId = String(form.get('venueId') ?? '').trim();
		if (!venueId) {
			change(competition.id, (one) => ({ ...one, venue: '' }));
			return answer({ done: 'venue' });
		}
		const found = localVenues().find((one) => one.id === venueId);
		if (!found) return answer({ problem: t('not_found_e3ebaa') }, 404);
		change(competition.id, (one) => ({
			...one,
			venue: found.name,
			...(!one.country && found.country ? { country: found.country } : {}),
			...(!one.jurisdiction && found.jurisdiction ? { jurisdiction: found.jurisdiction } : {})
		}));
		return answer({ done: 'venue' });
	}
	if (action === 'quick_venue') {
		const name = competition.venue.trim();
		if (!name) return answer({ problem: t('pistes_need_venue') }, 400);
		if (!venueByName(name)) {
			keepVenues([
				...localVenues(),
				{
					id: randomId(),
					name,
					country: competition.country ?? null,
					jurisdiction: competition.jurisdiction ?? null,
					slug: slug(name) || 'venue',
					pistes: pistesAt(name),
					screens: []
				}
			]);
		}
		return answer({ done: 'venue' });
	}
	if (action === 'delete') {
		if (form.get('sure') !== 'yes') return answer({ problem: t('tick_the_box_242ca2') }, 400);
		try {
			await vaultDeleteCompetition(competition.id);
		} catch (err) {
			return answer({ problem: err instanceof Error ? err.message : String(err) }, 400);
		}
		change(competition.id, () => null);
		indexedDB.deleteDatabase(`competition-${competition.id}`);
		return answer({ gone: true });
	}
	// Publishing, organisers, referees: each is other people, through fency.events.
	return answer({ problem: t('sign_in_needed') }, 400);
}

/** Whether anything is kept here, waiting for an account to take it. */
export const hasLocal = () => competitions().length > 0 || localVenues().length > 0;

/** Registers or updates a competition + events locally (used when restoring a .fency backup offline). */
export function upsertLocalCompetition(
	competition: Record<string, unknown>,
	rawEvents: Record<string, unknown>[]
): void {
	const id = typeof competition.id === 'string' ? competition.id : '';
	if (!id) return;
	const events: Event[] = rawEvents.flatMap((ev) => {
		const evId = typeof ev.id === 'string' ? ev.id : '';
		if (!evId || !isWeapon(ev.weapon) || !isGender(ev.gender)) return [];
		const category =
			typeof ev.category === 'string' && ev.category.trim() ? ev.category.trim() : 'Open';
		const kind = kindOf(
			ev.weapon,
			ev.gender,
			category,
			typeof ev.mode === 'string' ? ev.mode : null,
			typeof ev.format === 'string' ? ev.format : null,
			typeof ev.participants === 'string' ? ev.participants : null
		);
		if (!kind) return [];
		return [{ id: evId, ...kind }];
	});
	const today = new Date().toISOString().slice(0, 10);
	const starts =
		typeof competition.starts === 'string' && competition.starts ? competition.starts : today;
	const ends = typeof competition.ends === 'string' && competition.ends ? competition.ends : starts;
	const made: Kept = {
		id,
		name:
			typeof competition.name === 'string' && competition.name
				? competition.name
				: 'Restored competition',
		slug: typeof competition.slug === 'string' ? competition.slug : '',
		starts,
		ends,
		venue: typeof competition.venue === 'string' ? competition.venue : '',
		country: typeof competition.country === 'string' ? competition.country : null,
		published: Boolean(competition.published),
		test: Boolean(competition.test),
		events
	};
	const existing = competitions();
	const next = existing.some((one) => one.id === id)
		? existing.map((one) => (one.id === id ? made : one))
		: [...existing, made];
	keep(next);
}

/**
 * Takes what was set up on this device to fency.events, now that `account` is signed in: each
 * venue, then each competition with its events, under the same ids, and its log's entries as the
 * account's, to be sent as any are.
 */
export async function claimLocal(
	account: string,
	post: (path: string, body: FormData) => Promise<Response>
) {
	await Promise.all(
		localVenues().map(async (venue) => {
			const body = new FormData();
			body.set('id', venue.id);
			body.set('name', venue.name);
			body.set('country', venue.country ?? '');
			body.set('jurisdiction', venue.jurisdiction ?? '');
			body.set('pistes', venue.pistes.join('\n'));
			body.set('screens', JSON.stringify(venue.screens));
			const response = await post('/venues', body).catch(() => null);
			if (response?.ok || response?.status === 400) changeVenue(venue.id, () => null);
		})
	);
	await Promise.all(
		competitions().map(async ({ events, ...competition }) => {
			const body = new FormData();
			for (const name of ['id', 'name', 'venue', 'starts'] as const)
				body.set(name, competition[name]);
			body.set('country', competition.country ?? '');
			body.set('jurisdiction', competition.jurisdiction ?? '');
			body.set('scope', competition.scope ?? 'tournament');
			body.set('days', days(competition));
			body.set('events', JSON.stringify(events));
			body.set('pistes', pistesAt(competition.venue).join('\n'));
			const response = await post('/competitions', body).catch(() => null);
			if (!response?.ok) return;
			await (await open(`competition-${competition.id}`)).rename(`${LOCAL}.`, `${account}.`);
			change(competition.id, () => null);
		})
	);
}
