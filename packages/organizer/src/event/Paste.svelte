<script lang="ts">
	// Adding many fencers at once: upload a file (CSV, FIE XML, Engarde .fff) or paste
	// from a spreadsheet, preview & adjust column mappings live, then commit in one batch.
	import { FileDropzone, SegmentedTabs } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	import {
		detectColumns,
		inspectEntries,
		mergeEntries,
		updatedEntry,
		put,
		type EntryColumn,
		type Fencer
	} from '@fency/rules/competition';
	import type { Gender, Weapon } from '@fency/rules/events';
	import { reviewImport, type Corrections } from './import-review.ts';
	import ImportPreview from './ImportPreview.svelte';
	const { t } = useI18n();
	let {
		event,
		kind,
		entered,
		present,
		drawn,
		set,
		id
	}: {
		event: string;
		kind: { weapon: Weapon; gender: Gender };
		entered: Fencer[];
		present: Fencer[];
		drawn: boolean;
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
	} = $props();

	let mode = $state<'file' | 'paste'>('file');
	let fileText = $state('');
	let fileName = $state('');
	let pastedText = $state('');
	let unnamed = $state(false);
	let emptyWarning = $state(false);
	let dropzone = $state<{ open: () => void } | null>(null);

	const modeTabs = $derived([
		{ value: 'file' as const, label: t('import_mode_file') },
		{ value: 'paste' as const, label: t('import_mode_paste') }
	]);

	let doubts = $state.raw<ReturnType<typeof mergeEntries>['doubtful']>([]);
	let brought = $state('');
	let ticked = 0;
	$effect(() => {
		if (present.length !== ticked) brought = '';
		ticked = present.length;
	});

	let openState = $state<boolean>();
	const activeText = $derived(mode === 'file' ? fileText : pastedText);
	const inspected = $derived(inspectEntries(activeText));

	// Editable column mapping and header-row toggle for tabular inputs; reset whenever input changes.
	let columns = $state<EntryColumn[]>([]);
	let headed = $state(false);
	let lastText = '';
	// Retain successful mappings for the current desk session only. Never store entry rows.
	const mappings = new Map<string, EntryColumn[]>();
	function signature() {
		if ((inspected.format !== 'csv' && inspected.format !== 'tsv') || !inspected.headed) return '';
		return JSON.stringify(inspected.rows[0]?.map((cell) => cell.trim().toLowerCase())) ?? '';
	}
	$effect(() => {
		if (activeText === lastText) return;
		lastText = activeText;
		if (activeText.trim()) brought = '';
		if (inspected.format === 'csv' || inspected.format === 'tsv' || inspected.format === 'fff') {
			columns = [...(mappings.get(signature()) ?? inspected.columns)];
			headed = inspected.headed;
		} else {
			columns = [];
			headed = false;
		}
	});

	let fileChanges = $state<Corrections>({});
	let pasteChanges = $state<Corrections>({});
	const changes = $derived(mode === 'file' ? fileChanges : pasteChanges);
	const review = $derived(reviewImport(inspected, columns, headed, changes, entered));
	const parsed = $derived(review.entries);
	function updatePaste(value: string) {
		const next = inspectEntries(value);
		if ('rows' in inspected && 'rows' in next) {
			for (const key of Object.keys(pasteChanges)) {
				const i = Number(key);
				if (JSON.stringify(inspected.rows[i]) !== JSON.stringify(next.rows[i]))
					delete pasteChanges[i];
			}
		} else pasteChanges = {};
		pastedText = value;
	}
	const withPrivacy = $derived(
		unnamed ? parsed.map((fencer) => ({ ...fencer, hidden: true })) : parsed
	);
	const preview = $derived(mergeEntries(entered, withPrivacy, drawn));

	const some = (names: string[]) =>
		names.slice(0, 4).join(', ') +
		(names.length > 4 ? t('and_value1_more_77c14b', { value1: names.length - 4 }) : '');

	const aboutOne = (fencer: { club: string; nation: string; rank: number | null }) =>
		[
			fencer.club || t('no_club_0e1852'),
			fencer.nation,
			fencer.rank && t('ranked_value1_6a2df5', { value1: fencer.rank })
		]
			.filter(Boolean)
			.join(', ');

	const settle = (doubt: (typeof doubts)[number], sets: [string, unknown]) => {
		doubts = doubts.filter((other) => other !== doubt);
		void set([sets]);
	};

	function setColumn(index: number, next: EntryColumn) {
		columns = columns.map((col, at) => (at === index ? next : col));
	}

	function toggleHeaded(next: boolean) {
		headed = next;
		if (inspected.format === 'csv' || inspected.format === 'tsv' || inspected.format === 'fff') {
			columns =
				!next && inspected.format === 'fff'
					? [...inspected.columns]
					: detectColumns(inspected.rows, next);
		}
	}

	async function readFile(picked: File) {
		const bytes = await picked.arrayBuffer();
		const start = new TextDecoder('ascii').decode(bytes.slice(0, 200));
		const encoding = /encoding="([\w-]+)"/.exec(start)?.[1] ?? 'utf-8';
		const text = new TextDecoder(encoding).decode(bytes);
		mode = 'file';
		fileName = picked.name;
		fileChanges = {};
		fileText = text;
		brought = '';
		emptyWarning = inspectEntries(text).format === 'empty';
		openState = true;
	}

	function clearDraft() {
		if (mode === 'file') {
			fileText = '';
			fileChanges = {};
			fileName = '';
		} else {
			pastedText = '';
			pasteChanges = {};
		}
		emptyWarning = false;
	}

	function commit(submitted: SubmitEvent) {
		submitted.preventDefault();
		if (!withPrivacy.length || review.blocked) return;
		if (headed && signature()) mappings.set(signature(), [...columns]);
		openState = true;
		const { added, changed, doubtful, same } = preview;
		doubts = doubtful;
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
			(doubtful.length ? t('value1_to_check_a01f7e', { value1: doubtful.length }) : '');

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
		unnamed = false;
	}
</script>

{#snippet body()}
	<SegmentedTabs
		items={modeTabs}
		bind:value={mode}
		variant="tabs"
		label={t('import_heading')}
		onchange={() => (emptyWarning = false)}
	/>

	{#if mode === 'file'}
		<FileDropzone
			bind:this={dropzone}
			id="file"
			accept=".csv,.xml,.fff,.txt,text/csv,text/xml,application/xml,text/plain"
			showDropzone={!fileText}
			regionLabel={t('bring_in_a_6cb7e2')}
			inputLabel={t('or_bring_them_566355')}
			buttonLabel={t('import_drop_cta')}
			orLabel={t('import_drop_or')}
			hint={t('import_formats')}
			onfile={readFile}
		/>
		{#if emptyWarning}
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
				{fileName}
				{kind}
				{columns}
				{headed}
				{review}
				onchangeRow={(index, change) => {
					changes[index] = { ...changes[index], ...change };
				}}
				{preview}
				bind:unnamed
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
			open={openState ?? false}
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
