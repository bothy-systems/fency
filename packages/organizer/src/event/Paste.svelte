<script module lang="ts">
	import { entryClassification } from '@fency/rules/classification';
	import { draftChannel } from './desk-drafts.svelte.ts';
	import type { Corrections, EditingRow } from './import-review.ts';
	import { type EntryColumn, mergeEntries } from '@fency/rules/competition';
	import WorksheetPicker from './WorksheetPicker.svelte';
	import { ImportFile } from './import-file.svelte.ts';
	type Mode = 'file' | 'paste';
	type Adjustments = {
		columns?: EntryColumn[];
		headed?: boolean;
		changes: Corrections;
		editing?: EditingRow;
		unnamed: boolean;
	};
	type Doubts = ReturnType<typeof mergeEntries>['doubtful'];
	type Draft = {
		doubts: Doubts;
		mode: Mode;
		file: ImportFile;
		pastedText: string;
		adjustments: Record<Mode, Adjustments>;
		mappings: Map<string, EntryColumn[]>;
	};
	const importDraft = draftChannel<Draft>();
</script>

<script lang="ts">
	// Adding many fencers at once: upload a file (XLSX, CSV, FIE XML, Engarde .fff) or paste
	// from a spreadsheet, preview & adjust column mappings live, then commit in one batch.
	import { FileDropzone, SegmentedTabs } from '@fency/design/ui';
	import { untrack } from 'svelte';
	import { useOrganizer } from '../organizer.ts';

	import { useI18n } from '../i18n/index.ts';
	import {
		detectColumns,
		inspectEntries,
		updatedEntry,
		put,
		type Fencer
	} from '@fency/rules/competition';
	import type { Gender, Weapon } from '@fency/rules/events';
	import { reviewImport } from './import-review.ts';
	import ImportPreview from './ImportPreview.svelte';
	const { t } = useI18n();
	let {
		eventDate,
		event,
		kind,
		entered,
		present,
		drawn,
		set,
		id
	}: {
		eventDate: string;
		event: string;
		kind: { weapon: Weapon; gender: Gender };
		entered: Fencer[];
		present: Fencer[];
		drawn: boolean;
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
	} = $props();

	const blank = (): Adjustments => ({ changes: {}, unnamed: false });
	const organizer = useOrganizer();
	const draft = untrack(() => importDraft(organizer, event));
	const saved = untrack(() => draft.read());
	let mode = $state<Mode>(saved?.mode ?? 'file');
	const file = saved?.file ?? new ImportFile();
	let pastedText = $state(saved?.pastedText ?? '');
	const mappings = saved?.mappings ?? new Map<string, EntryColumn[]>();
	const adjustments = $state(saved?.adjustments ?? { file: blank(), paste: blank() });
	const current = $derived(adjustments[mode]);
	const changes = $derived(current.changes);

	// Only keep the inputs in memory. Always recheck them against the current roster.
	$effect(() => {
		const upload = file.loading || !!file.text.trim();
		const paste = !!pastedText.trim();
		if (!upload && !paste && !doubts.length) return draft.clear();
		draft.save({
			doubts,
			mode: upload === paste ? mode : upload ? 'file' : 'paste',
			file,
			pastedText,
			adjustments,
			mappings
		});
	});

	let dropzone = $state<{ open: () => void } | null>(null);

	const modeTabs = $derived([
		{ value: 'file' as const, label: t('import_mode_file') },
		{ value: 'paste' as const, label: t('import_mode_paste') }
	]);

	let doubts = $state.raw<Doubts>(saved?.doubts ?? []);
	let brought = $state('');
	let ticked = 0;
	$effect(() => {
		if (present.length !== ticked) brought = '';
		ticked = present.length;
	});

	let openState = $state(!!saved);
	const activeText = $derived(mode === 'file' ? file.text : pastedText);
	const inspected = $derived(inspectEntries(activeText));

	// Retain successful mappings for the current desk session only. The key contains just the headings.

	function signature() {
		if ((inspected.format !== 'csv' && inspected.format !== 'tsv') || !inspected.headed) return '';
		return JSON.stringify(inspected.rows[0]?.map((cell) => cell.trim().toLowerCase())) ?? '';
	}
	const columns = $derived(
		current.columns ??
			('columns' in inspected ? (mappings.get(signature()) ?? inspected.columns) : [])
	);
	const headed = $derived(current.headed ?? ('headed' in inspected && inspected.headed));
	const review = $derived(
		reviewImport(inspected, columns, headed, changes, entered, current.editing?.index)
	);
	const parsed = $derived(
		review.entries.map((row) =>
			row.rating ? { ...row, rating: entryClassification(row.rating, eventDate) } : row
		)
	);
	function updatePaste(value: string) {
		if (value === pastedText) return;
		if (value.trim()) brought = '';
		else adjustments.paste = blank();
		const next = inspectEntries(value);
		const pasteChanges = adjustments.paste.changes;
		delete adjustments.paste.editing;
		delete adjustments.paste.columns;
		delete adjustments.paste.headed;
		if ('rows' in inspected && 'rows' in next) {
			for (const key of Object.keys(pasteChanges)) {
				const i = Number(key);
				if (JSON.stringify(inspected.rows[i]) !== JSON.stringify(next.rows[i]))
					delete pasteChanges[i];
			}
		} else adjustments.paste.changes = {};
		pastedText = value;
	}
	const withPrivacy = $derived(
		current.unnamed ? parsed.map((fencer) => ({ ...fencer, hidden: true })) : parsed
	);
	const preview = $derived(mergeEntries(entered, withPrivacy, drawn));

	const some = (names: string[]) =>
		names.slice(0, 4).join(', ') +
		(names.length > 4 ? t('and_value1_more_77c14b', { value1: names.length - 4 }) : '');

	const aboutOne = (fencer: {
		given: string;
		family: string;
		licence: string;
		club: string;
		nation: string;
		rank: number | null;
	}) =>
		[
			[fencer.given, fencer.family].join(' '),
			fencer.licence,
			fencer.club || t('no_club_0e1852'),
			fencer.nation,
			fencer.rank && t('ranked_value1_6a2df5', { value1: fencer.rank })
		]
			.filter(Boolean)
			.join(', ');

	const settle = (doubt: (typeof doubts)[number], sets?: [string, unknown]) => {
		doubts = doubts.filter((other) => other !== doubt);
		brought = '';
		if (sets) void set([sets]);
	};

	function setColumn(index: number, next: EntryColumn) {
		current.columns = columns.map((col, at) => (at === index ? next : col));
	}

	function toggleHeaded(next: boolean) {
		current.headed = next;
		if (inspected.format === 'csv' || inspected.format === 'tsv' || inspected.format === 'fff') {
			current.columns =
				!next && inspected.format === 'fff'
					? [...inspected.columns]
					: detectColumns(inspected.rows, next);
		}
	}

	async function readFile(picked: File) {
		openState = true;
		adjustments.file = blank();
		brought = '';
		await file.read(picked);
		// The desk may have left the event before an empty or failed read finished.
		const pending = draft.read();
		if (
			pending?.file === file &&
			!pending.doubts.length &&
			!file.loading &&
			!file.text.trim() &&
			!pending.pastedText.trim()
		)
			draft.clear();
	}

	function clearDraft() {
		adjustments[mode] = blank();
		if (mode === 'file') file.clear();
		else pastedText = '';
	}

	function commit(submitted: SubmitEvent) {
		submitted.preventDefault();
		if (!withPrivacy.length || review.blocked) return;
		if (headed && signature()) mappings.set(signature(), [...columns]);
		openState = true;
		const { added, changed, doubtful, same } = preview;
		doubts = [
			...doubts,
			...doubtful.filter(
				(next) =>
					!doubts.some(
						(old) => old.id === next.id && JSON.stringify(old.adds) === JSON.stringify(next.adds)
					)
			)
		];
		void set([
			...added.map((fencer): [string, unknown] => put('fencer', event, id(), fencer)),
			...changed.map(([found, fencer]): [string, unknown] => put('fencer', event, found, fencer))
		]);
		brought =
			t('added_value1_value2_102125_plural', {
				value1: added.length,
				count: added.length
			}) +
			(changed.length
				? t('changed_value1_value2_66844f', {
						value1: changed.length,
						value2: some(changed.map(([, fencer]) => `${fencer.given} ${fencer.family}`.trim()))
					})
				: '') +
			(same.length
				? t('value1_already_entered_06df54', { value1: same.length, value2: some(same) })
				: '.') +
			(doubts.length ? t('value1_to_check_a01f7e', { value1: doubts.length }) : '');

		if (
			(inspected.format === 'csv' || inspected.format === 'tsv' || inspected.format === 'fff') &&
			headed
		) {
			const skipped = (inspected.rows[0] ?? []).filter((cell, index) => cell && !columns[index]);
			if (skipped.length) {
				brought += t('not_read_the_38a33e_plural', {
					count: skipped.length,
					value2: skipped.map((column) => `“${column}”`).join(', ')
				});
			}
		}

		clearDraft();
	}
