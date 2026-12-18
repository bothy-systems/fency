import { expect, it } from 'vitest';
import type { MachinesSnapshot, Opp2ClientInfo } from './machines.ts';
import { monitor, testBoard, displaySources } from './piste-monitor.ts';

const now = 200000;
function feed(): MachinesSnapshot {
	const sample = testBoard(['Blue'], 'A', 'B').map((p) => ({ ...p, updatedAt: now }));
	return {
		competitionId: 'a',
		status: undefined,
		opp2Status: undefined,
		data: undefined,
		pistes: [],
		idle: {},
		live: {},
		heardAt: {},
		infoAt: {},
		opp2HeardAt: { Blue: now },
		opp2Live: Object.fromEntries(sample.map((p) => [p.piste, p])),
		opp2Warnings: {},
		logBoard: sample
	};
}
const device = (connId: number, piste: string): Opp2ClientInfo => ({
	connId,
	piste,
	ip: '',
	device: null,
	fwVersion: null,
	connectedAtMs: now,
	lastSeenMs: now,
	clientId: String(connId)
});
it('matches the saved venue and all-piste screens without claiming the screen is online', () => {
	const screens = [
		{ name: 'Wall', id: 'a', pistes: [] },
		{ name: 'Blue TV', id: 'b', pistes: ['blue'] },
		{ name: 'Red TV', id: 'c', pistes: ['Red'] }
	];
	const rows = monitor(feed(), ['BLUE', 'Red'], screens, now);
	expect(rows[0]?.destinations.map((d) => d.name)).toEqual(['Wall', 'Blue TV']);
	expect(rows[0]?.available).toEqual(['Red']);
	expect(rows[0]?.current?.right.name).toBe('A');
});
it('groups competing claims and withholds the ambiguous bout until a conflict clears', () => {
	const snapshot = feed();
	const clients = [device(1, ' BLUE '), device(2, 'Blue')];
	snapshot.opp2Status = {
		clients,
		clientCount: 2,
		mode: 'broker',
		state: 'listening',
		host: '',
		port: 1883,
		addresses: [],
		mdnsHost: null,
		problem: null
	};
	const rows = monitor(snapshot, [], [], now);
	expect(rows).toHaveLength(1);
	expect(rows[0]).toMatchObject({ conflict: true, current: undefined });
	expect(displaySources(snapshot, now)).toEqual([]);
	clients.pop();
	clients.push({ ...device(3, 'Blue'), apparatus: false });
	expect(displaySources(snapshot, now)).toHaveLength(1);
	expect(monitor(snapshot, [], [], now)[0]?.current).toBeDefined();
	snapshot.infoAt = { blue: now };
	expect(monitor(snapshot, [], [], now)[0]).toMatchObject({ dual: true, current: undefined });
});
it('keeps a draw distinct from a stale score even with a newer heartbeat', () => {
	const snapshot = feed();
	snapshot.opp2HeardAt.Blue = now + 91000;
	expect(monitor(snapshot, [], [], now + 91000)[0]).toMatchObject({
		connected: true,
		current: undefined,
		scheduled: { piste: 'Blue' }
	});
	expect(monitor(snapshot, [], [], now + 182000)[0]?.connected).toBe(false);
});
it('keeps the test independent from the live board even before pistes exist', () => {
	expect(testBoard([], 'Right', 'Left')).toMatchObject([
		{ piste: '1', right: { name: 'Right', score: '3' }, left: { name: 'Left', score: '2' } }
	]);
});
it('offers recovery only on a recent, unambiguous machine', () => {
	const snapshot = feed();
	const delivery = { piste: 'Blue', failed: false, sentAt: now, pair: 'Alice · Bob' };
	snapshot.deliveries = { blue: delivery };
	expect(monitor(snapshot, [], [], now)[0]?.delivery).toBeUndefined();
	expect(monitor(snapshot, [], [], now + 3000)[0]?.delivery).toEqual(delivery);
	delivery.failed = true;
	expect(monitor(snapshot, [], [], now)[0]?.delivery).toEqual(delivery);
	expect(monitor(snapshot, [], [], now + 91000)[0]?.delivery).toBeUndefined();
	snapshot.infoAt = { Blue: now };
	expect(monitor(snapshot, [], [], now)[0]?.delivery).toBeUndefined();
});
it('keeps a failed END with the machine bout when the draw has moved on', () => {
	const snapshot = feed();
	const machine = snapshot.opp2Live.Blue;
	if (!machine) throw Error('missing machine');
	snapshot.endingBouts = { blue: { ...machine, state: 'E', context: 'Pool 1 · #1' } };
	snapshot.opp2Warnings.Blue = 'Reply failed';
	const row = monitor(snapshot, [], [], now)[0];
	expect(row?.current?.context).toBe('Pool 1 · #1');
	expect(row?.scheduled).toBeUndefined();
	expect(displaySources(snapshot, now)).toEqual([]);
});
