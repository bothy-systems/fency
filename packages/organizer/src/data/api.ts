import type { Exchange } from '../referee-sync.ts';
// Typed API client and domain response shapes for @fency/organizer.
// Replaces untyped read<T>() / send(SubmitEvent) calls across organizer pages and controllers
// with strongly typed methods and automatic QueryCache invalidation.
import type { ActivePrice, PriceTier } from '@fency/rules/entry-pricing';
import type {
	TournamentScope,
	CompetitionFormat,
	CompetitionMode,
	CompetitionParticipants,
	Gender,
	Weapon
} from '@fency/rules/events';
import type { RefundPolicy } from '@fency/rules/refund-policy';
import type {
	Competition,
	CompetitionPerson,
	CompetitionProgress,
	OrganizerClient,
	PayoutAccount,
	Venue
} from '../organizer.ts';

export type ActionResult<T> = { ok: boolean; answer: T };

export type SimpleActionAnswer = {
	problem?: string;
	done?: string;
};

export type EventSummary = {
	id: string;
	weapon: Weapon;
	gender: Gender;
	category: string;
	mode?: CompetitionMode;
	participants?: CompetitionParticipants;
	format?: CompetitionFormat;
};

/** A competition as its page has it from the API (GET /tournaments/[id]/competitions/[competition]). */
export type EventData = {
	competition: Competition;
	event: EventSummary;
	events?: EventSummary[];
	payments?: Record<string, 'paid' | 'free' | 'refunded' | 'disputed'>;
	bf: boolean;
	referees: {
		id: string;
		label: string;
		club: string;
		division?: string;
		nation?: string;
		licence?: string;
		category?: string;
		weapons?: string;
		here: boolean;
		rosterOnly?: boolean;
	}[];
};

export type ListedCompetition = Competition & { events?: EventSummary[] };

export type CompetitionsListData = {
	competitions: ListedCompetition[];
	refereeing: Competition[];
};

export type CompetitionEventSummary = EventSummary & {
	uploaded: boolean;
	progress?: CompetitionProgress;
};

export type CompetitionDetailData = {
	aliases?: Record<string, string[]>;
	competition: Competition;
	events: CompetitionEventSummary[];
	organisers: CompetitionPerson[];
	referees: CompetitionPerson[];
	categories: string[];
};

export type CompetitionFormAnswer = {
	problem?: string;
	removing?: string;
	inviting?: string;
	refereeing?: string;
	changing?: Record<string, string>;
};

export type CompetitionActionAnswer = CompetitionFormAnswer & {
	conflict?: boolean;
	id?: string;
	done?: string;
	gone?: boolean;
};

export type AuthAnswer = {
	problem?: string;
	token?: string;
	account?: import('../organizer.ts').Account;
	/** The proof's id from /sign-in, sent back with the code so it binds to that one proof. */
	ticket?: string;
};

export type CreateCompetitionAnswer = {
	id: string;
	name?: string;
	venue?: string;
	country?: string | null;
	scope?: TournamentScope;
	starts?: string;
	ends?: string;
	over?: boolean;
	problem?: string;
};

export type EntryPayoutOption = {
	id: string;
	name: string;
	country: string;
	currency: string;
	stripeReady: boolean;
};

export type EntryEventConfig = {
	id: string;
	weapon: Weapon;
	gender: Gender;
	category: string;
	entryFee: number | null;
	priceTiers: PriceTier[] | null;
	capacity: number | null;
	waitlistEnabled: boolean;
	waitlistMode: 'automatic' | 'manual';
	offerHours: number;
	activePrice: ActivePrice | null;
	counts: { confirmed: number; pending: number; offered: number; waitlisted: number };
};

export type EntrySettingsData = {
	settings: {
		payoutAccount: string | null;
		entriesOpenAt: string | null;
		entriesCloseAt: string | null;
		currency: string;
		contactEmail: string;
		entryNote: string;
		refundPolicy: RefundPolicy;
	};
	attachedPayout: (EntryPayoutOption & { ownedByMe: boolean }) | null;
	payoutAccounts: EntryPayoutOption[];
	events: EntryEventConfig[];
	stripeOn: boolean;
	stripeStub: boolean;
};

export type RegistrationItem = {
	id: string;
	orderId: string | null;
	eventId: string;
	status: string;
	refundStatus: string;
	priceTier: string;
	amount: number;
	refunded: number;
	refundRequestedAmount: number | null;
	offerExpiresAt: string | null;
	given: string;
	family: string;
	club: string;
	nation: string;
	payerEmail: string;
	withdrawalReason: string;
	refundNote: string;
	weapon: Weapon;
	gender: Gender;
	category: string;
	disputeStatus: string | null;
};

