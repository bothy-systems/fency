// OPP2 §§27–28. Late snapshots and retained commands cannot steal END's sequence.
import { emptyStream, receive } from '../../openpiste/src/acceptance.ts';
let initial = '';
let ok = true;
export function publish(seq: '6' | '25' | 'wrap') {
	if (!initial) initial = seq;
}
export function redeliver(
	reset: boolean,
	retained: boolean,
	topic: 'score' | 'clock' | 'state' | 'fencers'
) {
	if (!initial || initial === 'done') return;
	const start = initial === 'wrap' ? 0xffffffff : Number(initial);
	const frame = {
		type: topic,
		seq: start,
		ts: 1000,
		now: 1000,
		retained: false,
		reconnect: false,
		online: true
	};
	const first = receive(emptyStream(), frame);
	const seq = reset ? 1 : start === 4294967295 ? 0 : start + 1;
	const newer = receive(first.state, { ...frame, seq, ts: 3000, now: 3000 });
	const old = receive(newer.state, { ...frame, seq: seq + 1, retained });
	const end = { ...frame, type: 'control', seq: seq + 1, now: 3100, ts: 3100 };
	const retainedEnd = receive(old.state, { ...end, retained: true });
	const live = receive(retainedEnd.state, end);
	const replay = receive(live.state, end);
	ok =
		newer.decision === (start === 4294967295 ? 'wrap' : reset ? 'restart' : 'accept') &&
		newer.state.times[topic] === 3000 &&
		old.decision === 'stale' &&
		old.state.times[topic] === 3000 &&
		retainedEnd.decision === 'stale' &&
		live.decision === 'accept' &&
		replay.decision === 'duplicate';
	initial = 'done';
}
export const onlyLiveControlConsumesSequence = () => ok;
