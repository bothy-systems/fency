<script lang="ts">
	// Live preview & column-mapping table for an uploaded or pasted entry list before committing.
	import { badRank, type ImportReview, type Correction, type EditingRow } from './import-review.ts';
	import ImportCorrections from './ImportCorrections.svelte';
	import { useI18n } from '../i18n/index.ts';
	import type {
		Details,
		EntryColumn,
		InspectedEntries,
		mergeEntries
	} from '@fency/rules/competition';
	import { GENDERS, WEAPONS, type Gender, type Weapon } from '@fency/rules/events';
	const { t } = useI18n();

	let {
		inspected,
		mode,
		fileName,
		kind,
		columns,
		headed,
		review,
		onchangeRow,
		preview,
		unnamed = $bindable(),
		editing = $bindable(),
		oncolumn,
		onheaded,
		onchoose,
		onclear,
		oncommit
	}: {
		inspected: Exclude<InspectedEntries, { format: 'empty' }>;
		mode: 'file' | 'paste';
		fileName: string;
		kind: { weapon: Weapon; gender: Gender };
		columns: readonly EntryColumn[];
		headed: boolean;
		review: ImportReview;
		onchangeRow: (index: number, change: Correction) => void;
		preview: ReturnType<typeof mergeEntries>;
		unnamed: boolean;
		editing?: EditingRow;
		oncolumn: (index: number, next: EntryColumn) => void;
		onheaded: (next: boolean) => void;
		onchoose: () => void;
		onclear: () => void;
		oncommit: (submitted: SubmitEvent) => void;
	} = $props();

	const parsed = $derived(review.entries);

	const previewLimit = $derived(review.review.length ? 3 : 5);

	const COLUMN_OPTIONS = $derived<[EntryColumn, string][]>([
		['', t('import_col_ignore')],
		['name', t('import_col_full_name')],
		['family', t('ffe_family')],
		['given', t('ffe_given')],
		['club', t('club_72e81f')],
		['division', t('division_field')],
		['nation', t('nation_114113')],
		['licence', t('licence_field')],
		['rating', t('rating_field')],
		['dob', t('dob_field')],
		['gender', t('derive_gender_field')],
		['rank', t('ranking_2ef9d5')],
		['second', t('ranking_second')],
		['third', t('ranking_third')],
		['fourth', t('ranking_fourth')],
		['fifth', t('ranking_fifth')],
		['homeNation', t('home_nation_field')]
	]);

	const formatLabel = $derived.by(() => {
		if (mode === 'file' && /\.xlsx$/i.test(fileName)) return 'Excel (.xlsx)';
		if (inspected.format === 'xml') return t('import_format_xml');
		if (inspected.format === 'fff') return t('import_format_fff');
		if (inspected.format === 'tsv') return t('import_format_tsv');
		return t('import_format_csv');
	});

	const diffParts = $derived.by(() => {
		const parts: string[] = [];
		if (preview.added.length && preview.added.length !== parsed.length)
			parts.push(t('import_diff_new', { value1: preview.added.length }));
		if (preview.changed.length)
			parts.push(t('import_diff_updated', { value1: preview.changed.length }));
		if (preview.same.length) parts.push(t('import_diff_same', { value1: preview.same.length }));
		if (preview.doubtful.length)
			parts.push(t('import_diff_check', { value1: preview.doubtful.length }));
		return parts;
	});

	const xmlMismatch = $derived.by(() => {
		if (inspected.format !== 'xml') return '';
		const said = inspected.event;
		const other =
			(said.weapon && said.weapon !== kind.weapon) ||
			(said.gender && kind.gender !== 'mixed' && said.gender !== kind.gender);
		if (!other) return '';
		return t('that_file_says_3fdbc4', {
			value1: said.gender ? GENDERS[said.gender].toLowerCase() : '',
			value2: said.weapon ? WEAPONS[said.weapon].toLowerCase() : ''
		}).trim();
	});

	const hasNameColumn = $derived(
		inspected.format === 'xml' ||
			columns.some((col) => col === 'name' || col === 'family' || col === 'given')
	);

	const dataRows = $derived(
		inspected.format === 'xml'
			? []
			: review.rows.filter((r) => !r.skipped && !r.exact).map((row) => row.cells)
	);

	// Hide completely blank ignored columns (e.g. empty ;; spacers in .fff files) so the preview fits cleanly.
	const visibleCols = $derived.by(() => {
		if (inspected.format === 'xml') return [];
		return columns
			.map((_, index) => index)
			.filter(
				(index) =>
					columns[index] !== '' || inspected.rows.some((row) => (row[index] ?? '').trim() !== '')
			);
	});

	const ignored = $derived(
		visibleCols.filter((i) => !columns[i] && dataRows.some((row) => row[i])).map((i) => i + 1)
	);
	const xmlColumns = $derived.by(() => {
		if (inspected.format !== 'xml') return [];
		const list = inspected.entries;
		const cols: { key: keyof Details; label: string }[] = [
			{ key: 'family', label: t('ffe_family') },
			{ key: 'given', label: t('ffe_given') }
		];
		if (list.some((f) => f.club)) cols.push({ key: 'club', label: t('club_72e81f') });
		if (list.some((f) => f.nation)) cols.push({ key: 'nation', label: t('nation_114113') });
		if (list.some((f) => f.licence)) cols.push({ key: 'licence', label: t('licence_field') });
		if (list.some((f) => f.dob)) cols.push({ key: 'dob', label: t('dob_field') });
		if (list.some((f) => f.gender)) cols.push({ key: 'gender', label: t('derive_gender_field') });
		if (list.some((f) => f.rank !== null)) cols.push({ key: 'rank', label: t('ranking_2ef9d5') });
		return cols;
	});

	const totalRows = $derived(inspected.format === 'xml' ? parsed.length : dataRows.length);