export type AttentionOrder = {
	id: string;
	status: string;
	payerEmail: string;
	total: number;
	refunded: number;
	currency: string;
	needsAttention: boolean;
	disputeId: string | null;
	disputeStatus: string | null;
};

export type UnconfirmedRegistration = RegistrationItem & {
	orderId: string;
	created: string;
	canResend: boolean;
	expired: boolean;
};

export type RegistrationsData = {
	currency: string;
	totals: {
		gross: number;
		refunded: number;
		platformFee: number;
		net: number;
		confirmed: number;
		waitlisted: number;
		offered: number;
		pendingRefunds: number;
		unconfirmed?: number;
	};
	events: { id: string; weapon: Weapon; gender: Gender; category: string }[];
	registrations: RegistrationItem[];
	unconfirmed?: UnconfirmedRegistration[];
	waitlist: RegistrationItem[];
	refundRequests: RegistrationItem[];
	attentionOrders: AttentionOrder[];
};

export type VenuesListData = { venues: Venue[] };
export type VenueDetailData = { venue: Venue; competitions: Competition[] };
export type VenueActionAnswer = { problem?: string; done?: string; gone?: boolean };
export type CreateVenueAnswer = {
	id: string;
	name?: string;
	country?: string | null;
	jurisdiction?: string | null;
	pistes?: string[];
	problem?: string;
};

export type PayoutsListData = { payouts: PayoutAccount[] };
export type PayoutDetailData = { payout: PayoutAccount; stripeOn: boolean; stripeStub: boolean };
export type PayoutActionAnswer = {
	problem?: string;
	done?: string;
	gone?: boolean;
	url?: string;
	payout?: PayoutAccount;
};
export type CreatePayoutAnswer = {
	id: string;
	name?: string;
	country?: string;
	currency?: string;
	problem?: string;
};

/**
 * Computes a primitive cache-scope key from the organizer's active account, token, and LAN
 * client binding so Resource instances recreate and clear stale data when auth or LAN client
 * scope changes, without unmounting views when toggling host mode on this laptop.
 */
export function organizerScope(organizer: OrganizerClient, _competitionId?: string): string {
	const lan = organizer.lan?.();
	const client = lan?.mode === 'client' ? lan : null;
	return `${organizer.account()?.id ?? ''}|${organizer.token() ?? ''}|${client?.mode ?? ''}|${client?.base ?? ''}|${client?.token ?? ''}`;
}

/** Extracts a FormData payload (including the clicked submitter's name/value) from a SubmitEvent. */
export function formPayload(
	event: SubmitEvent,
	extra?: Record<string, string>
): { form: HTMLFormElement; body: FormData } {
	event.preventDefault();
	if (!(event.currentTarget instanceof HTMLFormElement)) throw new Error('Not a form');
	const body = new FormData(event.currentTarget, event.submitter);
	if (extra) {
		for (const [name, value] of Object.entries(extra)) body.set(name, value);
	}
	return { form: event.currentTarget, body };
}

export type InvalidateTags<T> = readonly string[] | ((answer: T) => readonly string[]);

export type OrganizerApiTransport = {
	read<T>(path: string): Promise<T>;
	post<T>(path: string, body: FormData, tags?: InvalidateTags<T>): Promise<ActionResult<T>>;
	request?(path: string, init?: RequestInit): Promise<Response>;
};

const withExtra = (body: FormData, extra: Record<string, string>): FormData => {
	for (const [name, value] of Object.entries(extra)) body.set(name, value);
	return body;
};

const jsonRequest = async <T>(
	transport: OrganizerApiTransport,
	path: string,
	body: object,
	method = 'POST',
	bearer?: string
): Promise<ActionResult<T>> => {
	if (!transport.request) throw new Error('Request transport unavailable');
	const response = await transport.request(path, {
		method,
		headers: {
			'content-type': 'application/json',
			...(bearer ? { authorization: `Bearer ${bearer}` } : {})
		},
		body: JSON.stringify(body)
	});
	const answer: T = await response.json();
	return { ok: response.ok, answer };
};

