// A bounded exchange with two chunks, a poll, a mid-flight write, and
// replies delayed beyond a disconnect, retry or competition switch.
import { advanceSync, initialSync } from '../../rules/src/sync.ts';
let stage = 0;
let queued = false;
let refused = false;
let safe = true;
export function start(write: boolean, reject: boolean) {
	if (stage !== 0) return;
	queued = write;
	refused = reject;
	stage = 1;
}
export function interrupt(
	reason: 'offline' | 'auth_expired' | 'account_changed' | 'retire' | 'success',
	force: boolean
) {
	if (stage !== 1) return;
	const first = advanceSync(initialSync(), { type: 'request', now: 0, immediate: false });
	const again = advanceSync(first, { type: 'request', now: 1, immediate: queued });
	const checkpoint = advanceSync(again, {
		type: 'checkpoint',
		attempt: first.attempt,
		next: 3,
		sent: ['a'],
		refused: refused ? ['a'] : []
	});
	const finished =
		reason === 'retire'
			? advanceSync(checkpoint, { type: 'retire' })
			: reason === 'success'
				? advanceSync(checkpoint, { type: 'success', attempt: first.attempt, events: null })
				: advanceSync(checkpoint, { type: 'failure', attempt: first.attempt, reason, now: 2 });
	const retry = advanceSync(finished, { type: 'request', now: 3, immediate: force || queued });
	const late = advanceSync(retry, {
		type: 'checkpoint',
		attempt: first.attempt,
		next: 7,
		sent: ['b'],
		refused: []
	});
	const canRetry =
		reason !== 'retire' &&
		(force || queued || reason === 'success' || reason === 'account_changed');
	safe =
		again.phase.kind === (queued ? 'queued' : 'exchanging') &&
		late.cursor === 3 &&
		late.delivery.get('a') === (refused ? 'refused' : 'received') &&
		!late.delivery.has('b') &&
		(late.phase.kind === 'exchanging') === canRetry &&
		late.authExpired === (reason === 'auth_expired');
	stage = 2;
}
export const onlyCurrentAttemptsCanCheckpoint = () => safe;
