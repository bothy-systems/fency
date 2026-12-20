import type { Opp2Publish, Opp2Result } from '@fency/openpiste/level2';
import type { Bout } from '@fency/piste/bout';
import type { CompetitionSession } from './laptop.ts';

type Receipt = {
	session: CompetitionSession;
	revisions: [string, string][];
	saved: boolean;
	record?: Opp2Publish;
};

/** OPP2 §25.8. A fresh END can retry a lost reply. Only acknowledge the original local revisions. */
export function createEndResponder() {
	const receipts = new WeakMap<Bout, Receipt>();
	return async function respond(
		result: Opp2Result,
		control: Opp2Publish,
		bout: Bout | null,
		session: CompetitionSession | undefined,
		current: () => boolean,
		publish: (messages: Opp2Publish[]) => Promise<boolean>
	) {
		const body = JSON.parse(control.payload);
		let receipt = bout ? receipts.get(bout) : undefined;
		let reply = control;
		let saveFailed = false;
		if (body.command === 'ACK') {
			if (session && bout && result.record.length) {
				// write appends synchronously, then waits for disk. Keep its IDs even on failure.
				const writing = session.write(result.record);
				const log = session.log.read();
				receipt = {
					session,
					saved: false,
					record: result.publish.find((m) => m.topic.endsWith('/software/record')),
					revisions: result.record.map(([key]) => [key, log.get(key)?.[0]?.id ?? ''])
				};
				receipts.set(bout, receipt);
				try {
					await writing;
					receipt.saved = true;
				} catch {
					// A failure before append has no local revisions to retry.
					if (!session.hasUnsaved?.()) receipts.delete(bout);
				}
			}
			if (!current()) return;
			if (session && receipt && receipt.session === session && bout && receipts.has(bout)) {
				if (!receipt.saved)
					receipt.saved = (await session.retryLocal?.().catch(() => false)) ?? false;
				const log = session.log.read();
				const valid = receipt.revisions.every(([key, id]) => {
					const entries = log.get(key);
					return entries?.length === 1 && entries[0]?.id === id;
				});
				saveFailed = !receipt.saved || !valid;
			} else saveFailed = true;
			if (saveFailed) reply = { ...control, payload: JSON.stringify({ ...body, command: 'NAK' }) };
		}
		if (!current()) return;
		// Isolate the one-shot command from the retained record. A partial batch failure
		// must never cause us to repeat a command that was already queued.
		const sent = (await publish([reply])) || (current() && (await publish([reply])));
		if (!current()) return;
		if (body.command === 'ACK' && !saveFailed && receipt?.record) {
			if (await publish([receipt.record])) receipt.record = undefined;
		}
		if (!sent) return 'send';
		if (saveFailed) return 'save';
		return body.command === 'ACK' ? 'accepted' : 'refused';
	};
}