</script>

<div class="preview">
	<div class="preview-head">
		<p class="preview-meta">
			{#if mode === 'file' && fileName}
				<strong>{fileName}</strong>
				<span class="sep">·</span>
			{/if}
			<span class="muted">{formatLabel}</span>
			<span class="sep">·</span>
			<strong
				>{review.blocked
					? t('import_rows', { value1: review.rows.length })
					: t('import_fencer_count', { count: parsed.length })}</strong
			>
			{#if diffParts.length && !review.blocked}
				<span class="muted">({diffParts.join(', ')})</span>
			{/if}
		</p>
		<div class="preview-links">
			{#if mode === 'file'}
				<button type="button" class="link-button" onclick={onchoose}>
					{t('import_choose_other')}
				</button>
			{/if}
			<button type="button" class="link-button" onclick={onclear}>
				{t('import_clear')}
			</button>
		</div>
	</div>

	{#if xmlMismatch}
		<p class="error" role="alert">{xmlMismatch}</p>
	{/if}
	{#if inspected.format !== 'xml' && inspected.unsplit}
		<p class="error" role="alert">{t('import_unsplit_warn')}</p>
	{/if}
	{#if !hasNameColumn}
		<p class="error" role="alert">{t('import_no_name_warn')}</p>
	{/if}

	{#if inspected.format === 'xml'}
		{#if inspected.entries.length}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide preview tables.) -->
			<div class="scroll" role="region" aria-label={t('import_heading')} tabindex="0">
				<table class="preview-table">
					<thead>
						<tr>
							{#each xmlColumns as col (col.key)}
								<th scope="col">{col.label}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each parsed.slice(0, previewLimit) as row, rowIndex (rowIndex)}
							<tr>
								{#each xmlColumns as col (col.key)}
									<td>
										{#if col.key === 'gender'}
											{row.gender
												? t(row.gender === 'women' ? 'womens_8e2d68' : 'mens_21c6a0')
												: ''}
										{:else}
											{row[col.key] ?? ''}
										{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide preview tables.) -->
		<div class="scroll" role="region" aria-label={t('import_heading')} tabindex="0">
			<table class="preview-table">
				<thead>
					<tr>
						{#each visibleCols as colIndex (colIndex)}
							<th
								scope="col"
								class:ignored={!columns[colIndex]}
								class:invalid={review.ambiguous.includes(columns[colIndex] ?? '')}
							>
								{#if headed && inspected.rows[0]?.[colIndex]}
									<span class="orig-head">{inspected.rows[0][colIndex]}</span>
								{/if}
								<select
									class="col-select"
									disabled={editing !== undefined}
									aria-label={t('import_col_mapping', { value1: colIndex + 1 })}
									value={columns[colIndex]}
									onchange={(changed) =>
										oncolumn(colIndex, changed.currentTarget.value as EntryColumn)}
								>
									{#each COLUMN_OPTIONS as [value, label] (value)}
										<option {value}>{label}</option>
									{/each}
								</select>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each dataRows.slice(0, previewLimit) as row, rowIndex (rowIndex)}
						<tr>
							{#each visibleCols as colIndex (colIndex)}
								<td
									class:invalid={badRank(columns[colIndex], row[colIndex] ?? '')}
									class:ignored={!columns[colIndex]}>{row[colIndex] ?? ''}</td
								>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}

	{#if inspected.format !== 'xml' || (totalRows > previewLimit && !review.blockers)}
		<div class="table-foot">
			{#if totalRows > previewLimit && !review.blockers}
				<span class="muted">
					{t('import_showing_more', { value1: previewLimit, value2: totalRows })}
				</span>
			{:else}
				<span></span>
			{/if}
			{#if inspected.format !== 'xml'}
				<label class="check headed-toggle">
					<input
						type="checkbox"
						disabled={editing !== undefined}
						checked={headed}
						onchange={(changed) => onheaded(changed.currentTarget.checked)}
					/>
					{t('import_headed')}
				</label>
			{/if}
		</div>
	{/if}

	{#if ignored.length}<span class="muted ignored-label"
			>{t('import_col_ignore')} · {ignored
				.map((i) => (inspected.format !== 'xml' && headed && inspected.rows[0]?.[i - 1]) || i)
				.join(', ')}</span
		>{/if}
	{#if review.ambiguous.length}
		<p class="error" role="alert">
			{t('import_repeated_column')} · {COLUMN_OPTIONS.filter(([key]) =>
				review.ambiguous.includes(key)
			)
				.map(([, label]) => label)
				.join(', ')}
		</p>
	{:else if review.review.length}
		<ImportCorrections
			{review}
			{columns}
			labels={new Map(COLUMN_OPTIONS)}
			{onchangeRow}
			bind:editing
		/>
	{/if}
	<form class="commit-bar" onsubmit={oncommit}>
		<button class="button" disabled={!parsed.length || review.blocked || editing !== undefined}>
			{t('import_submit', { count: parsed.length })}
		</button>
		<label class="check withheld">
			<input type="checkbox" name="unnamed" bind:checked={unnamed} />
			{t('names_hide_list')}
		</label>
	</form>
</div>

<style>
	.preview-table .invalid {
		background: var(--sun-soft);
		text-decoration: underline wavy;
		text-underline-offset: 0.25em;
	}
	.ignored-label {
		font-size: var(--text-sm);
	}
	.preview {
		display: grid;
		gap: var(--space-2);
		min-width: 0;
	}
	.preview-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.preview-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.35rem;
		margin: 0;
		font-size: var(--text-sm);
	}
	.muted,
	.sep {
		color: var(--ink-soft);
	}
	.preview-links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		font-size: var(--text-sm);
	}
	.preview-table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
		margin: 0;
	}
	.preview-table th,
	.preview-table td {
		padding: 0.4rem 0.6rem;
		border-bottom: 1px solid var(--rule);
		text-align: start;
		vertical-align: bottom;
		white-space: nowrap;
	}
	.preview-table th {
		border-bottom: 1.5px solid var(--ink);
		font-weight: 600;
		padding-top: 0.15rem;
	}
	.preview-table th.ignored,
	.preview-table td.ignored {
		color: var(--ink-soft);
		font-style: italic;
		background: var(--surface);
	}
	.orig-head {
		display: block;
		margin-bottom: 0.1rem;
		font-size: var(--text-xs);
		color: var(--ink-soft);
		font-weight: 500;
	}
	.col-select {
		width: auto;
		field-sizing: content;
		min-width: 0;
		min-height: 1.5rem;
		padding: 0 2.2em 0 0;
		border: 0;
		border-radius: 0;
		background-color: transparent;
		font-size: var(--text-sm);
		font-weight: 600;
		color: inherit;
		cursor: pointer;
	}
	.col-select:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
		border-radius: 0;
	}
	.table-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		font-size: var(--text-sm);
	}
	.headed-toggle {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.commit-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		padding-top: var(--space-1);
	}
	.withheld,
	.error {
		margin: 0;
		font-size: var(--text-sm);
	}
</style>
