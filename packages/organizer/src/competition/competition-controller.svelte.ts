import { refereeIndex } from '@fency/rules/referee-identity';
import type { ChangeLine } from '@fency/design/ui';
// Reactive projections and typed event commands for EventPage.
import {
	cards,
	incidents,
	conflicts,
	fencers,
	get,
	initialSeeds,
	keys,
	plan,
	put,
	competitionRegulations,
	competitionProgress,
	stageSeeds,
	formatWrite,
	FORMAT_PRESETS,
	drawBasis,
	type Regulations,
	score,
	sheetGroup,
	sourceStatus,
	stages,
	standings,
	tableScore,
	type Card,
	type DeStage,
	type DrawnPools,
	type CompetitionStage,
	type PoolStage,
	type Round,
	type SourceSlice,
	type Where,
	type SeedingConfig
} from '@fency/rules/competition';
import { isSeatedCategory, isSparringFormat, isTeamCompetition } from '@fency/rules/events';
import { readAs } from '@fency/rules/kept';
import { canonicalJson } from '@fency/rules/backup';
import { randomId } from '@fency/rules/id';
import { freePistes, onFreePistes } from '@fency/rules/pistes';
import { isRankingSource } from '@fency/rules/rankings';
import { sparringBouts, sparringStandings, sparringWrite } from '@fency/rules/sparring';
import type { Provided } from '../organizer.ts';
import type { CompetitionSessionStore } from '../stores/tournament-session.svelte.ts';
import {
	boutChoices,
	branchWrites,
	derivedWrites,
	deTab,
	eventParts,
	excludeWrites,
	exemptFrom,
	moveWrites,
	poolDrawWrites,
	poolTab,
	refreshWrites,
	savedPoolScores,
	stageSummary,
	tableauMakeWrite,
	undoLabel
} from './bouts.ts';
import { canStart } from './readiness.ts';
import { changePreview } from './change-preview.ts';
import {
	localDay,
	cardWrite,
	missingFromFirstPool,
	splitPoolSizes,
	thrownValue
} from './competition-helpers.ts';
import type { EventData } from './Competition.svelte';
import { giveReferees, poolPicks, type Place } from './give.ts';
import { refereeDrawWrite } from '@fency/rules/referee-draw';
import { namedTab, upToTab } from './tab.ts';
import { deTeamMatch, poolTeamMatch, type OpenTeamMatch } from './team-export.ts';

const newId = (): string => randomId().slice(0, 8);

