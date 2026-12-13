<script lang="ts">
	import { ActionMenu, Modal } from '@fency/design/ui';
	import type { DrawnPools } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		drawn,
		startMove,
		discard
	}: { drawn: DrawnPools; startMove: () => void; discard: () => unknown } = $props();
	let asking = $state<string>();
	// Withdrawals annul bouts for ranking, but their saved scores still belong to the draw.
	const savedScores = $derived(
		drawn.pools.reduce((count, pool) => count + pool.bouts.filter((bout) => bout.result).length, 0)
	);
</script>

<ActionMenu label={t('more_d47d7c')} align="end">
	{#if drawn.pools.length > 1}<button type="button" onclick={startMove}
			>{t('move_a_fencer_22ddfe')}</button
		>{/if}
	<button
		type="button"
		class="danger"
		onclick={() => (savedScores ? (asking = drawn.draw) : discard())}
	>
		{t('throw_this_draw_a31050')}
	</button></ActionMenu
>
{#if asking === drawn.draw}
	<Modal
		title={t('throw_this_draw_a31050')}
		closeLabel={t('keep_it_fdce5d')}
		showClose={false}
		maxWidth="32rem"
		onclose={() => (asking = undefined)}
	>
		<p role="alert">
			{t('this_removes_the_9bcc36_plural', { value1: savedScores, count: savedScores })}
		</p>
		<div class="work-tools">
			<button type="button" class="button quiet" onclick={() => (asking = undefined)}
				>{t('keep_it_fdce5d')}</button
			>
			<button
				type="button"
				class="link-button danger"
				onclick={() => {
					asking = undefined;
					discard();
				}}>{t('yes_throw_the_95d4a0')}</button
			>
		</div>
	</Modal>
{/if}
