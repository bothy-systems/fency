import type { Opp2Publish, Opp2Result } from '@fency/openpiste/level2';
import type { Bout } from '@fency/piste/bout';
import type { CompetitionSession } from './laptop.ts';
import { advanceCommit, initialCommit, type Commit } from './opp2-commit.ts';

type Attempt = {
	session: CompetitionSession | undefined;
	bout: Bout | null;
	revisions: [string, string][];
	record?: Opp2Publish;
	state: Commit;
	timer?: ReturnType<typeof setTimeout>;
};

function revisionsCurrent({ session, revisions }: Attempt) {
	if (!session || !revisions.length) return false;
	const log = session.log.read();
	return revisions.every(([key, id]) => {
		const entries = log.get(key);
		return entries?.length === 1 && entries[0]?.id === id;
	});
}

async function append(attempt: Attempt, session: CompetitionSession, result: Opp2Result) {
	// Session.write appends synchronously before waiting for disk. A rejection
	// before append must not turn an older entry into a receipt for this END.
	const before = session.log.read();
	const writing = session.write(result.record);
	const log = session.log.read();
	const revisions: [string, string][] = [];
	for (const [key] of result.record) {
		const id = log.get(key)?.[0]?.id;
		if (!id || before.get(key)?.some((entry) => entry.id === id)) break;
		revisions.push([key, id]);
	}
	if (revisions.length === result.record.length) attempt.revisions = revisions;
	return writing.then(
		() => true,
		() => false
	);
}

/** OPP2 §25.8. Keep the receipt across fresh END packets for the same bout.
 * Each packet owns its own effects, including the exit timer. */
export function createEndResponder(onTimeout: () => void) {
	const attempts = new Map<string, Attempt>();
	function invalidate(piste: string, attempt: Attempt) {
		clearTimeout(attempt.timer);
		attempt.state = advanceCommit(attempt.state, { type: 'invalidate' });
		attempts.delete(piste);
	}
	function clear() {
		for (const [piste, attempt] of attempts) invalidate(piste, attempt);
	}
	function observe(piste: string, bout: Bout | null, liveState?: string) {
		const attempt = attempts.get(piste);
		if (!attempt) return;
		if (attempt.bout !== bout) return invalidate(piste, attempt);
		if (liveState !== undefined && liveState !== 'E') {
			clearTimeout(attempt.timer);
			attempt.state = advanceCommit(attempt.state, { type: 'exit', waiting: liveState === 'W' });
		}
	}
	function warnings() {
		const out = new Map<string, 'opp2_end_send' | 'opp2_end_save'>();
		for (const [piste, attempt] of attempts) {
			const { phase } = attempt.state;
			if (phase.kind === 'timedOut') out.set(piste, 'opp2_end_send');
			if (phase.kind === 'failed')
				out.set(piste, phase.reason === 'save' ? 'opp2_end_save' : 'opp2_end_send');
		}
		return out;
	}

	async function respond(
		result: Opp2Result,
		control: Opp2Publish,
		bout: Bout | null,
		session: CompetitionSession | undefined,
		current: () => boolean,
		publish: (messages: Opp2Publish[]) => Promise<boolean>,
		ending: () => boolean
	) {
		const piste = result.piste;
		if (!piste || !current()) return;
		const previous = attempts.get(piste);

		const body = JSON.parse(control.payload);
		const record = result.publish.find((m) => m.topic.endsWith('/software/record'));
		const attempt: Attempt =
			previous && previous.bout === bout && previous.session === session
				? { ...previous, record: record ?? previous.record, timer: undefined }
				: { session, bout, revisions: [], state: initialCommit(), record };

		const active = () => attempts.get(piste) === attempt && current();
		const request =
			body.command !== 'ACK'
				? 'refuse'
				: !session || !bout
					? 'missing'
					: result.record.length
						? 'append'
						: 'retry';
		const started = advanceCommit(attempt.state, {
			type: 'end',
			request,
			valid: revisionsCurrent(attempt),
			record: !!record
		});
		// An overlapping END cannot take ownership of an in-flight append.
		if (started === attempt.state) return;
		clearTimeout(previous?.timer);
		attempt.state = started;
		attempts.set(piste, attempt);
		// A single exchange has at most one local retry and one control retry.
		async function run(): Promise<'accepted' | 'refused' | 'save' | 'send' | undefined> {
			if (!active()) return;
			const phase = attempt.state.phase;
			switch (phase.kind) {
				case 'saving':
				case 'retrying': {
					const saved =
						session &&
						(phase.kind === 'saving'
							? await append(attempt, session, result)
							: await session.retryLocal?.().catch(() => false));
					attempt.state = advanceCommit(attempt.state, {
						type: 'stored',
						saved: !!saved,
						valid: revisionsCurrent(attempt)
					});
					return run();
				}
				case 'sending': {
					const reply =
						phase.reply === 'save'
							? { ...control, payload: JSON.stringify({ ...body, command: 'NAK' }) }
							: control;
					const sent = await publish([reply]);
					attempt.state = advanceCommit(attempt.state, {
						type: 'sent',
						sent,
						valid: revisionsCurrent(attempt)
					});
					return run();
				}
				case 'publishing': {
					const published = !!attempt.record && (await publish([attempt.record]));
					attempt.state = advanceCommit(attempt.state, { type: 'published', published });
					return run();
				}
				case 'failed':
					return phase.reason;
				case 'awaitingExit':
					// The unaddressed ACK cannot safely be replayed on timeout.
					attempt.timer = setTimeout(() => {
						if (!active() || !ending()) return;
						attempt.state = advanceCommit(attempt.state, { type: 'timeout' });
						onTimeout();
					}, 3000);
					return phase.reply;
				case 'idle':
				case 'timedOut':
				case 'complete':
				case 'invalidated':
					return;
			}
		}
		return run();
	}
	return { respond, observe, clear, warnings };
}
