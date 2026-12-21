import type { standings } from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import { teamMembers } from '@fency/rules/team';

type Standings = NonNullable<ReturnType<typeof standings>>;

export type CertificateItem = {
	key: string;
	place: number;
	recipient: string;
	club: string;
	team?: string;
	nation: string;
};

/**
 * Builds one certificate entry per placed finisher up to `topN` (inclusive, keeping ties).
 * In team events, expands every placing team into one certificate per roster member so each
 * fencer receives an individual award certificate; falls back to a team certificate if no
 * members were recorded.
 */
export function buildCertificates(
	results: Standings,
	options: {
		topN: number | null;
		isTeam: boolean;
		log?: State;
		eventId?: string;
	}
): CertificateItem[] {
	const cutoff = options.topN === null ? Infinity : options.topN;
	const placed = results.places.filter((row) => row.place <= cutoff);
	const items: CertificateItem[] = [];

	for (const row of placed) {
		const entrant = row.fencer;
		if (options.isTeam && options.log && options.eventId) {
			const members = teamMembers(options.log, options.eventId, entrant.id);
			if (members.length) {
				for (const member of members) {
					items.push({
						key: `${entrant.id}:${member.id}`,
						place: row.place,
						recipient: member.name,
						team: entrant.name,
						club: member.club || entrant.club,
						nation: member.nation || entrant.nation
					});
				}
				continue;
			}
		}
		items.push({
			key: entrant.id,
			place: row.place,
			recipient: entrant.name,
			club: entrant.club,
			nation: entrant.nation
		});
	}

	return items;
}
