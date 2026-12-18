// Cyrano (EFP1 and EFP1.1 over UDP) piste adapter over @fency/piste/bout.
// Encodes DISP messages, decodes Cyrano INFO strings into typed EndingInput for validateEnding(),
// and answers NEXT, PREV, INFO (END / reserve swap / waiting).
import {
	boutGroup,
	boutKey,
	isBoutDone,
	onPiste,
	shortId,
	sideOrientation,
	validateEnding,
	type Bout,
	type EndingSide,
	type Fencer,
	type MachineCard,
	type PCardColour,
	type TeamBoutInfo,
	type ValidatedEnding
} from '@fency/piste/bout';
import { text, type Message, type Side } from './protocol.ts';

export { onPiste, type Bout, type MachineCard, type TeamBoutInfo };

// A fencer as a Cyrano machine shows them: the Olympic short name, "P. MARTIN", with no accents,
// which few legacy machines can render.
const named = (fencer: Fencer) =>
	(fencer.given && fencer.family
		? `${fencer.given[0]}. ${fencer.family.toUpperCase()}`
		: fencer.name
	)
		.normalize('NFD')
		.replaceAll(/\p{M}/gu, '');

/** The Cyrano DISP message that shows a bout (or team relay leg) on a piste's machine. */
export function display(piste: string, protocol: string, bout: Bout | null) {
	if (!bout) return text({ protocol, command: 'DISP', piste });
	// An empty field tells a machine to keep what it has (pietwauters/esp32scoringdeviceMqtt#9),
	// so every value a new bout needs is sent: nil-nil, no cards, no P-cards, the first period.
	const scoreFor = (at: 0 | 1) =>
		bout.hits ? String(bout.hits[at]) : bout.team ? String(bout.team.priorHits[at]) : '0';
	const cardsOf = (fencer: Fencer, colour: 'yellow' | 'red') =>
		(bout.cards ?? []).filter((card) => card.fencer === fencer.id && card.colour === colour).length;
	const side = (fencer: Fencer, at: 0 | 1, won: 'right' | 'left') => ({
		id: shortId(fencer.id),
		name: named(fencer),
		nation: fencer.nation,
		score: scoreFor(at),
		status: bout.winner ? (bout.winner === won ? 'V' : 'D') : 'U',
		// As with the score: sent no cards, some machines keep the last bout's, and end with them.
		// A bout put back up is sent the cards it ended with.
		yellow: cardsOf(fencer, 'yellow') ? '1' : '0',
		red: String(cardsOf(fencer, 'red')),
		// A relay's P-cards carry from leg to leg, so only its first leg clears them.
		pcard: bout.team && bout.team.leg > 1 ? '' : '0'
	});
	return text({
		protocol,
		command: 'DISP',
		piste,
		compe: bout.compe,
		phase: bout.phase,
		poultab: bout.poultab,
		match: bout.match,
		round: bout.round ?? '1',
		type: bout.type ?? 'I',
		weapon: bout.weapon,
		priority: 'N',
		...(bout.refId && { refId: bout.refId }),
		// A referee not yet signed in is known by an address, which never leaves the laptop.
		refName: bout.referee.includes('@') ? '' : bout.referee,
		...(bout.refNat && { refNat: bout.refNat.toUpperCase() }),
		right: side(bout.right, 0, 'right'),
		left: side(bout.left, 1, 'left')
	});
}

const pcardOf = (raw: string): PCardColour | null => {
	const v = raw.trim().toUpperCase();
	if (v === '1' || v === 'Y') return 'p-yellow';
	if (v === '2' || v === 'R') return 'p-red';
	if (v === '3' || v === 'B') return 'p-black';
	return null;
};

const toEndingSide = (side: Side): EndingSide => ({
	id: side.id,
	score: Number(side.score) || 0,
	status: side.status,
	yellow: (Number(side.yellow) || 0) >= 1,
	red: Math.max(0, Math.min(9, Number(side.red) || 0)),
	black: side.status === 'E',
	pCard: pcardOf(side.pcard),
	reserve: side.reserve.toUpperCase() === 'R'
});

/**
 * Parse a Cyrano ending INFO message into a typed EndingInput and validate against FIE rules.
 * Returns null if it breaks fencing rules or has other fencers.
 */
