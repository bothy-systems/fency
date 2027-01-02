<script lang="ts">
	import {
		ConfirmChange,
		PageHead,
		PrintHeader,
		printPart,
		printTimestamp
	} from '@fency/design/ui';
	import EventOutcome from './CompetitionOutcome.svelte';

	import { keys, type DrawnPools } from '@fency/rules/competition';
	import { teamMembers } from '@fency/rules/team';
	import { freePistes } from '@fency/rules/pistes';
	import { defaultPoolWaveMinutes } from '@fency/rules/schedule';
	import { tick } from 'svelte';
	import { useI18n } from '../i18n/index.ts';
	const { path: pagePath, title, dates, t } = useI18n();
	import { useOrganizer } from '../organizer.ts';
	import { CompetitionSessionStore } from '../stores/tournament-session.svelte.ts';
	import Decisions from './Decisions.svelte';
	import Cards from './Cards.svelte';
	import Derive from './Derive.svelte';
	import Elimination from './Elimination.svelte';
	import Entries from './Entries.svelte';
	import { useEventProgress } from '../navigation.ts';
	import EventUndo from './CompetitionUndo.svelte';
	import { poolDrafts, providePoolDrafts } from './pool-drafts.ts';
	import { focusUndoneScore, keepScoreVisible } from './score-navigation.ts';
	import { focusTask, readiness, redrawMessage, resumesWork } from './readiness.ts';
	import EventActions from './CompetitionActions.svelte';
	import EntryReview from './EntryReview.svelte';
	import EventBar from './CompetitionBar.svelte';

	import Format from './Format.svelte';
	import Pools from './Pools.svelte';
	import PoolSchedule from './PoolSchedule.svelte';
	import Questions from './Questions.svelte';
	import Seeding from './Seeding.svelte';
	import SourceBanner from './SourceBanner.svelte';
	import Sparring from './Sparring.svelte';
	import TeamEntries from './TeamEntries.svelte';
	import TeamMatchSheet from './TeamMatchSheet.svelte';
	import { stageTab } from './bouts.ts';
	import { createEventController } from './competition-controller.svelte.ts';
	import {
		buildPrintMeta,
		handleEventKeydown,
		listenScopedEventPrint
	} from './competition-helpers.ts';
	import type { EventData } from './Competition.svelte';
	import type { Place } from './give.ts';
	import { keepTab, revealSlot } from './tab.ts';

	let {
		data,
		settled
	}: { data: EventData; settled: (retry: boolean) => Promise<EventData | undefined> } = $props();
	import RefereeRoster from './RefereeRoster.svelte';
	import { useBook } from '../referee-book.svelte.ts';
	import { profile, compareRoster, type Saved } from '../referee-directory.ts';
	import { setRoster } from './referee-roster.ts';
	let refereeRoster = $state<RefereeRoster>();
	const book = useBook();
	$effect(() => book.observe(competitionId, ctrl.working));
	const availableSaved = $derived.by(() => {
		if (!book.saved.length) return [];
		const rows = ctrl.working.map((person) => ({
			id: person.id,
			...profile(person.label, person)
		}));
		const comparison = compareRoster(rows, book.saved, book.links(competitionId));
		return book.saved.filter(
			(row) =>
				comparison.available(row) &&
				!book.queue.some((item) => item.competition === competitionId && item.uid === row.uid)
		);
	});
	async function addSaved(person: Saved) {
		const target = competitionId;
		const event = data.event.id;
		const id = await book.add(target, person);
		if (target !== competitionId || event !== data.event.id) return;
		if (id) {
			try {
				await settled(false);
				await tick();
				if (target !== competitionId || event !== data.event.id) return;
				const confirmed = ctrl.working.find((row) => row.id === id);
				if (confirmed) return confirmed;
			} catch {
				// The roster view offers recovery without assigning an unverified official.
			}
		}
		refereeRoster?.showSaved(id);
		return undefined;
	}
	setRoster({
		get saved() {
			return availableSaved;
		},
		addSaved,
		get people() {
			return ctrl.working;
		},
		open: (...args) => refereeRoster?.show(...args)
	});
	const organizer = useOrganizer();
	const competitionId = $derived(data.competition.id);
	const pistesHref = $derived(pagePath('/tournaments/' + competitionId) + '#pistes');
	const visibilityUrl = $derived(
		pagePath('/tournaments/' + competitionId) + (organizer.account() ? '#visibility' : '#account')
	);
	// A roster refresh must keep the active draw, assignment fields and undo history mounted.
	const sessionEventId = $derived(data.event.id);
	const session = $derived(new CompetitionSessionStore(organizer, competitionId, sessionEventId));
	const availablePistes = $derived(freePistes(session.log, data.competition.pistes ?? []));
	import { setReservations, otherReservations } from './schedule-review.ts';
	let starts = $state<Record<number, string>>({});
	const reserved = $derived(
		otherReservations(
			session.log,
			data.event.id,
			(data.events ?? []).map((e) => ({ ...e, name: title(e) })),
			data.competition.starts
		)
	);
	setReservations(() => reserved);
	let confirmChange: ConfirmChange;
	const ctrl = createEventController(
		() => data,
		organizer,
		() => session,
		(heading, lines) => confirmChange.ask(heading, lines)
	);

	const scores = poolDrafts(organizer, ctrl.eventId, () => session.log);
	providePoolDrafts(scores);
	$effect(() => {
		if (session.ready) scores.prune(ctrl.poolStages);
	});
	const live = useEventProgress();
	$effect(() => {
		if (!session.ready || ctrl.removed) return;
		live.current = {
			competition: competitionId,
			log: session.log,
			task: next,
			id: ctrl.eventId,
			open(part) {
				ctrl.open(part);
				if (next?.part === part && resumesWork(next)) {
					const task = next;
					void tick().then(() => focusTask(task));
				}
			}
		};
		return () => {
			live.current = null;
		};
	});
	const next = $derived(
		session.ready && !ctrl.removed
			? readiness(session.log, ctrl.eventId, ctrl.isSparring, t, ctrl.eventStages, ctrl.isTeam)
			: null
	);
	const destination = $derived(ctrl.parts.find(([part]) => part === next?.part)?.[1]);
	let formatPanel = $state<ReturnType<typeof Format>>();
	let teamRoster = $state<ReturnType<typeof TeamEntries>>();
	let roster = $state<ReturnType<typeof Entries>>();
	const recommend = $derived(
		next &&
			destination &&
			!ctrl.clashes.length &&
			(ctrl.showing !== next.part ||
				next.target === 'score' ||
				next.target === 'barrage' ||
				(next.target === 'add' && roster?.canAdd()) ||
				(next.target === 'check' && next.attention && (roster?.canReviewAbsence() ?? true)))
	);
	const needsBar = $derived(
		recommend ||
			ctrl.changed ||
			ctrl.clashes.length > 0 ||
			(ctrl.showing === 'entries' && (ctrl.undoing || ctrl.redoing))
	);
	$effect(() => session.connect());
	$effect(() => ctrl.syncLocalServer());
	$effect(() => ctrl.syncNamedTab());
	let located = false;
	$effect(() => {
		if (!session.ready || located) return;
		located = true;
		void tick().then(() => {
			const hash = location.hash;
			const part = '#' + ctrl.showing;
			if (
				next &&
				next.part === ctrl.showing &&
				(hash === part + '/next' ||
					(next.pool && (!hash || hash === part) && next.progress?.fenced))
			) {
				focusTask(next);
			} else revealSlot(ctrl.showing);
		});
	});

	function submitMove(submitted: SubmitEvent, inRound: DrawnPools) {
		submitted.preventDefault();
		const form = submitted.currentTarget as HTMLFormElement;
		const moved = ctrl.moveFencer(
			inRound,
			form.mover.value as string,
			form.swap.value as string,
			Number(form.pool.value),
			form.reason.value
		);
		if (moved) form.reset();
	}

	let printing = $state<string>();
	let printedAt = $state('');
	let barHeight = $state(0);
	let mainEl: HTMLElement | undefined;
	async function undoChange() {
		const before = session.lastChange;
		await ctrl.undo();
		const key = before?.[0]?.[0];
		if (!key || before === session.lastChange || session.nextChange?.[0]?.[0] !== key) return;
		await tick();
		if (mainEl?.isConnected) focusUndoneScore(mainEl, key);
	}
	const printMeta = $derived(
		buildPrintMeta(
			dates,
			printedAt ? t('print_printed_at', { value1: printedAt }) : '',
			data.competition
		)
	);
	async function paper(part: string) {
		if (
			(part === 'results' || part === 'certificates') &&
			(ctrl.progression.stale || ctrl.progression.unassigned.length)
		)
			return;
		printing = part;
		printedAt = printTimestamp();
		await tick();
		printPart(mainEl, part, {
			landscape: part.startsWith('tableau'),
			onDone: () => {
				if (printing === part) printing = undefined;
			}
		});
	}
	$effect(() =>
		listenScopedEventPrint(
			() => ctrl.showing,
			() => mainEl,
			paper
		)
	);
