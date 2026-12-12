// Offline competition metadata form builder and direct dead-letter replay helper.
import type { PendingMetaOp } from './types.ts';

const tauri = () => globalThis.window?.__TAURI__;

export function buildMetaOpForm(op: {
	kind: string;
	payload: Record<string, unknown>;
}): FormData | null {
	const form = new FormData();
	if (op.kind === 'add_event') {
		form.set('action', 'add');
		for (const field of ['id', 'weapon', 'gender', 'category', 'mode', 'format', 'participants']) {
			const val = op.payload[field];
			if (typeof val === 'string') form.set(field, val);
		}
		return form;
	}
	if (op.kind === 'rename_event') {
		form.set('action', 'rename');
		for (const field of ['id', 'category']) {
			const val = op.payload[field];
			if (typeof val === 'string') form.set(field, val);
		}
		return form;
	}
	return null;
}

/**
 * Replays dead-lettered metadata operations directly against fency.events when Local Server is
 * stopped (so clicking Retry in Backups executes replay immediately instead of moving ops into a
 * dormant `pending_meta_ops` queue).
 */
export async function replayDeadLetterOpsDirect(
	competitionId: string,
	items: { op: PendingMetaOp; reason: string }[],
	postMeta: (form: FormData) => Promise<Response>
): Promise<{ succeeded: number; remaining: number; problem: string | null }> {
	const app = tauri();
	if (!app || !items.length) return { succeeded: 0, remaining: items.length, problem: null };
	const stillDead: { op: PendingMetaOp; reason: string }[] = [];
	const failedEventIds = new Set<string>();
	let succeeded = 0;
	let problem: string | null = null;

	async function step(index: number): Promise<void> {
		const item = items[index];
		if (!item) return;
		const form = buildMetaOpForm(item.op);
		if (!form) {
			succeeded++;
			return step(index + 1);
		}
		if (item.op.kind === 'rename_event') {
			const targetId = typeof item.op.payload.id === 'string' ? item.op.payload.id : '';
			if (targetId && failedEventIds.has(targetId)) {
				stillDead.push({
					op: item.op,
					reason: 'Skipped because its parent event could not be added'
				});
				return step(index + 1);
			}
		}
		let res: Response;
		try {
			res = await postMeta(form);
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
			for (let rest = index; rest < items.length; rest++) {
				const rem = items[rest];
				if (rem) stillDead.push({ op: rem.op, reason: rem.reason });
			}
			return;
		}
		if (res.ok) {
			succeeded++;
			return step(index + 1);
		}
		if (res.status === 400) {
			const body: { problem?: string } = await res.json().catch(() => ({}));
			const reason = body.problem ?? 'Rejected by server (400)';
			if (item.op.kind === 'add_event' && typeof item.op.payload.id === 'string') {
				failedEventIds.add(item.op.payload.id);
			}
			stillDead.push({ op: item.op, reason });
			return step(index + 1);
		}
		problem = `Server answered ${res.status}`;
		for (let rest = index; rest < items.length; rest++) {
			const rem = items[rest];
			if (rem) stillDead.push({ op: rem.op, reason: rem.reason });
		}
	}

	await step(0);

	const changed =
		succeeded > 0 ||
		stillDead.length !== items.length ||
		stillDead.some((d, i) => d.reason !== items[i]?.reason);
	if (changed) {
		const ipc = app.core;
		await ipc.invoke('vault_clear_dead_letter_meta_ops', { competitionId });
		const writeRemaining = async (index: number): Promise<void> => {
			const item = stillDead[index];
			if (!item) return;
			await ipc.invoke('vault_dead_letter_meta_op', {
				competitionId,
				op: item.op,
				reason: item.reason
			});
			await writeRemaining(index + 1);
		};
		await writeRemaining(0);
	}

	return { succeeded, remaining: stillDead.length, problem };
}