export function createOrganizerApi(transport: OrganizerApiTransport) {
	return {
		syncDirectory: (body: Exchange) => jsonRequest<Exchange>(transport, '/me/referees', body),
		competitions: {
			list: () => transport.read<CompetitionsListData>('/tournaments'),
			get: (id: string) => transport.read<CompetitionDetailData>(`/tournaments/${id}`),
			getEvent: (competitionId: string, eventId: string) =>
				transport.read<EventData>(`/tournaments/${competitionId}/competitions/${eventId}`),
			prefetchEvents: (competitionId: string, eventIds: readonly string[]) => {
				for (const eventId of eventIds) {
					void transport
						.read(`/tournaments/${competitionId}/competitions/${eventId}`)
						.catch(() => {});
				}
			},
			create: (body: FormData) =>
				transport.post<CreateCompetitionAnswer>('/tournaments', body, ['competitions']),
			action: (id: string, action: string, body: FormData) =>
				transport.post<CompetitionActionAnswer>(
					`/tournaments/${id}`,
					withExtra(body, { action }),
					(answer) =>
						answer?.gone
							? ['competitions', 'venues']
							: ['competitions', `competition:${id}`, 'venues']
				),
			getEntries: (id: string) => transport.read<EntrySettingsData>(`/tournaments/${id}/entries`),
			saveEntries: (id: string, action: string, body: FormData, extra?: Record<string, string>) =>
				transport.post<SimpleActionAnswer>(
					`/tournaments/${id}/entries`,
					withExtra(body, { action, ...extra }),
					[`entries:${id}`, `competition:${id}`]
				),
			getRegistrations: (id: string) =>
				transport.read<RegistrationsData>(`/tournaments/${id}/registrations`),
			registrationAction: (
				id: string,
				action: string,
				body: FormData,
				extra?: Record<string, string>
			) =>
				transport.post<SimpleActionAnswer>(
					`/tournaments/${id}/registrations`,
					withExtra(body, { action, ...extra }),
					[`registrations:${id}`, `entries:${id}`, `competition:${id}`]
				)
		},
		venues: {
			list: () => transport.read<VenuesListData>('/venues'),
			get: (id: string) => transport.read<VenueDetailData>(`/venues/${id}`),
			create: (body: FormData) => transport.post<CreateVenueAnswer>('/venues', body, ['venues']),
			action: (id: string, action: string, body: FormData) =>
				transport.post<VenueActionAnswer>(`/venues/${id}`, withExtra(body, { action }), (answer) =>
					answer?.gone ? ['venues', 'competitions'] : ['venues', `venue:${id}`, 'competitions']
				)
		},
		payouts: {
			list: () => transport.read<PayoutsListData>('/payouts'),
			get: (id: string, connected = false) =>
				transport.read<PayoutDetailData>(`/payouts/${id}${connected ? '?connected=1' : ''}`),
			create: (body: FormData) => transport.post<CreatePayoutAnswer>('/payouts', body, ['payouts']),
			action: (id: string, action: string, body: FormData) =>
				transport.post<PayoutActionAnswer>(
					`/payouts/${id}`,
					withExtra(body, { action }),
					(answer) => (answer?.gone || answer?.url ? ['payouts'] : ['payouts', `payout:${id}`])
				)
		},
		lookup: {
			clubs: async (nation: string): Promise<string[] | null> => {
				if (!transport.request) return null;
				const response = await transport.request(
					`/lookup/clubs?nation=${encodeURIComponent(nation)}`
				);
				if (!response.ok) return null;
				try {
					const body: unknown = await response.json();
					if (
						typeof body === 'object' &&
						body !== null &&
						'clubs' in body &&
						Array.isArray(body.clubs)
					) {
						return body.clubs.filter((item): item is string => typeof item === 'string');
					}
					return null;
				} catch {
					return null;
				}
			},
			query: (path: string, kind: { weapon: Weapon; gender: Gender; category: string }) => {
				if (!transport.request) throw new Error('Request transport unavailable');
				const params = new URLSearchParams({
					weapon: kind.weapon,
					gender: kind.gender,
					category: kind.category
				});
				return transport.request(`/lookup${path}${path.includes('?') ? '&' : '?'}${params}`);
			}
		},
		auth: {
			sendCode: (email: string) => jsonRequest<AuthAnswer>(transport, '/sign-in', { email }),
			verifyCode: (email: string, code: string, ticket?: string) =>
				jsonRequest<AuthAnswer>(transport, '/sign-in/code', { email, code, ticket }),
			signInWithPassword: (email: string, password: string) =>
				jsonRequest<AuthAnswer>(transport, '/sign-in/password', { email, password }),
			setName: (token: string, name: string) =>
				jsonRequest<AuthAnswer>(transport, '/me', { name }, 'PATCH', token)
		}
	};
}

export type OrganizerApi = ReturnType<typeof createOrganizerApi>;
