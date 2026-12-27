<script lang="ts">
	// Ranks teams for the draw: from their members' rankings, or from individual results.
	import { useI18n } from '../i18n/index.ts';
	import type { createTeamEntriesController } from './team-entries.svelte.ts';
	const { t, title } = useI18n();
	let { ctrl }: { ctrl: ReturnType<typeof createTeamEntriesController> } = $props();
</script>

<div class="seed-event-group">
	<button type="button" class="button quiet" onclick={ctrl.seedFromMembers}>
		{t('team_seed_top3_button')}
	</button>

	{#if ctrl.individualSources.length > 0}
		<div class="seed-event-group">
			<select aria-label={t('team_seed_from_event_placeholder')} bind:value={ctrl.seedSourceEvent}>
				<option value="">{t('team_seed_from_event_placeholder')}</option>
				{#each ctrl.individualSources as src (src.event.id)}
					<option value={src.event.id}>{title(src.event)}</option>
				{/each}
			</select>
			{#if ctrl.seedsFromTwo}<select
					aria-label={t('team_seed_other_event')}
					bind:value={ctrl.seedOtherEvent}
				>
					<option value="">{t('team_seed_other_event')}</option>
					{#each ctrl.individualSources as src (src.event.id)}
						{#if src.event.id !== ctrl.seedSourceEvent}<option value={src.event.id}
								>{title(src.event)}</option
							>{/if}
					{/each}
				</select>{/if}
			<button
				type="button"
				class="button quiet"
				disabled={!ctrl.seedSourceEvent}
				onclick={ctrl.seedFromIndividualEvent}
			>
				{t('team_seed_from_event_button')}
			</button>
			{#if ctrl.canFallback}<button
					class="button quiet"
					type="button"
					onclick={() => ctrl.useFallback()}>{t('team_fallback')}</button
				>{/if}
		</div>
	{/if}
</div>

<style>
	.seed-event-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		max-width: 100%;
		min-width: 0;
	}
	.button,
	select {
		height: var(--target);
		min-height: var(--target);
	}
	select {
		padding-block: 0;
		width: auto;
		max-width: 100%;
		min-width: 0;
	}
</style>