export function ending(message: Message, bout: Bout): ValidatedEnding | null {
	const right = toEndingSide(message.right);
	const left = toEndingSide(message.left);
	let priority: 'right' | 'left' | null =
		message.priority === 'R' ? 'right' : message.priority === 'L' ? 'left' : null;
	// Some Cyrano machines signal an individual priority win by V alone.
	if (!priority && !bout.team && right.score === left.score)
		priority = right.status === 'V' ? 'right' : left.status === 'V' ? 'left' : null;
	return validateEnding({ right, left, priority }, bout);
}

const which = (
	message: Pick<Message, 'compe' | 'phase' | 'poultab' | 'match'> & {
		round?: string;
		type?: string;
	}
) =>
	message.type === 'E' || message.round
		? `${message.compe}/${message.phase}/${message.poultab}/${message.match}/${message.round ?? ''}`
		: `${message.compe}/${message.phase}/${message.poultab}/${message.match}`;

type Answer = { send: string[]; record: [string, unknown][]; shown: string | null };

/**
 * How to answer a Cyrano machine's message: what to send it, what to keep in the log first
 * (the score, before the machine is told it's taken), and which bout the piste now has.
 */
export function answer(bouts: Bout[], message: Message, shown: string | null): Answer {
	const { piste, protocol } = message;
	const at = bouts.findIndex((bout) => boutKey(bout) === shown);
	const next =
		bouts.find((bout) => !isBoutDone(bout) && boutGroup(bout) === boutGroup(message)) ??
		bouts.find((bout) => !isBoutDone(bout)) ??
		null;
	const show = (bout: Bout | null): Answer => ({
		send: [display(piste, protocol, bout)],
		record: [],
		shown: bout && boutKey(bout)
	});
	switch (message.command) {
		case 'NEXT':
			return show(at < 0 ? next : (bouts[at + 1] ?? null));
		case 'PREV':
			return show(
				at < 0 ? (bouts.findLast((bout) => isBoutDone(bout)) ?? null) : (bouts[at - 1] ?? null)
			);
		case 'INFO': {
			// Some machines name the competition as HELLO did, not as the DISP they were sent, and
			// give a bout without a round one: the bout they show is then told by the rest. It's
			// the one last sent, or, with none (the laptop restarted), the piste's only one like it.
			const key = which(message);
			const like = bouts.filter(
				(one) =>
					one.phase === message.phase &&
					one.poultab === message.poultab &&
					String(one.match) === message.match &&
					(!one.round || String(one.round) === message.round)
			);
			const bout =
				bouts.find((one) => boutKey(one) === key) ??
				like.find((one) => boutKey(one) === shown) ??
				(like.length === 1 ? like[0] : null) ??
				null;
			if (message.state === 'E') {
				const result = bout && ending(message, bout);
				if (!bout || !result)
					return { send: [text({ protocol, command: 'NAK', piste })], record: [], shown };
				return {
					send: [text({ protocol, command: 'ACK', piste })],
					record: bout.record(result.hits, result.winner, result.out, {
						priority: result.priority,
						pCard: result.pCard,
						reserveRight: result.reserveRight,
						reserveLeft: result.reserveLeft,
						cards: result.cards
					}),
					shown: null
				};
			}
			// Mid-leg team reserve swap (R11 / L11 === 'R'): record the substitution and refresh DISP.
			if (bout?.team && !isBoutDone(bout)) {
				const orientation = sideOrientation(message.right.id, message.left.id, bout);
				if (orientation) {
					const swapped = orientation === 'swapped';
					const [rightSide, leftSide] = swapped
						? [message.left, message.right]
						: [message.right, message.left];
					const writes: [string, unknown][] = [];
					let right = bout.right;
					let left = bout.left;
					if (rightSide.reserve.toUpperCase() === 'R' && bout.team.rightReserve) {
						writes.push(...bout.team.recordReserve('right'));
						right = bout.team.rightReserve;
					}
					if (leftSide.reserve.toUpperCase() === 'R' && bout.team.leftReserve) {
						writes.push(...bout.team.recordReserve('left'));
						left = bout.team.leftReserve;
					}
					if (writes.length) {
						const refreshed: Bout = { ...bout, right, left };
						return {
							send: [display(piste, protocol, refreshed)],
							record: writes,
							shown: boutKey(refreshed)
						};
					}
				}
			}
			const idle =
				message.state === 'W' &&
				(!bout || isBoutDone(bout)) &&
				(bout ? boutKey(bout) : key) !== shown;
			return idle && next ? show(next) : { send: [], record: [], shown };
		}
		default:
			return { send: [], record: [], shown };
	}
}
