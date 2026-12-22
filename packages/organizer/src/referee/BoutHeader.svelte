<script lang="ts">
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		title,
		showTools = true,
		sound,
		swapped,
		onclose,
		onsound,
		onswap
	}: {
		title: string;
		showTools?: boolean;
		sound: boolean;
		swapped: boolean;
		onclose: () => void;
		onsound: () => void;
		onswap: () => void;
	} = $props();
</script>

<div class="top">
	<button type="button" class="link-button" onclick={onclose}>{t('back_to_your_98a517')}</button>
	<div class="top-right">
		<h1 class="bout-title">{title}</h1>
		{#if showTools}
			<div class="top-tools">
				<button
					type="button"
					class="icon-btn"
					class:off={!sound}
					aria-haspopup="dialog"
					aria-label={sound ? t('ref_sound_on') : t('ref_sound_off')}
					title={sound ? t('ref_sound_on') : t('ref_sound_off')}
					onclick={onsound}
				>
					{#if sound}
						<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
							<path
								fill="currentColor"
								d="M9.5 4.2 5.4 7.5H2.8a.8.8 0 0 0-.8.8v3.4c0 .44.36.8.8.8h2.6l4.1 3.3a.6.6 0 0 0 .97-.47V4.67a.6.6 0 0 0-.97-.47Zm3.5 2.5a.75.75 0 0 0-1.06 1.06 3.2 3.2 0 0 1 0 4.48.75.75 0 1 0 1.06 1.06 4.7 4.7 0 0 0 0-6.6Zm2.2-2.2a.75.75 0 0 0-1.06 1.06 6.3 6.3 0 0 1 0 8.88.75.75 0 1 0 1.06 1.06 7.8 7.8 0 0 0 0-11Z"
							/>
						</svg>
					{:else}
						<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
							<path
								fill="currentColor"
								d="M9.5 4.2 5.4 7.5H2.8a.8.8 0 0 0-.8.8v3.4c0 .44.36.8.8.8h2.6l4.1 3.3a.6.6 0 0 0 .97-.47V4.67a.6.6 0 0 0-.97-.47Zm8.28 3.02a.75.75 0 0 0-1.06 0L15 8.94l-1.72-1.72a.75.75 0 1 0-1.06 1.06L13.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L15 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L16.06 10l1.72-1.72a.75.75 0 0 0 0-1.06Z"
							/>
						</svg>
					{/if}
				</button>
				<button
					type="button"
					class="icon-btn"
					aria-pressed={swapped}
					aria-label={t('ref_swap_sides')}
					title={t('ref_swap_sides')}
					onclick={onswap}
				>
					<span aria-hidden="true">⇄</span>
				</button>
			</div>
		{/if}
	</div>
</div>

<style>
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		min-width: 0;
		font-size: var(--text-xs);
		color: var(--ink-soft);
	}
	.top > .link-button {
		flex-shrink: 0;
		white-space: nowrap;
	}
	.top-right {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		min-width: 0;
	}
	.bout-title {
		margin: 0;
		font: inherit;
		color: inherit;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.top-tools {
		display: flex;
		flex-shrink: 0;
		gap: 0.3rem;
	}
	.icon-btn {
		display: inline-grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		padding: 0;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		font-size: 0.95rem;
		font-weight: 700;
		cursor: pointer;
	}
	.icon-btn:hover {
		background: var(--hover);
	}
	.icon-btn.off,
	.icon-btn[aria-pressed='false'] {
		color: var(--ink-soft);
	}
</style>