</script>

{#snippet body()}
	<SegmentedTabs items={modeTabs} bind:value={mode} variant="tabs" label={t('import_heading')} />

	{#if mode === 'file'}
		<FileDropzone
			bind:this={dropzone}
			id="file"
			accept=".xlsx,.csv,.xml,.fff,.txt,text/csv,text/xml,application/xml,text/plain"
			showDropzone={inspected.format === 'empty'}
			regionLabel={t('bring_in_a_6cb7e2')}
			inputLabel={t('or_bring_them_566355')}
			buttonLabel={t('import_drop_cta')}
			orLabel={t('import_drop_or')}
			hint={t('import_formats')}
			onfile={readFile}
		/>
		<WorksheetPicker
			{file}
			reset={() => {
				adjustments.file = blank();
				brought = '';
			}}
		/>
		{#if file.failed}
			<p class="error" role="alert">
				{file.name} · {file.isWorkbook ? t('import_bad_workbook') : t('import_choose_other')}
			</p>
		{:else if file.name && inspected.format === 'empty'}
			<p class="error" role="alert">{t('import_empty_file')}</p>
		{/if}
	{:else}
		<textarea
			id="lines"
			name="lines"
			rows="3"
			value={pastedText}
			oninput={(e) => updatePaste(e.currentTarget.value)}
			aria-label={t('one_fencer_on_24408e')}
			placeholder={t('import_paste_placeholder')}></textarea>
	{/if}

	{#if inspected.format !== 'empty'}
		{#key inspected}<ImportPreview
				{inspected}
				{mode}
				fileName={file.name}
				{kind}
				{columns}
				{headed}
				{review}
				onchangeRow={(index, change) => {
					changes[index] = { ...changes[index], ...change };
				}}
				{preview}
				bind:editing={current.editing}
				bind:unnamed={current.unnamed}
				oncolumn={setColumn}
				onheaded={toggleHeaded}
				onchoose={() => dropzone?.open()}
				onclear={clearDraft}
				oncommit={commit}
			/>{/key}
	{/if}
{/snippet}

<section class="import work-section work-rule" aria-labelledby="import-heading">
	{#if !entered.length}
		<div class="import-head">
			<h3 id="import-heading">{t('import_heading')}</h3>
		</div>
		{@render body()}
	{:else}
		<details
			class="import-fold"
			open={openState}
			ontoggle={(toggled) => (openState = toggled.currentTarget.open)}
		>
			<summary><h3 id="import-heading">{t('import_heading')}</h3></summary>
			{@render body()}
		</details>
	{/if}

	{#if brought}<p class="note" aria-live="polite">{brought}</p>{/if}
	{#each doubts as doubt (doubt)}
		{@const current = entered.find((f) => f.id === doubt.id)}
		<p class="error doubt">
			<span role="alert">
				{t('value1_is_already_2472ca', {
					value1: doubt.was.name,
					value2: aboutOne(current ?? doubt.was),
					value3: aboutOne(doubt.adds)
				})}
			</span>
			<button
				type="button"
				class="button quiet"
				disabled={!current}
				onclick={() =>
					current &&
					settle(doubt, put('fencer', event, doubt.id, updatedEntry(current, doubt.adds, drawn)))}
			>
				{t('yes_change_value1_1a1434', { value1: doubt.was.name })}
			</button>
			<button
				type="button"
				class="link-button"
				onclick={() => settle(doubt, put('fencer', event, id(), doubt.adds))}
			>
				{t('no_add_another_24c362', { value1: doubt.was.name })}
			</button>
			<button type="button" class="link-button" onclick={() => settle(doubt)}
				>{t('import_col_ignore')}</button
			>
		</p>
	{/each}
</section>

<style>
	.import {
		min-width: 0;
		display: grid;
		gap: var(--space-2);
	}
	.import-head h3 {
		font-size: var(--text);
		margin: 0;
	}
	.import-fold {
		display: grid;
		gap: var(--space-2);
		min-width: 0;
	}
	.import-fold > summary {
		font-weight: 700;
		color: var(--ink);
		cursor: pointer;
	}
	.import-fold > summary h3 {
		display: inline;
		font-size: var(--text);
		margin: 0;
	}
	textarea {
		width: 100%;
		min-height: 4.75rem;
		padding: var(--space-2);
		font-family: inherit;
		font-size: var(--text-sm);
		resize: vertical;
	}
	.note,
	.error {
		margin: 0;
		font-size: var(--text-sm);
	}
</style>