</script>

<svelte:document onsubmit={(submitted) => keepTab(submitted, ctrl.eventId, ctrl.showing)} />
<svelte:window
	onresize={keepScoreVisible}
	onbeforeunload={(leaving) => (session.saving || session.unsaved) && leaving.preventDefault()}
	onkeydown={(ev) =>
		handleEventKeydown(ev, {
			canUndo: session.canUndo,
			canRedo: !!session.nextChange,
			redo: ctrl.redo,
			undo: undoChange,
			parts: ctrl.parts,
			openTab: ctrl.open,
			dismissOverlay: () => ctrl.dismissOverlay()
		})}
/>

<!-- Beside a round's pools, or the tableau's ready bouts: referees for them, and free pistes. -->
{#snippet give(wanting: Place[], label: string)}
	{#if ctrl.working.length && wanting.some((one) => !one.where.referee)}
		<button class="button quiet" onclick={() => ctrl.share(wanting)}>{label}</button>
	{/if}
	{#if data.competition.pistes?.length && wanting.some((one) => !one.where.piste.trim())}
		{#if availablePistes.length}
			<button class="button quiet" onclick={() => ctrl.share(wanting, 'pistes')}
				>{t('free_pistes')}</button
			>
		{:else}
			<span class="hint"
				>{t('no_free_pistes')} ·
				<a href={pagePath('/tournaments/' + competitionId) + '#timetable'}>{t('timetable_title')}</a
				></span
			>
		{/if}
	{/if}
{/snippet}

{#snippet unsigned()}
	{#if ctrl.absent.length}
		<p class="hint">
			{t('given_nothing_as_41fe40', {
				value1: ctrl.absent.map((one) => one.label).join(', ')
			})}
		</p>
	{/if}
{/snippet}

{#snippet undo()}
	<EventUndo {ctrl} eventTitle={title(data.event)} {undoChange} />{/snippet}
<main
	class="wrap"
	style:--event-bar-height={barHeight + 'px'}
	data-print={printing}
	bind:this={mainEl}
>
	{#if printing !== 'certificates'}
		<PrintHeader eyebrow={data.competition.name} title={title(data.event)} meta={printMeta} />
	{/if}
	<PageHead
		title={title(data.event)}
		back={{
			href: pagePath('/tournaments/' + data.competition.id),
			label: data.competition.name
		}}
	>
		{#snippet status()}
			{#if session.ready && !ctrl.removed && organizer.account() && (ctrl.summary.anyDrawn || ctrl.sparringList.length > 0) && !data.competition.published && ctrl.showing !== 'results'}
				<a class="no-print work-meta" href={visibilityUrl}>{t('event_not_published_notice')}</a>
			{/if}
		{/snippet}
	</PageHead>
	<EventBar
		undo={next && !needsBar && (ctrl.undoing || ctrl.redoing) ? undo : undefined}
		bind:height={barHeight}
		editingChecks={formatPanel?.editingChecks() ?? false}
		competitionId={data.competition.id}
		parts={ctrl.parts}
		medicalActive={ctrl.decisions.some(
			({ item }) => item.kind === 'medical' && !item.end && !item.voided
		)}
		showing={ctrl.showing}
		ready={session.ready}
		connected={session.connected}
		authExpired={session.authExpired}
		waiting={session.waiting}
		unsent={session.unsent}
		saving={session.saving}
		unsaved={session.unsaved}
		onretry={() => session.sync(true)}
		onselect={ctrl.open}
	/>

	{#if ctrl.removed}
		<p class="error clash" role="alert">
			{t('this_event_has_054e23')}
			<a href={pagePath('/tournaments/' + data.competition.id)}
				>{t('the_competitions_page_5f93bf')}</a
			>
			{t('to_bring_it_5bea16')}
		</p>
	{/if}
	<Questions
		clashes={ctrl.clashes}
		log={session.log}
		event={ctrl.eventId}
		device={session.device}
		onpick={ctrl.pickClash}
	/>
	{#if ctrl.sourceInfo}
		<SourceBanner
			status={ctrl.sourceInfo}
			competitionId={data.competition.id}
			parentEvent={ctrl.parentEvent}
			drawn={ctrl.summary.anyDrawn}
			onrefresh={ctrl.refreshSource}
		/>
	{/if}
	{#snippet outcome()}
		<section aria-labelledby="results" class:away={ctrl.away('results')}>
			<EventOutcome {ctrl} {session} {data} {visibilityUrl} {paper} />
		</section>
	{/snippet}
	{#if ctrl.results?.final}{@render outcome()}{/if}

	<section aria-labelledby="entries" class:away={ctrl.away('entries')}>
		{#if session.ready && ctrl.regulations.entryChecks}
			{#key ctrl.eventId}<EntryReview
					inspect={(entry, id) =>
						ctrl.isTeam ? teamRoster?.showMember(entry, id) : roster?.change(entry)}
					log={session.log}
					event={ctrl.eventId}
					start={data.competition.starts}
					team={ctrl.isTeam}
					policy={ctrl.regulations.entryChecks}
					teamOlder={ctrl.regulations.teamOlder}
					write={ctrl.write}
				/>{/key}
		{/if}
		{#if ctrl.isTeam}
			<TeamEntries
				bind:this={teamRoster}
				competitionId={data.competition.id}
				eventDate={data.competition.starts}
				event={ctrl.eventId}
				kind={data.event}
				country={data.competition.country ?? ''}
				eventTitle={title(data.event)}
				events={data.events ?? []}
				log={session.log}
				entered={ctrl.entered}
				present={ctrl.present}
				seeds={ctrl.entrySeeds}
				ready={session.ready}
				drawnIn={ctrl.summary.drawnIn}
				set={ctrl.write}
				id={ctrl.newId}
			/>
		{:else}
			<Entries
				eventDate={data.competition.starts}
				bind:this={roster}
				event={ctrl.eventId}
				kind={data.event}
				bf={data.bf}
				payments={data.payments}
				country={data.competition.country ?? ''}
				rankings={ctrl.rankings}
				seeding={ctrl.seeding}
				entered={ctrl.entered}
				present={ctrl.present}
				seeds={ctrl.entrySeeds}
				ready={session.ready}
				drawnIn={ctrl.isSparring ? ctrl.sparringFencedIds : ctrl.summary.drawnIn}
				drawn={ctrl.isSparring
					? ctrl.sparringList.length > 0
					: ctrl.poolStages.some((stage) => Boolean(stage.drawn))}
				sparring={ctrl.isSparring}
				printing={printing === 'entries'}
				{paper}
				set={ctrl.write}
				id={ctrl.newId}
			/>
		{/if}
	</section>

	{#if ctrl.isSparring && ctrl.sparringResults}
		<section aria-labelledby="sparring" class:away={ctrl.away('sparring')}>
			<Sparring
				entered={ctrl.entered}
				present={ctrl.present}
				bouts={ctrl.sparringList}
				standings={ctrl.sparringResults}
				onrecord={(record) => ctrl.recordSparring(record)}
				onremove={(boutId) => ctrl.removeSparring(boutId)}
			/>
		</section>
	{:else}
		<section aria-labelledby="format" class:away={ctrl.away('format')}>
			{#key ctrl.eventId}<Format
					bind:this={formatPanel}
					start={data.competition.starts}
					category={data.event.category}
					event={ctrl.eventId}
					regulations={ctrl.regulations}
					list={ctrl.list}
					eventStages={ctrl.eventStages}
					team={ctrl.isTeam}
					format={data.event.format}
					country={data.competition.country ?? ''}
					reshape={ctrl.reshape}
				/>{/key}
		</section>
	{/if}

	{#each ctrl.eventStages as stage, stageIndex (stageTab(stage))}
		{@const tabId = stageTab(stage)}
		{@const prevKind = stageIndex > 0 ? (ctrl.eventStages[stageIndex - 1]?.kind ?? null) : null}
		{@const stageLabel = ctrl.parts.find(([part]) => part === tabId)?.[1] ?? tabId}
		{#snippet derivePanel()}
			{#if ctrl.deriving === tabId}
				<Derive
					{stage}
					{stageLabel}
					{data}
					oncreate={(childId, slice, selected) =>
						ctrl.createDerived(stage, childId, slice, selected)}
					onclose={() => (ctrl.deriving = null)}
				/>
			{/if}
		{/snippet}
		{#if ctrl.progression.blocked(stage) && !(stage.kind === 'pools' ? stage.drawn : stage.table)}
			{@const stale = ctrl.progression.stale}
			<section aria-labelledby={tabId} class:away={ctrl.away(tabId)}>
				<h2 id={tabId} class="tab-heading">{stageLabel}</h2>
				<p role="alert">{stale ? redrawMessage(stale, t) : t('late_block')}</p>
			</section>
		{:else if stage.kind === 'pools'}
			<section aria-labelledby={tabId} class:away={ctrl.away(tabId)}>
				<Pools
					resolveTie={ctrl.resolveTie}
					bind:start={starts[stage.ordinal]}
					{stage}
					total={ctrl.poolStages.length}
					sheetHeader={{
						eyebrow: data.competition.name,
						title: title(data.event),
						meta: printMeta
					}}
					beforeKind={prevKind}
					laterDrawn={ctrl.summary.laterDrawn}
					entered={ctrl.entered}
					present={ctrl.present}
					unassigned={ctrl.progression.unassigned}
					markAbsent={ctrl.markAbsent}
					missing={ctrl.missing}
					list={ctrl.list}
					seeding={ctrl.seeding}
					entrySeeds={ctrl.entrySeeds}
					exemptNow={ctrl.exemptNow}
					refused={ctrl.refused}
					referees={ctrl.working.length}
					cards={ctrl.activeCards}
					{unsigned}
					split={ctrl.split}
					discardedPoolScores={ctrl.discardedPoolScores}
					choose={(r, sizes) => ctrl.chooseSplit(r, sizes)}
					restoreFencers={() => ctrl.restoreMissingFencers()}
					restore={(r) => ctrl.restorePools(r)}
					savedPoolScores={ctrl.savedPoolScores}
					discard={(r) => ctrl.discardPools(r)}
					draw={ctrl.draw}
					official={ctrl.regulations.authority === 'FIE'}
					{pistesHref}
					capacity={data.competition.pistes?.length ?? 0}
					waveMinutes={(size) => defaultPoolWaveMinutes(size, data.event.weapon, data.event.format)}
					pistesPerPool={ctrl.poolPistes(stage)}
					onpistes={(count) => ctrl.setPoolPistes(stage.ordinal, count)}
					score={(draws, bout, hits, winner) => ctrl.scorePoolBout(draws, bout, hits, winner)}
					status={(draws, fencer, status) => ctrl.setPoolStatus(draws, fencer, status)}
					where={(place, where) => ctrl.setWhere(place, where)}
					late={(draws, fencer, pool) => ctrl.setLate(draws, fencer, pool)}
					unmove={(draws, fencer) => ctrl.unmove(draws, fencer)}
					move={submitMove}
					oncard={ctrl.recordCard}
					onback={ctrl.removeCard}
					{give}
					{paper}
					format={data.event.format}
					sourceOrder={ctrl.sourceOrder}
					onderive={() => (ctrl.deriving = ctrl.deriving === tabId ? null : tabId)}
					derive={derivePanel}
					onopenmatch={ctrl.isTeam
						? (draws, bout, heading) => ctrl.openPoolTeamMatch(draws, bout, heading)
						: undefined}
				>
					{#snippet schedule()}
						{#if stage.drawn}
							<PoolSchedule
								{pistesHref}
								bind:startTime={starts[stage.ordinal]}
								{data}
								drawn={stage.drawn}
								round={stage.ordinal}
								refs={ctrl.working}
								onwrites={(writes, silent) => ctrl.write(writes, Boolean(silent))}
							/>
						{/if}
					{/snippet}
					{#if stage.stage === 1 && !stage.drawn}<Seeding
							seeding={ctrl.seeding}
							sourceOrder={ctrl.sourceOrder}
							rankings={ctrl.rankings}
							present={ctrl.present}
							change={() => ctrl.open('entries')}
						/>{/if}</Pools
				>
			</section>
		{:else if stage.stage === 1 || stage.before || stage.table}
			<section aria-labelledby={tabId} class:away={ctrl.away(tabId)}>
				<Elimination
					entrySeeds={ctrl.entrySeeds}
					log={session.log}
					event={ctrl.eventId}
					{stage}
					totalDe={ctrl.deStages.length}
					entered={ctrl.entered}
					present={ctrl.present}
					unassigned={ctrl.progression.unassigned}
					markAbsent={ctrl.markAbsent}
					seeding={ctrl.seeding}
					exemptNow={ctrl.exemptNow}
					venuePistes={data.competition.pistes ?? []}
					workingRefs={ctrl.working}
					weapon={data.event.weapon}
					format={data.event.format}
					eventDate={data.competition.starts}
					heading={`${data.competition.name} · ${title(data.event)}`}
					thrown={Boolean(ctrl.thrown(keys.tableau(ctrl.eventId, stage.ordinal)))}
					cards={ctrl.activeCards}
					{unsigned}
					make={(submitted) => {
						submitted?.preventDefault();
						ctrl.make(stage);
					}}
					restore={() => ctrl.restoreTableau(stage.ordinal)}
					discard={() => ctrl.discardTableau(stage.ordinal)}
					where={(bout, where) => ctrl.setWhere(bout.place, where)}
					onwrites={(writes, silent) => ctrl.write(writes, Boolean(silent))}
					onbranch={(bout) => ctrl.branchDeBout(stage, bout)}
					score={(key, pair, hits, winner, out) =>
						ctrl.scoreDeBout(stage, key, pair, hits, winner, out)}
					oncard={ctrl.recordCard}
					onback={ctrl.removeCard}
					{give}
					{paper}
					sourceOrder={ctrl.sourceOrder}
					onderive={() => (ctrl.deriving = ctrl.deriving === tabId ? null : tabId)}
					derive={derivePanel}
					onopenmatch={ctrl.isTeam
						? (tableId, bout, heading) => ctrl.openDeTeamMatch(tableId, bout, heading)
						: undefined}
				/>
			</section>
		{/if}
	{/each}
	{#if ctrl.entered.length || ctrl.decisions.length}
		<section aria-labelledby="cards" class:away={ctrl.away('cards')}>
			<h2 id="cards" class="ranked tab-heading">{t('cards_a52fcb')}</h2>
			{#key ctrl.eventId}
				<Decisions
					log={session.log}
					event={ctrl.eventId}
					team={ctrl.isTeam}
					entered={ctrl.entered}
					bouts={ctrl.activeBouts}
					rows={ctrl.decisions}
					newId={ctrl.newId}
					write={ctrl.write}
				/>
			{/key}
			{#if ctrl.present.length}
				<Cards
					members={ctrl.isTeam ? teamMembers(session.log, ctrl.eventId) : undefined}
					regulations={ctrl.regulations}
					follow={ctrl.followCard}
					given={ctrl.given}
					excluded={ctrl.summary.excluded}
					present={ctrl.present}
					bouts={ctrl.activeBouts}
					exclude={ctrl.exclude}
					note={ctrl.recordCard}
					back={ctrl.removeCard}
				/>
			{/if}
		</section>
	{/if}

	<RefereeRoster
		fencerClubs={ctrl.entered.map((person) => person.club)}
		country={data.competition.country}
		{settled}
		bind:this={refereeRoster}
		{competitionId}
		people={ctrl.working}
	/>
	<datalist id="referees">
		{#each ctrl.working as referee (referee.id)}<option value={referee.label}></option>{/each}
	</datalist>

	{#if !ctrl.results?.final}{@render outcome()}{/if}

	{#if ctrl.openMatch}
		<TeamMatchSheet
			competitionId={data.competition.id}
			competitionName={data.competition.name}
			event={ctrl.eventId}
			format={data.event.format}
			eventTitle={title(data.event)}
			{printMeta}
			year={Number(data.competition.starts.slice(0, 4))}
			where={ctrl.openMatch.where}
			log={session.log}
			matchId={ctrl.openMatch.matchId}
			heading={ctrl.openMatch.heading}
			teams={ctrl.openMatch.teams}
			onwrites={(writes) => ctrl.write(writes)}
			onsyncscore={ctrl.openMatch.onsyncscore}
			onclose={() => (ctrl.openMatch = null)}
		/>
	{/if}
</main>
<ConfirmChange
	bind:this={confirmChange}
	eyebrow={title(data.event)}
	cancel={t('warn_edit_cancel')}
	confirm={t('warn_edit_confirm')}
/>
{#if next && needsBar}
	<EventActions
		label={recommend ? destination : undefined}
		showing={ctrl.showing}
		undo={ctrl.undoing || ctrl.redoing ? undo : undefined}
		changed={ctrl.changed}
		{next}
		clashes={ctrl.clashes.length}
		onopen={ctrl.open}
		onadd={() => roster?.startAdd()}
	/>
{/if}

<style>
	main :global(.screen-head) {
		margin-bottom: 0;
	}
	main {
		--wide: 104rem;
		padding-block: var(--space-4) var(--space-6);
	}
	@media screen {
		/* Leave space for the sticky controls when tabbing through a long score sheet. */
		main:has(+ :global(.event-actions)) :global(:focus) {
			scroll-margin-bottom: calc(var(--status-height, 0px) + 7rem);
		}
		.away {
			display: none;
		}
	}
	section {
		min-width: 0;
		margin-top: 0;
	}
	@media print {
		main:not([data-print]) .away {
			display: none;
		}
		main[data-print='certificates'] :global(.print-header) {
			display: none;
		}
		section {
			margin-top: var(--space-2);
		}
	}
</style>
