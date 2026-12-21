// OPP2 §31.5. A retry after a publisher restart cannot rename the tournament back.
import { buildTournamentIdentity, Level3Store } from '../../openpiste/src/level3.ts';
let seq = 0;
let ok = true;
export function announce(n: 6 | 25) {
	if (seq === 0) seq = n;
}
export function rename(reboot: boolean) {
	if (seq <= 0) return;
	const store = new Level3Store();
	const tournament = {
		id: 'open',
		city: 'Paris',
		country: 'FRA',
		start_date: '2026-04-12',
		end_date: '2026-04-14'
	};
	const old = buildTournamentIdentity(
		{ tournament: { ...tournament, name: 'Old' }, competitions: [] },
		seq,
		'2026-04-12T10:00:00Z'
	);
	const fresh = buildTournamentIdentity(
		{ tournament: { ...tournament, name: 'New' }, competitions: [] },
		reboot ? 1 : seq + 1,
		'2026-04-12T10:05:00Z'
	);
	const accepted = store.ingest(old.topic, old.payload) && store.ingest(fresh.topic, fresh.payload);
	store.ingest(old.topic, old.payload);
	ok = accepted && store.tournaments.get('open')?.identity?.tournament.name === 'New';
	seq = -1;
}
export const latestIdentitySurvivesRetry = () => ok;
