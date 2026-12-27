import {
	put,
	standings,
	formatWrite,
	plan,
	competitionRegulations,
	type Fencer
} from '@fency/rules/competition';
import {
	isTeamCompetition,
	type CompetitionFormat,
	type CompetitionParticipants,
	type Gender,
	type Weapon
} from '@fency/rules/events';
import type { State } from '@fency/rules/kept';
import {
	generateCaptainCode,
	seedTeamsByMembers,
	seedTeamsFromIndividualPlaces,
	teamMembers,
	teams,
	type TeamMember
} from '@fency/rules/team';
import { mergeClubOptions, nationAutocompleteOptions } from '../autocomplete.ts';
import type { useI18n } from '../i18n/index.ts';

export type SiblingEvent = {
	id: string;
	weapon: Weapon;
	gender: Gender;
	category: string;
	participants?: CompetitionParticipants;
	format?: CompetitionFormat;
};

export type TeamEntriesControllerOptions = {
	event: () => string;
	events: () => SiblingEvent[];
	log: () => State;
	entered: () => Fencer[];
	seeds: () => Map<string, number>;
	drawnIn: () => Set<string>;
	locale: () => string;
	t: ReturnType<typeof useI18n>['t'];
	set: (sets: [string, unknown][]) => unknown;
	id: () => string;
};

function readyCount(members: TeamMember[]) {
	return members.filter((m) => m.present).length;
}

/**
 * Controller for team entries, roster check-in, filtering, sorting, and seeding (`TeamEntries.svelte`).
 */
