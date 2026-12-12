// Cyrano INFO message projection into @fency/piste's LivePiste display model.
import type { LivePiste, LiveSide, LiveTeam } from '@fency/piste/live';
import type { Message, Side } from './protocol.ts';

export {
	fromLog,
	mergeLive,
	readLivePiste,
	selectPistes,
	type LivePiste,
	type LiveSide,
	type LiveTeam
} from '@fency/piste/live';

const truthy = (value: string) => value !== '' && value !== '0' && value.toUpperCase() !== 'N';

function sideFrom(side: Side): LiveSide {
	return {
		name: side.name,
		nation: side.nation,
		score: side.score,
		status: side.status,
		yellow: truthy(side.yellow),
		red: truthy(side.red),
		light: truthy(side.light),
		white: truthy(side.white),
		pcard: side.pcard === '0' ? '' : side.pcard
	};
}

/** Convert a parsed Cyrano INFO message into a display-ready LivePiste snapshot. */
export function fromMessage(message: Message, updatedAt = Date.now(), context = ''): LivePiste {
	const autoContext =
		context ||
		(message.poultab
			? message.poultab.startsWith('A')
				? `T${message.poultab.slice(1)}`
				: message.poultab === '3'
					? '3rd'
					: `Pool ${message.poultab}${message.match ? ` · #${message.match}` : ''}`
			: '');
	const roundNum = Number(message.round);
	const team: LiveTeam | undefined =
		message.type === 'E' && Number.isInteger(roundNum) && roundNum >= 1 && roundNum <= 9
			? {
					leg: roundNum,
					totalLegs: 9,
					target: roundNum * 5,
					rightTeam: '',
					leftTeam: ''
				}
			: undefined;
	return {
		piste: message.piste.trim(),
		state: message.state,
		weapon: message.weapon,
		stopwatch: message.stopwatch,
		priority: message.priority,
		context: autoContext,
		right: sideFrom(message.right),
		left: sideFrom(message.left),
		...(team ? { team } : {}),
		source: 'machine',
		updatedAt
	};
}
