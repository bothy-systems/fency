/** Minimum generated states, distinct states and search depth. */
export const direct = {
	field: [35, 19, 3],
	ratings: [16, 11, 3],
	pisteCapacity: [81, 7, 3],
	interpolation: [79, 8, 3],
	reconnect: [7, 5, 3],
	livePair: [21, 9, 3],
	clock: [9, 2, 2],
	cut: [41, 2, 2],
	directBox: [181, 73, 3],
	directCloud: [9, 9, 3],
	directMerge: [5, 2, 2],
	draw: [9, 2, 2],
	lastLeg: [31, 13, 3],
	mergeDelivery: [4, 3, 3],
	priority: [37, 2, 2],
	reach: [35, 5, 3],
	score: [129, 2, 2]
};
/** Expected independent scenarios per contract, at the smallest bound. */
export const adapters = {
	tournament: { partitions: 69, dispatch: 8, rematches: 54, homonyms: 36 },
	feed: { feedPair: 54, feedRetry: 24, retained: 12 },
	resolution: { resolution: 55986 },
	scheduling: { composition: 96, seated: 36, calendar: 162, live: 72, rest: 48 },
	assignments: {
		prioritySeed: 8,
		sideSeed: 16,
		periods: 4,
		transfer: 8,
		slot: 8,
		repechage: 86,
		reserves: 216,
		backup: 36,
		handoff: 8
	},
	sanctions: { firstCard: 8, secondCard: 8, machineOvertime: 8 },
	protocol: {
		restore: 60,
		swap: 60,
		retry: 60,
		closed: 6,
		legId: 9,
		sanction: 216,
		bridge: 27,
		frames: 128
	},
	roundtrip: { xml: 90 },
	rules: {
		league: 62,
		balance: 62,
		merge: 32,
		pistes: 63,
		overtime: 128,
		phase: 6,
		waves: 96,
		referees: 84,
		age: 45,
		rating: 81,
		placement: 60,
		boxes: 324,
		knockout: 512,
		winton: 512
	},
	enumeration: { poolResults: 256000, drawResults: 510, relayResults: 96732 },
	endings: { ending: 432, conflict: 6, restart: 4 },
	team: { relay: 216 },
	corrections: { deCorrection: 16, poolCorrection: 24, seeding: 8, review: 12, returnTrip: 12 },
	handoff: { orders: 39 },
	delivery: { delivery: 39 }
};
