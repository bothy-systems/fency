<script lang="ts">
	// Shows where a derived event's fencers and seeding came from, and lets the organiser refresh
	// them if the parent round's scores changed before this event's first draw.
	import { useI18n } from '../i18n/index.ts';
	const { path: pagePath, title, t } = useI18n();
	import type { CompetitionStage, sourceStatus } from '@fency/rules/competition';
	import type { Gender, Weapon } from '@fency/rules/events';

	type Status = NonNullable<ReturnType<typeof sourceStatus>>;
	let {
		status,
		competitionId,
		parentEvent,
		drawn,
		onrefresh
	}: {
		status: Status;
		competitionId: string;
		parentEvent: { id: string; weapon: Weapon; gender: Gender; category: string } | undefined;
		drawn: boolean;
		onrefresh: () => unknown;
	} = $props();

	const parentName = $derived(parentEvent ? title(parentEvent) : t('the_pools_ce5934'));
	const stageName = $derived.by(() => {
		const stage: CompetitionStage | null = status.parentStage;
		if (!stage) return t('round_value1_e7071d', { value1: status.source.stage });
		return stage.kind === 'pools'
			? t('round_value1_e7071d', { value1: stage.ordinal })
			: stage.ordinal > 1
				? t('de_round_name', { value1: stage.ordinal })
				: t('direct_elimination_0df0c0');
	});
</script>

<div class="source-banner">
	<p class="hint">
		{#if parentEvent}
			<a href={pagePath(`/tournaments/${competitionId}/competitions/${parentEvent.id}`)}>
				{t('derive_from_banner', { value1: parentName, value2: stageName })}
			</a>
		{:else}
			{t('derive_from_banner', { value1: parentName, value2: stageName })}
		{/if}
	</p>
	{#if status.stale}
		<p class="error">
			<span role="alert">{t('derive_stale', { value1: parentName })}</span>
			{#if !drawn && status.currentFencers.length >= 2}
				<button class="button quiet" onclick={onrefresh}>{t('derive_refresh')}</button>
			{/if}
		</p>
	{/if}
</div>

<style>
	.source-banner {
		margin-bottom: var(--space-2);
	}
	.source-banner p {
		margin: var(--space-1) 0;
	}
	.error {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
</style>
