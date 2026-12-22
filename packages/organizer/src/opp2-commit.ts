/** OPP2 §25.8. One receipt per session and completed bout. Only a fresh END
 * starts another exchange. The desk serializes incoming packets per session. */
type Receipt = {
	durability: 'none' | 'pending' | 'saved';
	recordPending: boolean;
};
type Reply = 'accepted' | 'refused' | 'save';
type Phase =
	| { kind: 'idle' | 'saving' | 'retrying' | 'complete' | 'invalidated' }
	| { kind: 'sending'; reply: Reply; retry: boolean }
	| { kind: 'publishing'; sent: boolean }
	| { kind: 'failed'; reason: 'save' | 'send' }
	| { kind: 'awaitingExit' | 'timedOut'; reply: 'accepted' | 'refused' };
export type Commit = Receipt & { phase: Phase };
export const initialCommit = (): Commit => ({
	durability: 'none',
	recordPending: false,
	phase: { kind: 'idle' }
});
type Event =
	| {
			type: 'end';
			request: 'append' | 'retry' | 'refuse' | 'missing';
			valid: boolean;
			record: boolean;
	  }
	| { type: 'stored'; saved: boolean; valid: boolean }
	| { type: 'sent'; sent: boolean; valid: boolean }
	| { type: 'published'; published: boolean }
	| { type: 'invalidate' | 'timeout' }
	| { type: 'exit'; waiting: boolean };

function sending(state: Commit, reply: Reply, retry = false): Commit {
	return { ...state, phase: { kind: 'sending', reply, retry } };
}
function finish(state: Commit, reply: Reply, sent: boolean): Commit {
	if (!sent || reply === 'save')
		return { ...state, phase: { kind: 'failed', reason: sent ? 'save' : 'send' } };
	return { ...state, phase: { kind: 'awaitingExit', reply } };
}

/** The phase determines the next disk, broker or timer effect. Validate the
 * original revisions again after each await before authorizing another ACK. */
export function advanceCommit(state: Commit, event: Event): Commit {
	const phase = state.phase;
	if (phase.kind === 'invalidated') return state;
	switch (event.type) {
		case 'invalidate':
			return { ...initialCommit(), phase: { kind: 'invalidated' } };
		case 'end':
			if (
				phase.kind === 'saving' ||
				phase.kind === 'retrying' ||
				phase.kind === 'sending' ||
				phase.kind === 'publishing'
			)
				return state;
			if (event.request === 'refuse') return sending(state, 'refused');
			if (event.request === 'append' && state.durability === 'none')
				return { durability: 'pending', recordPending: event.record, phase: { kind: 'saving' } };
			if (event.request === 'missing' || !event.valid || state.durability === 'none')
				return sending(state, 'save');
			return state.durability === 'pending'
				? { ...state, phase: { kind: 'retrying' } }
				: sending(state, 'accepted');
		case 'stored': {
			if (phase.kind !== 'saving' && phase.kind !== 'retrying') return state;
			if (!event.saved && event.valid && phase.kind === 'saving')
				return { ...state, phase: { kind: 'retrying' } };
			const next: Commit = event.saved ? { ...state, durability: 'saved' } : state;
			return sending(next, event.saved && event.valid ? 'accepted' : 'save');
		}
		case 'sent': {
			if (phase.kind !== 'sending') return state;
			if (!event.sent && !phase.retry) {
				const reply = phase.reply === 'accepted' && !event.valid ? 'save' : phase.reply;
				return sending(state, reply, true);
			}
			// A retained record can be retried separately. A failed record must
			// never cause a one-shot control packet to be sent a second time.
			if (phase.reply === 'accepted' && event.valid && state.recordPending)
				return { ...state, phase: { kind: 'publishing', sent: event.sent } };
			return finish(state, phase.reply, event.sent);
		}
		case 'published':
			return phase.kind === 'publishing'
				? finish({ ...state, recordPending: !event.published }, 'accepted', phase.sent)
				: state;
		case 'timeout':
			return phase.kind === 'awaitingExit'
				? { ...state, phase: { kind: 'timedOut', reply: phase.reply } }
				: state;
		case 'exit':
			if (
				phase.kind === 'awaitingExit' ||
				phase.kind === 'timedOut' ||
				(phase.kind === 'failed' && (phase.reason === 'send' || event.waiting))
			)
				return { ...state, phase: { kind: 'complete' } };
			return state;
	}
}
