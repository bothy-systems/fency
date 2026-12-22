<script lang="ts">
	import { Autocomplete, type AutocompleteOption } from '@fency/design/ui';
	import { onDestroy } from 'svelte';
	import { describe, type Saved } from '../referee-directory.ts';
	import { refereeName, uniqueReferee } from '@fency/rules/referee-identity';
	import { useOrganizer } from '../organizer.ts';
	import { useI18n } from '../i18n/index.ts';
	import {
		formatRefereeCategory,
		formatRefereeWeapons,
		getRoster,
		type PickReferee,
		type People
	} from './referee-roster.ts';
	const { t } = useI18n();
	const roster = getRoster();
	const organizer = useOrganizer();
	let {
		label,
		officialId,
		name,
		onpick,
		eligible
	}: {
		label: string;
		officialId?: string;
		name: string;
		onpick: PickReferee;
		eligible?: Omit<People[number], 'here'>[];
	} = $props();
	// A sync or draw can refresh the assignment while the organiser is typing.
	let edit = $state<string>();
	const draft = $derived(edit ?? name);
	const editing = $derived(edit !== undefined);
	const people = $derived(eligible ?? roster.people);
	let adding = $state(false);
	let destroyed = false;
	onDestroy(() => (destroyed = true));
	async function addSaved(person: Saved) {
		const previous = { name, officialId };
		reset();
		adding = true;
		try {
			const row = await roster.addSaved(person);
			if (row && !destroyed && previous.name === name && previous.officialId === officialId)
				assign(row.label, row.id);
		} finally {
			adding = false;
		}
	}
	const options = $derived<AutocompleteOption[]>([
		...people.map(
			({ id, label: personName, club, division, nation, category, weapons, licence }) => ({
				id,
				value: personName,
				label: id === officialId ? '✓ ' + personName : personName,
				detail: [
					club,
					division,
					nation,
					formatRefereeCategory(category, t),
					formatRefereeWeapons(weapons, t),
					licence
				]
					.filter(Boolean)
					.join(' · ')
			})
		),
		...(eligible || !editing || !draft.trim()
			? []
			: roster.saved.map((person) => ({
					value: person.name,
					group: t('ref_saved'),
					label:
						person.name +
						' · ' +
						(organizer.account() && !navigator.onLine
							? t('pistes_add_button')
							: t('ref_add_assign')),
					detail: describe(person),
					action: () => void addSaved(person)
				})))
	]);
	function reset() {
		edit = undefined;
	}
	function assign(referee: string, official: string) {
		reset();
		onpick({ referee, official });
	}
	function open(manage: boolean) {
		const initial = editing && !manage ? draft.trim() : '';
		reset();
		roster.open(initial, manage ? undefined : onpick);
	}
	const actions = $derived.by(() => {
		const list: AutocompleteOption[] = [];
		if (eligible) list.push({ value: t('de_pod_referee_any'), action: () => assign('', '') });
		else if (
			editing &&
			draft.trim() &&
			!people.some((person) => refereeName(person.label) === refereeName(draft))
		) {
			const typed = draft.trim();
			list.push({ value: t('ref_once', { value1: typed }), action: () => assign(typed, '') });
		}
		if (organizer.lan?.()?.mode !== 'client') {
			list.push(
				{ value: '+ ' + t('add_this_referee_ecd05d'), action: () => open(false) },
				{ value: t('ref_manage'), action: () => open(true) }
			);
		}
		return list;
	});
	function commit(value: string, matches: readonly AutocompleteOption[], enter: boolean) {
		const typed = value.trim();
		reset();
		if (typed === name) return;
		if (!typed) {
			assign('', '');
			return;
		}
		const exact = uniqueReferee(roster.people, typed);
		if (exact && people.some((person) => person.id === exact.id)) {
			assign(exact.label, exact.id);
			return;
		}
		const only = matches.length === 1 ? matches[0] : undefined;
		if (enter && only?.action) {
			only.action();
			return;
		}
		if (enter && only?.id && uniqueReferee(roster.people, only.value)) assign(only.value, only.id);
		// A partial search must never silently become a one-off assignment.
		else if (
			!eligible &&
			!matches.length &&
			!roster.people.some((person) => refereeName(person.label) === refereeName(typed))
		)
			assign(typed, '');
	}
</script>

<Autocomplete
	disabled={adding}
	ariaLabel={label}
	title={options.find((person) => person.id === officialId)?.detail || undefined}
	listLabel={t('comp_tab_staff')}
	bind:value={() => draft, (value) => (edit = value)}
	placeholder={eligible ? t('de_pod_referee_any') : undefined}
	{options}
	maxlength={200}
	filter={editing}
	{actions}
	oncancel={reset}
	oncommit={commit}
	onselect={({ value, id }) => assign(value, id ?? '')}
	class="referee-picker"
/>

<style>
	:global(.referee-picker.ac-wrap)::after {
		content: '';
		pointer-events: none;
		position: absolute;
		inset-inline-end: 0.8rem;
		top: 42%;
		width: 0.4rem;
		height: 0.4rem;
		border: solid currentColor;
		border-width: 0 2px 2px 0;
		transform: rotate(45deg);
	}
	:global(.referee-picker.ac-wrap > input) {
		padding-inline-end: 1.8rem;
	}
</style>
