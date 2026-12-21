// A half-open allocation spanning midnight. Compare with a minute-by-minute independent oracle.
import { availability } from '../../rules/src/resources.ts';
let first = -1;
let ok = true;
export function book(at: 0 | 1 | 2 | 3 | 4) {
	if (first === -1) first = at;
}
export function request(second: 0 | 1 | 2 | 3 | 4, capacity: 1 | 2 | 3) {
	if (first < 0) return;
	const piste = { kind: 'piste' as const, label: '1', capacity };
	const slots = ['23:30', '23:45', '00:00', '00:15', '00:30'];
	const bookings = [first, second].map((i) => ({
		slot: { date: i < 2 ? '2028-02-29' : '2028-03-01', time: slots[i], minutes: 30 },
		resources: [piste]
	}));
	const actual = availability(piste, { date: '2028-03-01', time: '00:00', minutes: 30 }, bookings);
	let full = false;
	for (let tick = 2; tick < 4; tick++) {
		const used =
			Number(first <= tick && tick < first + 2) + Number(second <= tick && tick < second + 2);
		if (used >= capacity) full = true;
	}
	ok = actual.findings.some((f) => f.reason === 'capacity') === full;
	first = -2;
}
export const capacityRespected = () => ok;
