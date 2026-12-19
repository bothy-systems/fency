<script lang="ts">
	import type { EventController } from './competition-controller.svelte.ts';
	import type { EventData } from './Competition.svelte';
	import type { CompetitionSessionStore } from '../stores/tournament-session.svelte.ts';
	import { useI18n } from '../i18n/index.ts';
	import { useOrganizer } from '../organizer.ts';
	import EventCloseout from './CompetitionCloseout.svelte';
	import ClassificationReview from './ClassificationReview.svelte';
	import EventResults from './CompetitionResults.svelte';
	import { eventRevision } from './closeout.ts';
	const { t } = useI18n();
	const organizer = useOrganizer();
	let {
		ctrl,
		session,
		data,
		visibilityUrl,
		paper
	}: {
		ctrl: EventController;
		session: CompetitionSessionStore;
		data: EventData;
		visibilityUrl: string;
		paper: (part: string) => unknown;
	} = $props();
	const warning = $derived(
		ctrl.progression.stale
			? t(ctrl.progression.stale.kind === 'de' ? 'de_stale_stage' : 'pools_stale_stage')
			: ctrl.progression.unassigned[0]
				? t('late_review', { value1: ctrl.progression.unassigned[0].name })
				: undefined
	);
	const revision = $derived(
		ctrl.showing === 'results' ? eventRevision(session.log, data.event.id) : ''
	);
</script>

{#snippet closeout()}
	{#if ctrl.showing === 'results' && (ctrl.results?.final || organizer.account())}
		<EventCloseout
			eventId={data.event.id}
			competition={data.competition}
			{session}
			{visibilityUrl}
			clashes={ctrl.clashes.length}
			final={!!ctrl.results?.final}
			{revision}
		/>
	{/if}
{/snippet}
{#if ctrl.finalTable?.review && !warning && (ctrl.correction || ctrl.finalTable.review.pending || ctrl.finalTable.review.removed.length || ctrl.finalTable.review.decision)}
	{#key JSON.stringify( [ctrl.finalTable.id, ctrl.finalTable.review.basis, ctrl.finalTable.review.decision, ctrl.correction] )}
		<ClassificationReview
			review={ctrl.finalTable.review}
			proposed={ctrl.correction}
			save={ctrl.classify}
		/>
	{/key}
{/if}
<EventResults
	warning={warning ?? (ctrl.finalTable?.review?.pending ? t('review_classification') : undefined)}
	{closeout}
	{revision}
	{data}
	log={session.log}
	isTeam={ctrl.isTeam}
	isSparring={ctrl.isSparring}
	results={ctrl.results}
	poolStages={ctrl.poolStages}
	deStages={ctrl.deStages}
	eventStages={ctrl.eventStages}
	entrySeeds={ctrl.entrySeeds}
	given={ctrl.given}
	entered={ctrl.entered}
	{paper}
/>
