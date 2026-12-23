<script lang="ts">
	// Interactive FIE 9-leg 45-touch team relay match sheet (organiser DT view).
	// Supports side draw, lineups and reserve substitutions,
	// 2026-27 P-cards (P-red / P-black), priority OT, final-only results, print, and score sync.
	import { tick } from 'svelte';
	import {
		Badge,
		SegmentedTabs,
		Modal,
		Notice,
		PrintHeader,
		PrintSignatures,
		printScoped,
		printTimestamp
	} from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { locale, t } = useI18n();
	const formatDay = (iso?: string) => {
		if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso ?? '';
		return new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric'
		});
	};
	import { get, put, type Where } from '@fency/rules/competition';
	import type { CompetitionFormat } from '@fency/rules/events';
	import type {
		BestOfNineLegRecord,
		MatchMeta,
		RelayLegRecord,
		State,
		TeamLineup
	} from '@fency/rules/kept';
	import { formatPiste, getRoster, printedReferee } from './referee-roster.ts';

	const roster = getRoster();
	import {
		relayMetaForMatch,
		canReturn,
		checkLineup,
		checkSubstitution,
		teamMatchFromState,
		teamMembers,
		teams as allTeams,
		type LegNumber,
		type StarterIndex,
		type Substitution
	} from '@fency/rules/team';
	import CaptainAccessModal from './CaptainAccessModal.svelte';
	import TeamBestOfNineTable from './TeamBestOfNineTable.svelte';
	import TeamLineups from './TeamLineups.svelte';
	import TeamPrintCards from './TeamPrintCards.svelte';
	import TeamRelayTable from './TeamRelayTable.svelte';

	let {
		competitionId = '',
		competitionName = '',
		event,
		format,
		eventTitle = '',
		printMeta = '',
		where,
		log,
		matchId,
		heading,
		teams: pair,
		onwrites,
		onsyncscore,
		onclose
	}: {
		competitionId?: string;
		competitionName?: string;
		event: string;
		format?: CompetitionFormat;
		eventTitle?: string;
		printMeta?: string;
		where?: Where;
		log: State;
		matchId: string;
		heading: string;
		teams: [{ id: string; name: string }, { id: string; name: string }];
		onwrites: (writes: [string, unknown][]) => unknown;
		onsyncscore: (hits: [number, number], winner: 0 | 1) => unknown;
		onclose: () => void;
	} = $props();

	const headerPrintMeta = $derived.by(() => {
		if (!where?.date) return printMeta;
		const parts = printMeta.split(' · ').filter(Boolean);
		const venueOnly = parts.length > 1 ? parts.slice(1).join(' · ') : '';
		return [formatDay(where.date), venueOnly].filter(Boolean).join(' · ');
	});

	const wherePrintMeta = $derived.by(() => {
		if (!where) return '';
		const mainRef = printedReferee(where.referee, where.official, roster.people);
		const videos = (where.assistants ?? [])
			.filter((a) => a.role === 'V')
			.map((a) => printedReferee(a.referee, a.official, roster.people))
			.filter(Boolean);
		const assists = (where.assistants ?? [])
			.filter((a) => a.role === 'A')
			.map((a) => printedReferee(a.referee, a.official, roster.people))
			.filter(Boolean);
		return [
			formatPiste(where.piste, (v) => t('piste_value1_53dc37', { value1: v })),
			where.time ?? '',
			mainRef ? t('referee_value1_c202fa', { value1: mainRef }) : '',
			videos.length ? t('de_bout_video_ref', { value1: videos.join(', ') }) : '',
			assists.length ? t('de_bout_assist_refs', { value1: assists.join(', ') }) : ''
		]
			.filter(Boolean)
			.join(' · ');
	});

	const eventTeams = $derived(allTeams(log, event));
	const teamTag = (idx: 0 | 1) => {
		const rec = get(log, 'team', event, pair[idx].id);
		const parts = [rec?.division, rec?.rank ? `#${rec.rank}` : ''].filter(Boolean);
		return parts.length ? `${pair[idx].name} (${parts.join(' · ')})` : pair[idx].name;
	};
	const teamCodes = $derived<[string, string]>([
		get(log, 'team', event, pair[0].id)?.captainCode ?? '',
		get(log, 'team', event, pair[1].id)?.captainCode ?? ''
	]);
	let shareTeamId = $state<string | null>(null);

	const meta = $derived<MatchMeta>(relayMetaForMatch(log, event, matchId, pair));
	const rawLineup0 = $derived<TeamLineup | null>(get(log, 'lineup', event, matchId, 0) ?? null);
	const rawLineup1 = $derived<TeamLineup | null>(get(log, 'lineup', event, matchId, 1) ?? null);
	const lineup0 = $derived<TeamLineup>(
		rawLineup0 ?? { starters: ['', '', ''], reserve: null, locked: false }
	);
	const lineup1 = $derived<TeamLineup>(
		rawLineup1 ?? { starters: ['', '', ''], reserve: null, locked: false }
	);

	const match = $derived(teamMatchFromState(log, event, matchId, format, undefined, meta));
	const relay = $derived(match.kind === 'relay' ? match : null);
	/** The most either team can score: hits in a relay, bouts won in a best of 9. */
	const maxScore = $derived(
		match.kind === 'relay' ? match.spec.legs * match.spec.step : match.spec.stopAtFiveWins ? 5 : 9
	);
	const minStarters = $derived(relay?.spec.legs === 4 ? (2 as const) : (3 as const));
	const firstSlots = $derived(minStarters === 2 ? '1–2' : '1–2–3');
	const secondSlots = $derived(minStarters === 2 ? '4–5' : '4–5–6');
	const hasLegs = $derived(match.started);
	const errors = $derived(match.kind === 'relay' ? match.relay.errors : match.bestOfNine.errors);
	const warnings = $derived(
		match.kind === 'relay' && match.status !== 'complete' ? match.relay.warnings : []
	);
	const legMap = $derived(new Map(relay?.relay.legs.map((l) => [l.leg, l] as const)));

	const membersA = $derived(teamMembers(log, event, pair[0].id));
	const membersB = $derived(teamMembers(log, event, pair[1].id));
	const memberName = $derived(
		new Map([...membersA, ...membersB].map((m) => [m.id, m.name] as const))
	);

	const lineupIssues0 = $derived(
		membersA.length && rawLineup0
			? checkLineup(rawLineup0, new Set(membersA.map((m) => m.id)), { minStarters })
			: []
	);
	const lineupIssues1 = $derived(
		membersB.length && rawLineup1
			? checkLineup(rawLineup1, new Set(membersB.map((m) => m.id)), { minStarters })
			: []
	);

	let quickA = $state<number>();
	let quickB = $state<number>();
	let mode = $state<'legs' | 'final'>('legs');
	const finalOnly = $derived(mode === 'final' && !hasLegs);
	/** Whether the typed final score is one this match can end on. */
	const canQuickFill = $derived.by(() => {
		if (
			hasLegs ||
			quickA === undefined ||
			quickB === undefined ||
			!Number.isInteger(quickA) ||
			!Number.isInteger(quickB) ||
			quickA === quickB
		)
			return false;
		const [low, high] = [Math.min(quickA, quickB), Math.max(quickA, quickB)];
		if (low < 0 || high > maxScore) return false;
		if (match.kind === 'relay') return true;
		return match.spec.stopAtFiveWins ? high === 5 : low + high === 9;
	});
	const modes = $derived([
		{
			value: 'legs',
			label: relay ? t('team_open_leg_sheet', { value1: relay.spec.legs }) : t('team_bout_sheet')
		},
		{ value: 'final', label: t('team_quickfill_button') }
	] as const);
	let subMessage = $state('');
	let medical = $state(false);

	function saveMeta(next: MatchMeta) {
		void onwrites([put('matchMeta', event, matchId, next)]);
	}

	function swapSides() {
		saveMeta({ ...meta, slots123: meta.slots123 === 0 ? 1 : 0 });
	}

	function updateLineup(
		side: 0 | 1,
		patch: {
			starterIndex?: StarterIndex;
			value?: string;
			reserve?: string | null;
			locked?: boolean;
		}
	) {
		const current = side === 0 ? lineup0 : lineup1;
		const starters: [string, string, string] = [
			current.starters[0],
			current.starters[1],
			current.starters[2]
		];
		if (patch.starterIndex !== undefined && patch.value !== undefined) {
			starters[patch.starterIndex] = patch.value;
		}
		const next: TeamLineup = {
			starters,
			reserve: (patch.reserve !== undefined ? patch.reserve : current.reserve) || null,
			locked: patch.locked !== undefined ? patch.locked : current.locked
		};
		void onwrites([put('lineup', event, matchId, side, next)]);
	}

	function updateLeg(
		legNum: LegNumber,
		score0: string,
		score1: string,
		override?: Partial<RelayLegRecord>
	) {
		if (score0 === '' && score1 === '') {
			void onwrites([put('leg', event, matchId, legNum, null)]);
			return;
		}
		if (score0 === '' || score1 === '') return;
		const c0 = Number(score0);
		const c1 = Number(score1);
		if (!Number.isInteger(c0) || !Number.isInteger(c1) || c0 < 0 || c1 < 0) return;
		if (!relay) return;
		const { spec } = relay;
		const existing = legMap.get(legNum);
		const target = legNum * spec.step;
		const defaultEnd: RelayLegRecord['endedBy'] = c0 >= target || c1 >= target ? 'target' : 'time';
		const record: RelayLegRecord = {
			cumulative: [c0, c1],
			endedBy: override?.endedBy ?? existing?.endedBy ?? defaultEnd,
			...(existing?.priority !== undefined ? { priority: existing.priority } : {}),
			...(existing?.pRedAt ? { pRedAt: existing.pRedAt } : {}),
			...(existing?.pCard ? { pCard: existing.pCard } : {}),
			...(existing?.penaltyOverTarget ? { penaltyOverTarget: true } : {}),
			...override
		};
		if (record.endedBy === 'p_black') record.pCard = 'p-black';
		else if (record.pCard === 'p-black') {
			if (record.pRedAt) record.pCard = 'p-red';
			else delete record.pCard;
		}
		void onwrites([put('leg', event, matchId, legNum, record)]);
	}

	function triggerSub(side: 0 | 1, legNum: LegNumber, replacedIndex: StarterIndex) {
		subMessage = '';
		const currentLineup = side === 0 ? rawLineup0 : rawLineup1;
		if (!relay) return;
		const { spec } = relay;
		const completedBefore = relay.relay.legs.filter((l) => l.leg < legNum).length;
		const existing = side === 0 ? meta.sub0 : meta.sub1;
		if (existing && !canReturn(existing, meta.slots123, legNum, spec)) return;
		const sub: Substitution = existing
			? { ...existing, returnLeg: legNum }
			: { side, replacedIndex, fromLeg: legNum, reason: medical ? 'medical' : 'tactical' };
		const check = checkSubstitution(sub, currentLineup, completedBefore, spec, meta.slots123);
		if (check.errors.length) {
			subMessage = check.errors[0] ?? t('team_sub_invalid');
			return;
		}
		medical = false;
		if (check.warnings.length) subMessage = check.warnings[0] ?? '';
		saveMeta(side === 0 ? { ...meta, sub0: sub } : { ...meta, sub1: sub });
	}

	function saveBout(bout: LegNumber, record: BestOfNineLegRecord | null) {
		void onwrites([put('boutLeg', event, matchId, bout, record)]);
	}

	function subBout(side: 0 | 1, bout: LegNumber, replacedIndex: StarterIndex) {
		const existing = side === 0 ? meta.sub0 : meta.sub1;
		const sub: Substitution = existing
			? { ...existing, returnLeg: bout }
			: { side, replacedIndex, fromLeg: bout, reason: medical ? 'medical' : 'tactical' };
		medical = false;
		saveMeta(side === 0 ? { ...meta, sub0: sub } : { ...meta, sub1: sub });
	}

	function clearSub(side: 0 | 1) {
		const existing = side === 0 ? meta.sub0 : meta.sub1;
		if (existing?.returnLeg) {
			const restored = { ...existing };
			delete restored.returnLeg;
			saveMeta(side === 0 ? { ...meta, sub0: restored } : { ...meta, sub1: restored });
			return;
		}
		saveMeta({
			slots123: meta.slots123,
			pBlackAdvantage: meta.pBlackAdvantage,
			...(side === 1 && meta.sub0 ? { sub0: meta.sub0 } : {}),
			...(side === 0 && meta.sub1 ? { sub1: meta.sub1 } : {}),
			...(meta.terminated ? { terminated: meta.terminated } : {})
		});
	}

	function applyQuickFill(submitted: SubmitEvent) {
		submitted.preventDefault();
		const a = Number(quickA);
		const b = Number(quickB);
		if (!canQuickFill || !Number.isInteger(a) || !Number.isInteger(b)) return;
		const winner: 0 | 1 = a > b ? 0 : 1;
		onsyncscore([a, b], winner);

		onclose();
	}
	let sheetEl: HTMLElement | undefined;
	let printedAt = $state('');

	async function printSheet() {
		printedAt = printTimestamp();
		await tick();
		printScoped(sheetEl ?? null);
	}

	const onPrint = (ev: Event) => {
		if (ev.defaultPrevented || !sheetEl) return;
		const modals = document.querySelectorAll('[aria-modal="true"]');
		const topmost = modals.item(modals.length - 1);
		if (!topmost?.contains(sheetEl)) return;
		ev.preventDefault();
		void printSheet();
	};

	$effect(() => {
		window.addEventListener('fency-print', onPrint);
		return () => window.removeEventListener('fency-print', onPrint);
	});
