/** OPP2 §§27–28. Keep one stream per piste and publisher. The desk observes the
 * publisher's sequence space. Subscribers may only see a subset of its topics. */
export type SnapshotTimes = Partial<Record<'score' | 'clock' | 'fencers' | 'state', number>>;
export function isSnapshot(type: string): type is keyof SnapshotTimes {
	return type === 'score' || type === 'clock' || type === 'fencers' || type === 'state';
}

/** Session-relative timestamps are passed as null. Only UTC survives a reboot. */
export function acceptSnapshot(
	times: SnapshotTimes,
	type: string,
	ts: number | null
): SnapshotTimes | null {
	if (ts === null || !isSnapshot(type)) return times;
	const previous = times[type];
	if (previous !== undefined && ts < previous) return null;
	return { ...times, [type]: ts };
}

const WINDOW_SIZE = 256;
type SequenceWindow = {
	connection?: { seq: number; ts: number | null };
	order: readonly number[];
	maxSeq: number;
	lastTs: number | null;
	lastWallAt: number;
};
export type Stream = {
	window?: SequenceWindow;
	times: SnapshotTimes;
	liveScore: boolean;
};
export const emptyStream = (): Stream => ({ times: {}, liveScore: false });
type Frame = {
	type: string;
	seq: number | null;
	ts: number | null;
	now: number;
	retained: boolean;
	reconnect: boolean;
	online: boolean;
};
type Acceptance = {
	decision: 'accept' | 'restart' | 'wrap' | 'duplicate' | 'stale';
	state: Stream;
};

/** No rejected frame may consume a later control's sequence number. Retained
 * snapshots may arrive out of sequence and never occupy the live QoS window. */
export function receive(state: Stream, frame: Frame): Acceptance {
	const { type, seq, ts, now, retained, reconnect, online } = frame;
	if (retained && (type === 'control' || (type === 'score' && state.liveScore)))
		return { state, decision: 'stale' };
	const times = acceptSnapshot(state.times, type, ts);
	if (!times) return { state, decision: 'stale' };
	const next = { ...state, times, liveScore: state.liveScore || (type === 'score' && !retained) };
	const prev = state.window;
	if (seq === null || (retained && !reconnect)) return { decision: 'accept', state: next };
	if (reconnect && online && prev?.connection?.seq === seq && prev.connection.ts === ts)
		return { state, decision: 'accept' };
	const wrap = prev && prev.maxSeq > 0xffffff00 && seq < 0x100;
	const reboot =
		prev &&
		seq <= 5 &&
		prev.maxSeq > 5 &&
		(ts !== null && prev.lastTs !== null ? ts > prev.lastTs + 1000 : now > prev.lastWallAt + 1000);
	if (!prev || reconnect || wrap || reboot) {
		return {
			decision: wrap && !reconnect ? 'wrap' : 'restart',
			state: {
				times,
				liveScore: reconnect ? false : next.liveScore,
				window: {
					connection: reconnect ? { seq, ts } : prev?.connection,
					order: [seq],
					maxSeq: seq,
					lastTs: ts,
					lastWallAt: now
				}
			}
		};
	}
	if (prev.order.includes(seq)) return { state, decision: 'duplicate' };
	return {
		decision: 'accept',
		state: {
			...next,
			window: {
				...prev,
				order: [...prev.order.slice(1 - WINDOW_SIZE), seq],
				maxSeq: Math.max(seq, prev.maxSeq),
				lastTs: ts ?? prev.lastTs,
				lastWallAt: now
			}
		}
	};
}

export type Watermark = { seq: number; ts?: number };
/** OPP3 topics have independent counters. Only tournament metadata can
 * signal a reset of the other topics. Identity never resets match streams. */
export function advanceTopic(
	previous: Watermark | undefined,
	next: Watermark,
	kind: 'identity' | 'meta' | 'detail'
) {
	if (!previous) return 'accept';
	const { seq, ts } = next;
	const prior = previous.ts;
	const dated = ts !== undefined && prior !== undefined;
	if (dated && ts < prior) return 'stale';
	const newer = dated && ts > prior;
	if (seq === previous.seq) return newer ? 'accept' : 'duplicate';
	if (seq > previous.seq) return 'accept';
	if (previous.seq - seq > 0x7fffffff) return 'wrap';
	if (newer || (seq <= 5 && (kind === 'identity' || (kind === 'meta' && !dated)))) return 'restart';
	return 'stale';
}
