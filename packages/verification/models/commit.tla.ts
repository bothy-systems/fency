// OPP2 §25.8. One completed bout on one desk. Disk and broker completions
// can fail independently. A correction may land during any asynchronous effect.
import { advanceCommit, initialCommit, type Commit } from '../../organizer/src/opp2-commit.ts';

// Keep the heterogeneous production phases in one TLC string variable.
// The remaining variables track observable effects independently of the receipt.
let encoded = '';
let appended = false;
let durable = false;
let corrected = false;
let published = false;
let switched = false;
let safe = true;
function read(): Commit {
	return encoded ? JSON.parse(encoded) : initialCommit();
}
function observe(next: Commit) {
	const phase = next.phase;
	if (phase.kind === 'saving') {
		if (appended) safe = false;
		appended = true;
	}
	if (phase.kind === 'sending' && phase.reply === 'accepted' && (!durable || corrected))
		safe = false;
	if (phase.kind === 'publishing' && (!durable || corrected || published)) safe = false;
	if (switched && phase.kind !== 'invalidated') safe = false;
	encoded = JSON.stringify(next);
}
export function end(refused: boolean, edit: boolean) {
	const state = read();
	const phase = state.phase.kind;
	if (phase === 'saving' || phase === 'retrying' || phase === 'sending' || phase === 'publishing')
		return;
	if (edit && appended) corrected = true;
	const next = advanceCommit(state, {
		type: 'end',
		request: refused ? 'refuse' : appended ? 'retry' : 'append',
		valid: !corrected,
		record: !appended
	});
	if (!switched && !refused && !corrected) {
		if (!appended && next.phase.kind !== 'saving') safe = false;
		if (durable && (next.phase.kind !== 'sending' || next.phase.reply !== 'accepted')) safe = false;
	}
	observe(next);
}
export function complete(ok: boolean, edit: boolean) {
	const state = read();
	const phase = state.phase;
	if (phase.kind === 'saving' || phase.kind === 'retrying') {
		if (edit) corrected = true;
		if (ok) durable = true;
		const next = advanceCommit(state, { type: 'stored', saved: ok, valid: !corrected });
		if (ok && !corrected && (next.phase.kind !== 'sending' || next.phase.reply !== 'accepted'))
			safe = false;
		observe(next);
	} else if (phase.kind === 'sending') {
		if (edit) corrected = true;
		const next = advanceCommit(state, { type: 'sent', sent: ok, valid: !corrected });
		if (next.phase.kind === 'sending' && (ok || phase.retry)) safe = false;
		if (
			ok &&
			!corrected &&
			phase.reply === 'accepted' &&
			!published &&
			next.phase.kind !== 'publishing'
		)
			safe = false;
		observe(next);
	} else if (phase.kind === 'publishing') {
		if (ok) published = true;
		const next = advanceCommit(state, { type: 'published', published: ok });
		if (next.phase.kind === 'sending') safe = false;
		observe(next);
	}
}
export function leave(waiting: boolean) {
	const state = read();
	if (
		state.phase.kind !== 'awaitingExit' &&
		state.phase.kind !== 'timedOut' &&
		state.phase.kind !== 'failed'
	)
		return;
	const next = advanceCommit(state, { type: 'exit', waiting });
	if (waiting && next.phase.kind !== 'complete') safe = false;
	observe(next);
}
export function timeout() {
	const state = read();
	const next = advanceCommit(state, { type: 'timeout' });
	if (
		state.phase.kind === 'awaitingExit'
			? next.phase.kind !== 'timedOut'
			: next.phase.kind !== state.phase.kind
	)
		safe = false;
	if (state.phase.kind === 'awaitingExit') observe(next);
}
/** Effects started before a switch can still settle afterwards. */
export function lateCompletion(effect: 'stored' | 'sent' | 'published') {
	if (!switched) return;
	const event =
		effect === 'stored'
			? ({ type: effect, saved: true, valid: true } as const)
			: effect === 'sent'
				? ({ type: effect, sent: false, valid: true } as const)
				: ({ type: effect, published: true } as const);
	observe(advanceCommit(read(), event));
}
export function switchCompetition() {
	switched = true;
	observe(advanceCommit(read(), { type: 'invalidate' }));
}
export const onlyCurrentDurableResultsAreAcknowledged = () => safe;
