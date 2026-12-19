<script lang="ts">
	import type { ImportFile } from './import-file.svelte.ts';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let { file, reset }: { file: ImportFile; reset: () => void } = $props();
</script>

{#if file.sheets.length > 1}
	<label class="field"
		>{t('import_worksheet')}
		<select
			value={file.selected}
			onchange={(event) => {
				reset();
				file.selected = event.currentTarget.selectedIndex;
			}}
		>
			{#each file.sheets as sheet, i (i)}
				<option value={i}>{sheet.name}</option>
			{/each}
		</select></label
	>
{/if}
