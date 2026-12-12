<script lang="ts">
	// Results section + file exports (CSV, Sport:80, USA Fencing, FIE XML, DT audit) for EventPage.
	import { useI18n } from '../i18n/index.ts';
	const { title } = useI18n();
	import type {
		Card,
		DeStage,
		EventStage,
		Fencer,
		PoolStage,
		standings
	} from '@fency/rules/competition';
	import { slug, title as canonicalTitle } from '@fency/rules/events';
	import type { State } from '@fency/rules/kept';
	import { save } from '../save.ts';
	import type { EventData } from './Event.svelte';
	import Results from './Results.svelte';
	import { buildEventAudit, buildEventXml } from './team-export.ts';

	let {
		data,
		log,
		isTeam,
		isSparring,
		results,
		poolStages,
		deStages,
		eventStages,
		entrySeeds,
		given,
		entered,
		paper
	}: {
		data: EventData;
		log: State;
		isTeam: boolean;
		isSparring: boolean;
		results: ReturnType<typeof standings>;
		poolStages: PoolStage[];
		deStages: DeStage[];
		eventStages: EventStage[];
		entrySeeds: Map<string, number>;
		given: Card[];
		entered: Fencer[];
		paper: (part: string) => unknown;
	} = $props();

	const download = (ending: string, type: string, text: string, sep = '.') =>
		save(`${slug(canonicalTitle(data.event))}${sep}${ending}`, type, text);
</script>

<Results
	{results}
	country={data.competition.country ?? ''}
	starts={data.competition.starts}
	category={data.event.category}
	print={() => paper('results')}
	csv={(text) => download('csv', 'text/csv', text)}
	sport80={(text) => download('sport80.csv', 'text/csv', text, '-')}
	usfa={(text) => download('usafencing.csv', 'text/csv', text, '-')}
	xml={isSparring
		? undefined
		: () =>
				results &&
				download(
					'xml',
					'application/xml',
					buildEventXml(log, isTeam, data, poolStages, deStages, eventStages, results, entrySeeds)
				)}
	audit={isSparring
		? undefined
		: () =>
				results &&
				download(
					'dt-audit.txt',
					'text/plain',
					buildEventAudit(data, title(data.event), eventStages, given, results, entered)
				)}
/>
