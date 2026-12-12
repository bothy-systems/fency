// The FIE's Cyrano protocol (EFP1 and EFP1.1) as text: a message read from what a scoring
// machine sends, and written for one. Nothing of fency's here: ./piste.ts says what to send.
// The spec: https://superfencingsystem.com/CyranoProtocol-1-1.pdf
// Each field and its longest value, in the order a message has them (the spec, section 3).
const GENERAL = {
	protocol: 6,
	command: 6,
	piste: 8,
	compe: 8,
	phase: 2,
	poultab: 8,
	match: 3,
	round: 2,
	time: 5,
	stopwatch: 8,
	type: 1,
	weapon: 1,
	priority: 1,
	state: 1,
	refId: 8,
	refName: 20,
	refNat: 3
};
const SIDE = {
	id: 8,
	name: 20,
	nation: 3,
	score: 2,
	status: 1,
	yellow: 1,
	red: 1,
	light: 1,
	white: 1,
	medical: 1,
	reserve: 1,
	pcard: 1
};
export type Side = Record<keyof typeof SIDE, string>;
export type Message = Record<keyof typeof GENERAL, string> & { right: Side; left: Side };

const fieldsOf = <T extends Record<string, number>>(fields: T, raw = '') => {
	const cells = raw.replace(/^\|/, '').replace(/\|$/, '').split('|');
	const read = Object.fromEntries(
		Object.keys(fields).map((field, index) => [field, cells[index]?.trim() ?? ''])
	);
	// Every field of `fields`, so of its shape: lost on building an object from entries.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return read as Record<keyof T, string>;
};

/** A message as a machine sent it, or null if it isn't one. */
export function parse(sent: string): Message | null {
	const [general, right, left] = sent.trim().split('%');
	const message = {
		...fieldsOf(GENERAL, general),
		right: fieldsOf(SIDE, right),
		left: fieldsOf(SIDE, left)
	};
	return /^EFP1(\.1)?$/.test(message.protocol) && message.command ? message : null;
}

// A value as it may go in a message: no separators, and no longer than its field.
const fit = (value: string, length: number) => value.replaceAll(/[|%\r\n]/g, ' ').slice(0, length);
// An area's values, leaving off the empty ones at its end, as the spec allows: never the four
// every message has.
const values = <T extends Record<string, number>>(
	fields: T,
	given: Partial<Record<keyof T, string>>,
	least = 0
) => {
	const all = Object.entries(fields).map(([field, length]) => fit(given[field] ?? '', length));
	while (all.length > least && !all.at(-1)) all.pop();
	return all;
};

/** A message's text: fields left out are empty, and so are the fencers' areas. */
export function text(
	message: Partial<Omit<Message, 'right' | 'left'>> & {
		right?: Partial<Side>;
		left?: Partial<Side>;
	}
) {
	const areas = [
		values(GENERAL, message, 4),
		values(SIDE, message.right ?? {}),
		values(SIDE, message.left ?? {})
	];
	while (areas.length > 1 && !areas.at(-1)?.length) areas.pop();
	return `|${areas.map((cells) => cells.join('|')).join('|%|')}|%|`;
}

/** What a competition sends every 15 seconds to each piste, to say it's there. */
export const hello = (piste: string, protocol = 'EFP1') =>
	text({ protocol, command: 'HELLO', piste });