</script>

<Modal
	titleId="team-sheet-title"
	eyebrow={heading}
	closeLabel={t('derive_close')}
	maxWidth="74rem"
	align="start"
	zIndex={40}
	{onclose}
>
	{#snippet titleContent()}
		{pair[0].name}
		{#if !hasLegs}
			·
		{:else}<Badge tone="accent">{match.score[0]} – {match.score[1]}</Badge>{/if}
		{pair[1].name}
	{/snippet}

	{#snippet headerExtra()}
		{#if !hasLegs}
			<SegmentedTabs items={modes} label={heading} bind:value={mode} />
		{/if}
		<button type="button" class="button quiet" onclick={printSheet}>
			{t('team_print_sheet')}
		</button>
	{/snippet}

	{#if finalOnly}
		<form class="no-print" onsubmit={applyQuickFill}>
			<div class="quick-inputs aligned-fields dense">
				<label>
					{pair[0].name}
					<input type="number" min="0" max={maxScore} bind:value={quickA} required />
				</label>
				<label>
					{pair[1].name}
					<input type="number" min="0" max={maxScore} bind:value={quickB} required />
				</label>
				<div class="quick-actions">
					<button class="button field-action" disabled={!canQuickFill}
						>{t('team_save_match_result')}</button
					>
				</div>
			</div>
		</form>
	{/if}
	<div dir="ltr" class="sheet-print" class:final-only={finalOnly} bind:this={sheetEl}>
		<PrintHeader
			eyebrow={[competitionName, eventTitle].filter(Boolean).join(' · ') || heading}
			title={hasLegs
				? `${pair[0].name} ${match.score[0]} – ${match.score[1]} ${pair[1].name}`
				: `${pair[0].name} – ${pair[1].name}`}
			meta={[
				heading,
				headerPrintMeta,
				wherePrintMeta,
				printedAt ? t('print_printed_at', { value1: printedAt }) : ''
			]
				.filter(Boolean)
				.join(' · ')}
		/>

		<div class="no-print">
			{#if match.status === 'complete' && match.winner !== null}
				<Notice tone="good" class="sheet-notice">
					<strong>
						{t('team_match_complete_banner', {
							value1: pair[match.winner].name,
							value2: match.score[0],
							value3: match.score[1]
						})}
					</strong>
					{#snippet actions()}
						<button
							type="button"
							class="button"
							onclick={() => {
								if (match.winner !== null) {
									onsyncscore(match.score, match.winner);
									onclose();
								}
							}}
						>
							{t('team_save_match_result')}
						</button>
					{/snippet}
				</Notice>
			{/if}

			{#if errors.length}
				<Notice tone="bad" class="sheet-notice">
					<ul class="error-list">
						{#each errors as err (err)}
							<li>{err}</li>
						{/each}
					</ul>
				</Notice>
			{/if}

			{#if warnings.length || subMessage}
				<Notice tone="warn" class="sheet-notice">
					{[...warnings, ...(subMessage ? [subMessage] : [])].join(' · ')}
				</Notice>
			{/if}
		</div>

		<section class="setup-bar no-print aligned-fields dense">
			<div class="side-draw">
				<span>
					<strong>{pair[meta.slots123].name}</strong>: {firstSlots} ·
					<strong>{pair[meta.slots123 === 0 ? 1 : 0].name}</strong>: {secondSlots}
				</span>
				<button
					type="button"
					class="button quiet field-action"
					disabled={hasLegs}
					onclick={swapSides}
				>
					{t('team_swap_sides', { value1: firstSlots, value2: secondSlots })}
				</button>
			</div>
			{#if relay}
				<label class="adv-pick">
					<span>{t('team_pblack_advantage')}</span>
					<select
						value={String(meta.pBlackAdvantage)}
						onchange={(e) =>
							saveMeta({ ...meta, pBlackAdvantage: e.currentTarget.value === '1' ? 1 : 0 })}
					>
						{#if meta.pBlackAdvantage === null}<option value="null" disabled>–</option>{/if}
						<option value="0">{pair[0].name}</option>
						<option value="1">{pair[1].name}</option>
					</select>
				</label>
			{/if}
		</section>
		<p class="print-sides print-only">
			<strong>{teamTag(meta.slots123)}</strong>: {firstSlots} ·
			<strong>{teamTag(meta.slots123 === 0 ? 1 : 0)}</strong>: {secondSlots}{#if meta.pBlackAdvantage !== null}
				{' · '}<strong>{t('p_black_mark')}</strong>: {teamTag(meta.pBlackAdvantage)}
			{/if}
		</p>

		<TeamLineups
			{minStarters}
			{meta}
			{pair}
			members={[membersA, membersB]}
			lineups={[lineup0, lineup1]}
			issues={[lineupIssues0, lineupIssues1]}
			codes={teamCodes}
			onupdate={updateLineup}
			onclearsub={clearSub}
			onshare={competitionId ? (teamId) => (shareTeamId = teamId) : undefined}
		/>

		{#if match.status !== 'complete' && ((rawLineup0?.reserve && !meta.sub0) || (rawLineup1?.reserve && !meta.sub1))}
			<label class="inline-check no-print"
				><input type="checkbox" bind:checked={medical} />{t('team_medical')}</label
			>
		{/if}
		{#if match.kind === 'best_of_9'}
			<TeamBestOfNineTable
				spec={match.spec}
				{medical}
				{meta}
				{pair}
				rawLineups={[rawLineup0, rawLineup1]}
				bouts={match.bestOfNine.bouts}
				{memberName}
				complete={match.status === 'complete'}
				onsave={saveBout}
				onsub={subBout}
			/>
		{:else}
			<TeamRelayTable
				spec={match.spec}
				{medical}
				{meta}
				{pair}
				rawLineups={[rawLineup0, rawLineup1]}
				{legMap}
				{memberName}
				complete={match.status === 'complete'}
				onupdateleg={updateLeg}
				onsub={triggerSub}
			/>
		{/if}
		<TeamPrintCards teams={pair} />
		<PrintSignatures
			lines={[
				t('referees_signature_4b05f8'),
				`${t('team_captain_heading')} (${pair[0].name})`,
				`${t('team_captain_heading')} (${pair[1].name})`
			]}
		/>
	</div>
</Modal>

{#if shareTeamId && competitionId}
	<CaptainAccessModal
		{competitionId}
		{event}
		{eventTitle}
		teams={eventTeams}
		initialTeamId={shareTeamId}
		set={onwrites}
		onclose={() => (shareTeamId = null)}
	/>
{/if}

<style>
	:global(.sheet-notice) {
		margin-bottom: var(--space-2);
	}
	.error-list {
		margin: 0;
		padding-left: 1.1rem;
	}
	@media screen {
		.final-only {
			display: none;
		}
	}
	.quick-inputs {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-1);
	}
	.quick-inputs label {
		display: grid;
		overflow-wrap: anywhere;
		min-width: 0;
		max-width: 100%;
		gap: 0.2rem;
		font-size: var(--text-sm);
	}
	.quick-inputs input {
		width: 5.5rem;
		text-align: center;
	}
	.quick-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--target);
	}
	.setup-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		margin-bottom: var(--space-2);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		font-size: var(--text-sm);
	}
	.side-draw,
	.adv-pick {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		max-width: 100%;
	}
	.adv-pick select {
		width: auto;
		min-width: 0;
		max-width: 100%;
	}
	@media print {
		:global(.sheet-notice) {
			display: none;
		}
		.print-sides {
			margin: 0 0 6pt;
			font-size: 7.5pt;
			line-height: 1.3;
		}
	}
</style>
