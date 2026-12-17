<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	let {
		children,
		direct = false,
		open = false
	}: { children: Snippet; direct?: boolean; open?: boolean } = $props();
</script>

{#if direct}
	{@render children()}
{:else}
	<details class="more" {open}>
		<summary>{t('add_this_referee_ecd05d')}</summary>
		{@render children()}
	</details>
{/if}

<style>
	details {
		margin-block: var(--space-2);
	}
	summary {
		width: fit-content;
	}
	details[open] summary {
		margin-bottom: var(--space-2);
	}
</style>
