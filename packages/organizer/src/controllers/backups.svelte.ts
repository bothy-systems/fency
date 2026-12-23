// Reactive Svelte 5 controller for CompetitionBackups.svelte.
// Owns Vault status, snapshot list, dead-letter meta ops, manual backups, exports, and CRDT
// point-in-time rollback so CompetitionBackups.svelte stays a pure presentation panel.
import { createBackupArchive, planRollbackEntries } from '@fency/rules/backup';
import { kindOf } from '@fency/rules/kept';
import { slug } from '@fency/rules/events';
import { randomId } from '@fency/rules/id';
import type { VenueScreen } from '@fency/rules/pistes';
import { LOCAL } from '../local.ts';
import {
	call,
	notifyChanged,
	type Competition,
	type CompetitionPerson,
	type Provided
} from '../organizer.ts';
import { open } from '../store.ts';
import type { DeadLetterMetaOp, SnapshotInfo, VaultStatus } from '../vault.ts';

export type BackupsInput = {
	competition: Competition;
	events: Record<string, unknown>[];
	organisers: CompetitionPerson[];
	referees: CompetitionPerson[];
	screens: VenueScreen[];
};

export function formatBackupTime(iso: string | null | undefined): string {
	if (!iso) return '';
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export function snapshotAge(iso: string, locale: string, now = Date.now()): string {
	const minutes = Math.round((Date.parse(iso) - now) / 60000);
	if (!Number.isFinite(minutes)) return '';
	const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
	if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute');
	if (Math.abs(minutes) < 1440) return relative.format(Math.trunc(minutes / 60), 'hour');
	return relative.format(Math.trunc(minutes / 1440), 'day');
}

export function formatBackupBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const openAppSettings = (): void => {
	if (typeof window !== 'undefined') window.dispatchEvent(new Event('fency-open-app-settings'));
};

export function createBackupsController(getInput: () => BackupsInput, organizer: Provided) {
	const desktop = organizer.desktop;
	const app = desktop.available;
	const { t } = organizer.i18n;

	const competitionId = $derived(getInput().competition.id);

	let status = $state<VaultStatus | null>(null);
	let snapshots = $state<SnapshotInfo[]>([]);
	let deadLetterOps = $state<DeadLetterMetaOp[]>([]);
	let busy = $state(false);
	let notice = $state('');
	let problem = $state('');

	let refreshSeq = 0;

	const refresh = async (targetId = competitionId): Promise<void> => {
		if (!app) return;
		const seq = ++refreshSeq;
		const [nextStatus, nextSnaps] = await Promise.all([
			desktop.vault.status(targetId),
			desktop.vault.listSnapshots(targetId)
		]);
		if (seq !== refreshSeq) return;
		status = nextStatus;
		snapshots = nextSnaps;
		const nextDeadLetter =
			nextStatus && nextStatus.deadLetterMetaCount > 0
				? await desktop.vault.listDeadLetterMetaOps(targetId)
				: [];
		if (seq !== refreshSeq) return;
		deadLetterOps = nextDeadLetter;
	};

	const connect = (): (() => void) | undefined => {
		if (!app) return undefined;
		const targetId = competitionId;
		void refresh(targetId);
		const stop = desktop.localServer.onChanged(() => void refresh(targetId));
		return () => {
			refreshSeq++;
			stop();
		};
	};

	const snapshotNow = async (): Promise<void> => {
		const { competition } = getInput();
		busy = true;
		problem = '';
		notice = '';
		try {
			const snap = await desktop.vault.snapshotNow(competition.id, 'manual');
			if (!snap) throw new Error(t('closeout_failed'));
			await refresh(competition.id);
			notice = t('backups_exported');
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const retryDeadLetterOps = async (): Promise<void> => {
		const { competition } = getInput();
		busy = true;
		problem = '';
		notice = '';
		try {
			const lan = organizer.lan?.();
			const hosting = lan?.mode === 'host' && lan.competitionId === competition.id;
			if (hosting) {
				await desktop.vault.retryDeadLetterMetaOps(competition.id);
			} else if (organizer.account()) {
				const result = await desktop.localServer.replayDeadLetterOpsDirect(
					competition.id,
					deadLetterOps,
					(form) =>
						call(organizer, `/tournaments/${competition.id}`, { method: 'POST', body: form })
				);
				if (result.succeeded > 0) notifyChanged(organizer);
				if (result.problem) problem = result.problem;
			} else {
				problem = t('sign_in_needed');
			}
			await refresh(competition.id);
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const clearDeadLetterOps = async (
		review: (title: string, lines: string[]) => Promise<boolean>
	): Promise<void> => {
		if (busy || !deadLetterOps.length || deadLetterOps.length !== status?.deadLetterMetaCount)
			return;
		const { competition } = getInput();
		const reviewed = deadLetterOps;
		busy = true;
		problem = '';
		notice = '';
		try {
			if (
				!(await review(t('backups_discard_title'), [
					competition.name,
					t('backups_dead_letter_ops', { value1: reviewed.length }),
					t('backups_discard_hint')
				]))
			)
				return;
			if (competitionId !== competition.id) return;
			const removed = await desktop.vault.clearDeadLetterMetaOps(competition.id, reviewed);
			await refresh(competition.id);
			if (removed !== reviewed.length) problem = t('backups_queue_changed');
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const exportBackup = async (): Promise<void> => {
		const { competition, events, organisers, referees, screens } = getInput();
		busy = true;
		problem = '';
		notice = '';
		try {
			const name = `${slug(competition.name) || competition.id.slice(0, 8)}.fency`;
			if (app) {
				const res = await desktop.vault.exportBackupFile(competition.id, name);
				if (res.saved) notice = t('backups_exported');
			} else {
				const store = await open(`competition-${competition.id}`);
				const entries = await store.all();
				const archive = createBackupArchive({
					competitionId: competition.id,
					meta: {
						competition,
						events,
						organisers,
						referees,
						screens
					},
					entries,
					reason: 'manual-export'
				});
				desktop.files.save(name, 'application/json', JSON.stringify(archive));
				notice = t('backups_exported');
			}
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	const restoreSnapshot = async (
		snap: SnapshotInfo,
		review: (title: string, lines: string[]) => Promise<boolean>
	): Promise<void> => {
		if (busy) return;
		const { competition } = getInput();
		busy = true;
		problem = '';
		notice = '';
		try {
			const archive = await desktop.vault.readSnapshot(competition.id, snap.filename);
			if (!archive || archive.competitionId !== competition.id)
				throw new Error(t('recovery_unreadable'));
			const store = await open(`competition-${competition.id}`);
			const currentEntries = await store.all();
			const lan = organizer.lan?.();
			const actor = organizer.account()?.id ?? LOCAL;
			const restoreDevice =
				lan && lan.competitionId === competition.id
					? `${lan.devicePrefix}-restore-${randomId().slice(0, 6)}`
					: `${actor}.restore-${randomId().slice(0, 6)}`;
			const rollback = planRollbackEntries(currentEntries, archive.entries, restoreDevice);
			if (!rollback.length) {
				notice = t('recovery_same');
				return;
			}
			const changes = rollback.map((entry) => kindOf(entry.key));
			const affected = new Set(changes.map((change) => change?.event).filter(Boolean));
			const scores = changes.filter(
				(change) => change && ['bout', 'de', 'sparring', 'leg', 'boutLeg'].includes(change.kind)
			).length;
			const saved = formatBackupTime(archive.createdAt);
			const age = snapshotAge(archive.createdAt, organizer.i18n.locale);
			const lines = [
				t('backups_restore_confirm', { value1: [saved, age].filter(Boolean).join(' · ') }),
				t('recovery_impact', {
					value1: archive.meta.events.length,
					value2: affected.size,
					value3: rollback.length,
					value4: scores
				})
			];
			if (!(await review(competition.name, lines)) || getInput().competition.id !== competition.id)
				return;

			// Entry ids are immutable. Check the exact log again after saving the safety copy.
			const safety = await desktop.vault.snapshotNow(competition.id, 'pre-restore');
			if (!safety) throw new Error(t('recovery_unsafe'));
			const latest = await store.all();
			const reviewed = new Set(currentEntries.map((entry) => entry.id));
			if (
				getInput().competition.id !== competition.id ||
				safety.entryCount !== latest.length ||
				latest.length !== reviewed.size ||
				latest.some((entry) => !reviewed.has(entry.id))
			) {
				problem = t('review_changed');
				return;
			}
			await store.add(rollback, restoreDevice);
			const savedAfter = await desktop.vault.snapshotNow(competition.id, 'post-restore');
			if (!savedAfter) problem = t('recovery_post_failed');
			await refresh(competition.id);
			notifyChanged(organizer);
			notice = t('backups_restored', { value1: saved });
		} catch (err) {
			problem = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	};

	return {
		app,
		get status() {
			return status;
		},
		get snapshots() {
			return snapshots;
		},
		get deadLetterOps() {
			return deadLetterOps;
		},
		get busy() {
			return busy;
		},
		get notice() {
			return notice;
		},
		get problem() {
			return problem;
		},
		connect,
		refresh,
		snapshotNow,
		retryDeadLetterOps,
		clearDeadLetterOps,
		exportBackup,
		restoreSnapshot,
		openAppSettings
	};
}

export type BackupsController = ReturnType<typeof createBackupsController>;