export function createTeamEntriesController(options: TeamEntriesControllerOptions) {
	const teamList = $derived(teams(options.log(), options.event()));
	const membersByTeam = $derived(
		new Map(
			teamList.map(
				(team) => [team.id, teamMembers(options.log(), options.event(), team.id)] as const
			)
		)
	);
	const clubOptions = $derived(
		mergeClubOptions([
			...teamList.map((team) => team.club),
			...[...membersByTeam.values()].flatMap((list) => list.map((member) => member.club))
		])
	);
	const nationOptions = $derived(
		nationAutocompleteOptions({
			locale: options.locale(),
			preferred: [
				...teamList.map((team) => team.nation),
				...[...membersByTeam.values()].flatMap((list) => list.map((member) => member.nation))
			],
			nearbyGroup: options.t('country_group_nearby'),
			allGroup: options.t('country_group_all')
		})
	);
	const checkable = $derived(options.entered().filter((one) => !options.drawnIn().has(one.id)));
	const anySeededOrRanked = $derived(
		options.seeds().size > 0 || teamList.some((one) => one.rank !== null)
	);
	const individualSources = $derived(
		options
			.events()
			.filter((one) => one.id !== options.event() && !isTeamCompetition(one))
			.map((one) => ({ event: one, results: standings(options.log(), one.id) }))
			.filter((one) => (one.results?.places.length ?? 0) > 0)
	);

	let finding = $state('');
	let sort = $state<'seeding' | 'name'>('seeding');
	let editingTeam = $state<string | null>(null);
	let expanded = $state<Record<string, boolean>>({});
	let accessOpen = $state(false);
	let seedSourceEvent = $state('');
	/** The other age group's event, where a team draws on two (o.119.2). */
	let seedOtherEvent = $state('');
	const rules = $derived(competitionRegulations(options.log(), options.event()));
	const fallbackSource = $derived(
		individualSources.find((s) => s.event.id === rules.teamDraw?.source)
	);

	const editing = $derived(teamList.find((one) => one.id === editingTeam));

	const filtered = $derived.by(() => {
		const q = finding.trim().toLowerCase();
		const matching = !q
			? teamList
			: teamList.filter((team) => {
					if (`${team.name} ${team.club} ${team.nation}`.toLowerCase().includes(q)) return true;
					return (membersByTeam.get(team.id) ?? []).some((m) =>
						`${m.name} ${m.club} ${m.licence}`.toLowerCase().includes(q)
					);
				});
		if (sort !== 'seeding' || !anySeededOrRanked) return matching;
		const seeds = options.seeds();
		return matching.toSorted(
			(a, b) =>
				(seeds.get(a.id) ?? a.rank ?? Infinity) - (seeds.get(b.id) ?? b.rank ?? Infinity) ||
				a.name.localeCompare(b.name)
		);
	});

	function saveTeamData(input: {
		name: string;
		club: string;
		nation: string;
		rawRank: string;
	}): string | null {
		const name = input.name.trim();
		if (!name) return null;
		const club = input.club.trim();
		const nation = input.nation.trim().toUpperCase().slice(0, 3);
		const rawRank = input.rawRank.trim();
		const rank =
			rawRank && Number.isInteger(Number(rawRank)) && Number(rawRank) > 0 ? Number(rawRank) : null;
		const targetId = editing?.id ?? options.id();
		const existingCodes = new Set(
			teamList.map((one) => one.captainCode).filter((c): c is string => !!c)
		);
		const captainCode = editing?.captainCode || generateCaptainCode(existingCodes);
		void options.set([
			put('team', options.event(), targetId, {
				name,
				club,
				nation,
				rank,
				captainCode,
				...(editing?.captainMemberId ? { captainMemberId: editing.captainMemberId } : {}),
				...(editing?.captainAccountId ? { captainAccountId: editing.captainAccountId } : {}),
				...(editing?.hidden ? { hidden: true } : {})
			})
		]);
		for (const id of Object.keys(expanded)) expanded[id] = false;
		expanded[targetId] = true;
		editingTeam = null;
		return targetId;
	}

	function removeTeam(teamId: string) {
		const eventId = options.event();
		const writes: [string, unknown][] = [
			put('team', eventId, teamId, null),
			put('present', eventId, teamId, null)
		];
		for (const member of membersByTeam.get(teamId) ?? []) {
			writes.push(
				put('member', eventId, teamId, member.id, null),
				put('memberPresent', eventId, teamId, member.id, null)
			);
		}
		if (editingTeam === teamId) editingTeam = null;
		void options.set(writes);
	}

	function applyRanks(rankById: Map<string, number>) {
		const eventId = options.event();
		const writes: [string, unknown][] = teamList.map((team) =>
			put('team', eventId, team.id, {
				name: team.name,
				club: team.club,
				nation: team.nation,
				rank: rankById.get(team.id) ?? null,
				...(team.second && { second: team.second }),
				...(team.third && { third: team.third }),
				...(team.fourth && { fourth: team.fourth }),
				...(team.fifth && { fifth: team.fifth }),
				...(team.captainCode ? { captainCode: team.captainCode } : {}),
				...(team.captainMemberId ? { captainMemberId: team.captainMemberId } : {}),
				...(team.captainAccountId ? { captainAccountId: team.captainAccountId } : {}),
				...(team.hidden ? { hidden: true } : {})
			})
		);
		void options.set(writes);
	}

	function seedFromMembers() {
		if (!teamList.length) return;
		applyRanks(seedTeamsByMembers(teamList, membersByTeam));
	}

	function seedFromIndividualEvent() {
		const source = individualSources.find((one) => one.event.id === seedSourceEvent);
		if (!source?.results?.places.length || !teamList.length) return;
		const count = rules.teamSeedPlaces;
		if (!count)
			return applyRanks(
				seedTeamsFromIndividualPlaces(teamList, membersByTeam, source.results.places)
			);
		const other = individualSources.find(
			(one) => one.event.id === seedOtherEvent && one !== source
		);
		const places = [...source.results.places, ...(other?.results?.places ?? [])];
		applyRanks(seedTeamsFromIndividualPlaces(teamList, membersByTeam, places, 'sum', count));
	}

	function useFallback(clear = false) {
		const event = options.event();
		const rounds = plan(options.log(), event);
		const first = rounds[0];
		if (first?.kind !== 'de' || options.drawnIn().size) return;
		const source = individualSources.find((one) => one.event.id === seedSourceEvent);
		if (!clear && !source?.results?.final) return;
		const values = clear ? undefined : source?.results?.places;
		const fallback = values
			? [...seedTeamsFromIndividualPlaces(teamList, membersByTeam, values, 'sum')].map(
					([id, place]) => ({ id, place })
				)
			: undefined;
		const { fixed, band } =
			rules.teamDraw ?? (first.fieBands ? { fixed: 4, band: 2 } : { fixed: 0, band: 1 });
		void options.set([
			formatWrite(event, rounds, {
				...rules,
				teamDraw: { fixed, band, ...(fallback ? { source: seedSourceEvent, fallback } : {}) }
			})
		]);
	}
	function setEveryonePresent(here: boolean) {
		const eventId = options.event();
		return options.set(
			checkable
				.filter((team) => team.present !== here)
				.map((team) => put('present', eventId, team.id, here))
		);
	}

	function toggleExpanded(teamId: string) {
		expanded[teamId] = !expanded[teamId];
	}

	return {
		get minimum() {
			return plan(options.log(), options.event()).some(
				(round) => round.kind !== 'cut' && round.hits !== 20
			)
				? 3
				: 2;
		},
		get teamList() {
			return teamList;
		},
		get membersByTeam() {
			return membersByTeam;
		},
		get clubOptions() {
			return clubOptions;
		},
		get nationOptions() {
			return nationOptions;
		},
		get checkable() {
			return checkable;
		},
		get anySeededOrRanked() {
			return anySeededOrRanked;
		},
		get individualSources() {
			return individualSources;
		},
		get filtered() {
			return filtered;
		},
		get editing() {
			return editing;
		},
		get editingTeam() {
			return editingTeam;
		},
		set editingTeam(v: string | null) {
			editingTeam = v;
		},
		get finding() {
			return finding;
		},
		set finding(v: string) {
			finding = v;
		},
		get sort() {
			return sort;
		},
		set sort(v: 'seeding' | 'name') {
			sort = v;
		},
		get expanded() {
			return expanded;
		},
		get accessOpen() {
			return accessOpen;
		},
		set accessOpen(v: boolean) {
			accessOpen = v;
		},
		get seedSourceEvent() {
			return seedSourceEvent;
		},
		set seedSourceEvent(v: string) {
			seedSourceEvent = v;
		},
		get seedOtherEvent() {
			return seedOtherEvent;
		},
		set seedOtherEvent(v: string) {
			seedOtherEvent = v;
		},
		/** Whether teams are placed on two individual events' results (o.119.2.b). */
		get seedsFromTwo() {
			return !!rules.teamSeedPlaces && individualSources.length > 1;
		},
		get fallbackSource() {
			return fallbackSource?.event;
		},
		get hasFallback() {
			return !!rules.teamDraw?.source;
		},
		get canFallback() {
			return (
				!rules.teamSeedPlaces &&
				plan(options.log(), options.event())[0]?.kind === 'de' &&
				individualSources.some((one) => one.event.id === seedSourceEvent && one.results?.final)
			);
		},
		saveTeamData,
		removeTeam,
		seedFromMembers,
		seedFromIndividualEvent,
		useFallback,
		setEveryonePresent,
		toggleExpanded,
		readyCount
	};
}
