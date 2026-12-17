// Reactive Svelte 5 controller for Competitions.svelte (/competitions).
// Owns the competitions list Resource (scoped to active auth/LAN) and `.fency` backup archive
// import flow so Competitions.svelte stays purely presentational.
import { parseAndVerifyBackupArchive, type FencyBackupArchive } from '@fency/rules/backup';
import { organizerScope } from '../data/api.ts';
import { Resource } from '../data/resource.svelte.ts';
import { upsertLocalCompetition } from '../local.ts';
import { notifyChanged, type Provided } from '../organizer.ts';
import { open } from '../store.ts';

export function createCompetitionsController(organizer: Provided) {
	const desktop = organizer.desktop;
	const app = desktop.available;
	const { path: pagePath, t } = organizer.i18n;

	let pendingImport = $state<FencyBackupArchive | null>(null);
	let importBusy = $state(false);
	let importProblem = $state('');

	const resource = new Resource(
		() => organizer.api.competitions.list(),
		organizer.cache,
		['competitions'],
		() => organizerScope(organizer)
	);

	const connect = (): (() => void) => resource.connect();
	const retry = (): void => {
		void resource.refresh();
	};

	const pickDesktopBackup = async (): Promise<void> => {
		importProblem = '';
		importBusy = true;
		try {
			const archive = await desktop.vault.pickImportFile();
			if (archive) pendingImport = archive;
		} catch (err) {
			importProblem = err instanceof Error ? err.message : String(err);
		} finally {
			importBusy = false;
		}
	};

	const parseWebBackupFile = async (file: File): Promise<void> => {
		importProblem = '';
		try {
			const text = await file.text();
			pendingImport = parseAndVerifyBackupArchive(text);
		} catch (err) {
			importProblem = err instanceof Error ? err.message : String(err);
		}
	};

	const cancelImport = (): void => {
		pendingImport = null;
	};

	const confirmImport = async (): Promise<void> => {
		if (!pendingImport) return;
		importBusy = true;
		importProblem = '';
		try {
			const archive = pendingImport;
			if (app) {
				await desktop.vault.importArchive(archive);
			} else {
				const store = await open(`competition-${archive.competitionId}`);
				await store.add(archive.entries);
			}
			upsertLocalCompetition(archive.meta.competition, archive.meta.events, archive.meta.referees);
			pendingImport = null;
			notifyChanged(organizer);
			await organizer.goto(pagePath(`/competitions/${archive.competitionId}`));
		} catch (err) {
			importProblem = err instanceof Error ? err.message : String(err);
		} finally {
			importBusy = false;
		}
	};

	const archiveLabel = (archive: FencyBackupArchive): string => {
		const compName =
			typeof archive.meta.competition.name === 'string' && archive.meta.competition.name
				? archive.meta.competition.name
				: archive.competitionId;
		const when = new Date(archive.createdAt);
		const formatted = Number.isNaN(when.getTime()) ? archive.createdAt : when.toLocaleString();
		return t('backups_import_preview', {
			value1: compName,
			value2: archive.meta.events.length,
			value3: archive.entryCount,
			value4: formatted
		});
	};

	return {
		app,
		get data() {
			return resource.data;
		},
		get failed() {
			return resource.failed;
		},
		get pendingImport() {
			return pendingImport;
		},
		get importBusy() {
			return importBusy;
		},
		get importProblem() {
			return importProblem;
		},
		connect,
		retry,
		pickDesktopBackup,
		parseWebBackupFile,
		cancelImport,
		confirmImport,
		archiveLabel
	};
}

export type CompetitionsController = ReturnType<typeof createCompetitionsController>;
