<script lang="ts">
	import type { EventController } from './event-controller.svelte.ts';
	import type { EventData } from './Event.svelte';
	import type { CompetitionSessionStore } from '../stores/competition-session.svelte.ts';
	import { useI18n } from '../i18n/index.ts';
	import { useOrganizer } from '../organizer.ts';
	import EventCloseout from './EventCloseout.svelte';
	import EventResults from './EventResults.svelte';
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
<EventResults
	{warning}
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
