<script lang="ts">
	import type { Snippet } from 'svelte';
	// Results section + file exports (CSV, British Fencing, AskFRED .frd, USA Fencing, FIE XML, DT audit) for EventPage.
	import { useI18n } from '../i18n/index.ts';
	const i18n = useI18n();
	const { dates, title, t } = i18n;
	import type {
		Card,
		DeStage,
		CompetitionStage,
		Fencer,
		PoolStage,
		standings
	} from '@fency/rules/competition';
	import { competitionRegulations } from '@fency/rules/competition';
	import { slug, title as canonicalTitle } from '@fency/rules/events';
	import type { UsfaResultsOutput } from '@fency/rules/export';
	import type { State } from '@fency/rules/kept';
	import { usfaResultsFilename } from '@fency/rules/usfa';
	import { saveWithReceipt } from '../save.ts';
	import type { EventData } from './Competition.svelte';

	import Certificates from './Certificates.svelte';
	import Results from './Results.svelte';
	import {
		buildEventAudit,
		buildEventFrd,
		buildEventUsfaResults,
		buildEventXml
	} from './team-export.ts';
	import { refereeDraws } from '@fency/rules/referee-draw';
	import UsfaResultsNotice from './UsfaResultsNotice.svelte';

	let {
		closeout,
		warning,
		data,
		revision,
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
		closeout?: Snippet;
		warning?: string;
		data: EventData;
		revision: string;
		log: State;
		isTeam: boolean;
		isSparring: boolean;
		results: ReturnType<typeof standings>;
		poolStages: PoolStage[];
		deStages: DeStage[];
		eventStages: CompetitionStage[];
		entrySeeds: Map<string, number>;
		given: Card[];
		entered: Fencer[];
		paper: (part: string) => unknown;
	} = $props();

	let showCertificates = $state(false);

	const labels = $derived(
		new Map([
			['csv', t('results_action_csv')],
			['british-fencing.csv', t('results_action_sport80')],
			['results', t('results_action_usfa_results')],
			['askfred.frd', t('results_action_askfred')],
			['usafencing.csv', t('results_action_usfa')],
			['xml', t('results_action_fie_xml')],
			['dt-audit.txt', t('results_dt_audit_report')]
		])
	);
	type Receipt = { revision: string; state: 'saved' | 'requested' };
	let files = $state<Record<string, Receipt>>({});
	let usfaPending = $state<{ filename: string; output: UsfaResultsOutput } | null>(null);
	$effect(() => {
		void revision;
		usfaPending = null;
	});
	const saved = $derived.by(() => {
		const current = Object.entries(files).filter(([, receipt]) => receipt.revision === revision);
		const list = (state: Receipt['state']) =>
			current
				.filter(([, receipt]) => receipt.state === state)
				.map(([ending]) => labels.get(ending))
				.join(', ');
		const disk = list('saved');
		const browser = list('requested');
		return [
			disk && t('offer_saved') + ' · ' + disk,
			browser && t('closeout_download') + ' · ' + browser
		]
			.filter(Boolean)
			.join(' · ');
	});
	async function download(ending: string, type: string, text: string, sep = '.') {
		const version = revision;
		const state = await saveWithReceipt(
			slug(canonicalTitle(data.event)) + sep + ending,
			type,
			text
		);
		if (state && version === revision) files[ending] = { revision: version, state };
	}
	async function saveUsfaFile(filename: string, xml: string) {
		const version = revision;
		const state = await saveWithReceipt(filename, 'application/xml', xml);
		if (state && version === revision) files.results = { revision: version, state };
	}
	async function exportUsfaResults() {
		if (!results) return;
		const eventTitle = title(data.event);
		const output = buildEventUsfaResults(
			data,
			eventTitle,
			poolStages,
			deStages,
			eventStages,
			results
		);
		const filename = usfaResultsFilename(
			`${data.competition.name} ${canonicalTitle(data.event)}`,
			data.competition.starts
		);
		if (output.errors.length) {
			usfaPending = { filename, output };
			return;
		}
		usfaPending = null;
		await saveUsfaFile(filename, output.xml);
	}
</script>

<Results
	bronzePending={deStages.some(({ table }) => table?.third && table.ready.includes(table.third))}
	{warning}
	{closeout}
	{saved}
	{results}
	country={data.competition.country ?? ''}
	starts={data.competition.starts}
	category={data.event.category}
	ageGroups={isTeam ? [] : competitionRegulations(log, data.event.id).ageGroups}
	print={() => paper('results')}
	certificates={isSparring ? undefined : () => (showCertificates = !showCertificates)}
	csv={(text) => download('csv', 'text/csv', text)}
	sport80={(text) => download('british-fencing.csv', 'text/csv', text, '-')}
	usfa={(text) => download('usafencing.csv', 'text/csv', text, '-')}
	usfaResults={isSparring || isTeam ? undefined : exportUsfaResults}
	frd={isSparring
		? undefined
		: () =>
				results &&
				download(
					'askfred.frd',
					'application/xml',
					buildEventFrd(log, isTeam, data, poolStages, deStages, eventStages, results, entrySeeds),
					'-'
				)}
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
					buildEventAudit(
						data,
						title(data.event),
						eventStages,
						given,
						results,
						entered,
						i18n.locale,
						refereeDraws(log, data.event.id)
					)
				)}
>
	{#snippet notice()}
		{#if usfaPending}
			<UsfaResultsNotice
				issues={usfaPending.output.errors}
				onDownloadAnyway={() => {
					if (!usfaPending) return;
					const { filename, output } = usfaPending;
					usfaPending = null;
					void saveUsfaFile(filename, output.xml);
				}}
				onDismiss={() => (usfaPending = null)}
			/>
		{/if}
	{/snippet}
</Results>

{#if showCertificates && results && results.places.length && !warning && !isSparring}
	<Certificates
		competitionName={data.competition.name}
		eventTitle={title(data.event)}
		venue={data.competition.venue}
		dateLabel={data.competition.starts
			? dates({
					starts: data.competition.starts,
					ends: data.competition.ends || data.competition.starts
				})
			: ''}
		{results}
		{isTeam}
		{log}
		eventId={data.event.id}
		onPrint={() => paper('certificates')}
		onClose={() => (showCertificates = false)}
	/>
{/if}
