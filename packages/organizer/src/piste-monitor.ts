import { fromMessage } from '@fency/cyrano/live';
import type { LivePiste } from '@fency/piste/live';
import type { VenueScreen } from '@fency/rules/pistes';
import type { MachinesSnapshot } from './machines.ts';
import { joinedPeers, pisteActivity, recent } from './venue-activity.ts';
import type { LocalServerStatus } from './lan.ts';

export const CYRANO_LABEL = 'Cyrano';
export const OPENPISTE_LABEL = 'OpenPiste';
const key = (name: string) => name.trim().toLowerCase();
type Feed = Pick<MachinesSnapshot, 'live' | 'infoAt' | 'opp2Live'>;

/** Pick by bout traffic. A later handshake cannot win over a newer scoreboard. */
function sources(feed: Feed) {
	const byName = new Map<string, { protocol: string; machine: LivePiste }>();
	function add(name: string, protocol: string, machine: LivePiste) {
		const previous = byName.get(key(name));
		if (!previous || machine.updatedAt >= previous.machine.updatedAt)
			byName.set(key(name), { protocol, machine });
	}
	for (const [name, message] of Object.entries(feed.live))
		add(name, CYRANO_LABEL, fromMessage(message, feed.infoAt?.[name] ?? 0));
	for (const [name, machine] of Object.entries(feed.opp2Live)) add(name, OPENPISTE_LABEL, machine);
	return byName;
}

/** Keep ambiguous machine data off the display. The draw remains a fallback. */
export function displaySources(feed: MachinesSnapshot, now: number) {
	const inputs = sources(feed);
	return pisteActivity(feed, now).flatMap((c) => {
		const machine = inputs.get(key(c.piste))?.machine;
		return c.active && machine ? [machine] : [];
	});
}
export function monitor(
	feed: MachinesSnapshot,
	saved: string[],
	screens: VenueScreen[],
	now: number
) {
	const inputs = sources(feed);
	const contacts = pisteActivity(feed, now);
	const occupied = new Set(
		contacts.filter((c) => recent(c.latest, now) || c.devices.length).map((c) => key(c.piste))
	);
	const available = saved.filter((p) => !occupied.has(key(p)));
	return contacts.map((c) => {
		const name = key(c.piste);
		const source = inputs.get(name);
		const delivery = c.connected && !c.conflict ? feed.deliveries?.[name] : undefined;
		const scheduled = feed.logBoard.find((p) => key(p.piste) === name);

		// After END the draw may already show the next pair. Keep an outstanding
		// reply with the apparatus bout on the desk only, away from public screens.
		const machine = c.active
			? source?.machine
			: !c.conflict && c.connected
				? feed.endingBouts?.[name]
				: undefined;
		const current =
			machine && machine.state !== 'W' && machine.right.name && machine.left.name
				? machine
				: undefined;
		const destinations = screens.filter(
			(s) => !s.pistes.length || s.pistes.some((p) => key(p) === name)
		);
		const unknown = saved.length > 0 && !saved.some((p) => key(p) === name);
		return {
			...c,
			delivery:
				delivery && (delivery.failed || now - delivery.sentAt >= 3000) ? delivery : undefined,
			protocol: source?.protocol,
			current,
			scheduled: c.warning ? undefined : scheduled,
			unknown,
			destinations,
			available
		};
	});
}

export function tvContacts(host: LocalServerStatus | null, id: string, now: number) {
	if (!host?.running || !id || host.competitionId !== id) return null;
	const screens = joinedPeers(host.sessions).filter((p) => p.role === 'display');
	return {
		total: screens.length,
		active: screens.filter((p) => recent(Date.parse(p.lastSeenAt), now)).length
	};
}

const side = (name: string, score: string) => ({
	name,
	score,
	nation: '',
	status: '',
	yellow: false,
	red: false,
	light: false,
	white: false,
	pcard: ''
});

/** Never insert this sample into the bridge, competition log or publish queue. */
export function testBoard(names: string[], right: string, left: string): LivePiste[] {
	return (names.length ? names : ['1']).map((piste) => ({
		piste,
		state: 'H',
		weapon: '',
		stopwatch: '02:15',
		priority: 'N',
		context: '',
		right: side(right, '3'),
		left: side(left, '2'),
		source: 'log',
		updatedAt: 0
	}));
}
