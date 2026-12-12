<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	import { put, type Fencer } from '@fency/rules/competition';
	import ScoreConfirm from './ScoreConfirm.svelte';
	const { t } = useI18n();
	let {
		event,
		entered,
		set
	}: { event: string; entered: Fencer[]; set: (sets: [string, unknown][]) => unknown } = $props();
	let privacy = $state<boolean | null>(null);
	/** Every name kept off the published pages, or every name on them: a youth event's, say. */
	const naming = (hidden: boolean) => {
		privacy = null;
		return set(
			entered
				.filter((fencer) => !!fencer.hidden !== hidden)
				.map(({ id: fencer, name, present: here, hidden: was, ...rest }) =>
					put('fencer', event, fencer, hidden ? { ...rest, hidden } : rest)
				)
		);
	};
</script>

{#if privacy !== null}<ScoreConfirm
		message={t(privacy ? 'names_hide_all' : 'names_show_all') + ' (' + entered.length + ')?'}
		onconfirm={() => privacy !== null && naming(privacy)}
		oncancel={() => (privacy = null)}
	/>{:else}
	<p class="names">
		{#if entered.some((fencer) => !fencer.hidden)}
			<button class="link-button" onclick={() => (privacy = true)}>{t('names_hide_all')}</button>
		{:else}
			<button class="link-button" onclick={() => (privacy = false)}>{t('names_show_all')}</button>
		{/if}
	</p>{/if}

<style>
	.names {
		margin-block: var(--space-2);
		font-size: var(--text-sm);
	}
</style>
