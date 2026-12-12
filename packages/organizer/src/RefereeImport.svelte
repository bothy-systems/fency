<script lang="ts">
	// Drag-and-drop FIE XML (<Arbitres>) referee import with live parsed preview.
	import { FileDropzone } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { parseReferees, type ParsedXmlReferee } from '@fency/rules/referee-draw';

	let {
		open = $bindable(false),
		onsubmit
	}: {
		open?: boolean;
		onsubmit: (event: SubmitEvent) => Promise<void>;
	} = $props();

	let fileName = $state('');
	let parsed = $state<ParsedXmlReferee[]>([]);
	let error = $state('');

	async function inspect(picked: File) {
		fileName = picked.name;
		error = '';
		const bytes = await picked.arrayBuffer();
		const head = new TextDecoder('latin1').decode(bytes.slice(0, 200));
		const xml = new TextDecoder(
			/encoding\s*=\s*["']iso-8859-1/i.test(head) ? 'latin1' : 'utf-8'
		).decode(bytes);
		const found = parseReferees(xml);
		parsed = found;
		if (!found.length) error = t('referee_import_xml_empty');
	}

	function clear() {
		fileName = '';
		parsed = [];
		error = '';
	}

	async function handleSubmit(submitted: SubmitEvent) {
		await onsubmit(submitted);
		clear();
	}
</script>

<details class="import-fold" bind:open>
	<summary>{t('referee_import_xml_summary')}</summary>
	<form class="import-form" onsubmit={handleSubmit}>
		<FileDropzone
			id="referees-xml"
			name="file"
			accept=".xml,text/xml,application/xml"
			required={true}
			{fileName}
			regionLabel={t('referee_import_xml_summary')}
			inputLabel={t('referee_import_xml_label')}
			buttonLabel={t('referee_import_drop_cta')}
			orLabel={t('import_drop_or')}
			hint={t('referee_import_xml_label')}
			clearLabel={t('card_cancel')}
			onfile={inspect}
			onclear={clear}
		/>

		{#if error}
			<p class="error" role="alert">{error}</p>
		{:else if parsed.length}
			<div class="preview">
				<p class="summary">
					<strong>{t('referee_import_preview', { value1: parsed.length })}</strong>
				</p>
				<ul class="preview-list">
					{#each parsed.slice(0, 6) as ref (`${ref.licence}-${ref.family}-${ref.given}`)}
						<li>
							<span>{[ref.given, ref.family].filter(Boolean).join(' ')}</span>
							<span class="meta">
								{[ref.nation, ref.category, ref.licence].filter(Boolean).join(' · ')}
							</span>
						</li>
					{/each}
				</ul>
				<div class="preview-actions">
					<button class="button">{t('referee_import_xml_button')}</button>
					<button type="button" class="link-button" onclick={clear}>{t('card_cancel')}</button>
				</div>
			</div>
		{/if}
	</form>
</details>

<style>
	.import-fold {
		padding-top: var(--space-3);
		margin-top: var(--space-3);
		border-top: 1px solid var(--rule);
	}
	.import-fold > summary {
		cursor: pointer;
		font-weight: 600;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.import-fold > summary:hover {
		color: var(--ink);
	}
	.import-form {
		display: grid;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.preview-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.meta {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.error {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--bad);
	}
	.preview {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
	}
	.summary {
		margin: 0;
		font-size: var(--text-sm);
	}
	.preview-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.25rem;
		font-size: var(--text-sm);
	}
	.preview-list li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-2);
	}
</style>
