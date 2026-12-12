// Captain access URL helpers: fetches signed fency.events captain links when online, and falls back
// to fency.local LAN portal & team-code links when hosting or joined to a local server offline.
import type { Team } from '@fency/rules/team';
import { call } from '../organizer.ts';

type CallOrganizer = Parameters<typeof call>[0];
export type CaptainLinksMap = Record<string, { url: string; code: string }>;

export function buildLocalCaptainLinks(
	base: string,
	competitionId: string,
	event: string,
	teams: readonly Team[]
): { portalUrl: string; linksByTeam: CaptainLinksMap } {
	const clean = base.replace(/\/+$/, '');
	const portalUrl = `${clean}/captain/${competitionId}?event=${encodeURIComponent(event)}`;
	const linksByTeam: CaptainLinksMap = {};
	for (const team of teams) {
		if (!team.captainCode) continue;
		linksByTeam[team.id] = {
			code: team.captainCode,
			url: `${clean}/captain/${competitionId}?${new URLSearchParams({
				event,
				team: team.id,
				code: team.captainCode
			})}`
		};
	}
	return { portalUrl, linksByTeam };
}

export async function fetchAllCaptainLinks(
	organizer: CallOrganizer,
	competitionId: string,
	event: string
): Promise<{ portalUrl: string; linksByTeam: CaptainLinksMap } | null> {
	try {
		const res = await call(
			organizer,
			`/competitions/${competitionId}/captain-link?${new URLSearchParams({ event })}`
		);
		if (!res.ok) return null;
		const body: { portalUrl?: string; teams?: CaptainLinksMap } = await res.json();
		return { portalUrl: body.portalUrl ?? '', linksByTeam: body.teams ?? {} };
	} catch {
		return null;
	}
}

export async function fetchOneCaptainLink(
	organizer: CallOrganizer,
	competitionId: string,
	event: string,
	teamId: string,
	code: string
): Promise<{ url?: string; code?: string; portalUrl?: string } | null> {
	try {
		const res = await call(
			organizer,
			`/competitions/${competitionId}/captain-link?${new URLSearchParams({
				event,
				team: teamId,
				code
			})}`
		);
		if (!res.ok) return null;
		const body: { url?: string; code?: string; portalUrl?: string } = await res.json();
		return body;
	} catch {
		return null;
	}
}

export async function sendCaptainInviteEmail(
	organizer: CallOrganizer,
	competitionId: string,
	payload: { event: string; team: string; email: string; code: string }
): Promise<boolean> {
	try {
		const res = await call(organizer, `/competitions/${competitionId}/captain-link`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(payload)
		});
		return res.ok;
	} catch {
		return false;
	}
}
