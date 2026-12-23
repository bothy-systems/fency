<script lang="ts">
	import { tick } from 'svelte';
	import { ActionMenu, Modal } from '@fency/design/ui';
	import type { DrawnPools } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		context,
		ranking,
		drawn,
		team = false,
		startMove,
		savedPoolScores,
		discard
	}: {
		context: string;
		ranking?: string;
		drawn: DrawnPools;
		team?: boolean;
		startMove: () => void;
		savedPoolScores: (draw: string) => number;
		discard: () => Promise<boolean>;
	} = $props();
	let asking = $state<string>();
	let failed = $state(false);
	async function ask(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
		// WebKit doesn't focus buttons on click. Commit any pending edit before showing the score count.
		const id = drawn.draw;
		const trigger = event.currentTarget;
		trigger.focus({ preventScroll: true });
		// A pending correction may open its own review. Resolve that before offering discard.
		await tick();
		if (!trigger.isConnected || drawn.draw !== id || document.querySelector('[aria-modal="true"]'))
			return;
		failed = false;
		asking = drawn.draw;
	}
	let saving = $state(false);
	async function confirmDiscard() {
		if (saving || asking !== drawn.draw) return;
		saving = true;
		try {
			failed = !(await discard());
		} catch {
			failed = true;
		} finally {
			saving = false;
		}
	}
</script>

{#if drawn.pools.length > 1}
	<ActionMenu label={t('more_d47d7c')} align="end">
		{#if ranking}<a href={ranking}>{t('pools_see_ranking')}</a>{/if}
		<button type="button" onclick={startMove}
			>{t(team ? 'team_move_to_pool' : 'move_a_fencer_22ddfe')}</button
		>
		<button type="button" class="danger" onclick={ask}>{t('throw_this_draw_a31050')}</button>
	</ActionMenu>
{:else}
	<button
		type="button"
		class="link-button danger"
		aria-haspopup="dialog"
		onmousedown={(event) => {
			if (event.button === 0) event.preventDefault();
		}}
		onclick={ask}>{t('throw_this_draw_a31050')}</button
	>
{/if}
{#if asking === drawn.draw}
	{@const savedScores = savedPoolScores(drawn.draw)}
	<Modal
		eyebrow={context}
		title={t('throw_this_draw_a31050')}
		closeLabel={t('keep_it_fdce5d')}
		showClose={false}
		maxWidth="32rem"
		onclose={() => (asking = undefined)}
	>
		<p role="alert">
			{savedScores
				? t('this_removes_the_9bcc36_plural', { value1: savedScores, count: savedScores })
				: t('discard_unscored')}
		</p>
		{#if failed}<p role="alert" class="error">{t('this_laptop_couldnt_3f25c8')}</p>{/if}
		<div class="work-tools">
			<button type="button" class="button quiet" onclick={() => (asking = undefined)}
				>{t('keep_it_fdce5d')}</button
			>
			<button type="button" class="link-button danger" disabled={saving} onclick={confirmDiscard}
				>{t('yes_throw_the_95d4a0')}</button
			>
		</div>
	</Modal>
{/if}