export function createEventController(
	getData: () => EventData,
	organizer: Provided,
	getSession: () => CompetitionSessionStore,
	review?: (title: string, lines: ChangeLine[]) => Promise<boolean>
) {
	const data = $derived(getData());
	const session = $derived(getSession());
	const eventId = $derived(data.event.id);
	const competitionId = $derived(data.competition.id);

	let tab = $state('');
	let deriving = $state<string | null>(null);
	let openMatch = $state<OpenTeamMatch | null>(null);
	const chosen = $state<Record<number, string>>({});
	const pistesPerPool = $state<Record<number, 1 | 2>>({});
	const refused = $state<Record<string, string>>({});

	const isTeam = $derived(isTeamCompetition(data.event));
	const isSparring = $derived(isSparringFormat(data.event.format));
	const entered = $derived(fencers(session.log, eventId));
	const present = $derived(entered.filter((fencer) => fencer.present));

	/** Chosen ranking sources, or the competition country's national ranking by default. */
	const rankings = $derived(
		(get(session.log, 'rankings', eventId) ?? [data.competition.country ?? '']).filter(
			isRankingSource
		)
	);
	const seeding = $derived(get(session.log, 'seeding', eventId));

	const eventStages = $derived(isSparring ? [] : stages(session.log, eventId));
	const poolStages = $derived(
		eventStages.filter((stage): stage is PoolStage => stage.kind === 'pools')
	);
	const deStages = $derived(eventStages.filter((stage): stage is DeStage => stage.kind === 'de'));
	const sparringList = $derived(isSparring ? sparringBouts(session.log, eventId) : []);
	const sparringResults = $derived(isSparring ? sparringStandings(session.log, eventId) : null);
	const sparringFencedIds = $derived(
		new Set(sparringList.flatMap((bout) => [bout.a.id, bout.b.id]))
	);
	const results = $derived(isSparring ? sparringResults : standings(session.log, eventId));
	const entrySeeds = $derived(
		isSparring ? new Map<string, number>() : initialSeeds(session.log, eventId)
	);
	const sourceInfo = $derived(sourceStatus(session.log, eventId));
	const sourceOrder = $derived(sourceInfo?.source.order ?? []);
	const parentEvent = $derived(
		sourceInfo ? data.events?.find((one) => one.id === sourceInfo.source.event) : undefined
	);
	const list = $derived(plan(session.log, eventId));
	const summary = $derived(stageSummary(eventStages));
	const progression = $derived(competitionProgress(eventStages, present));
	const decisions = $derived(incidents(session.log, eventId));
	const given = $derived(cards(session.log, eventId));
	const working = $derived(data.referees.filter((referee) => referee.here));
	const absent = $derived(data.referees.filter((referee) => !referee.here));
	const clashes = $derived(conflicts(session.log, eventId));
	const removed = $derived(session.isEventRemoved(eventId));
	const undoing = $derived(
		undoLabel(
			organizer.i18n,
			session.lastChange,
			entered,
			eventStages,
			sparringList,
			given,
			session.log
		)
	);
	const redoing = $derived(
		undoLabel(organizer.i18n, session.nextChange, entered, eventStages, sparringList, given)
	);
	const parts = $derived(
		eventParts(
			organizer.i18n.t,
			eventStages,
			entered.length > 0 || decisions.length > 0,
			isSparring
				? sparringList.length > 0
				: Boolean(results) && (results?.places.length ?? 0) + (results?.unplaced.length ?? 0) > 0,
			isTeam,
			isSparring
		)
	);
	const upTo = $derived(
		upToTab(
			Boolean(results?.final),
			progression.current,
			isSparring ? { bouts: sparringList.length } : undefined
		)
	);
	const showing = $derived(
		[tab, upTo].find((name) => parts.some(([part]) => part === name)) ?? 'entries'
	);
	const activeBouts = $derived(boutChoices(organizer.i18n, eventStages, sparringList));
	const exemptNow = $derived(exemptFrom(list, eventStages, entered));
	const seated = $derived(data.event.mode === 'seated' || isSeatedCategory(data.event.category));
	const missing = $derived(missingFromFirstPool(session.log, eventId, entered));

	const open = (name: string): void => {
		tab = name;
	};
	const away = (name: string): boolean => showing !== name;
	const write = (sets: [string, unknown][], undone = false): Promise<void> => {
		if (!undone) changed = false;
		return session.write(sets, undone);
	};
	const { t } = organizer.i18n;
	let changed = $state(false);
	const preview = (sets: [string, unknown][]) =>
		changePreview(
			organizer.i18n,
			session.log,
			eventId,
			sets,
			data.competition.published,
			isSparring
		);
	async function reviewed(sets: [string, unknown][], heading: string, lines: ChangeLine[]) {
		const versions = () =>
			JSON.stringify(sets.map(([key]) => session.log.get(key)?.map((entry) => entry.id)));
		const ids = versions();
		if (!review || !(await review(heading, lines))) return false;
		if (versions() !== ids || JSON.stringify(preview(sets)) !== JSON.stringify(lines)) {
			changed = true;
			return false;
		}
		return true;
	}
	async function replay(direction: 'undo' | 'redo') {
		changed = false;
		const pending = () => (direction === 'undo' ? session.lastChange : session.nextChange);
		const sets = pending();
		const action = direction === 'undo' ? undoing : redoing;
		if (!sets || !action || removed || !session.ready) return;
		const lines = preview(sets);
		const heading =
			direction === 'undo'
				? t('undo_value1_77c6d6', { value1: action.short })
				: t('redo_action') + ' · ' + action.short;
		if (lines.length && !(await reviewed(sets, heading, lines))) return;
		if (pending() === sets) session[direction]();
		else changed = true;
	}
	async function recordScore(sets: [string, unknown][]) {
		changed = false;
		const key = sets[0]?.[0];
		if (!key) return;
		const original = session.log.get(key)?.[0]?.value;
		if (original != null) {
			if (JSON.stringify(original) === JSON.stringify(sets[0]?.[1])) return;
			const lines = preview(sets);
			const heading =
				undoLabel(organizer.i18n, sets, entered, eventStages, sparringList)?.short ?? t('ux_score');
			if (lines.length && !(await reviewed(sets, heading, lines))) return;
		}
		return write(sets);
	}
	const directory = $derived(refereeIndex(working));
	const official = (where: Where): Where => ({ ...where, official: directory.idOf(where) ?? '' });
	const poolPistes = (stage: PoolStage): 1 | 2 =>
		pistesPerPool[stage.ordinal] ?? (stage.spec.wheelchair || seated ? 2 : 1);
	const split = (count: number, round: number) =>
		splitPoolSizes(count, round, chosen, round === 1 ? regulations.onePoolBelow : 0);
	const regulations = $derived(competitionRegulations(session.log, eventId));
	/** A preset may need its own seeding order, which goes again with the next preset. */
	const reshape = (
		next: Round[],
		policy: Regulations = regulations,
		preset?: { seeding?: SeedingConfig }
	): Promise<void> => {
		const saved = get(session.log, 'seeding', eventId);
		const was = FORMAT_PRESETS.find(
			(one) => one.regulations?.competitionClass === regulations.competitionClass
		)?.seeding;
		const order =
			preset?.seeding ??
			(preset && was && canonicalJson(was) === canonicalJson(saved) ? null : undefined);
		return write([
			formatWrite(eventId, next, policy),
			...(order === undefined ? [] : [put('seeding', eventId, order)])
		]);
	};
	const basis = (stage: CompetitionStage) =>
		drawBasis(
			session.log,
			eventId,
			data.event.category,
			entered,
			rankings,
			sourceOrder,
			stage.before,
			stage.kind === 'pools' ? stage.ordinal : undefined
		);
	const share = (wanting: Place[], what: 'referees' | 'pistes' = 'referees'): void => {
		if (what === 'pistes') {
			const placed = onFreePistes(session.log, data.competition.pistes ?? [], wanting);
			void write(placed.map(({ place, where }) => put('where', eventId, place, where)));
			return;
		}
		const { writes, submitted } = giveReferees(
			summary.places,
			poolStages,
			working,
			wanting,
			data.event.weapon,
			data.event.format
		);
		// t.50.6: the draw stays on record, whatever then becomes of the appointments.
		if (submitted && writes.length)
			void write([refereeDrawWrite(eventId, newId(), 'P', submitted, poolPicks(writes))], true);
		void write(writes.map(({ place, where }) => put('where', eventId, place, where)));
	};
	let correction = $state('');
	const finalTable = $derived.by(() => {
		const last = eventStages.at(-1);
		return !isTeam && last?.kind === 'de' && last.table?.review ? last.table : null;
	});
	async function exclude(fencer: string) {
		if (finalTable?.review?.rows.some((row) => row.fencer.id === fencer)) {
			correction = fencer;
			open('results');
			return;
		}
		const sets = excludeWrites(eventId, eventStages, fencer);
		if (!sets.length) return;
		const lines = preview(sets);
		if (
			lines.length &&
			!(await reviewed(
				sets,
				t('exclude_value1_d36c44', { value1: entered.find((f) => f.id === fencer)?.name ?? '' }),
				lines
			))
		)
			return;
		await write(sets);
	}
	async function classify(decision: import('@fency/rules/competition').Decision) {
		if (!finalTable?.review || finalTable.review.basis !== decision.basis) return;
		const sets = [put('classification', eventId, finalTable.id, decision)];
		const lines = preview(sets);
		if (lines.length && !(await reviewed(sets, t('review_classification'), lines))) return;
		await write(sets);
		correction = '';
	}
	const recordCard = (
		fencer: string,
		colour: Card['colour'],
		location = '',
		offence?: Card['offence'],
		member?: string,
		off?: { person?: string }
	): Promise<void> => {
		const bout = activeBouts.find((b) => b.at === location && b.fencers.includes(fencer));
		if (colour.startsWith('p-') && !(bout?.poolPCards ?? regulations.poolPCards ?? true))
			return Promise.resolve();
		const issued = localDay();
		return write([
			cardWrite(eventId, newId(), fencer, colour, location, organizer.account()?.name ?? '', {
				...(off
					? { offence: '3' as const, offPiste: true, ...(off.person && { person: off.person }) }
					: bout?.boutId
						? { boutId: bout.boutId, ...(offence && !colour.startsWith('p-') ? { offence } : {}) }
						: {}),
				...(member ? { member } : {}),
				...(colour === 'black' ? { issued } : {})
			})
		]);
	};
	const followCard = async (
		id: string,
		details: Pick<Card, 'offence' | 'offPiste' | 'appeal' | 'issued' | 'reported'>
	) => {
		const card = get(session.log, 'card', eventId, id);
		if (!card) return;
		const next = { ...card };
		delete next.offence;
		if (!card.person) delete next.offPiste;
		delete next.appeal;
		delete next.issued;
		delete next.reported;
		await write([put('card', eventId, id, { ...next, ...details })]);
	};
	const removeCard = (card: string): Promise<void> => write([put('card', eventId, card, null)]);
	const mayDraw = (stage: CompetitionStage) =>
		!progression.blocked(stage) &&
		canStart(
			stage,
			stageSeeds(stage, present, exemptNow, () => 0, sourceOrder, seeding).order.length
		);
	const draw = (requested: PoolStage, shuffle = false, assign = false): void => {
		const stage = eventStages[requested.stage - 1];
		if (
			stage?.kind !== 'pools' ||
			stage.ordinal !== requested.ordinal ||
			stage.drawn?.draw !== requested.drawn?.draw ||
			!mayDraw(stage)
		)
			return;
		const writes = poolDrawWrites({
			pistes: assign ? freePistes(session.log, data.competition.pistes ?? []) : [],
			event: eventId,
			stage,
			drawId: newId(),
			entered,
			present,
			exemptNow,
			sourceOrder,
			seeding,
			split,
			basis: basis(stage),
			wheelchair: poolPistes(stage) === 2,
			shuffle
		});
		if (!writes) return;
		if (organizer.desktop.available) {
			void organizer.desktop.vault.snapshotNow(
				competitionId,
				stage.ordinal > 1 ? 'pre-next-stage' : 'pre-pool-draw'
			);
		}
		void write(writes);
		open(poolTab(stage.ordinal));
	};
	const make = (requested: DeStage): void => {
		const stage = eventStages[requested.stage - 1];
		if (
			stage?.kind !== 'de' ||
			stage.ordinal !== requested.ordinal ||
			stage.table?.id !== requested.table?.id ||
			!mayDraw(stage)
		)
			return;
		if (organizer.desktop.available) {
			void organizer.desktop.vault.snapshotNow(competitionId, 'pre-de-draw');
		}
		void write([
			tableauMakeWrite({
				event: eventId,
				stage,
				tableId: newId(),
				basis: basis(stage),
				present,
				exemptNow,
				sourceOrder,
				seeding
			})
		]);
		open(deTab(stage.ordinal));
	};
	const createDerived = async (
		stage: CompetitionStage,
		childId: string,
		slice: SourceSlice,
		selected: string[]
	): Promise<void> => {
		const writes = derivedWrites(eventId, stage, childId, slice, selected);
		if (!writes.length) return;
		if (organizer.desktop.available) {
			void organizer.desktop.vault.snapshotNow(competitionId, 'pre-next-stage');
		}
		await write(writes, true);
		deriving = null;
	};
	const refreshSource = (): Promise<void> | false | null | undefined =>
		sourceInfo &&
		!summary.anyDrawn &&
		sourceInfo.currentFencers.length >= 2 &&
		write(
			refreshWrites(
				eventId,
				entered,
				sourceInfo.source,
				sourceInfo.currentDraw,
				sourceInfo.currentOrder,
				sourceInfo.currentFencers
			)
		);
	const thrown = (key: string): unknown => thrownValue(session.log, session.entries, key);

	return {
		get data() {
			return data;
		},
		get session() {
			return session;
		},
		get eventId() {
			return eventId;
		},
		get competitionId() {
			return competitionId;
		},
		get tab() {
			return tab;
		},
		get deriving() {
			return deriving;
		},
		set deriving(value: string | null) {
			deriving = value;
		},
		get openMatch() {
			return openMatch;
		},
		set openMatch(value: OpenTeamMatch | null) {
			openMatch = value;
		},
		get refused() {
			return refused;
		},
		get isTeam() {
			return isTeam;
		},
		get isSparring() {
			return isSparring;
		},
		get entered() {
			return entered;
		},
		get progression() {
			return progression;
		},
		markAbsent(id: string) {
			if (progression.unassigned.some((arrival) => arrival.id === id))
				void write([put('present', eventId, id, false)]);
		},
		get present() {
			return present;
		},
		get rankings() {
			return rankings;
		},
		get seeding() {
			return seeding;
		},
		get eventStages() {
			return eventStages;
		},
		get poolStages() {
			return poolStages;
		},
		get deStages() {
			return deStages;
		},
		get sparringList() {
			return sparringList;
		},
		get sparringResults() {
			return sparringResults;
		},
		get sparringFencedIds() {
			return sparringFencedIds;
		},
		get results() {
			return results;
		},
		get entrySeeds() {
			return entrySeeds;
		},
		get sourceInfo() {
			return sourceInfo;
		},
		get sourceOrder() {
			return sourceOrder;
		},
		get parentEvent() {
			return parentEvent;
		},
		get regulations() {
			return regulations;
		},
		get list() {
			return list;
		},
		get summary() {
			return summary;
		},
		get given() {
			return given;
		},
		get working() {
			return working;
		},
		get absent() {
			return absent;
		},
		get clashes() {
			return clashes;
		},
		get removed() {
			return removed;
		},
		get changed() {
			return changed;
		},
		get redoing() {
			return redoing;
		},
		get undoing() {
			return undoing;
		},
		get parts() {
			return parts;
		},
		get showing() {
			return showing;
		},
		get activeCards() {
			const locations = new Map(activeBouts.map((b) => [b.boutId, b.at]));
			return given.flatMap((c) => {
				if (c.appeal === 'overturned') return [];
				if (!c.boutId) return [c];
				const at = locations.get(c.boutId);
				return at ? [{ ...c, at }] : [];
			});
		},
		get decisions() {
			return decisions;
		},
		get activeBouts() {
			return activeBouts;
		},
		get exemptNow() {
			return exemptNow;
		},
		get missing() {
			return missing;
		},
		newId,
		open,
		away,
		write,
		undo: () => replay('undo'),
		redo: () => replay('redo'),
		poolPistes,
		split,
		reshape,
		share,
		get finalTable() {
			return finalTable;
		},
		get correction() {
			return correction;
		},
		async resolveTie(drawId: string, ruling: import('@fency/rules/competition').KeptRuling) {
			const sets = [put('ruling', eventId, drawId, ruling)];
			const lines = preview(sets);
			if (lines.length && !(await reviewed(sets, t('committee_ruling'), lines))) return;
			if (
				poolStages.some(
					(s) => s.barrage?.draw === drawId && s.barrage.ruling?.basis === ruling.basis
				)
			)
				await write(sets);
		},
		classify,
		exclude,
		recordCard,
		followCard,
		removeCard,
		draw,
		make,
		createDerived,
		refreshSource,
		thrown,
		syncNamedTab() {
			const named = namedTab(eventId);
			if (named) tab = named;
		},
		syncLocalServer() {
			if (session.ready) {
				organizer.desktop.localServer.syncEvent(organizer, data, session.log);
			}
		},
		dismissOverlay(): boolean {
			if (!deriving) return false;
			deriving = null;
			return true;
		},
		setPoolPistes(ordinal: number, count: 1 | 2) {
			pistesPerPool[ordinal] = count;
		},
		chooseSplit(round: number, sizes: string) {
			chosen[round] = sizes;
		},
		moveFencer(
			inRound: DrawnPools,
			mover: string,
			swap: string,
			pool: number,
			reason: string
		): boolean {
			const next = moveWrites(organizer.i18n.t, eventId, inRound, mover, swap, pool, reason.trim());
			refused[inRound.draw] = next.refused;
			if (next.refused) return false;
			void write(next.writes);
			return true;
		},
		pickClash(key: string, shown: string[], selected: string) {
			const result = session.resolveConflict(key, shown, selected);
			changed = !result;
			return result;
		},
		restoreMissingFencers() {
			return write(
				missing.map((fencer): [string, unknown] => [
					keys.fencer(eventId, fencer),
					thrown(keys.fencer(eventId, fencer))
				])
			);
		},
		restorePools(round: number) {
			return write([[keys.pools(eventId, round), thrown(keys.pools(eventId, round))]]);
		},
		discardedPoolScores(round: number) {
			const key = keys.pools(eventId, round);
			const previous = readAs(key, thrown(key));
			if (!previous || typeof previous !== 'object' || !('sizes' in previous)) return;
			return savedPoolScores(session.log, eventId, previous.id ?? '');
		},
		savedPoolScores(drawId: string) {
			return savedPoolScores(session.log, eventId, drawId);
		},
		async discardPools(round: number) {
			await write([put('pools', eventId, round, null)]);
			return !poolStages.find((stage) => stage.ordinal === round)?.drawn;
		},
		scorePoolBout(
			draws: string,
			bout: { key: string; right: { id: string }; left: { id: string } },
			hits: [number, number] | null | undefined,
			winner: 'right' | 'left' | null | undefined
		) {
			return recordScore([
				hits && winner
					? score(eventId, draws, bout.right.id, bout.left.id, hits, winner)
					: [bout.key, null]
			]);
		},
		setPoolStatus(draws: string, fencer: string, status: Parameters<typeof put<'out'>>[4]) {
			return write([put('out', eventId, draws, fencer, status)]);
		},
		setWhere(place: string, where: Where) {
			return write([put('where', eventId, place, official(where))]);
		},
		setLate(draws: string, fencer: string, pool: number | null) {
			if (pool === null) return write([put('late', eventId, draws, fencer, null)]);
			const drawn = poolStages.find((stage) => stage.drawn?.draw === draws)?.drawn;
			const entrant = entered.find((row) => row.id === fencer);
			if (!drawn || !entrant) return;
			return write([
				put('late', eventId, draws, fencer, {
					pool,
					sheetGroup: sheetGroup(entrant, drawn.byNation)
				})
			]);
		},
		unmove(draws: string, fencer: string) {
			return write([put('move', eventId, draws, fencer, null)]);
		},
		restoreTableau(ordinal: number) {
			return write([[keys.tableau(eventId, ordinal), thrown(keys.tableau(eventId, ordinal))]]);
		},
		discardTableau(ordinal: number) {
			return write([put('tableau', eventId, ordinal, null)]);
		},
		branchDeBout(stage: DeStage, bout: Parameters<typeof branchWrites>[2]) {
			if (stage.table)
				void write(branchWrites(eventId, stage.table, bout, official, data.referees));
		},
		scoreDeBout(
			stage: DeStage,
			key: string,
			pair: Parameters<typeof tableScore>[3],
			hits: Parameters<typeof tableScore>[4],
			winner: Parameters<typeof tableScore>[5] | null | undefined,
			out?: Parameters<typeof tableScore>[6]
		) {
			if (!stage.table) return;
			void recordScore([
				winner
					? tableScore(eventId, stage.table.id, key, pair, hits, winner, out)
					: put('de', eventId, stage.table.id, key, null)
			]);
		},
		recordSparring(record: Parameters<typeof sparringWrite>[2]) {
			return write([sparringWrite(eventId, newId(), record)]);
		},
		removeSparring(boutId: string) {
			return write([sparringWrite(eventId, boutId, null)]);
		},
		openPoolTeamMatch(draws: string, bout: Parameters<typeof poolTeamMatch>[2], heading: string) {
			openMatch = poolTeamMatch(eventId, draws, bout, heading, write);
		},
		openDeTeamMatch(tableId: string, bout: Parameters<typeof deTeamMatch>[2], heading: string) {
			openMatch = deTeamMatch(eventId, tableId, bout, heading, write);
		}
	};
}

export type EventController = ReturnType<typeof createEventController>;
